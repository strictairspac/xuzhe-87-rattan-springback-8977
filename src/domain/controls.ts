import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "increment", "label": "胎具规格步长", "type": "number", "unit": "mm", "min": 0.1, "max": 50, "step": 0.1},
  {"key": "min", "label": "胎具最小半径", "type": "number", "unit": "mm", "min": 0.1, "max": 500, "step": 0.1},
  {"key": "max", "label": "胎具最大半径", "type": "number", "unit": "mm", "min": 0.1, "max": 1000, "step": 0.1},
  {"key": "tolerance", "label": "成形半径误差限", "type": "number", "unit": "mm", "min": 0, "max": 40, "step": 0.1},
]

export const scenarios: Scenario[] = [
  {"name": "工作间精细胎具", "description": "1 mm 步进，允许自由半径与目标相差 1.5 mm。", "values": {"increment": 1, "min": 10, "max": 100, "tolerance": 1.5}},
  {"name": "共用架粗规格", "description": "8 mm 步进，保持原误差要求。", "values": {"increment": 8, "min": 8, "max": 100, "tolerance": 1.5}},
  {"name": "小胎库存", "description": "保留精细步进，但现有胎具最大只能到 55 mm。", "values": {"increment": 1, "min": 10, "max": 55, "tolerance": 1.5}},
]
