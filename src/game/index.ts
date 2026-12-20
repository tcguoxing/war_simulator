/**
 * 战争模拟器 · 引擎唯一对外出口
 *
 * UI 只依赖本文件与 types.ts：
 *   import { Game, createGame, previewCommand, submitCommand, advanceNode, getClock, ... } from '../game';
 *
 * 导出内容：
 *   - types.ts 的全部类型（type 重导出）
 *   - 常量：NODE_MS / MAP_COLS / MAP_ROWS / INITIAL_STRENGTH / UNIT_TYPE_LABEL / ORDER_LABEL …
 *   - 坐标与战场 helper：coordToKey / keyToCoord / cellId / chebyshev … 以及基地/后花园常量
 *   - 函数：createGame(state)、previewCommand(state,text)、submitCommand(state,text)、advanceNode(state)、getClock(state)
 *   - 类：Game（state / preview / submit / advanceNode / clock）
 */

export * from './types';

// ---- 常量与战场 helper ----
export {
  NODE_MS,
  TURN_LIMIT_MS,
  MAP_COLS,
  MAP_ROWS,
  INITIAL_STRENGTH,
  UNITS_PER_SIDE,
  COLS,
  ROWS,
  UNIT_TYPES,
  UNIT_TYPE_LABEL,
  ORDER_LABEL,
  INITIAL_COUNTS,
  UNIT_STATS,
  POSTURE_OUT,
  POSTURE_IN,
  RECOVERY_BY_POSTURE,
  POSTS,
  postById,
  postAt,
  BLUE_BACKYARD,
  RED_BACKYARD,
  BLUE_BASE,
  RED_BASE,
  BLUE_BACKYARD_KEYS,
  RED_BACKYARD_KEYS,
  OWN_BASE,
  OWN_BACKYARD,
  BASE_KEY,
  BLUE_DEPLOYMENT,
  RED_DEPLOYMENT,
  DIRS8,
  coordToKey,
  keyToCoord,
  cellId,
  isValidCellKey,
  inBounds,
  chebyshev,
  isAdjacent,
  coordsEqual,
  allCellKeys,
  mirrorCoord,
  enemyOf,
  baseOf,
  baseKeyOf,
  backyardOf,
  backyardKeysOf,
  isInBackyard,
  isAlive,
  detectionRadius,
  estimateStrength,
  formatNumber,
  getClock,
  clockAtProgress,
  clockAtElapsed,
  nextRandom,
  mulberry32,
  makeUnitIdentity,
  makeUnit,
  createInitialUnits,
  unitIdsForSide,
  findPath,
} from './scenario';
export type { ClockInfo, UnitStats, DeployEntry, UnitIdentity } from './scenario';

// ---- 引擎 API ----
export {
  Game,
  createGame,
  previewCommand,
  submitCommand,
  advanceNode,
  endByTime,
  computeStats,
} from './engine';

// ---- 订单 / 预览辅助 ----
export { previewForSide, resolveAutoTarget, applyOrderSpecs, describeOrderStatus } from './orders';
export type { SubmitResultWithAccepted, OrderSpec } from './orders';

// ---- AI（测试/调参脚本可用；UI 不需要） ----
export { AI_PARAMS, aiParamsFor, planAI } from './ai';
export type { AIParams } from './ai';
