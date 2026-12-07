import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "former", "label": "实测胎具半径", "type": "number", "unit": "mm", "min": 0.1, "max": 3000, "step": 0.1},
  {"key": "relaxed", "label": "回弹后自由半径", "type": "number", "unit": "mm", "min": 0.1, "max": 3000, "step": 0.1},
  {"key": "target", "label": "目标自由半径", "type": "number", "unit": "mm", "min": 0.1, "max": 3000, "step": 0.1},
]

export const seedRecords: Item[] = [
  {"id": "RT01", "name": "浅色藤条", "group": "外圈", "values": {"former": 34, "relaxed": 39, "target": 52}, "note": "按标记切线取自由弧半径。"},
  {"id": "RT02", "name": "青皮短篾", "group": "外圈", "values": {"former": 40, "relaxed": 46.5, "target": 66}, "note": "同套量规读取中段弧。"},
  {"id": "RT03", "name": "细篾弧", "group": "内圈", "values": {"former": 28, "relaxed": 32, "target": 45}, "note": "量取未施夹压力的自由态。"},
  {"id": "RT04", "name": "边框扁藤", "group": "外圈", "values": {"former": 62, "relaxed": 68, "target": 75}, "note": "沿主弧方向估算回弹。"},
  {"id": "RT05", "name": "细条展角", "group": "内圈", "values": {"former": 22, "relaxed": 26.5, "target": 39}, "note": "试放时以弧中部为定位点。"},
  {"id": "RT06", "name": "半圆挡边", "group": "补条", "values": {"former": 58, "relaxed": 67, "target": 82}, "note": "保留为后班独立复样。"},
]
