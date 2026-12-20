import { describe, expect, it } from 'vitest';
import {
  BLUE_BACKYARD,
  BLUE_BASE,
  BLUE_DEPLOYMENT,
  BLUE_BACKYARD_KEYS,
  INITIAL_COUNTS,
  INITIAL_STRENGTH,
  MAP_COLS,
  MAP_ROWS,
  NODE_MS,
  RED_BACKYARD,
  RED_BACKYARD_KEYS,
  RED_BASE,
  RED_DEPLOYMENT,
  UNIT_STATS,
  UNIT_TYPE_LABEL,
  cellId,
  chebyshev,
  clockAtProgress,
  coordToKey,
  estimateStrength,
  findPath,
  getClock,
  inBounds,
  isInBackyard,
  keyToCoord,
  mirrorCoord,
  UNIT_TYPES,
} from '../../src/game';
import type { Coord, GameState } from '../../src/game';
import { cellKeyOf, createGame as create, strengthSum } from './helpers';

function coord(key: string): Coord {
  const c = keyToCoord(key);
  if (!c) throw new Error(`bad key ${key}`);
  return c;
}

function at(state: GameState, cell: string): string[] {
  const c = coord(cell);
  return Object.values(state.units)
    .filter((u) => u.cell.col === c.col && u.cell.row === c.row)
    .map((u) => u.id)
    .sort();
}

function blueInitial(): GameState {
  return create({ durationSec: 300, backyard: true, difficulty: 'veteran', seed: 11 });
}

describe('地图与初始状态', () => {
  it('基本常量', () => {
    expect(NODE_MS).toBe(4000);
    expect(MAP_COLS).toBe(11);
    expect(MAP_ROWS).toBe(7);
    expect(INITIAL_STRENGTH).toBe(7500);
    expect(UNIT_TYPE_LABEL).toEqual({
      commander: '司令官',
      division: '师部',
      regiment: '团部',
      battalion: '营部',
      platoon: '排',
    });
    expect(UNIT_STATS).toEqual({
      commander: { maxStrength: 120, attackFactor: 0.5, speed: 1, detection: 1 },
      division: { maxStrength: 300, attackFactor: 0.45, speed: 1, detection: 1 },
      regiment: { maxStrength: 200, attackFactor: 0.55, speed: 1, detection: 1 },
      battalion: { maxStrength: 400, attackFactor: 1.0, speed: 1, detection: 1 },
      platoon: { maxStrength: 120, attackFactor: 0.35, speed: 2, detection: 2 },
    });
    expect(INITIAL_COUNTS).toEqual({
      commander: 1,
      division: 3,
      regiment: 9,
      battalion: 9,
      platoon: 9,
    });
    expect(BLUE_BACKYARD.map(coordToKey)).toEqual(['A6', 'A7', 'B6', 'B7']);
    expect(RED_BACKYARD.map(coordToKey)).toEqual(['J1', 'J2', 'K1', 'K2']);
    expect(coordToKey(BLUE_BASE)).toBe('B6');
    expect(coordToKey(RED_BASE)).toBe('J2');
    expect(isInBackyard('blue', BLUE_BASE)).toBe(true);
    expect(isInBackyard('red', RED_BASE)).toBe(true);
    expect(isInBackyard('blue', coord('J1'))).toBe(false);
    expect(isInBackyard('red', coord('B7'))).toBe(false);
  });

  it('坐标 helper', () => {
    expect(coordToKey({ col: 0, row: 0 })).toBe('A1');
    expect(coordToKey({ col: 10, row: 6 })).toBe('K7');
    expect(cellId({ col: 3, row: 4 })).toBe('D5');
    expect(keyToCoord('A5')).toEqual({ col: 0, row: 4 });
    expect(keyToCoord('k7')).toEqual({ col: 10, row: 6 });
    expect(keyToCoord('L1')).toBeNull();
    expect(keyToCoord('A8')).toBeNull();
    expect(inBounds({ col: 0, row: 0 })).toBe(true);
    expect(inBounds({ col: 11, row: 0 })).toBe(false);
    expect(inBounds({ col: 0, row: -1 })).toBe(false);
    expect(chebyshev(coord('A1'), coord('B2'))).toBe(1);
    expect(chebyshev(coord('A1'), coord('C3'))).toBe(2);
    expect(chebyshev(coord('A1'), coord('A7'))).toBe(6);
    // 180° 镜像
    expect(mirrorCoord(coord('A1'))).toEqual(coord('K7'));
    expect(mirrorCoord(coord('B6'))).toEqual(coord('J2'));
    expect(mirrorCoord(coord('B7'))).toEqual(coord('J1'));
    // 后花园互为镜像
    const mirrorBlue = new Set(BLUE_BACKYARD.map((c) => coordToKey(mirrorCoord(c))));
    expect(mirrorBlue).toEqual(new Set(RED_BACKYARD.map(coordToKey)));
    expect(BLUE_BACKYARD_KEYS.has('B7')).toBe(true);
    expect(RED_BACKYARD_KEYS.has('J1')).toBe(true);
  });

  it('每方 31 单位、7500 兵力、类型数量正确', () => {
    const s = blueInitial();
    const units = Object.values(s.units);
    expect(units).toHaveLength(62);
    expect(s.unitIds).toHaveLength(62);
    for (const side of ['blue', 'red'] as const) {
      const sideUnits = units.filter((u) => u.side === side);
      expect(sideUnits).toHaveLength(31);
      expect(strengthSum(s, side)).toBe(7500);
      for (const t of UNIT_TYPES) {
        expect(sideUnits.filter((u) => u.type === t)).toHaveLength(INITIAL_COUNTS[t]);
      }
      expect(sideUnits.filter((u) => u.state === 'normal')).toHaveLength(31);
      expect(sideUnits.every((u) => u.org === 100 && u.fatigue === 0)).toBe(true);
    }
    // 开局：蓝方尚无订单；红方 AI 已先规划一次（每个红方单位都有初始订单）
    for (const u of units.filter((x) => x.side === 'blue')) {
      expect(u.order, u.id).toBeNull();
      expect(u.posture, u.id).toBe('hold');
    }
    for (const u of units.filter((x) => x.side === 'red')) {
      expect(u.order, u.id).not.toBeNull();
      expect(u.order?.status, u.id).toBe('active');
    }
    expect(s.stats.blue.initialStrength).toBe(7500);
    expect(s.stats.blue.remainingStrength).toBe(7500);
    expect(s.stats.red.remainingStrength).toBe(7500);
    expect(s.stats.blue.lostStrength).toBe(0);
    expect(s.stats.blue.aliveUnits).toBe(31);
    expect(s.stats.blue.aliveByType).toEqual({
      commander: 1,
      division: 3,
      regiment: 9,
      battalion: 9,
      platoon: 9,
    });
    expect(s.stats.blue.routedUnits).toBe(0);
  });

  it('蓝方部署表（含 9团部驻 B7、B3 为空）与红方 180° 镜像一致', () => {
    const s = blueInitial();
    const expectCell: Record<string, string[]> = {
      A1: ['blue-reg-1'],
      A2: ['blue-div-1'],
      A3: ['blue-reg-2'],
      A4: ['blue-reg-4'],
      A5: ['blue-reg-5'],
      A6: ['blue-reg-7'],
      A7: ['blue-reg-8'],
      B1: ['blue-reg-3'],
      B2: ['blue-reg-6'],
      B4: ['blue-div-2'],
      B5: ['blue-div-3'],
      B6: ['blue-cmd'],
      B7: ['blue-reg-9'],
      C1: ['blue-bn-1'],
      C2: ['blue-bn-2'],
      C3: ['blue-bn-3'],
      C4: ['blue-bn-4'],
      C5: ['blue-bn-5'],
      C6: ['blue-bn-6'],
      C7: ['blue-bn-7'],
      E2: ['blue-bn-8'],
      E5: ['blue-bn-9'],
      D1: ['blue-pl-1'],
      D2: ['blue-pl-2', 'blue-pl-8'],
      D3: ['blue-pl-3'],
      D4: ['blue-pl-4'],
      D5: ['blue-pl-5', 'blue-pl-9'],
      D6: ['blue-pl-6'],
      D7: ['blue-pl-7'],
    };
    // B3 为空
    expect(at(s, 'B3')).toEqual([]);
    for (const [cell, ids] of Object.entries(expectCell)) {
      expect(at(s, cell), cell).toEqual([...ids].sort());
    }
    // 蓝方 31 个单位全部落在部署格上
    const expectedBlue = new Set(Object.values(expectCell).flat());
    expect(expectedBlue.size).toBe(31);
    for (const id of expectedBlue) {
      const u = s.units[id];
      expect(u, id).toBeTruthy();
      expect(u.side).toBe('blue');
    }
    // 部署表与常量一致
    expect(BLUE_DEPLOYMENT).toHaveLength(31);
    expect(RED_DEPLOYMENT).toHaveLength(31);
    expect(BLUE_DEPLOYMENT.filter((d) => d.cell === 'B7')).toEqual([
      { cell: 'B7', type: 'regiment', index: 9 },
    ]);
    expect(RED_DEPLOYMENT.filter((d) => d.cell === 'J1')).toEqual([
      { cell: 'J1', type: 'regiment', index: 9 },
    ]);

    // 红方 = 蓝方 180° 镜像
    for (const u of Object.values(s.units)) {
      if (u.side !== 'blue') continue;
      const r = s.units[u.id.replace(/^blue-/, 'red-')];
      expect(r, u.id).toBeTruthy();
      expect(r.side).toBe('red');
      expect(r.cell).toEqual(mirrorCoord(u.cell));
      expect(r.type).toBe(u.type);
      expect(r.name).toBe(u.name);
      expect(r.localName).toBe(u.localName);
    }
    // 关键镜像格
    expect(at(s, 'J1')).toEqual(['red-reg-9']);
    expect(at(s, 'J2')).toEqual(['red-cmd']);
    expect(at(s, 'K1')).toEqual(['red-reg-8']);
    expect(at(s, 'K2')).toEqual(['red-reg-7']);
    expect(at(s, 'H6')).toEqual(['red-pl-2', 'red-pl-8']);
    expect(at(s, 'H3')).toEqual(['red-pl-5', 'red-pl-9']);
    expect(at(s, 'G6')).toEqual(['red-bn-8']);
    expect(at(s, 'G3')).toEqual(['red-bn-9']);
  });

  it('开局双方后花园 4 格全部有己方单位占据', () => {
    const s = blueInitial();
    for (const c of BLUE_BACKYARD) {
      const key = coordToKey(c);
      const occ = Object.values(s.units).filter(
        (u) => u.side === 'blue' && u.strength > 0 && coordToKey(u.cell) === key,
      );
      expect(occ.length, `blue ${key}`).toBeGreaterThanOrEqual(1);
    }
    for (const c of RED_BACKYARD) {
      const key = coordToKey(c);
      const occ = Object.values(s.units).filter(
        (u) => u.side === 'red' && u.strength > 0 && coordToKey(u.cell) === key,
      );
      expect(occ.length, `red ${key}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('命名与编制关系（CONTRACT §2）', () => {
    const s = blueInitial();
    const cmd = s.units['blue-cmd'];
    expect(cmd.name).toBe('司令官');
    expect(cmd.localName).toBe('司令官');
    expect(cmd.division).toBeNull();
    expect(cmd.regiment).toBeNull();
    expect(cmd.battalion).toBeNull();
    expect(cmd.platoon).toBeNull();
    expect(cmd.parentId).toBeNull();
    expect(cmd.isCommander).toBe(true);

    const div = s.units['blue-div-2'];
    expect(div.name).toBe('2师部');
    expect(div.localName).toBe('2师部');
    expect(div.division).toBe(2);
    expect(div.parentId).toBeNull();

    const reg = s.units['blue-reg-6'];
    expect(reg.name).toBe('2师3团部');
    expect(reg.localName).toBe('3团部');
    expect(reg.division).toBe(2);
    expect(reg.regiment).toBe(6);
    expect(reg.battalion).toBeNull();
    expect(reg.parentId).toBe('blue-div-2');

    const bn = s.units['blue-bn-6'];
    expect(bn.name).toBe('2师3营');
    expect(bn.localName).toBe('3营');
    expect(bn.division).toBe(2);
    expect(bn.regiment).toBe(6);
    expect(bn.battalion).toBe(6);
    expect(bn.platoon).toBeNull();
    expect(bn.parentId).toBe('blue-reg-6');

    const pl = s.units['blue-pl-6'];
    expect(pl.name).toBe('2师3营1排');
    expect(pl.localName).toBe('1排');
    expect(pl.division).toBe(2);
    expect(pl.regiment).toBe(6);
    expect(pl.battalion).toBe(6);
    expect(pl.platoon).toBe(6);
    expect(pl.parentId).toBe('blue-bn-6');

    // 全局番号与名称映射
    expect(s.units['blue-bn-1'].name).toBe('1师1营');
    expect(s.units['blue-bn-2'].name).toBe('1师2营');
    expect(s.units['blue-bn-4'].name).toBe('2师1营');
    expect(s.units['blue-bn-9'].name).toBe('3师3营');
    expect(s.units['blue-pl-1'].name).toBe('1师1营1排');
    expect(s.units['blue-pl-8'].name).toBe('3师2营1排');
    expect(s.units['blue-reg-1'].localName).toBe('1团部');
    expect(s.units['blue-reg-9'].localName).toBe('3团部');
    // 属性表
    expect(s.units['blue-cmd']).toMatchObject({ strength: 120, maxStrength: 120, attackFactor: 0.5, speed: 1, detection: 1 });
    expect(s.units['blue-div-1']).toMatchObject({ strength: 300, attackFactor: 0.45, speed: 1, detection: 1 });
    expect(s.units['blue-reg-1']).toMatchObject({ strength: 200, attackFactor: 0.55, speed: 1, detection: 1 });
    expect(s.units['blue-bn-1']).toMatchObject({ strength: 400, attackFactor: 1.0, speed: 1, detection: 1 });
    expect(s.units['blue-pl-1']).toMatchObject({ strength: 120, attackFactor: 0.35, speed: 2, detection: 2 });
    // 红方同编制
    expect(s.units['red-bn-6'].name).toBe('2师3营');
    expect(s.units['red-pl-6'].parentId).toBe('red-bn-6');
    expect(s.units['red-cmd'].name).toBe('司令官');
  });

  it('开局无目视接触、无战斗、无 ghost', () => {
    const s = blueInitial();
    expect(s.node).toBe(0);
    expect(s.ended).toBe(false);
    expect(s.outcome).toBeNull();
    expect(s.remainingMs).toBe(300000);
    expect(s.totalNodes).toBe(75);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.red.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(s.observation.red.ghosts).toEqual([]);
    expect(s.lastEffects).toEqual({ node: 0, combats: [] });
    // 自身所在格均被照亮
    for (const u of Object.values(s.units)) {
      const own = s.observation[u.side];
      expect(own.observedCells, `${u.side} ${u.id}`).toContain(cellKeyOf(s, u.id));
    }
    // 远端格不被照亮（蓝方照不到 K 列；红方照不到 A 列）
    const blueObs = new Set(s.observation.blue.observedCells);
    expect(blueObs.has('K7')).toBe(false);
    expect(blueObs.has('A1')).toBe(true);
    const redObs = new Set(s.observation.red.observedCells);
    expect(redObs.has('A1')).toBe(false);
    expect(redObs.has('K7')).toBe(true);
  });

  it('开局战报与时钟', () => {
    const s = blueInitial();
    expect(s.intel).toHaveLength(2);
    expect(s.intel[0]).toMatchObject({
      node: 0,
      kind: 'system',
      clock: '05:00',
      phase: '拂晓',
      text: '作战开始。战场被迷雾笼罩，派出排级单位前出侦察。',
    });
    expect(s.intel[1].text).toBe('后花园规则已启用：任何敌方单位进入后花园即判负。');
    expect(s.intel[1].kind).toBe('system');
    expect(s.nextIntelId).toBe(2);

    const noYard = create({ durationSec: 300, backyard: false, difficulty: 'veteran', seed: 1 });
    expect(noYard.intel[1].text).toBe('后花园规则未启用。');
    expect(noYard.config.backyard).toBe(false);

    expect(getClock(s)).toEqual({ clock: '05:00', phase: '拂晓' });
  });

  it('时钟 05:00–17:00 映射与阶段', () => {
    expect(clockAtProgress(0, 75)).toEqual({ clock: '05:00', phase: '拂晓' });
    expect(clockAtProgress(30, 75)).toEqual({ clock: '09:48', phase: '上午' });
    expect(clockAtProgress(40, 75)).toEqual({ clock: '11:24', phase: '正午' });
    expect(clockAtProgress(50, 75)).toEqual({ clock: '13:00', phase: '下午' });
    expect(clockAtProgress(70, 75)).toEqual({ clock: '16:12', phase: '黄昏' });
    expect(clockAtProgress(75, 75)).toEqual({ clock: '17:00', phase: '夜晚' });
    expect(clockAtProgress(0, 0)).toEqual({ clock: '05:00', phase: '拂晓' });
  });

  it('配置解析与同 seed 可复现', () => {
    const a = create({ durationSec: 20, backyard: true, difficulty: 'ace', seed: 123 });
    const b = create({ durationSec: 20, backyard: true, difficulty: 'ace', seed: 123 });
    expect(a.config).toEqual({
      durationSec: 20,
      backyard: true,
      difficulty: 'ace',
      seed: 123,
      timing: 'auto',
      turnLimitMs: 120000,
      roundLimit: 0,
    });
    expect(a.totalNodes).toBe(5);
    expect(a.remainingMs).toBe(20000);
    expect(a.rngState).toBe(123);
    expect(JSON.stringify(a.units)).toBe(JSON.stringify(b.units));
    expect(JSON.stringify(a.observation)).toBe(JSON.stringify(b.observation));
    // 未给 seed 时使用固定默认值
    const d1 = create({ durationSec: 20, backyard: true, difficulty: 'veteran' });
    const d2 = create({ durationSec: 20, backyard: true, difficulty: 'veteran' });
    expect(d1.config.seed).toBe(d2.config.seed);
    expect(d1.config.seed).not.toBe(123);
    // 非法时长回退
    const bad = create({ durationSec: Number.NaN, backyard: true, difficulty: 'veteran', seed: 5 });
    expect(bad.config.durationSec).toBe(300);
  });

  it('估计兵力与寻路 helper', () => {
    expect(estimateStrength(0)).toBe(0);
    expect(estimateStrength(60)).toBe(60);
    expect(estimateStrength(63)).toBe(65);
    expect(estimateStrength(100)).toBe(100);
    expect(estimateStrength(101)).toBe(100);
    expect(estimateStrength(404)).toBe(400);
    expect(estimateStrength(405)).toBe(410);
    expect(estimateStrength(400)).toBe(400);
    // 直线
    expect(findPath(coord('A1'), coord('C1'), new Set())).toEqual([coord('B1'), coord('C1')]);
    // 已到达
    expect(findPath(coord('A1'), coord('A1'), new Set())).toEqual([]);
    // 目标被占据 → 走到最近可达格
    expect(findPath(coord('A1'), coord('C1'), new Set(['C1']))).toEqual([coord('B1')]);
    // 绕过障碍
    expect(findPath(coord('A1'), coord('A3'), new Set(['A2']))).toEqual([coord('B2'), coord('A3')]);
    // 斜向
    expect(findPath(coord('A1'), coord('C3'), new Set())).toHaveLength(2);
  });
});
