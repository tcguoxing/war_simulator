import { describe, expect, it } from 'vitest';
import type { GameState } from '../../src/game';
import {
  advanceNode,
  advanceN,
  intelAt,
  isolate,
  previewCommand,
  put,
  quietState,
  submitCommand,
  submitOk,
  wipe,
} from './helpers';

function fresh(seed = 17): GameState {
  return quietState({ seed });
}

/** 给某单位注入一个 active 订单（用于驱动红方移动；玩家只能直接指挥蓝方）。 */
function forceOrder(
  s: GameState,
  unitId: string,
  kind: 'move' | 'breakout' | 'retreat',
  targetKey: string,
): void {
  const u = s.units[unitId];
  const cols = 'ABCDEFGHIJK';
  const target = { col: cols.indexOf(targetKey[0]), row: Number(targetKey.slice(1)) - 1 };
  u.order = {
    kind,
    target,
    targetKey,
    forced: false,
    issuedNode: s.node,
    batchId: 777,
    status: 'active',
    batchSize: 1,
  };
  u.posture = kind;
}

function lastIntel(s: GameState) {
  return s.intel[s.intel.length - 1];
}

describe('胜负：司令官', () => {
  it('蓝方司令官阵亡 → 红胜（commander）', () => {
    const s = fresh();
    isolate(s, ['red-bn-8']); // 只留红 8营与双方司令官
    put(s, 'red-bn-8', 'C5'); // 与蓝司令官 B6 相邻
    s.units['blue-cmd'].strength = 10;
    advanceNode(s);
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'red',
      reason: 'commander',
      node: 1,
      title: '战败',
      detail: '我方司令官阵亡，指挥体系崩溃。',
    });
    expect(s.units['blue-cmd'].strength).toBe(0);
    expect(lastIntel(s)).toMatchObject({ kind: 'enemy', text: '战斗结束：我方战败。', node: 1 });
    // 结束时统计已结算
    expect(s.stats.blue.aliveUnits).toBeLessThan(31);
    expect(s.stats.blue.lostByType.commander).toBe(1);
  });

  it('红方司令官阵亡 → 蓝胜（commander）', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4']); // 只留蓝 2师1营与双方司令官
    put(s, 'blue-bn-4', 'I1'); // 与红司令官 J2 相邻
    s.units['red-cmd'].strength = 30;
    submitOk(s, '令2师1营进攻J2区');
    advanceNode(s);
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'blue',
      reason: 'commander',
      node: 1,
      title: '胜利',
      detail: '敌方司令官被歼灭，敌军指挥崩溃。',
    });
    expect(s.units['red-cmd'].strength).toBe(0);
    expect(lastIntel(s)).toMatchObject({ kind: 'success', text: '战斗结束：我方胜利。' });
  });

  it('双方司令官同节点阵亡 → 平局（commander）', () => {
    const s = fresh();
    isolate(s, []); // 仅剩双方司令官
    put(s, 'blue-cmd', 'F6');
    put(s, 'red-cmd', 'G6');
    s.units['blue-cmd'].strength = 1;
    s.units['red-cmd'].strength = 1;
    advanceNode(s);
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'draw',
      reason: 'commander',
      node: 1,
      title: '平局',
      detail: '双方司令官同节点阵亡，指挥体系同时崩溃。',
    });
    expect(lastIntel(s)).toMatchObject({ kind: 'warning', text: '战斗结束：双方战平。' });
  });

  it('兵力归零：按契约顺序先命中指挥官判定（force 分支在总兵力归零时必已被指挥官覆盖）', () => {
    const allRedGone = fresh();
    for (const u of Object.values(allRedGone.units)) {
      if (u.side === 'red') wipe(allRedGone, u.id);
    }
    advanceNode(allRedGone);
    expect(allRedGone.ended).toBe(true);
    expect(allRedGone.outcome?.winner).toBe('blue');
    expect(allRedGone.outcome?.title).toBe('胜利');
    // 红方总兵力已为 0 → 红方司令官必然阵亡 → 按 CONTRACT §5.4 顺序先判 commander
    expect(allRedGone.outcome?.reason).toBe('commander');
    expect(allRedGone.outcome?.detail).toBe('敌方司令官被歼灭，敌军指挥崩溃。');
    expect(lastIntel(allRedGone).kind).toBe('success');

    const allBlueGone = fresh();
    for (const u of Object.values(allBlueGone.units)) {
      if (u.side === 'blue') wipe(allBlueGone, u.id);
    }
    advanceNode(allBlueGone);
    expect(allBlueGone.ended).toBe(true);
    expect(allBlueGone.outcome?.winner).toBe('red');
    expect(allBlueGone.outcome?.reason).toBe('commander');
    expect(allBlueGone.outcome?.detail).toBe('我方司令官阵亡，指挥体系崩溃。');

    // 仅非司令官全灭、司令官仍在：总兵力 > 0，不结束
    const onlyCmd = fresh();
    for (const u of Object.values(onlyCmd.units)) {
      if (u.side === 'red' && u.id !== 'red-cmd') wipe(onlyCmd, u.id);
    }
    advanceNode(onlyCmd);
    expect(onlyCmd.ended).toBe(false);
  });
});

describe('胜负：后花园', () => {
  it('蓝方单位进入红方后花园 → 蓝胜（backyard）；普通行进受 ZOC 阻挡，突围可无视 ZOC 进入', () => {
    const s = fresh();
    isolate(s, ['blue-pl-1']); // 清空红方后花园守军（J1 空）；红司令官 J2 仍在
    put(s, 'blue-pl-1', 'I1'); // 与红司令官 J2 相邻 → 移动开始时已接敌
    // 普通行进：接敌时除撤退/突围/收拢外不移动 → 无法进入 J1
    submitOk(s, '令1排行进至J1区');
    advanceNode(s);
    expect(s.ended).toBe(false);
    expect(s.units['blue-pl-1'].cell).toEqual({ col: 8, row: 0 });
    expect(s.units['blue-pl-1'].order?.status).toBe('active');

    // 突围：无视 ZOC，进入 J1（红方后花园）→ 蓝方立即获胜
    submitOk(s, '令1排突围至J1区');
    advanceNode(s);
    expect(s.units['blue-pl-1'].cell).toEqual({ col: 9, row: 0 });
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'blue',
      reason: 'backyard',
      node: 2,
      title: '胜利',
      detail: '我方部队突入敌方后花园。',
    });
    // 后花园判定早于交战：本节点没有战斗结算
    expect(s.lastEffects).toEqual({ node: 2, combats: [] });
    expect(lastIntel(s)).toMatchObject({ kind: 'success', text: '战斗结束：我方胜利。' });
  });

  it('红方单位进入蓝方后花园 → 红胜（backyard），立刻结束（早于交战）', () => {
    const s = fresh();
    isolate(s, ['red-pl-1']); // 清空蓝方后花园守军（A6 空）；蓝司令官 B6 仍在
    put(s, 'red-pl-1', 'A5'); // 与蓝司令官 B6 相邻
    forceOrder(s, 'red-pl-1', 'breakout', 'A6'); // 红方突围进入 A6
    advanceNode(s);
    expect(s.units['red-pl-1'].cell).toEqual({ col: 0, row: 5 });
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'red',
      reason: 'backyard',
      node: 1,
      title: '战败',
      detail: '敌先头部队进入后花园，防线失守。',
    });
    expect(s.lastEffects).toEqual({ node: 1, combats: [] });
    expect(lastIntel(s)).toMatchObject({ kind: 'enemy', text: '战斗结束：我方战败。' });
  });

  it('双方同节点进入后花园：比较剩余总兵力，高者胜；相等平局', () => {
    const run = (blueStrength: number, redStrength: number) => {
      const s = fresh();
      isolate(s, ['blue-pl-1', 'red-pl-1']);
      put(s, 'blue-pl-1', 'I1', { strength: blueStrength });
      put(s, 'red-pl-1', 'A5', { strength: redStrength });
      submitOk(s, '令1排突围至J1区');
      forceOrder(s, 'red-pl-1', 'breakout', 'A6');
      advanceNode(s);
      return s;
    };
    // 蓝：120(司令官)+120(排)=240；红：120+120=240 → 平局
    const draw = run(120, 120);
    expect(draw.ended).toBe(true);
    expect(draw.outcome).toEqual({
      winner: 'draw',
      reason: 'backyard',
      node: 1,
      title: '平局',
      detail: '双方同时突入对方后花园，剩余兵力均为 240，判定平局。',
    });
    expect(lastIntel(draw)).toMatchObject({ kind: 'warning', text: '战斗结束：双方战平。' });

    // 蓝 240 vs 红 180 → 蓝胜
    const blueWin = run(120, 60);
    expect(blueWin.outcome).toEqual({
      winner: 'blue',
      reason: 'backyard',
      node: 1,
      title: '胜利',
      detail: '双方同时突入对方后花园，我方剩余兵力 240 占优，判定胜利。',
    });
    expect(lastIntel(blueWin).kind).toBe('success');

    // 蓝 180 vs 红 240 → 红胜
    const redWin = run(60, 120);
    expect(redWin.outcome).toEqual({
      winner: 'red',
      reason: 'backyard',
      node: 1,
      title: '战败',
      detail: '双方同时突入对方后花园，敌方剩余兵力 240 占优，判定战败。',
    });
    expect(lastIntel(redWin).kind).toBe('enemy');
  });

  it('未启用后花园：进入对方后花园不判负，也不判胜', () => {
    const s = fresh();
    s.config.backyard = false;
    isolate(s, ['blue-pl-1']);
    put(s, 'blue-pl-1', 'I1');
    submitOk(s, '令1排突围至J1区');
    advanceNode(s);
    expect(s.units['blue-pl-1'].cell).toEqual({ col: 9, row: 0 });
    expect(s.ended).toBe(false);
    expect(s.outcome).toBeNull();
    // 已进入 J1，与红司令官 J2 相邻 → 正常交战
    expect(s.units['red-cmd'].strength).toBeLessThan(120);
    expect(s.units['blue-pl-1'].strength).toBeLessThan(120);
    // 继续推进也不会因站在后花园而结束
    advanceNode(s);
    expect(s.ended).toBe(false);
  });
});

describe('胜负：时限', () => {
  it('时限到、兵力相等、存活单位数相等 → 平局（time）', () => {
    const s = quietState({ durationSec: 8, seed: 3 }); // 2 节点
    expect(s.totalNodes).toBe(2);
    advanceNode(s);
    expect(s.ended).toBe(false);
    expect(s.remainingMs).toBe(4000);
    advanceNode(s);
    expect(s.remainingMs).toBe(0);
    expect(s.ended).toBe(true);
    expect(s.outcome).toEqual({
      winner: 'draw',
      reason: 'time',
      node: 2,
      title: '平局',
      detail: '时限已到：双方剩余兵力均为 7,500，存活单位数均为 31，判定平局。',
    });
    expect(lastIntel(s)).toMatchObject({ kind: 'warning', text: '战斗结束：双方战平。' });
  });

  it('时限到、兵力不等 → 剩余兵力高者胜', () => {
    const blueWin = quietState({ durationSec: 8, seed: 3 });
    wipe(blueWin, 'blue-bn-1'); // 蓝损 400
    advanceN(blueWin, 2);
    expect(blueWin.outcome).toEqual({
      winner: 'red',
      reason: 'time',
      node: 2,
      title: '战败',
      detail: '时限已到：我方剩余 7,100，敌方剩余 7,500，以剩余兵力判定。',
    });
    expect(lastIntel(blueWin)).toMatchObject({ kind: 'enemy', text: '战斗结束：我方战败。' });

    const redWin = quietState({ durationSec: 8, seed: 3 });
    wipe(redWin, 'red-bn-1');
    advanceN(redWin, 2);
    expect(redWin.outcome).toEqual({
      winner: 'blue',
      reason: 'time',
      node: 2,
      title: '胜利',
      detail: '时限已到：我方剩余 7,500，敌方剩余 7,100，以剩余兵力判定。',
    });
    expect(lastIntel(redWin).kind).toBe('success');
  });

  it('时限到、兵力相等但存活单位数不同 → 存活单位数多者胜', () => {
    const s = quietState({ durationSec: 8, seed: 3 });
    wipe(s, 'blue-bn-1'); // 蓝：-400，少 1 个单位（存活 30）
    s.units['red-bn-1'].strength = 100; // 红：-300（存活 31）
    s.units['red-pl-1'].strength = 20; // 红：-100
    advanceN(s, 2);
    expect(s.outcome).toEqual({
      winner: 'red',
      reason: 'time',
      node: 2,
      title: '战败',
      detail: '时限已到：双方剩余兵力均为 7,100，我方存活 30 个单位、敌方存活 31 个，以存活单位数判定。',
    });

    // 反过来：红少 1 个单位 → 蓝胜
    const s2 = quietState({ durationSec: 8, seed: 3 });
    wipe(s2, 'red-bn-1'); // 红：-400，存活 30
    s2.units['blue-bn-1'].strength = 100;
    s2.units['blue-pl-1'].strength = 20;
    advanceN(s2, 2);
    expect(s2.outcome).toEqual({
      winner: 'blue',
      reason: 'time',
      node: 2,
      title: '胜利',
      detail: '时限已到：双方剩余兵力均为 7,100，我方存活 31 个单位、敌方存活 30 个，以存活单位数判定。',
    });
  });

  it('节点时长与 remainingMs：totalNodes = ceil(durationSec*1000/4000)', () => {
    const a = quietState({ durationSec: 10, seed: 3 });
    expect(a.totalNodes).toBe(3);
    expect(a.remainingMs).toBe(10000);
    advanceNode(a);
    expect(a.remainingMs).toBe(6000);
    advanceNode(a);
    expect(a.remainingMs).toBe(2000);
    expect(a.ended).toBe(false);
    advanceNode(a);
    expect(a.remainingMs).toBe(0);
    expect(a.ended).toBe(true);
    expect(a.outcome?.reason).toBe('time');
    expect(a.outcome?.node).toBe(3);

    const b = quietState({ durationSec: 5, seed: 3 });
    expect(b.totalNodes).toBe(2);
    advanceN(b, 2);
    expect(b.remainingMs).toBe(0);
    expect(b.outcome?.node).toBe(2);
    // 结束后不再推进
    advanceNode(b);
    expect(b.node).toBe(2);
  });
});

describe('结束后的行为', () => {
  it('结束后 advanceNode 不推进、不再产生战报；intel 稳定', () => {
    const s = quietState({ durationSec: 8, seed: 3 });
    advanceN(s, 2);
    expect(s.ended).toBe(true);
    const snapshot = JSON.stringify({ node: s.node, intel: s.intel, outcome: s.outcome, units: s.units });
    advanceNode(s);
    advanceNode(s);
    expect(JSON.stringify({ node: s.node, intel: s.intel, outcome: s.outcome, units: s.units })).toBe(snapshot);
    expect(s.node).toBe(2);
    expect(s.intel.filter((e) => e.text.startsWith('战斗结束：'))).toHaveLength(1);
  });

  it('结束后 submit / preview 返回“战斗已结束，无法下达命令。”且不修改状态', () => {
    const s = quietState({ durationSec: 8, seed: 3 });
    advanceN(s, 2);
    const before = JSON.stringify(s);
    const p = previewCommand(s, '令2师3营进攻A5区');
    expect(p.ok).toBe(false);
    expect(p.errors[0].message).toBe('战斗已结束，无法下达命令。');
    const r = submitCommand(s, '令2师3营进攻A5区');
    expect(r.ok).toBe(false);
    expect(r.accepted).toEqual([]);
    expect(r.message).toBe('战斗已结束，无法下达命令。');
    expect(JSON.stringify(s)).toBe(before);
  });

  it('胜负战报为节点内最后一条（后花园立刻结束时也写入）', () => {
    const s = fresh();
    isolate(s, ['red-pl-1']);
    put(s, 'red-pl-1', 'A5');
    forceOrder(s, 'red-pl-1', 'breakout', 'A6');
    advanceNode(s);
    expect(s.ended).toBe(true);
    const entries = intelAt(s, 1);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    expect(entries[entries.length - 1].text).toBe('战斗结束：我方战败。');
    // 战报带战场时钟
    expect(entries[entries.length - 1].clock).toMatch(/^\d\d:\d\d$/);
  });
});
