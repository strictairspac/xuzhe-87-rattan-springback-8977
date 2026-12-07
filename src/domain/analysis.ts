import type { Finding, Item, Parameters, PlotPath, Result } from '../core/types'

const epsilon = 1e-8
const mm = (value: number) => `${Number(value.toFixed(2))} mm`

export type FormerSelection = {
  retained: number
  ideal: number
  choice: number
  prediction: number
  error: number
  pass: boolean
}

export function selectFormer(former: number, relaxed: number, target: number, p: Parameters): FormerSelection | undefined {
  const increment = Number(p.increment)
  const low = Number(p.min)
  const high = Number(p.max)
  const tolerance = Number(p.tolerance)
  if (!(Number.isFinite(increment + low + high + tolerance) && increment > 0 && low > 0 && high >= low && tolerance >= 0)) return
  if (!(Number.isFinite(former + relaxed + target) && former > 0 && relaxed >= former && target > 0)) return
  const retained = former / relaxed
  const ideal = target * retained
  const lastIndex = Math.floor((high - low) / increment + epsilon)
  const choiceIndex = Math.max(0, Math.min(lastIndex, Math.round((ideal - low) / increment)))
  const choice = low + choiceIndex * increment
  const prediction = choice / retained
  const error = prediction - target
  return { retained, ideal, choice, prediction, error, pass: Math.abs(error) <= tolerance + epsilon }
}

function arc(center: number, radius: number, scale: number, tone: PlotPath['tone']): PlotPath {
  return { tone, points: Array.from({ length: 37 }, (_, index) => {
    const angle = Math.PI * (index / 36)
    return [center + radius / scale * Math.cos(angle), 105 - radius / scale * Math.sin(angle)]
  }) }
}

export function evaluate(items: Item[], p: Parameters): Result {
  const increment = Number(p.increment)
  const low = Number(p.min)
  const high = Number(p.max)
  const tolerance = Number(p.tolerance)
  const findings: Finding[] = []
  const plot: Result['plot'] = { title: '自由弧与目标半径', unit: 'mm', variant: 'bars', marks: [] }
  if (!(Number.isFinite(increment + low + high + tolerance) && increment > 0 && low > 0 && high >= low && tolerance >= 0)) {
    return { headline: '请核对胎具货架', summary: '最小半径和步长须大于零，库存最大半径不小于最小半径，允许误差不能为负。', metrics: [], findings, plot }
  }
  let checked = 0
  let failures = 0
  let largest = { error: -1, item: '', target: 0, prediction: 0, choice: 0 }
  let minRetain = Infinity
  let maxRetain = 0
  for (const item of items) {
    const former = Number(item.values.former)
    const relaxed = Number(item.values.relaxed)
    const target = Number(item.values.target)
    if (!(Number.isFinite(former + relaxed + target) && former > 0 && relaxed >= former && target > 0)) {
      findings.push({ id: item.id, title: item.name, detail: '各半径须大于零；自由弧小于原胎具半径，应先复测材料状态。', value: '量值待核验', tone: 'warn' })
      continue
    }
    checked++
    const selection = selectFormer(former, relaxed, target, p)!
    const { retained, ideal, choice, prediction, error, pass } = selection
    if (!pass) failures++
    minRetain = Math.min(minRetain, retained)
    maxRetain = Math.max(maxRetain, retained)
    if (Math.abs(error) > largest.error) largest = { error: Math.abs(error), item: item.name, target, prediction, choice }
    findings.push({
      id: item.id, title: item.name, value: `选胎 ${mm(choice)}`,
      detail: `曲率保持 ${(retained * 100).toFixed(2)}%，理想胎半径 ${mm(ideal)}，预计自由弧 ${mm(prediction)}，相对目标 ${error >= 0 ? '+' : ''}${mm(error)}。`,
      tone: pass ? 'good' : 'warn',
    })
    plot.marks.push({ label: item.name, value: prediction, limit: target })
  }

  const layout = checked ? {
    width: 210, height: 110,
    paths: [
      arc(105, largest.target, Math.max(largest.target, largest.prediction, largest.choice) / 95, 'neutral'),
      arc(105, largest.prediction, Math.max(largest.target, largest.prediction, largest.choice) / 95, largest.error > tolerance ? 'warn' : 'good'),
      arc(105, largest.choice, Math.max(largest.target, largest.prediction, largest.choice) / 95, 'neutral'),
    ],
  } : undefined

  return {
    headline: !checked ? '等待有效弧度样片' : failures ? '粗规格胎具需复核' : checked < items.length ? '尚有样片待复测' : '试样可用现有胎具',
    summary: checked ? `共 ${checked} 根有效试样，依据各自的曲率保持率选择最接近现有胎具。最大偏差样片为「${largest.item}」，半圆示意分别显示目标、预计自由弧及胎具尺寸。`
      : '先补录胎具、自由弧和目标半径，确保同批测量口径一致。',
    metrics: [
      { label: '尺寸满足', value: `${checked - failures} / ${items.length}`, detail: `允许误差 ${mm(tolerance)}` },
      { label: '最大预计半径差', value: checked ? mm(largest.error) : '—', detail: largest.item || '待量测' },
      { label: '曲率保持范围', value: checked ? `${(100 * minRetain).toFixed(1)}–${(100 * maxRetain).toFixed(1)}%` : '—', detail: '实测胎半径除自由弧半径' },
    ],
    findings,
    plot: { ...plot, layout },
  }
}
