import { describe, expect, it } from 'vitest';
import { advanceNode, allCellKeys, estimateStrength } from '../../src/game';
import type { GameState } from '../../src/game';
import {
  advanceN,
  cellKeyOf,
  createGame,
  intelAt,
  isolate,
  put,
  quietState,
  submitOk,
} from './helpers';

function fresh(seed = 5): GameState {
  return quietState({ seed });
}

function cell(s: GameState, id: string): string {
  return cellKeyOf(s, id);
}

describe('侦察半径与观察', () => {
  it('排基础侦察半径 2：距离 2 可见、距离 3 不可见', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4'); // 距 D4 为 2
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.observedCells).toContain('F4');
    expect(s.observation.blue.observedCells).not.toContain('G4');
    // 红 8营（营，半径 1）看不到距离 2 的蓝排
    expect(s.observation.red.detectedEnemyIds).toEqual([]);
    // 无战斗发生
    expect(s.lastEffects.combats).toEqual([]);

    const s2 = fresh();
    isolate(s2, ['blue-pl-4', 'red-bn-8']);
    put(s2, 'blue-pl-4', 'D4');
    put(s2, 'red-bn-8', 'G4'); // 距 D4 为 3
    advanceNode(s2);
    expect(s2.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s2.observation.blue.observedCells).not.toContain('G4');
    expect(intelAt(s2, 1).filter((e) => e.kind === 'intel')).toEqual([]);
  });

  it('其他单位基础侦察半径 1；侦察姿态 +1（营 → 2）', () => {
    // 营 hold：距 1 可见，距 2 不可见
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8']);
    put(s, 'blue-bn-4', 'D4');
    put(s, 'red-bn-8', 'E4'); // 距 1 → 相邻，会交火；只看侦察
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);

    const s2 = fresh();
    isolate(s2, ['blue-bn-4', 'red-bn-8']);
    put(s2, 'blue-bn-4', 'D4');
    put(s2, 'red-bn-8', 'F4'); // 距 2
    advanceNode(s2);
    expect(s2.observation.blue.detectedEnemyIds).toEqual([]);

    // 营进入侦察姿态（原地侦察）：半径 1+1=2 → 探明 F4 的红 8营
    const s3 = fresh();
    isolate(s3, ['blue-bn-4', 'red-bn-8']);
    put(s3, 'blue-bn-4', 'D4');
    put(s3, 'red-bn-8', 'F4');
    submitOk(s3, '令2师1营侦察D4区');
    advanceNode(s3);
    expect(s3.units['blue-bn-4'].posture).toBe('recon');
    expect(s3.units['blue-bn-4'].order?.status).toBe('completed');
    expect(s3.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s3.observation.blue.observedCells).toContain('F4');
    expect(s3.observation.blue.observedCells).not.toContain('G4');
    // 营侦察半径 2：红 8营（营，半径 1）看不到距离 2 的蓝营
    expect(s3.observation.red.detectedEnemyIds).toEqual([]);

    // 侦察半径 3：E4 的侦察排可探明 H4（距离 3）；普通排半径 2 只能到 F
    const s4 = fresh();
    isolate(s4, ['blue-pl-4', 'red-pl-4']);
    put(s4, 'blue-pl-4', 'D4');
    put(s4, 'red-pl-4', 'H4'); // 距 D4 为 4
    submitOk(s4, '令4排侦察E4区');
    advanceNode(s4);
    expect(cell(s4, 'blue-pl-4')).toBe('E4');
    expect(s4.units['blue-pl-4'].posture).toBe('recon');
    expect(s4.observation.blue.detectedEnemyIds).toEqual(['red-pl-4']); // 距 3 ≤ 3
    expect(s4.observation.blue.observedCells).toContain('H4');
    expect(s4.observation.blue.observedCells).not.toContain('I4');
    expect(s4.observation.red.detectedEnemyIds).toEqual([]); // 红排半径 2，距 3 看不到
  });

  it('observedCells 含己方单位所在格与半径覆盖范围；不照亮远处', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'K7');
    advanceNode(s);
    const obs = new Set(s.observation.blue.observedCells);
    // 排半径 2：D4 周围 5×5（裁剪到地图）
    for (const key of ['D4', 'B2', 'F6', 'B6', 'F2', 'D2', 'D6', 'C3', 'E5']) {
      expect(obs.has(key), key).toBe(true);
    }
    for (const key of ['A1', 'G4', 'D1', 'D7', 'I4', 'K7']) {
      expect(obs.has(key), key).toBe(false);
    }
    // 观察格按行优先（A1,B1,…,K7）稳定排序，无重复
    const order = new Map(allCellKeys().map((k, i) => [k, i]));
    const list = s.observation.blue.observedCells;
    expect(new Set(list).size).toBe(list.length);
    for (let i = 1; i < list.length; i += 1) {
      expect(order.get(list[i])!).toBeGreaterThan(order.get(list[i - 1])!);
    }
  });
});

describe('迷雾：隐藏单位不泄漏到 observation', () => {
  it('开局与无接触推进后：未探明敌军不在 detectedEnemyIds / observedCells / 战报中', () => {
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'veteran', seed: 31 });
    // 清掉 AI 订单，让双方原地不动
    for (const u of Object.values(s.units)) {
      u.order = null;
      u.posture = 'hold';
    }
    advanceNode(s);
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.red.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(s.observation.red.ghosts).toEqual([]);
    // 红方 8营在 G6，蓝方任何单位半径内都没有它
    expect(s.observation.blue.observedCells).not.toContain('G6');
    expect(s.observation.blue.observedCells).not.toContain('J2');
    expect(s.observation.red.observedCells).not.toContain('E5');
    // 战报里没有任何“发现敌方”
    expect(s.intel.some((e) => e.text.includes('发现敌方'))).toBe(false);
  });

  it('远离视野的隐藏单位：蓝方观察不到、战报不提及；移入视野后才出现', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-2']);
    put(s, 'blue-bn-4', 'A1');
    put(s, 'red-bn-2', 'K7'); // 距离 10，完全隐藏
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.observedCells).not.toContain('K7');
    expect(intelAt(s, 1).filter((e) => e.kind === 'intel')).toEqual([]);
    // 红 2营自身也看不到蓝 2师1营（距离 10）
    expect(s.observation.red.detectedEnemyIds).toEqual([]);

    // 隐藏单位移动到 A2（相邻）→ 才被探明
    put(s, 'red-bn-2', 'A2');
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-2']);
    const contact = intelAt(s, 2).find((e) => e.kind === 'intel');
    expect(contact?.text).toContain('A2区发现敌方营部');
    // 不暴露番号
    expect(contact?.text).not.toContain('2营');
    expect(contact?.text).not.toMatch(/[0-9]师/);
  });

  it('ghost 只保留最后目视位置，不跟随隐藏单位的当前位置', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4');
    advanceNode(s); // 节点 1：目视
    put(s, 'red-bn-8', 'H4'); // 脱离视野
    advanceNode(s); // 节点 2：丢失 → ghost 记 F4
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(s.observation.blue.ghosts[0]).toMatchObject({
      unitId: 'red-bn-8',
      cell: { col: 5, row: 3 },
      type: 'battalion',
      estimatedStrength: 400,
      routed: false,
      lastSeenNode: 1,
      expiresNode: 4,
    });
    // 隐藏单位继续移动到 K7：ghost 仍停在 F4，绝不出现 K7
    put(s, 'red-bn-8', 'K7');
    advanceNode(s); // 节点 3
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(s.observation.blue.ghosts[0].cell).toEqual({ col: 5, row: 3 });
    expect(s.observation.blue.observedCells).not.toContain('K7');
    expect(intelAt(s, 3)).toEqual([]);
    // 节点 4：ghost 到期（node >= expiresNode）清除
    advanceNode(s);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 4)).toEqual([]);
  });
});

describe('接触 / 脱离 / 再次接触 / ghost 生命周期', () => {
  it('新接触 → 脱离接触生成 ghost（2 节点后到期）→ 重新接触', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4');
    // 节点 1：新接触
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 1).map((e) => [e.kind, e.text])).toEqual([
      ['intel', 'F4区发现敌方营部，兵力约 400。'],
    ]);
    expect(intelAt(s, 1)[0].cell).toBe('F4');

    // 节点 2：脱离接触
    put(s, 'red-bn-8', 'H4');
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(intelAt(s, 2).map((e) => [e.kind, e.text])).toEqual([
      ['intel', 'F4区敌营部脱离接触，已标记最后位置。'],
    ]);
    expect(intelAt(s, 2)[0].cell).toBe('F4');

    // 节点 3：同一格重新接触 → 重新确认
    put(s, 'red-bn-8', 'F4');
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 3).map((e) => [e.kind, e.text])).toEqual([
      ['intel', 'F4区重新确认敌营部。'],
    ]);

    // 节点 4：再次脱离 → 新 ghost（expiresNode = 6）
    put(s, 'red-bn-8', 'H4');
    advanceNode(s);
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(s.observation.blue.ghosts[0]).toMatchObject({ lastSeenNode: 3, expiresNode: 6 });
    // 节点 5：ghost 仍在
    advanceNode(s);
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(intelAt(s, 5)).toEqual([]);
    // 节点 6：到期清除
    advanceNode(s);
    expect(s.observation.blue.ghosts).toEqual([]);
  });

  it('再次接触时位置变化：报告新的位置与当前估计兵力；接敌战斗也正常', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4');
    advanceNode(s); // 节点 1：F4 目视
    put(s, 'red-bn-8', 'H4');
    advanceNode(s); // 节点 2：丢失，ghost 记 F4
    expect(s.observation.blue.ghosts).toHaveLength(1);
    // 节点 3：移动到 E4（与 D4 相邻，会交火），再次目视
    put(s, 'red-bn-8', 'E4');
    advanceNode(s);
    const red = s.units['red-bn-8'];
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(red.state).toBe('normal');
    const contacts = intelAt(s, 3).filter((e) => e.kind === 'intel');
    expect(contacts).toHaveLength(1);
    expect(contacts[0].text).toBe(`E4区再次发现敌营部（约 ${estimateStrength(red.strength)}）。`);
    expect(contacts[0].cell).toBe('E4');
  });

  it('ghost 到期后同一节点再次目视：按“新接触”处理（不再“再次发现”）', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4');
    advanceNode(s); // 1：目视
    put(s, 'red-bn-8', 'H4');
    advanceNode(s); // 2：丢失，ghost expiresNode=4
    advanceNode(s); // 3：ghost 仍在
    expect(s.observation.blue.ghosts).toHaveLength(1);
    put(s, 'red-bn-8', 'F4');
    advanceNode(s); // 4：ghost 到期清除；再次目视 → 新接触
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(intelAt(s, 4).map((e) => [e.kind, e.text])).toEqual([
      ['intel', 'F4区发现敌方营部，兵力约 400。'],
    ]);
  });

  it('连续目视移动不逐节点刷“移动/发现”日志', () => {
    const s = fresh();
    isolate(s, ['blue-pl-4', 'red-bn-8']);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-bn-8', 'F4');
    advanceNode(s); // 1：新接触
    expect(intelAt(s, 1).filter((e) => e.kind === 'intel')).toHaveLength(1);
    put(s, 'red-bn-8', 'F5'); // 仍在 D4 半径 2 内（距离 2）
    advanceNode(s); // 2：连续目视
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 2)).toEqual([]);
    put(s, 'red-bn-8', 'F6');
    advanceNode(s); // 3：仍连续目视
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(intelAt(s, 3)).toEqual([]);
  });

  it('被目视的敌方单位被打散：接触文本显示“打散”；残部后撤后脱离接触', () => {
    const s = fresh(9);
    isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { org: 4 });
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s); // 1：红 8营被打散
    const red = s.units['red-bn-8'];
    expect(red.state).toBe('routed');
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    const contact = intelAt(s, 1).find((e) => e.kind === 'intel');
    expect(contact?.text).toBe(`G6区发现敌方打散营部，残部约 ${estimateStrength(red.strength)}。`);
    // 节点 2：红 8营自动后撤到 G5（仍与蓝 2师1营相邻 → 仍被目视、继续交火）
    advanceNode(s);
    expect(red.cell).toEqual({ col: 6, row: 4 });
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 2)).toEqual([]);
    // 节点 3：继续后撤到 H4（脱离目视）→ ghost 记最后目视位置 G5，战报称“打散营部脱离接触”
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toHaveLength(1);
    expect(s.observation.blue.ghosts[0]).toMatchObject({
      unitId: 'red-bn-8',
      cell: { col: 6, row: 4 },
      routed: true,
      estimatedStrength: estimateStrength(red.strength),
    });
    const lost = intelAt(s, 3).find((e) => e.kind === 'intel');
    expect(lost?.text).toBe('G5区敌打散营部脱离接触，已标记最后位置。');
  });
});

describe('战报聚合与刷屏控制', () => {
  it('同一节点的新接触按类型/区域聚合成一条', () => {
    const s = fresh();
    isolate(s, [
      'blue-pl-4',
      'red-pl-1',
      'red-pl-2',
      'red-pl-3',
      'red-pl-4',
      'red-pl-5',
      'red-bn-8',
      'red-bn-9',
    ]);
    put(s, 'blue-pl-4', 'D4');
    // 5 个排沿 F2–F6 一线；2 个营在 E6、F6；均距 D4 为 2（不交火）
    put(s, 'red-pl-1', 'F2');
    put(s, 'red-pl-2', 'F3');
    put(s, 'red-pl-3', 'F4');
    put(s, 'red-pl-4', 'F5');
    put(s, 'red-pl-5', 'F6');
    put(s, 'red-bn-8', 'E6');
    put(s, 'red-bn-9', 'F6');
    advanceNode(s);
    expect(s.observation.blue.detectedEnemyIds).toHaveLength(7);
    expect(s.lastEffects.combats).toEqual([]);
    const intel = intelAt(s, 1);
    expect(intel).toHaveLength(1);
    expect(intel[0].kind).toBe('intel');
    expect(intel[0].text).toBe(
      '发现敌方排×5（F2–F6 一线）、营部×2（E6、F6），估计兵力约 1,400。',
    );
  });

  it('同一节点的脱离接触按类型/区域聚合成一条；ghost 全部保留并到期清除', () => {
    const s = fresh();
    isolate(s, [
      'blue-pl-4',
      'red-pl-1',
      'red-pl-2',
      'red-pl-3',
      'red-pl-4',
      'red-pl-5',
      'red-bn-8',
      'red-bn-9',
    ]);
    put(s, 'blue-pl-4', 'D4');
    put(s, 'red-pl-1', 'F2');
    put(s, 'red-pl-2', 'F3');
    put(s, 'red-pl-3', 'F4');
    put(s, 'red-pl-4', 'F5');
    put(s, 'red-pl-5', 'F6');
    put(s, 'red-bn-8', 'E6');
    put(s, 'red-bn-9', 'F6');
    advanceNode(s); // 1：新接触（聚合）
    expect(intelAt(s, 1)).toHaveLength(1);
    // 全部撤离到 K 列
    put(s, 'red-pl-1', 'K1');
    put(s, 'red-pl-2', 'K2');
    put(s, 'red-pl-3', 'K3');
    put(s, 'red-pl-4', 'K4');
    put(s, 'red-pl-5', 'K5');
    put(s, 'red-bn-8', 'K6');
    put(s, 'red-bn-9', 'K7');
    advanceNode(s); // 2：全部脱离
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.blue.ghosts).toHaveLength(7);
    const intel = intelAt(s, 2);
    expect(intel).toHaveLength(1);
    expect(intel[0].text).toBe(
      '敌方排×5（F2–F6 一线）、营部×2（E6、F6）脱离接触，已标记最后位置。',
    );
    // ghost 保留最后目视位置
    expect(new Set(s.observation.blue.ghosts.map((g) => `${'ABCDEFGHIJK'[g.cell.col]}${g.cell.row + 1}`))).toEqual(
      new Set(['F2', 'F3', 'F4', 'F5', 'F6', 'E6', 'F6']),
    );
    // 节点 3：ghost 仍在；节点 4：全部到期清除
    advanceNode(s);
    expect(s.observation.blue.ghosts).toHaveLength(7);
    expect(intelAt(s, 3)).toEqual([]);
    advanceNode(s);
    expect(s.observation.blue.ghosts).toEqual([]);
    expect(intelAt(s, 4)).toEqual([]);
  });

  it('单节点战报条目上限：实战对局中通常 ≤ 4，最多 5（含胜负/时限提醒）', () => {
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'veteran', seed: 11 });
    let guard = 0;
    while (!s.ended && guard < 100) {
      advanceNode(s);
      guard += 1;
    }
    expect(s.ended).toBe(true);
    const counts = new Map<number, number>();
    for (const e of s.intel) counts.set(e.node, (counts.get(e.node) ?? 0) + 1);
    let max = 0;
    for (const [, n] of counts) max = Math.max(max, n);
    expect(max).toBeLessThanOrEqual(5);
    // 超过 4 条的节点只能是结束节点或含时限提醒的节点
    for (const [node, n] of counts) {
      if (n <= 4) continue;
      const entries = intelAt(s, node);
      const isEnd = s.outcome?.node === node;
      const hasReminder = entries.some((e) => e.text === '剩余 1 分钟，指挥官。');
      expect(isEnd || hasReminder, `node ${node} has ${n} entries`).toBe(true);
    }
    // 结束节点条目 ≤ 5，且最后一条是胜负战报
    const endEntries = intelAt(s, s.outcome!.node);
    expect(endEntries.length).toBeLessThanOrEqual(5);
    expect(['success', 'enemy', 'warning']).toContain(endEntries[endEntries.length - 1].kind);
    expect(endEntries[endEntries.length - 1].text).toMatch(/^战斗结束：/);
  });
});

describe('警报与时限提醒', () => {
  it('司令部告急 + 后花园警告：合并为一条 warning，每 2 节点最多 1 条', () => {
    const s = fresh(5);
    isolate(s, ['red-pl-1']); // 只留红 1排 与双方司令官
    put(s, 'red-pl-1', 'C5'); // 距蓝司令官 B6 为 1、距后花园 ≤ 2；与 B6 相邻 → 交火
    advanceNode(s); // 节点 1
    expect(s.ended).toBe(false);
    const node1 = intelAt(s, 1);
    expect(node1.map((e) => e.kind)).toEqual(['intel', 'warning']);
    expect(node1[0].text).toMatch(/^C5区发现敌方排，兵力约 \d+。$/);
    const warn = node1[1];
    expect(warn.text).toBe('司令部告急：敌排已逼近后花园（C5区）！');
    expect(warn.cell).toBe('C5');

    // 节点 2：冷却中（每 2 节点最多 1 条）→ 无 warning、无新接触、无战果
    advanceNode(s);
    expect(s.ended).toBe(false);
    expect(intelAt(s, 2)).toEqual([]);

    // 节点 3：冷却结束 → 再次合并警告
    advanceNode(s);
    expect(s.ended).toBe(false);
    const node3 = intelAt(s, 3);
    expect(node3).toHaveLength(1);
    expect(node3[0].kind).toBe('warning');
    expect(node3[0].text).toBe('司令部告急：敌排已逼近后花园（C5区）！');
  });

  it('未启用后花园：只用“逼近司令官”措辞，不发后花园警告', () => {
    const s = fresh(5);
    s.config.backyard = false;
    isolate(s, ['red-pl-1']);
    put(s, 'red-pl-1', 'C5');
    advanceNode(s);
    const warns = intelAt(s, 1).filter((e) => e.kind === 'warning');
    expect(warns).toHaveLength(1);
    expect(warns[0].text).toBe('司令部告急：敌排逼近司令官！');
    expect(warns[0].text).not.toContain('后花园');
  });

  it('仅后花园受威胁（未逼近司令官）时：只发后花园警告', () => {
    const s = fresh(5);
    isolate(s, ['red-bn-8']);
    // B6=(1,5)，蓝后花园 A6(0,5) A7(0,6) B6 B7(1,6)；放在 D6=(3,5)：距 B6 为 2 → 也逼近司令官。
    // 要只触发后花园警告，选距后花园 ≤2 但距 B6 >2 的格：蓝后花园最大范围……B6 在后花园内，
    // 因此距后花园任意格 ≤2 的格距 B6 最大为 4；用 E5=(4,4)：距 B6 为 3、距 A6 为 3 → 不触发；
    // 用 D5=(3,4)：距 B6=2 → 触发司令部。这里改为直接验证预警条件：把蓝司令官移远。
    put(s, 'blue-cmd', 'F5', {});
    put(s, 'red-bn-8', 'D5'); // 距后花园 A6? D5(3,4) to B6(1,5)=2 → 后花园 ≤2；距司令官 F5(5,4) 为 2 → 也 ≤2
    // 要拉开距离，把司令官放到 F7：D5(3,4) 距 F7(5,6) 为 2 → 仍 ≤2；放到 H7=(7,6)：D5 距 H7 为 4
    put(s, 'blue-cmd', 'H7', {});
    // 现在：红 8营@D5 距后花园（B6）为 2；距蓝司令官 H7 为 4 → 只触发后花园警告
    advanceNode(s);
    expect(s.ended).toBe(false);
    const warns = intelAt(s, 1).filter((e) => e.kind === 'warning');
    expect(warns).toHaveLength(1);
    expect(warns[0].text).toBe('警告：敌营部逼近后花园（D5区）！');
    expect(warns[0].cell).toBe('D5');
  });

  it('时限提醒：剩余 ≤ 60 秒时发一次 system 战报', () => {
    const s = quietState({ durationSec: 20 });
    advanceN(s, 5);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('time');
    const reminders = s.intel.filter((e) => e.text === '剩余 1 分钟，指挥官。');
    expect(reminders).toHaveLength(1);
    expect(reminders[0].kind).toBe('system');
    expect(reminders[0].node).toBe(1); // 20s 对局：节点 1 剩余 16s ≤ 60s
  });
});
