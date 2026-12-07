import type {
  CertificateDocument,
  CertificateItem,
  CertificateSelection,
  Handoff,
  InputValue,
  Item,
  ItemRevision,
  Parameters,
  Snapshot,
  State,
} from './types'
import { evaluate, selectFormer } from '../domain/analysis'
import { validateFields } from './validation'
import { controls } from '../domain/controls'
import { fields } from '../domain/records'
import { meta } from './workspace'

export const certificateFormat = 'xuzhe-87-rattan-handoff'
export const certificateFormatVersion = 2

/** FNV-1a 32 位散列，只作内容指纹，不是签名。 */
export function hashText(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = (hash * 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 递归按对象键排序后的 JSON，保证指纹稳定。 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value as Record<string, unknown>)
      .sort()
      .map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key]))
      .join(',') + '}'
  }
  return JSON.stringify(value) ?? 'null'
}

/** 指纹只覆盖当前量值和方案，不覆盖历史读数；重导出同一内容不会再升版。 */
export function contentFingerprint(batchId: string, scenario: string, parameters: Parameters, items: CertificateItem[]) {
  return hashText(canonical({
    batchId,
    scenario,
    parameters,
    items: items.map(item => ({
      id: item.id,
      name: item.name,
      group: item.group,
      values: item.values,
    })),
  }))
}

export function newBatchId() {
  return 'B' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomUUID().slice(0, 4).toUpperCase()
}

function cloneRevisions(revisions?: ItemRevision[]) {
  return revisions?.map(revision => ({ ...revision, values: { ...revision.values } }))
}

export function selectFor(item: Item, parameters: Parameters): CertificateSelection | null {
  const selection = selectFormer(Number(item.values.former), Number(item.values.relaxed), Number(item.values.target), parameters)
  if (!selection) return null
  return {
    retained: selection.retained,
    ideal: selection.ideal,
    choice: selection.choice,
    prediction: selection.prediction,
    error: selection.error,
    pass: selection.pass,
  }
}

export function buildCertificateItems(samples: Item[], parameters: Parameters): CertificateItem[] {
  return samples.map(sample => ({
    id: sample.id,
    name: sample.name,
    group: sample.group,
    values: { ...sample.values },
    note: sample.note,
    revisions: cloneRevisions(sample.revisions),
    selection: selectFor(sample, parameters),
  }))
}

/** 同批次内容未变且已是本批最新版时沿用旧版本号；否则升一版，新旧并存。 */
export function certificateVersionFor(state: State, batchId: string, fingerprint: string): { version: number; reused: boolean } {
  const versions = state.certificates.filter(entry => entry.batchId === batchId)
  const latest = Math.max(0, ...versions.map(entry => entry.version))
  const same = versions.find(entry => entry.fingerprint === fingerprint)
  // 只有「最新版就是这份内容」才算重复签发；退回旧内容也要生成新版本，避免版本号与开工依据错位。
  if (same && same.version === latest) return { version: same.version, reused: true }
  return { version: latest + 1, reused: false }
}

export function buildCertificate(state: State, run: Snapshot, note: string): CertificateDocument {
  const items = buildCertificateItems(run.samples ?? [], run.parameters)
  const batchId = run.batchId ?? state.batchId
  const fingerprint = contentFingerprint(batchId, run.scenario, run.parameters, items)
  const { version } = certificateVersionFor(state, batchId, fingerprint)
  const at = new Date().toISOString()
  // 凭证以逐根量值为准，演算结果按同一组量值和方案重算，导入后两边完全一致。
  const samples = items.map(item => ({
    id: item.id, name: item.name, group: item.group, values: { ...item.values },
    note: item.note, revisions: cloneRevisions(item.revisions),
  }))
  return {
    format: certificateFormat,
    formatVersion: certificateFormatVersion,
    workspace: meta.title,
    batchId,
    version,
    fingerprint,
    issuedAt: at,
    scenario: run.scenario,
    parameters: { ...run.parameters },
    note: note.trim(),
    items,
    run: {
      ...run,
      batchId,
      fingerprint,
      itemIds: samples.map(item => item.id),
      samples,
      result: evaluate(samples, run.parameters),
    },
    handoff: { runId: run.id, at, note: note.trim(), batchId, version, fingerprint },
  }
}

export function certificateFileName(certificate: CertificateDocument) {
  return `${meta.slug}-${certificate.batchId}-v${certificate.version}-${certificate.fingerprint}.json`
}

export function downloadJson(data: unknown, name: string) {
  const text = JSON.stringify(data, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCertificate(certificate: CertificateDocument) {
  downloadJson(certificate, certificateFileName(certificate))
}

type Parsed = { certificate: CertificateDocument } | { error: string }

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function normalizeRevisions(raw: unknown): ItemRevision[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const rows: ItemRevision[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return undefined
    const row = entry as Record<string, unknown>
    if (!row.values || typeof row.values !== 'object') return undefined
    const values = { ...(row.values as Record<string, number>) }
    if (validateFields(fields, values)) return undefined
    rows.push({ values, at: text(row.at), source: text(row.source) || 'credential' })
  }
  return rows
}

/** 校验从文件读回的凭证；旧版（无逐根量值）直接提示重新导出。 */
export function parseCertificate(raw: unknown): Parsed {
  if (!raw || typeof raw !== 'object') return { error: '文件不是有效的交接凭证 JSON。' }
  const source = raw as Record<string, unknown>
  if (source.format !== certificateFormat || source.formatVersion !== certificateFormatVersion) {
    return { error: '这不是当前版本的复样交接凭证，请回到原机重新导出。' }
  }
  if (typeof source.batchId !== 'string' || !source.batchId.trim()) return { error: '凭证缺少批次编号。' }
  if (typeof source.version !== 'number' || !Number.isInteger(source.version) || source.version < 1) return { error: '凭证缺少有效版本号。' }
  if (!Array.isArray(source.items) || !source.items.length) return { error: '凭证没有记录每根藤条的量值。' }
  if (!source.parameters || typeof source.parameters !== 'object') return { error: '凭证没有演算方案。' }
  const planError = validateFields(controls, source.parameters as Parameters)
  if (planError) return { error: '凭证中的演算方案不可用：' + planError }

  const items: CertificateItem[] = []
  for (const entry of source.items) {
    if (!entry || typeof entry !== 'object') return { error: '凭证中的量值条目格式不完整。' }
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' || !item.name.trim()) return { error: '凭证中有条目缺少编号或名称。' }
    if (typeof item.group !== 'string' || !item.group.trim()) return { error: '凭证中有条目缺少分组。' }
    if (!item.values || typeof item.values !== 'object') return { error: '凭证中有条目缺少量值。' }
    const values = { ...(item.values as Record<string, number>) }
    const error = validateFields(fields, values)
    if (error) return { error: '凭证条目「' + item.name + '」' + error }
    items.push({
      id: item.id,
      name: item.name.trim(),
      group: item.group.trim(),
      values,
      note: text(item.note),
      revisions: normalizeRevisions(item.revisions),
      selection: null,
    })
  }

  const scenario = text(source.scenario)
  const fingerprint = contentFingerprint(source.batchId, scenario, source.parameters as Parameters, items)
  if (typeof source.fingerprint !== 'string' || fingerprint !== source.fingerprint) {
    return { error: '凭证内容已被改动，指纹不符，请重新导出。' }
  }
  const parameters = { ...(source.parameters as Parameters) }
  const issuedAt = text(source.issuedAt)
  return {
    certificate: {
      format: certificateFormat,
      formatVersion: certificateFormatVersion,
      workspace: text(source.workspace),
      batchId: source.batchId,
      version: source.version,
      fingerprint,
      issuedAt,
      scenario,
      parameters,
      note: text(source.note),
      items: items.map(item => ({ ...item, selection: selectFor(item, parameters) })) as CertificateItem[],
      run: source.run as Snapshot,
      handoff: {
        runId: `credential-${source.batchId}-v${source.version}`,
        at: issuedAt,
        note: text(source.note),
        batchId: source.batchId,
        version: source.version,
        fingerprint,
      },
    },
  }
}

export type ApplyOutcome = {
  error: string
  notice?: string
  state?: State
  alreadyPresent?: boolean
  activeVersion?: number
}

function readingsOf(item: CertificateItem): ItemRevision[] {
  const rows: ItemRevision[] = []
  const seen = new Set<string>()
  const push = (values: Record<string, InputValue>, at: string, source: string) => {
    const key = canonical(values)
    if (seen.has(key)) return
    seen.add(key)
    rows.push({ values: { ...values }, at, source })
  }
  for (const revision of item.revisions ?? []) push(revision.values, revision.at, revision.source)
  push(item.values, '', 'credential')
  return rows
}

function mergeRevisions(target: Item, additions: ItemRevision[]) {
  const revisions = target.revisions?.map(revision => ({ ...revision, values: { ...revision.values } })) ?? []
  const seen = new Set(revisions.map(revision => canonical(revision.values)))
  for (const { values, at, source } of additions) {
    const key = canonical(values)
    if (seen.has(key)) continue
    seen.add(key)
    revisions.push({ values: { ...values }, at, source })
  }
  target.revisions = revisions
}

/**
 * 把凭证写进本机工作区。幂等规则：
 *  - 同批次同版本同指纹 => 什么都不新增；
 *  - 同批次旧版本 => 读数并入历史，不覆盖当前量值，交班单保持最新版；
 *  - 同批次新版 => 追加版本，旧版继续可查；
 *  - 试条按 id 合并，不重复新增。
 */
export function applyCertificate(state: State, certificate: CertificateDocument): ApplyOutcome {
  const batchId = certificate.batchId
  const same = state.certificates.find(entry => entry.batchId === batchId && entry.version === certificate.version)
  if (same) {
    if (same.fingerprint === certificate.fingerprint) {
      return { error: '', notice: `凭证 v${certificate.version} 已在本批交班中，未新增试条或交班单。`, alreadyPresent: true, activeVersion: activeCertificate(state, batchId)?.version }
    }
    return { error: `同批次 v${certificate.version} 已有另一份内容（指纹 ${same.fingerprint}），本机保留原版不改。请核对导出文件。` }
  }

  const catalog = [...state.certificates.filter(entry => entry.batchId === batchId), certificate]
  const active = catalog.reduce((best, entry) => entry.version > best.version ? entry : best, certificate)

  const items = state.items.map(item => ({
    ...item,
    values: { ...item.values },
    revisions: item.revisions?.map(revision => ({ ...revision, values: { ...revision.values } })),
  })) as Item[]

  // 按版本从旧到新并把读数并入历史，避免先写新版再写旧版时丢值。
  for (const entry of [...catalog].sort((a, b) => a.version - b.version)) {
    for (const source of entry.items) {
      let target = items.find(existing => existing.id === source.id)
      if (!target) {
        target = { id: source.id, name: source.name, group: source.group, values: { ...source.values }, note: source.note, revisions: [] }
        items.push(target)
      }
      // 本机原有量值若还没进历史，先留档，再被凭证的量值覆盖。
      if (target.certificateVersion === undefined && !target.revisions?.some(revision => canonical(revision.values) === canonical(target.values))) {
        mergeRevisions(target, [{ values: { ...target.values }, at: target.updatedAt ?? '', source: 'local' }])
      }
      mergeRevisions(target, readingsOf(source))
    }
  }

  // 当前量值始终跟随最新版，导入旧版不会回退覆盖。
  for (const source of active.items) {
    const target = items.find(existing => existing.id === source.id)
    if (!target) continue
    target.values = { ...source.values }
    target.name = source.name
    target.group = source.group
    target.note = source.note || target.note
    target.updatedAt = active.issuedAt
    target.certificateVersion = active.version
  }

  // 每个版本一份演算快照，用稳定 id 保证重复导入不新增；样本量值严格取自
  // 该版凭证本身，导入顺序颠倒也不会让旧版演算显示新版的量值。
  const runs = [...state.runs]
  for (const entry of [...catalog].sort((a, b) => a.version - b.version)) {
    const runId = `credential-${entry.batchId}-v${entry.version}`
    if (runs.some(run => run.id === runId)) continue
    const samples = entry.items.map(source => {
      const local = items.find(existing => existing.id === source.id)
      return {
        id: source.id,
        name: source.name,
        group: source.group,
        values: { ...source.values },
        note: source.note,
        revisions: cloneRevisions(local?.revisions),
      }
    })
    const snapshot: Snapshot = {
      id: runId,
      at: entry.issuedAt,
      scenario: entry.scenario,
      parameters: { ...entry.parameters },
      inputs: samples.map(item => item.name + ' · ' + item.id),
      batchId: entry.batchId,
      fingerprint: entry.fingerprint,
      itemIds: samples.map(item => item.id),
      samples,
      result: evaluate(samples, entry.parameters),
    }
    if (entry.version === active.version) runs.unshift(snapshot)
    else runs.push(snapshot)
  }

  // 每批次只保留一张交班单，内容跟随最新版。
  const otherHandoffs = state.handoffs.filter(handoff => handoff.batchId !== batchId)
  const existing = state.handoffs.find(handoff => handoff.batchId === batchId)
  const handoff: Handoff = !existing || active.version > (existing.version ?? 0) ? {
    runId: `credential-${active.batchId}-v${active.version}`,
    at: active.issuedAt,
    note: active.note,
    batchId,
    version: active.version,
    fingerprint: active.fingerprint,
  } : existing

  const notice = certificate.version < active.version
    ? `已导入凭证 v${certificate.version}：其量值已并入试条历史，未覆盖当前量值；本批按 v${active.version} 开工。`
    : `已导入凭证 v${certificate.version}；本批按 v${active.version} 开工（指纹 ${active.fingerprint}）。`
  return {
    error: '',
    notice,
    alreadyPresent: false,
    activeVersion: active.version,
    state: { ...state, items, runs, handoffs: [handoff, ...otherHandoffs.filter(row => row.runId !== handoff.runId)], certificates: [...state.certificates, certificate], batchId },
  }
}

export function activeCertificate(state: State, batchId?: string) {
  const rows = batchId ? state.certificates.filter(entry => entry.batchId === batchId) : state.certificates
  return rows.reduce<CertificateDocument | undefined>((best, entry) => !best || entry.version > best.version ? entry : best, undefined)
}

export function certificateForRun(state: State, run: Snapshot) {
  if (run.batchId) {
    const match = state.certificates.find(entry => entry.batchId === run.batchId && entry.fingerprint === run.fingerprint)
    // 只有旧版演算（无指纹）才回落到本批最新版；新量值必须重新签发新版。
    return match ?? (run.fingerprint ? undefined : activeCertificate(state, run.batchId))
  }
  return state.certificates.find(entry => entry.run.id === run.id)
}

/** 旧版存档只留下「名称 · 编号」的输入清单，签发前据此找回试条。 */
export function resolveSamples(run: Snapshot, items: Item[]): Item[] {
  if (run.samples?.length) return run.samples
  const ids = run.itemIds ?? run.inputs.map(input => input.split(' · ').at(-1) ?? input)
  return items.filter(item => ids.includes(item.id))
}
