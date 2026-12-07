<script setup lang="ts">
import { computed, ref } from 'vue'
import { activeCertificate, buildCertificateItems, certificateFileName, certificateForRun, contentFingerprint, downloadCertificate, resolveSamples } from '../core/certificate'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const notice = ref('')
const importing = ref(false)
const fileInput = ref<HTMLInputElement>()

const runs = computed(() => app.state.runs)
const active = computed(() => activeCertificate(app.state, app.state.batchId))
const versions = computed(() => app.state.certificates
  .filter(entry => entry.batchId === app.state.batchId)
  .sort((a, b) => b.version - a.version))
const run = computed(() => {
  if (selected.value) return runs.value.find(row => row.id === selected.value)
  return runs.value[0]
})
const certificateOfRun = computed(() => run.value ? certificateForRun(app.state, run.value) : undefined)
const signed = computed(() => app.state.handoffs.find(item => item.batchId === app.state.batchId))
// 用本机当前量值算出「若现在签发」的指纹；与已签发版本不同则提示补签发。
const liveFingerprint = computed(() => {
  if (!run.value) return ''
  const samples = resolveSamples(run.value, app.state.items).map(item => app.state.items.find(row => row.id === item.id) ?? item)
  return contentFingerprint(run.value.batchId ?? app.state.batchId, run.value.scenario, run.value.parameters, buildCertificateItems(samples, run.value.parameters))
})
const needsIssue = computed(() => !run.value || !certificateOfRun.value || certificateOfRun.value.fingerprint !== liveFingerprint.value)

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
  notice.value = ''
}

async function importFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  importing.value = true
  error.value = ''
  notice.value = ''
  try {
    const text = await file.text()
    const outcome = workspace.importFile(text)
    if (outcome.error) error.value = outcome.error
    else notice.value = outcome.notice ?? '凭证已导入。'
  } catch {
    error.value = '无法读取该文件。'
  } finally {
    importing.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

function sign() {
  if (!run.value) return
  const outcome = workspace.sign(run.value.id, note.value)
  if (outcome.error) error.value = outcome.error
  else notice.value = outcome.notice ?? ''
}

function download(certificate = active.value) {
  if (certificate) downloadCertificate(certificate)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="本批一张交班单：导出后班要用的方案，导入还原凭证里的同一份方案。" />

    <section class="panel handoff-banner">
      <div>
        <small>本批批次号</small>
        <h2>{{ active?.batchId ?? app.state.batchId }}</h2>
        <p v-if="active" class="muted">当前开工依据 v{{ active.version }} · 指纹 {{ active.fingerprint }} · {{ rowTime(active.issuedAt) }}</p>
        <p v-else class="muted">本批还没导入或签发凭证，先在下方签发，或导入原机导出的凭证。</p>
      </div>
      <div class="actions action-row">
        <AppButton :disabled="!active || app.state.role === 'reader'" primary @click="download()">导出当前凭证</AppButton>
        <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="importFile" />
        <AppButton :disabled="importing || app.state.role === 'reader'" @click="fileInput?.click()">{{ importing ? '导入中…' : '导入凭证' }}</AppButton>
      </div>
      <p v-if="error" class="feedback" role="alert">{{ error }}</p>
      <p v-else-if="notice" class="notice" role="status">{{ notice }}</p>
    </section>

    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong>
            <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入<template v-if="row.batchId"> · 批次 {{ row.batchId }}</template></small>
          </button>
        </div></section>

        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>
          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }} · v{{ signed.version }} · 已在本批交班单中</small></p>
          <p v-if="needsIssue && signed" class="feedback" role="status">当前量值与本批交班单不一致，签发会生成新版并保留旧版。</p>
          <label v-if="needsIssue || !signed" class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          <div class="actions action-row">
            <AppButton v-if="needsIssue || !signed" primary :disabled="app.state.role !== 'reviewer'" @click="sign">{{ signed ? '签发新版交班' : meta.handoff }}</AppButton>
            <AppButton :disabled="!certificateOfRun || app.state.role === 'reader'" @click="download(certificateOfRun)">导出本份凭证</AppButton>
          </div>
          <p v-if="(needsIssue || !signed) && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>

    <section v-if="versions.length" class="panel version-panel">
      <h2>本批凭证版本</h2>
      <p class="muted">新版导出后与旧版分开保存，旧版仍可查、可导出；当前开工依据是最新版本。</p>
      <div class="table-scroll"><table aria-label="凭证版本">
        <thead><tr><th scope="col">版本</th><th scope="col">签发时间</th><th scope="col">曲率保持范围</th><th scope="col">尺寸满足</th><th scope="col">指纹</th><th scope="col">开工依据</th><th scope="col">操作</th></tr></thead>
        <tbody><tr v-for="entry in versions" :key="entry.batchId + '-' + entry.version">
          <th scope="row">v{{ entry.version }}</th>
          <td>{{ rowTime(entry.issuedAt) }}</td>
          <td>{{ entry.run.result.metrics.find(metric => metric.label === '曲率保持范围')?.value ?? '—' }}</td>
          <td>{{ entry.run.result.metrics.find(metric => metric.label === '尺寸满足')?.value ?? '—' }}</td>
          <td class="mono">{{ entry.fingerprint }}</td>
          <td><StatusPill :tone="active && active.version === entry.version ? 'good' : 'neutral'">{{ active && active.version === entry.version ? '当前' : '历史' }}</StatusPill></td>
          <td><AppButton class="small-button" :aria-label="'导出 v' + entry.version" :disabled="app.state.role === 'reader'" @click="download(entry)">导出 {{ certificateFileName(entry) }}</AppButton></td>
        </tr></tbody>
      </table></div>
    </section>

    <section v-if="active" class="panel version-panel">
      <h2>凭证逐根量值与选胎</h2>
      <p class="muted">下列是本批开工版 v{{ active.version }} 的每根量值和选胎结果；导入后本机按这份表还原方案。</p>
      <div class="table-scroll"><table aria-label="凭证逐根量值">
        <thead><tr><th scope="col">试条</th><th scope="col">分组</th><th scope="col">胎具半径</th><th scope="col">自由弧</th><th scope="col">目标半径</th><th scope="col">曲率保持</th><th scope="col">理想胎半径</th><th scope="col">选胎</th><th scope="col">预计自由弧</th><th scope="col">偏差</th><th scope="col">判定</th></tr></thead>
        <tbody><tr v-for="item in active.items" :key="item.id">
          <th scope="row">{{ item.name }}</th><td>{{ item.group }}</td>
          <td>{{ item.values.former }}</td><td class="relaxed">{{ item.values.relaxed }}</td><td>{{ item.values.target }}</td>
          <td>{{ item.selection ? (item.selection.retained * 100).toFixed(2) + '%' : '—' }}</td>
          <td>{{ item.selection ? item.selection.ideal.toFixed(2) : '—' }}</td>
          <td class="choice">{{ item.selection ? item.selection.choice : '—' }}</td>
          <td>{{ item.selection ? item.selection.prediction.toFixed(2) : '—' }}</td>
          <td>{{ item.selection ? (item.selection.error >= 0 ? '+' : '') + item.selection.error.toFixed(2) : '—' }}</td>
          <td><StatusPill v-if="item.selection" :tone="item.selection.pass ? 'good' : 'warn'">{{ item.selection.pass ? '合格' : '需复核' }}</StatusPill><small v-else>待核验</small></td>
        </tr></tbody>
      </table></div>
      <p class="muted plan-note">按货架 {{ active.parameters.increment }} mm 规格取档，误差限 {{ active.parameters.tolerance }} mm，库存 {{ active.parameters.min }}–{{ active.parameters.max }} mm。</p>
    </section>

    <section v-if="active" class="panel version-panel">
      <h2>试条量值修订历史</h2>
      <p class="muted">同一根试条补测或导入新版后，旧读数仍留在这里，可恢复，不会被覆盖掉。</p>
      <div class="table-scroll"><table aria-label="试条量值修订历史">
        <thead><tr><th scope="col">试条</th><th scope="col">当前量值（胎具 / 自由弧 / 目标）</th><th scope="col">历史读数与来源</th></tr></thead>
        <tbody>
          <tr v-for="item in app.state.items.filter(row => row.revisions?.length)" :key="item.id">
            <th scope="row">{{ item.name }}</th>
            <td>{{ item.values.former }} / {{ item.values.relaxed }} / {{ item.values.target }}</td>
            <td>
              <div v-for="(revision, index) in item.revisions" :key="index" class="revision-row">
                <span>{{ revision.values.former }} / {{ revision.values.relaxed }} / {{ revision.values.target }}</span>
                <small>{{ revision.source === 'manual' ? '手工补测' : revision.source === 'credential' ? '凭证导入' : '本机原有' }}<template v-if="revision.at"> · {{ rowTime(revision.at) }}</template></small>
              </div>
            </td>
          </tr>
        </tbody>
      </table></div>
    </section>
  </main>
</template>
