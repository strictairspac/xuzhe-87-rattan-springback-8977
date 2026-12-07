export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }

/** 一根藤条的一次量值读数，用来保留历史值而不覆盖。 */
export type ItemRevision = {
  values: Record<string, InputValue>
  at: string
  source: string
}
export type Item = {
  id: string
  name: string
  group: string
  values: Record<string, InputValue>
  note: string
  updatedAt?: string
  certificateVersion?: number
  revisions?: ItemRevision[]
}

export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
/** 页面操作结果：error 为空表示成功，notice 是成功后的提示。 */
export type Outcome = { error: string; notice?: string }

export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  batchId?: string
  fingerprint?: string
  itemIds?: string[]
  samples?: Item[]
  result: Result
}
export type Handoff = {
  runId: string
  at: string
  note: string
  batchId?: string
  version?: number
  fingerprint?: string
}

export type CertificateSelection = {
  retained: number
  ideal: number
  choice: number
  prediction: number
  error: number
  pass: boolean
}
export type CertificateItem = {
  id: string
  name: string
  group: string
  values: Record<string, InputValue>
  note: string
  revisions?: ItemRevision[]
  selection: CertificateSelection | null
}
export type CertificateDocument = {
  format: string
  formatVersion: number
  workspace: string
  batchId: string
  version: number
  fingerprint: string
  issuedAt: string
  scenario: string
  parameters: Parameters
  note: string
  items: CertificateItem[]
  run: Snapshot
  handoff: Handoff
}
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  certificates: CertificateDocument[]
  batchId: string
  role: Role
}
