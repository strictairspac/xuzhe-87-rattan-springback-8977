import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import {
  applyCertificate,
  activeCertificate,
  buildCertificate,
  buildCertificateItems,
  contentFingerprint,
  newBatchId,
  parseCertificate,
  resolveSamples,
} from './certificate'
import type { CertificateDocument, Handoff, Item, Outcome, Parameters, Role, Snapshot, State } from './types'

function freshState(): State {
  return {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    certificates: [],
    batchId: newBatchId(),
    role: 'operator',
  }
}

function sampleOf(item: Item): Item {
  return {
    ...item,
    values: { ...item.values },
    revisions: item.revisions?.map(revision => ({ ...revision, values: { ...revision.values } })),
  }
}

function sameValues(a: Record<string, unknown>, b: Record<string, unknown>) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every(key => a[key] === b[key])
}

export function createWorkspace() {
  let current: State = readState() ?? freshState()
  const observers = new Set<() => void>()

  function commit(next: State): string {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role): string { return commit({ ...current, role }) },

    save(source: Item): Outcome {
      if (current.role !== 'operator') return { error: '当前身份仅可查看原始记录。' }
      const item = sampleOf(source)
      item.name = source.name.trim()
      item.group = source.group.trim()
      if (!item.name || !item.group) return { error: '请填写记录名称和分组。' }
      const invalid = validateFields(fields, item.values)
      if (invalid) return { error: invalid }
      const at = new Date().toISOString()
      if (!item.id) {
        const error = commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID(), updatedAt: at }] })
        return error ? { error } : { error: '', notice: '已新增试条。' }
      }
      const existing = current.items.find(row => row.id === item.id)
      item.updatedAt = at
      item.certificateVersion = existing?.certificateVersion
      item.revisions = existing?.revisions?.map(revision => ({ ...revision, values: { ...revision.values } }))
      // 补测时先把旧读数留档；若同一读数已在历史中则不重复记一行。
      if (existing && !sameValues(existing.values, item.values)) {
        const history = item.revisions ?? []
        if (!history.some(revision => sameValues(revision.values, existing.values))) {
          item.revisions = [...history, { values: { ...existing.values }, at: existing.updatedAt ?? '', source: 'manual' }]
        }
      }
      const error = commit({ ...current, items: current.items.map(row => row.id === item.id ? item : row) })
      return error ? { error } : { error: '', notice: existing && !sameValues(existing.values, item.values) ? '已保存本次补测，旧读数留在修订历史。' : '已保存记录。' }
    },

    remove(id: string): Outcome {
      if (current.role !== 'operator') return { error: '当前身份仅可查看原始记录。' }
      const error = commit({ ...current, items: current.items.filter(item => item.id !== id) })
      return error ? { error } : { error: '', notice: '已删除记录。' }
    },

    run(parameters: Parameters, scenario: string, selected: string[]): Outcome {
      if (current.role === 'reader') return { error: '访客仅可查看已有结论。' }
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return { error: '请至少选择一条记录。' }
      const invalid = validateFields(controls, parameters)
      if (invalid) return { error: invalid }
      try {
        const samples = items.map(sampleOf)
        // 重跑本批复样沿用同一批次号；只在演算历史追加一份，不改动试条与交班单。
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: samples.map(item => item.name + ' · ' + item.id),
          batchId: current.batchId,
          fingerprint: contentFingerprint(current.batchId, scenario, parameters, buildCertificateItems(samples, parameters)),
          itemIds: samples.map(item => item.id),
          samples,
          result: evaluate(samples, parameters),
        }
        const error = commit({ ...current, runs: [run, ...current.runs] })
        return error ? { error } : { error: '', notice: '演算已保存，本批批次号不变。' }
      } catch {
        return { error: '演算未完成，请检查当前输入和参数。' }
      }
    },

    /** 签发本批交班单；同内容重复签发沿用版本，不产生第二张交班单。 */
    sign(runId: string, note: string): Outcome {
      if (current.role !== 'reviewer') return { error: '请切换到复核员后签发。' }
      if (!note.trim()) return { error: '请填写交接说明。' }
      const run = current.runs.find(row => row.id === runId)
      if (!run) return { error: '这份演算记录已经不存在。' }
      const base = resolveSamples(run, current.items)
      if (!base.length) return { error: '这份演算没有可导出的逐根量值，请回到本批重新演算后再签发。' }
      // 签发时按本机当前量值取根，后班补测过的读数会进入新版凭证，而不是沿用旧演算快照。
      const samples = base.map(item => current.items.find(row => row.id === item.id) ?? item)
      const batchId = run.batchId ?? current.batchId
      const certificate = buildCertificate({ ...current, batchId }, { ...run, batchId, samples, itemIds: samples.map(item => item.id) }, note)
      const prior = current.handoffs.find(handoff => handoff.batchId === batchId)
      const reused = prior?.version === certificate.version && prior.fingerprint === certificate.fingerprint
      const handoff: Handoff = {
        runId: certificate.run.id,
        at: certificate.issuedAt,
        note: certificate.note,
        batchId,
        version: certificate.version,
        fingerprint: certificate.fingerprint,
      }
      const certificates = current.certificates.some(entry => entry.batchId === batchId && entry.version === certificate.version && entry.fingerprint === certificate.fingerprint)
        ? current.certificates
        : [...current.certificates, certificate]
      const runs = current.runs.map(row => row.id === run.id ? { ...row, batchId } : row)
      const handoffs = [handoff, ...current.handoffs.filter(row => row.batchId !== batchId)]
      const error = commit({ ...current, runs, handoffs, certificates, batchId })
      if (error) return { error }
      return {
        error: '',
        notice: reused
          ? `本批内容未变，沿用 v${certificate.version}，交班单未新增。`
          : `已签发交接凭证 v${certificate.version}，本批按 v${certificate.version} 开工。`,
      }
    },

    /** 读取并在本机还原凭证；重复导入是幂等的。 */
    importFile(text: string): Outcome {
      if (current.role === 'reader') return { error: '访客仅可查看，不能导入凭证。' }
      let raw: unknown
      try {
        raw = JSON.parse(text)
      } catch {
        return { error: '文件不是有效的交接凭证 JSON。' }
      }
      const parsed = parseCertificate(raw)
      if ('error' in parsed) return { error: parsed.error }
      const applied = applyCertificate(current, parsed.certificate)
      if (applied.error) return { error: applied.error }
      if (applied.state) {
        const error = commit(applied.state)
        if (error) return { error }
      }
      return { error: '', notice: applied.notice }
    },

    batch: () => activeCertificate(current, current.batchId),
    batchId: () => current.batchId,
    certificates: () => current.certificates,
  }
}

export const workspace = createWorkspace()
