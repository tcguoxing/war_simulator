import { describe, expect, it } from 'vitest';
import { advanceNode } from '../../src/game';
import type { GameState } from '../../src/game';
import {
  advanceN,
  cellKeyOf,
  intelAt,
  put,
  quietState,
  submitOk,
} from './helpers';

function fresh(overrides: Parameters<typeof quietState>[0] = {}): GameState {
  return quietState({ seed: 21, ...overrides });
}

function cell(state: GameState, id: string): string {
  return cellKeyOf(state, id);
}

describe('移动：基础速度与到达', () => {
  it('营速度 1：1 格需 1 节点，2 格需 2 节点，抵达后转待命并记录到达', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营行进至C2区');
    const u = s.units['blue-bn-4'];

    advanceNode(s); // 节点 1：C4 → B3（斜向优先，仍距目标 1 格）
    expect(cell(s, 'blue-bn-4')).toBe('B3');
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('move');
    expect(u.fatigue).toBe(0);
    expect(intelAt(s, 1).some((e) => e.text.includes('抵达C2区'))).toBe(false);

    advanceNode(s); // 节点 2：B3 → C2，抵达
    expect(cell(s, 'blue-bn-4')).toBe('C2');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(u.order?.targetKey).toBe('C2');
    const arrival = intelAt(s, 2).find((e) => e.kind === 'friendly');
    expect(arrival?.text).toBe('我方2师1营抵达C2区。');
    expect(arrival?.cell).toBe('C2');

    advanceNode(s); // 无订单：原地不动
    expect(cell(s, 'blue-bn-4')).toBe('C2');
    expect(u.order?.status).toBe('completed');
  });

  it('排速度 2：2 格 1 节点到达', () => {
    const s = fresh();
    put(s, 'blue-pl-1', 'E7');
    submitOk(s, '令1排行进至C5区');
    const u = s.units['blue-pl-1'];
    advanceNode(s);
    expect(cell(s, 'blue-pl-1')).toBe('C5');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(intelAt(s, 1).some((e) => e.text === '我方1师1营1排抵达C5区。')).toBe(true);
  });

  it('路径可斜走，且不可进入敌方存活单位所在格', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    // 斜向一步：C4 → B3
    submitOk(s, '令2师1营行进至B3区');
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('B3');
    expect(s.units['blue-bn-4'].order?.status).toBe('completed');

    // 目标格被敌军占据：不可进入，只能走到相邻格（尽量接近）
    const s2 = fresh();
    put(s2, 'blue-bn-4', 'C4');
    // 目标 E7 空；改为目标 G6（红 8营所在）
    // 从 C4 到 G6 距离 4，速度 1：第 1 节点走到 D4/F? 至少不会进入 G6
    submitOk(s2, '令2师1营行进至G6区');
    advanceN(s2, 6);
    expect(cell(s2, 'blue-bn-4')).not.toBe('G6');
    expect(s2.units['red-bn-8'].strength).toBeGreaterThan(0);
  });

  it('抵达空目标后转防守；无目标防守/待命原地完成', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'E7');
    submitOk(s, '令2师1营进攻C7区'); // 空目标，无敌人
    const u = s.units['blue-bn-4'];
    advanceNode(s); // E7 → D6（斜向接近目标）
    expect(cell(s, 'blue-bn-4')).toBe('D6');
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('attack');
    advanceNode(s); // D6 → C7，抵达空目标且无相邻敌人
    expect(cell(s, 'blue-bn-4')).toBe('C7');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('defend');
    expect(intelAt(s, 2).some((e) => e.text === '我方2师1营抵达C7区，转入防守。')).toBe(true);
  });

  it('有目标的防守/待命：先移动，抵达后保持姿态并完成', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营防守A3区');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('B3');
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('defend');
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('A3');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('defend');
    expect(intelAt(s, 2).some((e) => e.text === '我方2师1营抵达A3区，就地防守。')).toBe(true);

    const s2 = fresh();
    put(s2, 'blue-bn-4', 'C4');
    submitOk(s2, '令2师1营待命A3区');
    const v = s2.units['blue-bn-4'];
    advanceN(s2, 2);
    expect(cell(s2, 'blue-bn-4')).toBe('A3');
    expect(v.order?.status).toBe('completed');
    expect(v.posture).toBe('hold');
    expect(intelAt(s2, 2).some((e) => e.text === '我方2师1营抵达A3区，原地待命。')).toBe(true);
  });

  it('无目标防守/待命：原地一节点完成', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营防守');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('C4');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('defend');
    expect(u.order?.target).toBeNull();
    expect(intelAt(s, 1).some((e) => e.text === '我方2师1营就地防守。')).toBe(true);

    const s2 = fresh();
    put(s2, 'blue-bn-4', 'C4');
    submitOk(s2, '令2师1营待命');
    advanceNode(s2);
    expect(cell(s2, 'blue-bn-4')).toBe('C4');
    expect(s2.units['blue-bn-4'].order?.status).toBe('completed');
    expect(s2.units['blue-bn-4'].posture).toBe('hold');
    expect(intelAt(s2, 1).some((e) => e.text === '我方2师1营原地待命。')).toBe(true);
  });

  it('批量到达聚合为一条己方战报（不刷屏）', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'D4'); // 距 B3 2 格
    put(s, 'blue-bn-5', 'C5'); // 距 B3 2 格
    put(s, 'blue-bn-3', 'D3'); // 距 B3 2 格
    submitOk(s, '令2师1营、2师2营、1师3营行进至B3区');
    advanceNode(s);
    expect(intelAt(s, 1).some((e) => e.kind === 'friendly')).toBe(false);
    advanceNode(s); // 第 2 节点三营同时抵达 B3
    const friendly = intelAt(s, 2).filter((e) => e.kind === 'friendly');
    expect(friendly).toHaveLength(1);
    expect(friendly[0].text).toBe('我方就位：3 支部队抵达B3区。');
    // 聚合条目不带单一 cell（多目标时由文本给出位置）
    expect(friendly[0].cell).toBeUndefined();
    // 后续节点不再追加到达战报
    advanceNode(s);
    expect(intelAt(s, 3).filter((e) => e.kind === 'friendly')).toHaveLength(0);
  });
});

describe('移动：强行军与疲劳', () => {
  it('急行/1节点内：速度 +1，移动节点 fatigue=2，随后逐节点递减', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    const r = submitOk(s, '令2师1营1节点内到达C2区');
    expect(r.ok).toBe(true);
    expect(r.items[0].forced).toBe(true);
    const u = s.units['blue-bn-4'];
    advanceNode(s); // 强行军 2 步：C4 → C3 → C2，抵达
    expect(cell(s, 'blue-bn-4')).toBe('C2');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(u.fatigue).toBe(2);
    advanceNode(s);
    expect(u.fatigue).toBe(1);
    advanceNode(s);
    expect(u.fatigue).toBe(0);
    expect(u.fatigue).toBe(0);
  });

  it('强行军未发生移动（原地）不产生疲劳', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营在1节点内防守C4区');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('C4');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('defend');
    expect(u.fatigue).toBe(0);
  });

  it('普通移动节点不产生疲劳；强行军抵达后下一节点不再强行军', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营行进至C3区');
    advanceNode(s);
    expect(s.units['blue-bn-4'].fatigue).toBe(0);
    expect(s.units['blue-bn-4'].order?.status).toBe('completed');

    // 强行军到相邻格：移动 1 步即抵达
    const s2 = fresh();
    put(s2, 'blue-bn-4', 'C4');
    submitOk(s2, '令2师1营急行至C3区');
    advanceNode(s2);
    const u = s2.units['blue-bn-4'];
    expect(cell(s2, 'blue-bn-4')).toBe('C3');
    expect(u.order?.status).toBe('completed');
    expect(u.fatigue).toBe(2);
    advanceNode(s2);
    expect(u.fatigue).toBe(1); // 抵达后的节点不再强行军，开始递减
  });
});

describe('移动：触敌即停、接敌不移动、撤退/突围脱离', () => {
  it('行进途中进入敌方相邻格即停止；已在接敌状态则原地不移动', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'E7');
    // 目标 K7：路径经过 F7（与红 8营@G6 相邻）→ 触敌即停
    submitOk(s, '令2师1营行进至K7区');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('F6'); // 进入 F6 后与红 8营@G6 相邻 → 触敌即停
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('move');
    expect(s.units['red-bn-8'].strength).toBeLessThan(400); // 已与红 8营交火
    // 下一节点：移动开始前已接敌 → 不移动
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('F6');
    expect(u.order?.status).toBe('active');
  });

  it('进攻：接近被占目标格时停在其相邻格；触敌即停不抵达空目标', () => {
    // 目标 G7 为空，但路径经过 F6（与红 8营@G6 相邻）→ 停在 F6，不抵达 G7
    const s = fresh();
    put(s, 'blue-bn-4', 'E7');
    submitOk(s, '令2师1营进攻G7区');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('F6');
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('attack');
    expect(intelAt(s, 1).some((e) => e.kind === 'friendly')).toBe(false);

    // 进攻被敌军占据的目标：停在相邻格并接战
    const s2 = fresh();
    put(s2, 'blue-bn-4', 'E7');
    submitOk(s2, '令2师1营进攻G6区'); // 红 8营@G6
    const v = s2.units['blue-bn-4'];
    advanceNode(s2);
    expect(cell(s2, 'blue-bn-4')).toBe('F6');
    expect(v.order?.status).toBe('active');
    expect(v.posture).toBe('attack');
    expect(s2.units['red-bn-8'].strength).toBeLessThan(400);
    // 已相邻：换一个远处目标也原地接战
    submitOk(s2, '令2师1营进攻K7区');
    advanceNode(s2);
    expect(cell(s2, 'blue-bn-4')).toBe('F6');
    expect(v.order?.status).toBe('active');
  });

  it('撤退：即使移动开始时已接敌也可脱离接触，抵达基地后转待命', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F7'); // 与红 8营@G6 相邻
    submitOk(s, '令2师1营撤退');
    const u = s.units['blue-bn-4'];
    expect(u.order?.targetKey).toBe('B6');
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('E6'); // 成功脱离（若为行进则不会移动）
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('retreat');
    expect(s.units['red-bn-8'].strength).toBe(400); // 已脱离，未交火
    advanceN(s, 3);
    expect(cell(s, 'blue-bn-4')).toBe('B6');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(s.intel.some((e) => e.kind === 'friendly' && e.text.includes('撤至基地'))).toBe(true);
    expect(s.units['red-bn-8'].strength).toBe(400);
  });

  it('撤退可指定目标；突围速度 +1、每个移动节点额外 org -6，抵达后待命', () => {
    // 撤退指定目标
    const s = fresh();
    put(s, 'blue-bn-4', 'C4');
    submitOk(s, '令2师1营撤退至A4区');
    advanceN(s, 3);
    expect(cell(s, 'blue-bn-4')).toBe('A4');
    expect(s.units['blue-bn-4'].order?.status).toBe('completed');
    expect(s.units['blue-bn-4'].fatigue).toBe(0);

    // 突围：F7 → B6 共 4 步，速度快 1 → 2 节点到达；每移动节点 org -6
    const b = fresh();
    put(b, 'blue-bn-4', 'F7');
    submitOk(b, '令2师1营突围');
    const u = b.units['blue-bn-4'];
    expect(u.order?.targetKey).toBe('B6');
    advanceNode(b); // 2 步：F7 → E6 → D5；突围 org -6 = 94，未接敌按 breakout 恢复 +3 → 97
    expect(cell(b, 'blue-bn-4')).toBe('D5');
    expect(u.order?.status).toBe('active');
    expect(u.posture).toBe('breakout');
    expect(u.org).toBe(97);
    advanceNode(b); // 2 步：D5 → C5 → B6，抵达；org 97-6=91，转 hold 后恢复 +6 → 97
    expect(cell(b, 'blue-bn-4')).toBe('B6');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(u.org).toBe(97);
    expect(u.fatigue).toBe(0);
    expect(b.intel.some((e) => e.kind === 'friendly' && e.text.includes('突围至基地'))).toBe(true);
  });

  it('突围导致组织度归零 → 打散并后撤', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F7', { org: 5 });
    submitOk(s, '令2师1营突围');
    const u = s.units['blue-bn-4'];
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('D5');
    expect(u.org).toBe(0);
    expect(u.state).toBe('routed');
    expect(u.posture).toBe('retreat');
    expect(u.order?.status).toBe('cancelled');
    const warn = intelAt(s, 1).find((e) => e.kind === 'warning');
    expect(warn?.text).toContain('我方2师1营被打散，正在后撤');
  });

  it('侦察：抵达后订单完成但保持侦察姿态', () => {
    const s = fresh();
    put(s, 'blue-pl-1', 'E7');
    submitOk(s, '令1排侦察E6区');
    const u = s.units['blue-pl-1'];
    advanceNode(s);
    expect(cell(s, 'blue-pl-1')).toBe('E6');
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('recon');
    expect(s.intel.some((e) => e.kind === 'friendly' && e.text.includes('展开侦察'))).toBe(true);
    // 侦察姿态提供 +1 侦察半径：E6 半径 3 探明 G6 的红 8营
    expect(s.observation.blue.detectedEnemyIds).toContain('red-bn-8');
  });
});

describe('移动：打散单位自动后撤与收拢', () => {
  it('打散单位无 rally 时自动向己方基地后撤；未接敌时 org +6，≥40 自动恢复正常', () => {
    const s = fresh();
    const u = put(s, 'blue-bn-4', 'F7', { state: 'routed', posture: 'retreat', org: 30 });
    advanceNode(s); // F7 → E6
    expect(cell(s, 'blue-bn-4')).toBe('E6');
    expect(u.state).toBe('routed');
    expect(u.org).toBe(36);
    expect(u.posture).toBe('retreat');
    expect(u.order).toBeNull();
    advanceNode(s); // E6 → D5；org 36+6=42 ≥40 → 恢复
    expect(cell(s, 'blue-bn-4')).toBe('D5');
    expect(u.org).toBe(42);
    expect(u.state).toBe('normal');
    expect(u.posture).toBe('hold');
    expect(u.order).toBeNull();
  });

  it('打散单位在基地格原地恢复，不会被自动后撤带走', () => {
    const s = fresh();
    const u = put(s, 'blue-bn-4', 'B6', { state: 'routed', posture: 'retreat', org: 30 });
    advanceNode(s);
    expect(cell(s, 'blue-bn-4')).toBe('B6');
    expect(u.org).toBe(36);
    expect(u.state).toBe('routed');
  });

  it('打散单位可收拢：rally 时即使接敌也 +16 恢复；org≥25 恢复正常，≥70 完成收拢', () => {
    // 未接敌：org 10 → 26（恢复正常，保持 rally）；之后按正常 rally 继续，≥80 完成 → hold
    const s = fresh();
    const u = put(s, 'blue-bn-6', 'C4', { state: 'routed', posture: 'retreat', org: 10, strength: 200 });
    submitOk(s, '令2师3营收拢');
    expect(u.order?.kind).toBe('rally');
    expect(u.posture).toBe('rally');
    advanceNode(s);
    expect(cell(s, 'blue-bn-6')).toBe('C4');
    expect(u.org).toBe(26);
    expect(u.state).toBe('normal');
    expect(u.posture).toBe('rally');
    expect(u.order?.status).toBe('active');
    advanceNode(s); // 42
    advanceNode(s); // 58
    advanceNode(s); // 74
    expect(u.order?.status).toBe('active');
    advanceNode(s); // 90 ≥ 80 → 完成 → hold
    expect(u.org).toBe(90);
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');
    expect(u.state).toBe('normal');
    expect(s.intel.some((e) => e.kind === 'friendly' && e.text.includes('收拢完毕'))).toBe(true);
  });

  it('正常单位收拢：org ≥ 80 完成 → 待命；接敌时也按 16 恢复', () => {
    const s = fresh();
    const u = put(s, 'blue-bn-6', 'C4', { org: 60 });
    submitOk(s, '令2师3营收拢');
    advanceNode(s);
    expect(u.org).toBe(76);
    expect(u.order?.status).toBe('active');
    advanceNode(s);
    expect(u.org).toBe(92);
    expect(u.order?.status).toBe('completed');
    expect(u.posture).toBe('hold');

    // 接敌收拢：F7 与红 8营@G6 相邻，rally 仍 +16（同时会被攻击扣 org，但恢复照常生效）
    // 50 + 16 - 受击组织度损失(约 8~10) ≈ 56~58；若接敌不恢复则约 40~42。
    const b = fresh();
    const v = put(b, 'blue-bn-4', 'F7', { org: 50 });
    submitOk(b, '令2师1营收拢');
    advanceNode(b);
    expect(v.org).toBeGreaterThan(50);
    expect(v.org).toBeLessThan(70);
  });

  it('刚被打散的单位不会在同一节点因恢复而恢复', () => {
    const s = fresh();
    // 蓝 8营 400 兵，放在 F6 与红 8营@G6 相邻；用极低 org 触发“打散”，同时给 rally 订单
    // 打散后订单会被取消，因此本节点不会恢复：org 保持低值、state 仍 routed。
    put(s, 'blue-bn-8', 'F6', { org: 2, strength: 400 });
    put(s, 'red-bn-8', 'G6');
    // 蓝 8营 用防守（低 org 下被打散）；红 8营 hold 会还击
    submitOk(s, '令3师2营防守');
    const u = s.units['blue-bn-8'];
    advanceNode(s);
    expect(u.state).toBe('routed');
    expect(u.posture).toBe('retreat');
    expect(u.order?.status).not.toBe('active');
    // 若同节点恢复生效，org 会 +6；这里不应恢复（仍应等于受击后的值，且 < 20）
    expect(u.org).toBeLessThan(20);
  });
});
