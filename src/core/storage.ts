import { meta } from './workspace'
import { newBatchId } from './certificate'
import type { State } from './types'

const key = meta.slug + ':workspace:v2'

function migrate(data: Record<string, unknown>): State | undefined {
  if (!Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
  if (!['operator', 'reviewer', 'reader'].includes(String(data.role))) return
  const state: State = {
    items: data.items as State['items'],
    runs: data.runs as State['runs'],
    handoffs: data.handoffs as State['handoffs'],
    certificates: Array.isArray(data.certificates) ? data.certificates as State['certificates'] : [],
    batchId: typeof data.batchId === 'string' && data.batchId ? data.batchId : newBatchId(),
    role: data.role as State['role'],
  }
  // 旧版本存下来的记录没有批次号：按当时内容推断一个，保证后续签发能连续。
  if (!data.batchId) {
    state.runs = state.runs.map(run => run.batchId ? run : { ...run, batchId: state.batchId })
    state.handoffs = state.handoffs.map(handoff => handoff.batchId ? handoff : { ...handoff, batchId: state.batchId, version: handoff.version ?? 1 })
  }
  return state
}

export function readState(): State | undefined {
  try {
    for (const candidate of [key, meta.slug + ':workspace:v1']) {
      const raw = JSON.parse(localStorage.getItem(candidate) ?? 'null')
      if (!raw) continue
      const state = migrate(raw)
      if (state) return state
    }
    return undefined
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
