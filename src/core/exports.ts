import type { CertificateDocument, Handoff, Snapshot } from './types'
import { activeCertificate, buildCertificate, certificateFileName, downloadCertificate, downloadJson, resolveSamples } from './certificate'
import { workspace } from './state'

/**
 * 页面统一出口：导出本批当前凭证；历史版本可从版本表直接导出。
 * 旧演算没有批次号时，视为当前批次的签发内容。
 */
export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  const state = workspace.state()
  const samples = resolveSamples(run, state.items)
  const snapshot: Snapshot = {
    ...run,
    batchId: run.batchId ?? handoff?.batchId ?? state.batchId,
    samples,
    itemIds: samples.map(item => item.id),
  }
  const certificate: CertificateDocument = buildCertificate(state, snapshot, handoff?.note ?? '')
  downloadJson(certificate, certificateFileName(certificate))
}

export function exportActive() {
  const certificate = activeCertificate(workspace.state(), workspace.state().batchId)
  if (certificate) downloadCertificate(certificate)
}
