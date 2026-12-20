import { describe, expect, it } from 'vitest';
import type { CommandItem, CommandPreview, GameState } from '../../src/game';
import { advanceN, previewCommand, quietState, submitCommand, submitOk, wipe } from './helpers';

function fresh(): GameState {
  return quietState();
}

function preview(text: string, state: GameState = fresh()): CommandPreview {
  return previewCommand(state, text);
}

function expectOk(text: string, state: GameState = fresh()): CommandPreview {
  const p = preview(text, state);
  const msgs = p.errors.map((e) => `${e.index}:${e.message}`).join(' | ');
  expect(p.ok, `${text} => ${msgs}`).toBe(true);
  expect(p.errors, text).toEqual([]);
  return p;
}

function one(text: string, state: GameState = fresh()): CommandItem {
  const p = expectOk(text, state);
  expect(p.items, text).toHaveLength(1);
  return p.items[0];
}

function expectErr(text: string, state: GameState = fresh()): CommandPreview {
  const p = preview(text, state);
  expect(p.ok, text).toBe(false);
  expect(p.errors.length, text).toBeGreaterThan(0);
  return p;
}

function errText(p: CommandPreview): string {
  return p.errors.map((e) => e.message).join(' | ');
}

function ids(state: GameState, selector: string): string[] {
  const item = one(`令${selector}防守`, state);
  return item.unitIds;
}

describe('解析：结构与基础写法', () => {
  it('任务书/界面样例命令全部可解析', () => {
    const cases: Array<[string, string, string]> = [
      ['令2师3营进攻至A5区', 'attack', 'A5'],
      ['令2师1营行进至A3区', 'move', 'A3'],
      ['令3师各部防守', 'defend', ''],
      ['令1师各部1节点内到达B4区', 'move', 'B4'],
      ['令2师各部至B4区在1节点内', 'move', 'B4'],
      ['令1师各排侦察C4区', 'recon', 'C4'],
      ['令6营部进攻A5区', 'attack', 'A5'],
      ['2师3营向A5区进攻', 'attack', 'A5'],
    ];
    for (const [text, kind, targetKey] of cases) {
      const item = one(text);
      expect(item.kind, text).toBe(kind);
      expect(item.targetKey, text).toBe(targetKey || null);
    }
    // 多命令样例
    const multi = expectOk('令2师3营进攻至A5区；令2师1营行进至A3区');
    expect(multi.items).toHaveLength(2);
    expect(multi.items[0]).toMatchObject({ kind: 'attack', targetKey: 'A5', summary: '2师3营 → 进攻 A5区' });
    expect(multi.items[1]).toMatchObject({ kind: 'move', targetKey: 'A3', summary: '2师1营 → 行进 A3区' });
  });

  it('带“令”与不带“令”、各类前缀均可', () => {
    for (const prefix of ['', '令', '命令', '让', '请', '派', '调', '着', '给', '传令', '电令', '再令']) {
      const item = one(`${prefix}2师3营进攻A5区`);
      expect(item.unitIds, prefix).toEqual(['blue-bn-6']);
      expect(item.targetKey).toBe('A5');
    }
    // 重复前缀 / 逗号后接前缀
    expect(one('再令2师3营进攻A5区').unitIds).toEqual(['blue-bn-6']);
    const p = expectOk('令2师3营进攻A5区，然后令1师各部防守');
    expect(p.items).toHaveLength(2);
    expect(p.items[1].kind).toBe('defend');
    expect(p.items[1].unitIds).toHaveLength(10);
    expect(expectOk('令2师3营进攻A5区，再令1师各部防守').items).toHaveLength(2);
    expect(expectOk('令2师3营进攻A5区，请1师各部防守').items).toHaveLength(2);
  });

  it('目标可在行动前/后，连接词与目标写法兼容', () => {
    for (const text of [
      '令2师3营进攻A5区',
      '令2师3营进攻至A5区',
      '令2师3营向A5区进攻',
      '令2师3营在A5区进攻',
      '令2师3营进攻坐标A5',
      '令2师3营进攻A5点',
      '令2师3营A5区进攻',
      '令2师3营进攻a5区',
      '令2师3营进攻A-5',
      '令2师3营进攻Ａ５区',
      '令２师３营进攻A5区',
      '令 2师3营 进攻 A5区',
    ]) {
      const item = one(text);
      expect(item.unitIds, text).toEqual(['blue-bn-6']);
      expect(item.kind, text).toBe('attack');
      expect(item.targetKey, text).toBe('A5');
      expect(item.target, text).toEqual({ col: 0, row: 4 });
      expect(item.targetSource, text).toBe('explicit');
      expect(item.summary, text).toBe('2师3营 → 进攻 A5区');
    }
    // 仅有目标 → 默认行进
    const moveOnly = one('令2师3营至A5区');
    expect(moveOnly.kind).toBe('move');
    expect(moveOnly.targetKey).toBe('A5');
    expect(moveOnly.summary).toBe('2师3营 → 行进 A5区');
    // 目标 + 防守
    expect(one('令2师3营防守A5区').kind).toBe('defend');
    expect(one('令2师3营A5区防守').targetKey).toBe('A5');
    expect(one('令2师3营驻守A5区').kind).toBe('defend');
    expect(one('令2师3营向A5区行进').kind).toBe('move');
  });

  it('多命令分隔：分号、分号全角、句号、换行、逗号+前缀', () => {
    for (const text of [
      '令2师3营进攻A5区；令2师1营行进至A3区',
      '令2师3营进攻A5区;令2师1营行进至A3区',
      '令2师3营进攻A5区。令2师1营行进至A3区',
      '令2师3营进攻A5区\n令2师1营行进至A3区',
      '令2师3营进攻A5区，令2师1营行进至A3区',
      '令2师3营进攻A5区，命令2师1营行进至A3区',
      '令2师3营进攻A5区；；令2师1营行进至A3区；',
    ]) {
      const p = expectOk(text);
      expect(p.items, text).toHaveLength(2);
      expect(p.items[0].unitIds, text).toEqual(['blue-bn-6']);
      expect(p.items[1].unitIds, text).toEqual(['blue-bn-4']);
      expect(p.items[0].index).toBe(0);
      expect(p.items[1].index).toBe(1);
    }
    // 逗号后不是命令前缀 → 同一子句（选择器分隔），不能当两条命令
    const merged = expectErr('令2师3营进攻A5区，1师各部防守');
    expect(errText(merged)).toContain('一条命令只能包含一个行动');
  });

  it('中文数字 1–10 归一化', () => {
    expect(one('令二师三营进攻A5区').unitIds).toEqual(['blue-bn-6']);
    expect(one('令二师三营部进攻A5区').unitIds).toEqual(['blue-bn-6']);
    expect(one('令第七排侦察C4区').unitIds).toEqual(['blue-pl-7']);
    expect(one('令七排侦察C4区').unitIds).toEqual(['blue-pl-7']);
    expect(one('令一师各部防守').unitIds).toHaveLength(10);
    expect(one('令三师各排侦察C4区').unitIds).toEqual(['blue-pl-7', 'blue-pl-8', 'blue-pl-9']);
    expect(one('令二师一营行进至A3区').unitIds).toEqual(['blue-bn-4']);
    expect(errText(expectErr('令十营进攻A5区'))).toContain('超出编制');
    expect(errText(expectErr('令二师四营进攻A5区'))).toContain('仅编有 3 个营');
  });

  it('空白与空命令', () => {
    const empty = preview('');
    expect(empty.ok).toBe(false);
    expect(empty.errors).toHaveLength(1);
    expect(empty.errors[0].message).toBe('未输入命令，例如：2师3营进攻A5区。');
    expect(preview('   \n ').ok).toBe(false);
    expect(preview('；；').ok).toBe(false);
    const incomplete = preview('令');
    expect(incomplete.ok).toBe(false);
    expect(errText(incomplete)).toContain('命令不完整');
  });

  it('忽略无关说明文字（战斗力降为65%）', () => {
    const a = one('令2师3营进攻A5区（战斗力降为65%）');
    expect(a.kind).toBe('attack');
    expect(a.targetKey).toBe('A5');
    expect(a.forced).toBe(false);
    const b = one('令2师3营在1节点内到达A5区（战斗力降为65%）');
    expect(b.forced).toBe(true);
    expect(b.kind).toBe('move');
    const c = one('令2师3营进攻A5区，战斗力降为65%');
    expect(c.targetKey).toBe('A5');
    expect(c.unitIds).toEqual(['blue-bn-6']);
  });
});

describe('解析：选择器', () => {
  it('单单位 / 旅级 HQ / 相对与全局番号', () => {
    const cases: Array<[string, string[]]> = [
      ['2师3营', ['blue-bn-6']],
      ['2师3营部', ['blue-bn-6']],
      ['2师3营1排', ['blue-pl-6']],
      ['2师3营排', ['blue-pl-6']],
      ['2师3排', ['blue-pl-6']],
      ['3排', ['blue-pl-3']],
      ['2师3团', ['blue-reg-6']],
      ['2师3团部', ['blue-reg-6']],
      ['6团', ['blue-reg-6']],
      ['6团部', ['blue-reg-6']],
      ['2师', ['blue-div-2']],
      ['2师部', ['blue-div-2']],
      ['3师', ['blue-div-3']],
      ['6营', ['blue-bn-6']],
      ['6营部', ['blue-bn-6']],
      ['6排', ['blue-pl-6']],
      ['6营1排', ['blue-pl-6']],
      ['1营', ['blue-bn-1']],
      ['2师1营', ['blue-bn-4']],
      ['2师2营', ['blue-bn-5']],
      ['1师1团1营1排', ['blue-pl-1']],
      ['2师3团1营', ['blue-bn-6']],
      ['2师3团1营1排', ['blue-pl-6']],
      ['司令官', ['blue-cmd']],
      ['指挥官', ['blue-cmd']],
      ['司令', ['blue-cmd']],
      ['司令部', ['blue-cmd']],
      ['指挥所', ['blue-cmd']],
    ];
    const s = fresh();
    for (const [sel, want] of cases) {
      expect(ids(s, sel), sel).toEqual(want);
    }
  });

  it('整建制：师 / 团 / 营（含下级与 HQ）', () => {
    const s = fresh();
    expect(ids(s, '2师各部')).toEqual([
      'blue-div-2',
      'blue-reg-4',
      'blue-reg-5',
      'blue-reg-6',
      'blue-bn-4',
      'blue-bn-5',
      'blue-bn-6',
      'blue-pl-4',
      'blue-pl-5',
      'blue-pl-6',
    ]);
    expect(ids(s, '2师全体')).toEqual(ids(s, '2师各部'));
    expect(ids(s, '2师所有单位')).toEqual(ids(s, '2师各部'));
    expect(ids(s, '2师所有部队')).toEqual(ids(s, '2师各部'));
    expect(ids(s, '2师3团各部')).toEqual(['blue-reg-6', 'blue-bn-6', 'blue-pl-6']);
    expect(ids(s, '1团各部')).toEqual(['blue-reg-1', 'blue-bn-1', 'blue-pl-1']);
    expect(ids(s, '2师3营各部')).toEqual(['blue-bn-6', 'blue-pl-6']);
    expect(ids(s, '1营各部')).toEqual(['blue-bn-1', 'blue-pl-1']);
    expect(ids(s, '1师各部')).toHaveLength(10);

    const p = expectOk('令2师3营各部进攻A5区', s);
    expect(p.items[0].unitNames).toEqual(['2师3营', '2师3营1排']);
    expect(p.items[0].selectorText).toEqual(['2师3营各部']);
  });

  it('类型组：师内各营/各排/各团部与全局所有营/排/团部/师部', () => {
    const s = fresh();
    const bn1 = ['blue-bn-1', 'blue-bn-2', 'blue-bn-3'];
    const pl1 = ['blue-pl-1', 'blue-pl-2', 'blue-pl-3'];
    const reg1 = ['blue-reg-1', 'blue-reg-2', 'blue-reg-3'];
    for (const sel of ['1师各营', '1师所有营', '1师全部营']) {
      expect(ids(s, sel), sel).toEqual(bn1);
    }
    for (const sel of ['1师各排', '1师所有排']) {
      expect(ids(s, sel), sel).toEqual(pl1);
    }
    for (const sel of ['1师各团部', '1师所有团部', '1师各团']) {
      expect(ids(s, sel), sel).toEqual(reg1);
    }
    const allBns: string[] = [];
    const allPls: string[] = [];
    const allRegs: string[] = [];
    for (let i = 1; i <= 9; i += 1) {
      allBns.push(`blue-bn-${i}`);
      allPls.push(`blue-pl-${i}`);
      allRegs.push(`blue-reg-1`.replace('1', String(i)));
    }
    for (const sel of ['所有营', '各营', '全体营']) {
      expect(ids(s, sel), sel).toEqual(allBns);
    }
    for (const sel of ['所有排', '各排', '全体排']) {
      expect(ids(s, sel), sel).toEqual(allPls);
    }
    for (const sel of ['所有团部', '各团部']) {
      expect(ids(s, sel), sel).toEqual(allRegs);
    }
    for (const sel of ['所有团', '各团']) {
      expect(ids(s, sel), sel).toEqual(allRegs);
    }
    for (const sel of ['所有师部', '各师部']) {
      expect(ids(s, sel), sel).toEqual(['blue-div-1', 'blue-div-2', 'blue-div-3']);
    }
    for (const sel of ['所有师', '各师']) {
      expect(ids(s, sel), sel).toEqual(['blue-div-1', 'blue-div-2', 'blue-div-3']);
    }

    const p = expectOk('令1师各排侦察C4区', s);
    expect(p.items[0].unitIds).toEqual(['blue-pl-1', 'blue-pl-2', 'blue-pl-3']);
    expect(p.items[0].unitNames).toEqual(['1师1营1排', '1师2营1排', '1师3营1排']);
    expect(p.items[0].summary).toBe('1师各排 → 侦察 C4区');
    expect(p.items[0].selectorText).toEqual(['1师各排']);
  });

  it('全军 / 所有部队（不含司令官）', () => {
    const s = fresh();
    const all = unitIdsOfSide(s, 'blue').filter((id) => id !== 'blue-cmd');
    for (const sel of ['全军', '所有部队', '全部部队', '所有单位', '全体单位', '各部']) {
      const got = ids(s, sel);
      expect(got, sel).toEqual(all);
      expect(got, sel).not.toContain('blue-cmd');
      expect(got, sel).toHaveLength(30);
    }
    const p = expectOk('全军向A5区进攻', s);
    expect(p.items[0].unitIds).toHaveLength(30);
    expect(p.items[0].unitNames).not.toContain('司令官');
  });

  it('多选择器合并为一条命令并去重', () => {
    const s = fresh();
    const p = expectOk('令2师3营、1师各部进攻A5区', s);
    expect(p.items).toHaveLength(1);
    const item = p.items[0];
    expect(item.selectorText).toEqual(['2师3营', '1师各部']);
    expect(item.unitIds).toHaveLength(11);
    expect(item.unitIds[0]).toBe('blue-bn-6');
    expect(item.unitIds).toContain('blue-div-1');
    expect(item.unitNames).toHaveLength(11);
    expect(item.unitNames[0]).toBe('2师3营');
    expect(item.summary).toBe('2师3营、1师各部 → 进攻 A5区');
    expect(item.clause).toBe('令2师3营、1师各部进攻A5区');

    for (const sep of ['、', '，', '和', '及', '与']) {
      const q = one(`令2师3营${sep}2师2营防守`, s);
      expect(q.selectorText, sep).toEqual(['2师3营', '2师2营']);
      expect(q.unitIds, sep).toEqual(['blue-bn-6', 'blue-bn-5']);
      expect(q.summary, sep).toBe('2师3营、2师2营 → 防守（原地）');
    }
    expect(one('令2师3营和1排防守', s).unitIds).toEqual(['blue-bn-6', 'blue-pl-1']);
    // 去重
    expect(one('令2师3营、2师3营防守', s).unitIds).toEqual(['blue-bn-6']);
    expect(one('令2师各部、2师3营防守', s).unitIds).toHaveLength(10);
  });

  it('非法番号报错并给出提示', () => {
    const s = fresh();
    const bad: Array<[string, string]> = [
      ['4师', '1–3 师'],
      ['10营', '1–9 营'],
      ['2师4营', '仅编有 3 个营'],
      ['2师4团', '仅编有 3 个团'],
      ['2师3团2营', '仅辖 1 个营'],
      ['2师3营2排', '仅辖 1 个排'],
      ['1师4排', '仅编有 3 个排'],
      ['所有连', '连级编制'],
      ['所有旅', '未识别'],
      ['2师3团1营2排', '仅辖 1 个排'],
      ['6营2排', '仅辖 1 个排'],
      ['某个不存在的东西', '未识别部队'],
    ];
    for (const [sel, hint] of bad) {
      const p = expectErr(`令${sel}防守`, s);
      expect(errText(p), sel).toContain(hint);
    }
    // 错误带 clause 与 index
    const p = expectErr('令2师3营防守；令4师防守', s);
    const e = p.errors.find((x) => x.index === 1);
    expect(e).toBeTruthy();
    expect(e!.clause).toBe('令4师防守');
    expect(e!.message).toContain('师级番号');
  });

  it('已歼灭单位：自动忽略；全灭报错', () => {
    const s = fresh();
    wipe(s, 'blue-bn-6');
    const p = expectErr('令2师3营进攻A5区', s);
    expect(errText(p)).toBe('该部队已无可用单位。');

    const mixed = one('令2师3营、2师2营进攻A5区', s);
    expect(mixed.unitIds).toEqual(['blue-bn-5']);
    expect(mixed.unitNames).toEqual(['2师2营']);
    expect(mixed.warnings.join('')).toContain('已忽略已歼灭单位：2师3营');

    const group = one('令2师各部防守', s);
    expect(group.unitIds).toHaveLength(9);
    expect(group.unitIds).not.toContain('blue-bn-6');
    expect(group.warnings.join('')).toContain('已忽略已歼灭单位：2师3营');

    // 全组被歼灭 → 报错
    for (const id of ['blue-bn-1', 'blue-bn-2', 'blue-bn-3']) wipe(s, id);
    expect(errText(expectErr('令1师各营进攻A5区', s))).toBe('该部队已无可用单位。');
  });

  it('打散单位：跳过并告警；全打散报错；收拢可接', () => {
    const s = fresh();
    const routed = s.units['blue-bn-6'];
    routed.state = 'routed';
    routed.posture = 'retreat';

    const all = expectErr('令2师3营进攻A5区', s);
    expect(errText(all)).toBe('所选部队已打散，需先令其收拢。');

    const mixed = one('令2师3营、2师2营进攻A5区', s);
    expect(mixed.unitIds).toEqual(['blue-bn-5']);
    expect(mixed.unitNames).toEqual(['2师2营']);
    expect(mixed.skippedRouted).toEqual(['2师3营']);
    expect(mixed.warnings.join('')).toContain('已跳过打散单位：2师3营（需先令其收拢）');

    // 整建制里混入打散单位 → 跳过
    const group = one('令2师各部防守', s);
    expect(group.unitIds).not.toContain('blue-bn-6');
    expect(group.unitIds).toHaveLength(9);
    expect(group.skippedRouted).toEqual(['2师3营']);

    // 收拢：打散单位可接，且不跳过
    const rally = one('令2师3营收拢', s);
    expect(rally.kind).toBe('rally');
    expect(rally.unitIds).toEqual(['blue-bn-6']);
    expect(rally.skippedRouted).toEqual([]);
    expect(rally.summary).toBe('2师3营 → 收拢');

    // 收拢 + 正常单位混编
    const mixedRally = one('令2师3营、2师2营收拢', s);
    expect(mixedRally.unitIds).toEqual(['blue-bn-6', 'blue-bn-5']);

    // 打散单位 + 全军：跳过
    const army = one('令全军防守', s);
    expect(army.unitIds).toHaveLength(29);
    expect(army.skippedRouted).toEqual(['2师3营']);

    // 提交时只给正常单位写订单
    const res = submitOk(s, '令2师3营、2师2营进攻A5区');
    expect(res.accepted).toEqual(['blue-bn-5']);
    expect(s.units['blue-bn-5'].order?.kind).toBe('attack');
    expect(s.units['blue-bn-6'].order).toBeNull();
  });
});

describe('解析：行动与目标', () => {
  it('进攻类关键词', () => {
    for (const w of ['进攻', '攻击', '突击', '强攻', '出击', '攻打', '歼击']) {
      const item = one(`令2师3营${w}A5区`);
      expect(item.kind, w).toBe('attack');
      expect(item.targetKey, w).toBe('A5');
      expect(item.targetSource, w).toBe('explicit');
    }
  });

  it('行进类关键词', () => {
    for (const w of ['行进', '移动', '开进', '前进', '行军', '机动', '转移', '开拔', '到达', '抵达']) {
      const item = one(`令2师3营${w}A5区`);
      expect(item.kind, w).toBe('move');
      expect(item.targetKey, w).toBe('A5');
      expect(item.summary, w).toBe('2师3营 → 行进 A5区');
    }
    const p = expectErr('令2师3营行进');
    expect(errText(p)).toContain('行进需要指定目标区域，例如：2师1营行进至A3区 / 前往A阵地。');
  });

  it('防守类关键词（可省略目标）与支援别名', () => {
    for (const w of ['防守', '防御', '驻守', '驻扎', '固守', '坚守', '守备']) {
      const inPlace = one(`令2师3营${w}`);
      expect(inPlace.kind, w).toBe('defend');
      expect(inPlace.target, w).toBeNull();
      expect(inPlace.targetSource, w).toBe('none');
      expect(inPlace.summary, w).toBe('2师3营 → 防守（原地）');
      const at = one(`令2师3营${w}A5区`);
      expect(at.kind, w).toBe('defend');
      expect(at.targetKey, w).toBe('A5');
      expect(at.targetSource, w).toBe('explicit');
      expect(at.summary, w).toBe('2师3营 → 防守 A5区');
    }
    for (const w of ['支援', '增援', '驰援', '援救']) {
      const at = one(`令2师3营${w}A5区`);
      expect(at.kind, w).toBe('defend');
      expect(at.targetKey, w).toBe('A5');
      const err = expectErr(`令2师3营${w}`);
      expect(errText(err), w).toContain('支援需要指定目标区域');
    }
  });

  it('待命类关键词（可省略目标）', () => {
    for (const w of ['待命', '待机', '原地待命', '停止', '停止前进', '停下']) {
      const inPlace = one(`令2师3营${w}`);
      expect(inPlace.kind, w).toBe('hold');
      expect(inPlace.target, w).toBeNull();
      expect(inPlace.targetSource, w).toBe('none');
      expect(inPlace.summary, w).toBe('2师3营 → 待命（原地）');
      // 目标在行动前/后都可
      const at = one(`令2师3营${w}A5区`);
      expect(at.kind, w).toBe('hold');
      expect(at.targetKey, w).toBe('A5');
      expect(at.summary, w).toBe('2师3营 → 待命 A5区');
    }
    // 停止前进不能被拆成“停止”+“前进”
    const stop = one('令2师3营停止前进');
    expect(stop.kind).toBe('hold');
    expect(stop.target).toBeNull();
  });

  it('侦察类关键词（必须指定目标）', () => {
    for (const w of ['侦察', '搜索', '探明', '侦查', '前出侦察']) {
      const item = one(`令1师各排${w}C4区`);
      expect(item.kind, w).toBe('recon');
      expect(item.targetKey, w).toBe('C4');
      expect(item.summary, w).toBe('1师各排 → 侦察 C4区');
      const err = expectErr(`令1师各排${w}`);
      expect(errText(err), w).toContain('侦察需要指定目标区域，例如：1排侦察C4区。');
    }
  });

  it('撤退 / 突围：无目标默认回己方基地 B6', () => {
    for (const w of ['撤退', '后撤', '撤回', '撤离', '退却']) {
      const item = one(`令2师3营${w}`);
      expect(item.kind, w).toBe('retreat');
      expect(item.targetKey, w).toBe('B6');
      expect(item.target, w).toEqual({ col: 1, row: 5 });
      expect(item.targetSource, w).toBe('base');
      expect(item.summary, w).toBe('2师3营 → 撤退（基地 B6区）');
      const at = one(`令2师3营${w}A5区`);
      expect(at.kind, w).toBe('retreat');
      expect(at.targetKey, w).toBe('A5');
      expect(at.targetSource, w).toBe('explicit');
      expect(at.summary, w).toBe('2师3营 → 撤退 A5区');
    }
    for (const w of ['突围', '突破']) {
      const item = one(`令2师3营${w}`);
      expect(item.kind, w).toBe('breakout');
      expect(item.targetKey, w).toBe('B6');
      expect(item.targetSource, w).toBe('base');
      expect(item.summary, w).toBe('2师3营 → 突围（基地 B6区）');
      const at = one(`令2师3营${w}A5区`);
      expect(at.kind, w).toBe('breakout');
      expect(at.targetKey, w).toBe('A5');
      expect(at.targetSource, w).toBe('explicit');
      expect(at.summary, w).toBe('2师3营 → 突围 A5区');
    }
  });

  it('收拢类关键词：禁止目标', () => {
    for (const w of ['收拢', '重整', '集结', '休整', '恢复']) {
      const item = one(`令2师3营${w}`);
      expect(item.kind, w).toBe('rally');
      expect(item.target, w).toBeNull();
      expect(item.targetSource, w).toBe('none');
      expect(item.summary, w).toBe('2师3营 → 收拢');
      const err = expectErr(`令2师3营${w}A5区`);
      expect(errText(err), w).toContain('收拢为原地行动，不能指定目标区域');
    }
  });

  it('自动选定进攻目标：距所选单位最近的当前探明敌人', () => {
    const s = fresh();
    s.observation.blue.detectedEnemyIds = ['red-bn-8', 'red-bn-9']; // 红 8营@G6、9营@G3
    // 7排@D7：到 G6 距离 3、到 G3 距离 4 → G6
    const a = one('令7排进攻', s);
    expect(a.kind).toBe('attack');
    expect(a.targetSource).toBe('auto');
    expect(a.targetKey).toBe('G6');
    expect(a.target).toEqual({ col: 6, row: 5 });
    expect(a.summary).toBe('7排 → 进攻 G6区（自动选定）');
    // 3排@D3：到 G6/G3 均为 3 → 并列取格键小者 G3
    const b = one('令3排进攻', s);
    expect(b.targetKey).toBe('G3');
    expect(b.targetSource).toBe('auto');
    // 仅探明一个敌人时选它
    s.observation.blue.detectedEnemyIds = ['red-bn-8'];
    expect(one('令3排进攻', s).targetKey).toBe('G6');
    // 未被探明的红方单位不参与自动目标
    s.observation.blue.detectedEnemyIds = [];
    const err = expectErr('令2师3营进攻', s);
    expect(errText(err)).toContain('当前未发现敌军，无法自动选定进攻目标');
    // 显式目标不受探明影响
    expect(one('令2师3营进攻G6区', s).targetSource).toBe('explicit');
  });

  it('强行军：急行/强行军/奔袭 与 N节点内', () => {
    for (const text of [
      '令2师3营急行至A5区',
      '令2师3营急行军至A5区',
      '令2师3营强行军至A5区',
      '令2师3营奔袭A5区',
      '令2师3营在1节点内到达A5区',
      '令2师3营1节点内到达A5区',
      '令2师3营在1节点内至A5区',
    ]) {
      const item = one(text);
      expect(item.kind, text).toBe('move');
      expect(item.targetKey, text).toBe('A5');
      expect(item.forced, text).toBe(true);
      expect(item.summary, text).toBe('2师3营 → 行进 A5区（强行军）');
      expect(item.warnings.join(''), text).toContain('强行军');
    }
    // N节点内 + 其它行动 → 保留该行动并 forced
    expect(one('令2师3营在1节点内进攻A5区')).toMatchObject({ kind: 'attack', forced: true, summary: '2师3营 → 进攻 A5区（强行军）' });
    expect(one('令2师3营在1节点内侦察C4区')).toMatchObject({ kind: 'recon', forced: true, summary: '2师3营 → 侦察 C4区（强行军）' });
    expect(one('令2师3营在1节点内防守A5区')).toMatchObject({ kind: 'defend', forced: true, targetKey: 'A5' });
    // 目标在强制行军前的写法
    const a = one('令1师各部1节点内到达B4区');
    expect(a.forced).toBe(true);
    expect(a.unitIds).toHaveLength(10);
    expect(a.targetKey).toBe('B4');
    const b = one('令2师各部至B4区在1节点内');
    expect(b.forced).toBe(true);
    expect(b.unitIds).toHaveLength(10);
    expect(b.targetKey).toBe('B4');
    // 1节点内但无目标 → 需要目标
    expect(errText(expectErr('令2师3营1节点内'))).toContain('行进需要指定目标区域');
  });

  it('提示：目标超出 1 节点机动范围 / 目标区域有敌军据守', () => {
    const s = fresh();
    const far = one('令2师3营行进至K7区', s);
    expect(far.warnings.join('')).toContain('目标超出 1 节点机动范围');
    const near = one('令2师1营行进至C3区', s);
    expect(near.warnings.join('')).not.toContain('目标超出 1 节点机动范围');

    // 探明敌军据守目标格：非进攻行动给出提示，进攻不提示
    s.observation.blue.detectedEnemyIds = ['red-bn-8'];
    s.units['red-bn-8'].cell = { col: 2, row: 4 }; // C5
    const warn = one('令2师3营行进至C5区', s);
    expect(warn.warnings.join('')).toContain('目标区域有敌军据守');
    const attack = one('令2师3营进攻C5区', s);
    expect(attack.warnings.join('')).not.toContain('目标区域有敌军据守');
  });

  it('错误：多行动、多目标、越界目标、缺行动/缺目标', () => {
    let p = expectErr('令2师3营进攻防守A5区');
    expect(errText(p)).toContain('一条命令只能包含一个行动');
    p = expectErr('令2师3营进攻A5区防守B4区');
    expect(errText(p)).toContain('一条命令只能包含一个行动');
    expect(errText(p)).toContain('一条命令只能指定一个目标区域');
    p = expectErr('令2师3营进攻A5区B4区');
    expect(errText(p)).toContain('一条命令只能指定一个目标区域');
    expect(errText(p)).toContain('A5区、B4区');

    p = expectErr('令2师3营进攻A8区');
    expect(errText(p)).toContain('目标区域 A8 超出战场范围（A1–K7）');
    p = expectErr('令2师3营进攻L5区');
    expect(errText(p)).toContain('超出战场范围');
    p = expectErr('令2师3营进攻A0区');
    expect(errText(p)).toContain('超出战场范围');

    p = expectErr('令2师3营');
    expect(errText(p)).toContain('未指定行动和目标区域，例如：2师3营进攻A5区。');
    p = expectErr('令2师3营到');
    // “到”为连接词，无目标无行动
    expect(errText(p)).toContain('未指定行动和目标区域');
    // 只有目标 → 默认行进
    expect(one('令2师3营A5区').kind).toBe('move');
  });

  it('错误：缺选择器（不默认全军）', () => {
    for (const text of ['向A5区进攻', '进攻A5区', '防守A5区', '侦察C4区', '撤退', '全军']) {
      if (text === '全军') continue;
      const p = expectErr(text);
      expect(errText(p), text).toContain('未指定部队，例如：2师3营向A5区进攻。');
    }
    expect(one('全军向A5区进攻').unitIds).toHaveLength(30);
    expect(one('2师3营向A5区进攻').unitIds).toEqual(['blue-bn-6']);
    expect(one('全军防守').unitIds).toHaveLength(30);
  });
});

describe('预览与提交（原子性、不修改状态）', () => {
  it('preview 不修改 state（含自动目标/打散/错误场景）', () => {
    const s = fresh();
    s.observation.blue.detectedEnemyIds = ['red-bn-8', 'red-bn-9'];
    s.units['blue-bn-6'].state = 'routed';
    const before = JSON.stringify(s);
    previewCommand(s, '令2师3营、2师2营进攻');
    previewCommand(s, '令2师各部行进至B4区；令全军侦察C4区；令4师进攻A5区');
    previewCommand(s, '令');
    previewCommand(s, '令2师3营进攻A5区（战斗力降为65%）');
    expect(JSON.stringify(s)).toBe(before);
  });

  it('有错误时原子拒绝：不写任何订单、accepted 为空', () => {
    const s = fresh();
    const before = JSON.stringify(s);
    // 第 1 条合法、第 2 条非法番号
    const r1 = submitCommand(s, '令2师1营行进至A3区；令4师进攻A5区');
    expect(r1.ok).toBe(false);
    expect(r1.accepted).toEqual([]);
    expect(r1.items).toHaveLength(1);
    expect(r1.items[0].unitIds).toEqual(['blue-bn-4']);
    expect(r1.errors).toHaveLength(1);
    expect(r1.errors[0].index).toBe(1);
    expect(r1.message).toContain('命令未下达');
    expect(r1.message).toContain('师级番号');
    expect(s.units['blue-bn-4'].order).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
    // 合法 + 自动目标无接触
    const r2 = submitCommand(s, '令2师1营行进至A3区；令2师3营进攻');
    expect(r2.ok).toBe(false);
    expect(r2.accepted).toEqual([]);
    expect(s.units['blue-bn-4'].order).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
    // 多行动错误同样原子拒绝
    const r3 = submitCommand(s, '令2师1营行进至A3区；令2师3营进攻防守A5区');
    expect(r3.ok).toBe(false);
    expect(r3.accepted).toEqual([]);
    expect(s.units['blue-bn-4'].order).toBeNull();
  });

  it('成功提交：写订单/姿态、batchId、batchSize、accepted、message', () => {
    const s = fresh();
    const r = submitOk(s, '令2师3营进攻A5区');
    expect(r.ok).toBe(true);
    expect(r.accepted).toEqual(['blue-bn-6']);
    expect(r.message).toBe('命令已下达：2师3营 → 进攻 A5区。');
    const u = s.units['blue-bn-6'];
    expect(u.order).toMatchObject({
      kind: 'attack',
      target: { col: 0, row: 4 },
      targetKey: 'A5',
      forced: false,
      issuedNode: 0,
      status: 'active',
      batchSize: 1,
    });
    expect(u.posture).toBe('attack');
    expect(s.nextBatchId).toBe(2);
    // 订单写入后位置/兵力不变（移动在下一节点）
    expect(u.cell).toEqual({ col: 2, row: 5 });
    expect(u.strength).toBe(400);

    // 多子句、多选择器
    const r2 = submitOk(s, '令2师3营、2师2营进攻A5区；令3师各部防守');
    expect(r2.accepted).toHaveLength(12);
    expect(r2.items).toHaveLength(2);
    expect(r2.message).toBe('已下达 2 条命令，涉及 12 个单位。');
    expect(r2.items[0].summary).toBe('2师3营、2师2营 → 进攻 A5区');
    expect(r2.items[1].summary).toBe('3师各部 → 防守（原地）');
    const bn6 = s.units['blue-bn-6'];
    const bn5 = s.units['blue-bn-5'];
    expect(bn6.order?.batchId).toBe(bn5.order?.batchId);
    expect(bn6.order?.batchSize).toBe(2);
    expect(bn5.order?.batchSize).toBe(2);
    expect(s.units['blue-div-3'].order?.kind).toBe('defend');
    expect(s.units['blue-div-3'].order?.target).toBeNull();
    expect(s.units['blue-div-3'].order?.batchSize).toBe(10);
    expect(s.units['blue-div-3'].order?.batchId).not.toBe(bn6.order?.batchId);
    expect(s.units['blue-div-3'].posture).toBe('defend');
    expect(s.nextBatchId).toBe(4);
  });

  it('新订单覆盖旧订单：旧 active 订单标记为 cancelled', () => {
    const s = fresh();
    submitOk(s, '令2师3营进攻A5区');
    const first = s.units['blue-bn-6'].order!;
    expect(first.status).toBe('active');
    submitOk(s, '令2师3营撤退');
    const second = s.units['blue-bn-6'].order!;
    expect(first.status).toBe('cancelled');
    expect(second.kind).toBe('retreat');
    expect(second.targetKey).toBe('B6');
    expect(s.units['blue-bn-6'].posture).toBe('retreat');
  });

  it('战斗结束后拒绝下达/预览命令', () => {
    const s = quietState({ durationSec: 4 });
    advanceN(s, 1);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('time');
    const before = JSON.stringify(s);
    const p = previewCommand(s, '令2师3营进攻A5区');
    expect(p.ok).toBe(false);
    expect(p.errors[0].message).toBe('战斗已结束，无法下达命令。');
    const r = submitCommand(s, '令2师3营进攻A5区');
    expect(r.ok).toBe(false);
    expect(r.accepted).toEqual([]);
    expect(r.message).toBe('战斗已结束，无法下达命令。');
    expect(r.errors[0].message).toBe('战斗已结束，无法下达命令。');
    expect(JSON.stringify(s)).toBe(before);
  });
});

function unitIdsOfSide(state: GameState, side: 'blue' | 'red'): string[] {
  return state.unitIds.filter((id) => state.units[id].side === side);
}
