/**
 * 战争模拟器 · 中文命令解析（纯解析 + 选择器解析）
 *
 * 输入玩家/测试的中文命令文本，输出结构化的子句（clause）：
 *   - 行动 kind、目标坐标、目标来源、是否强行军
 *   - 选择器文本与解析出的单位 id（不过滤已歼灭/打散，由 orders.ts 统一过滤）
 *   - 结构错误与选择器错误
 *
 * 本文件只依赖 scenario.ts 与 types.ts，不修改任何 state。
 */
import type { CellKey, Coord, GameState, OrderKind, Side } from './types';
import {
  allCellKeys,
  COLS,
  coordToKey,
  keyToCoord,
  MAP_COLS,
  MAP_ROWS,
  postById,
  unitIdsForSide,
} from './scenario';

// ---------------------------------------------------------------------------
// 文本归一化
// ---------------------------------------------------------------------------

/** 全角 → 半角（含标点），全角空格 → 普通空格。 */
function toHalfWidth(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code === 0x3000) {
      out += ' ';
    } else if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0);
    } else {
      out += ch;
    }
  }
  return out;
}

/** 中文数字（1–99）→ 阿拉伯数字；无法识别返回 null。 */
function chineseToNumber(s: string): number | null {
  const digits: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  let total = 0;
  let current = 0;
  let sawAny = false;
  for (const ch of s) {
    if (ch === '十') {
      sawAny = true;
      total += (current === 0 ? 1 : current) * 10;
      current = 0;
    } else if (digits[ch] !== undefined) {
      sawAny = true;
      current = digits[ch];
    } else {
      return null;
    }
  }
  if (!sawAny) return null;
  return total + current;
}

/** 把紧邻编制/数量词的中文数字转成阿拉伯数字（如 二师三营 → 2师3营，第七排 → 7排）。 */
function normalizeChineseNumbers(text: string): string {
  let out = text.replace(/第([一二三四五六七八九十]+)/g, (_m, cn: string) => {
    const n = chineseToNumber(cn);
    return n === null ? _m : String(n);
  });
  out = out.replace(/([一二三四五六七八九十]+)(?=师|团|营|排|连|旅|部|个|节点|号)/g, (_m, cn: string) => {
    const n = chineseToNumber(cn);
    return n === null ? _m : String(n);
  });
  return out;
}

/** 归一化单条子句（不切分）：全角→半角、大写、去空白、坐标连字符、中文数字。 */
function normalizeClause(text: string): string {
  let s = toHalfWidth(text);
  s = s.replace(/\r/g, '');
  s = s.toUpperCase();
  s = s.replace(/[ \t\u00a0]+/g, '');
  // A-5 / A—5 / A_5 → A5
  s = s.replace(/([A-Z])[-—–_](\d)/g, '$1$2');
  s = normalizeChineseNumbers(s);
  return s;
}

const COMMAND_PREFIXES = [
  '再令',
  '传令',
  '电令',
  '命令',
  '派遣',
  '然后',
  '令',
  '让',
  '请',
  '派',
  '调',
  '着',
  '给',
];

/** 反复剥离子句开头的命令前缀（令/命令/让/请/派/调/着/给/传令/电令/再令/然后…）。 */
export function stripCommandPrefixes(text: string): string {
  let out = text;
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of COMMAND_PREFIXES) {
      if (out.startsWith(p)) {
        out = out.slice(p.length);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * 归一化整段命令文本并切成子句。
 * 分隔符：；;。换行；以及后接命令前缀的逗号（如 "…，令…" / "…，然后…"）。
 */
export function splitCommandClauses(text: string): string[] {
  let s = toHalfWidth(text);
  s = s.replace(/\r\n?/g, '\n');
  s = s.toUpperCase();
  s = s.replace(/[ \t\u00a0]+/g, '');
  s = s.replace(/([A-Z])[-—–_](\d)/g, '$1$2');
  s = normalizeChineseNumbers(s);
  // 逗号后紧跟命令前缀 → 新命令
  s = s.replace(/(?<=,)(?=(?:再令|传令|电令|命令|派遣|然后|令|让|请|派|调|着|给))/g, '\n');
  const raw = s.split(/[\n;。]/);
  const clauses: string[] = [];
  for (const part of raw) {
    const c = part.trim();
    if (c) clauses.push(c);
  }
  return clauses;
}

// ---------------------------------------------------------------------------
// 行动关键词
// ---------------------------------------------------------------------------

interface ActionKeyword {
  word: string;
  kind: OrderKind;
  strong?: boolean;
  support?: boolean;
}

const ACTION_KEYWORDS: ActionKeyword[] = ([
  // 更长、更具体的先匹配
  { word: '停止前进', kind: 'hold' },
  { word: '原地待命', kind: 'hold' },
  { word: '原地待机', kind: 'hold' },
  { word: '前出侦察', kind: 'recon' },
  { word: '急行军', kind: 'move', strong: true },
  { word: '强行军', kind: 'move', strong: true },
  { word: '进攻', kind: 'attack' },
  { word: '攻击', kind: 'attack' },
  { word: '突击', kind: 'attack' },
  { word: '强攻', kind: 'attack' },
  { word: '出击', kind: 'attack' },
  { word: '攻打', kind: 'attack' },
  { word: '歼击', kind: 'attack' },
  { word: '行进', kind: 'move' },
  { word: '移动', kind: 'move' },
  { word: '开进', kind: 'move' },
  { word: '前进', kind: 'move' },
  { word: '行军', kind: 'move' },
  { word: '机动', kind: 'move' },
  { word: '转移', kind: 'move' },
  { word: '开拔', kind: 'move' },
  { word: '到达', kind: 'move' },
  { word: '抵达', kind: 'move' },
  { word: '前往', kind: 'move' },
  { word: '开往', kind: 'move' },
  { word: '赶往', kind: 'move' },
  { word: '奔赴', kind: 'move' },
  { word: '去', kind: 'move' },
  { word: '赴', kind: 'move' },
  { word: '防守', kind: 'defend' },
  { word: '防御', kind: 'defend' },
  { word: '驻守', kind: 'defend' },
  { word: '驻扎', kind: 'defend' },
  { word: '固守', kind: 'defend' },
  { word: '坚守', kind: 'defend' },
  { word: '守备', kind: 'defend' },
  { word: '支援', kind: 'defend', support: true },
  { word: '增援', kind: 'defend', support: true },
  { word: '驰援', kind: 'defend', support: true },
  { word: '援救', kind: 'defend', support: true },
  { word: '待命', kind: 'hold' },
  { word: '待机', kind: 'hold' },
  { word: '停止', kind: 'hold' },
  { word: '停下', kind: 'hold' },
  { word: '侦察', kind: 'recon' },
  { word: '搜索', kind: 'recon' },
  { word: '探明', kind: 'recon' },
  { word: '侦查', kind: 'recon' },
  { word: '撤退', kind: 'retreat' },
  { word: '后撤', kind: 'retreat' },
  { word: '撤回', kind: 'retreat' },
  { word: '撤离', kind: 'retreat' },
  { word: '退却', kind: 'retreat' },
  { word: '突围', kind: 'breakout' },
  { word: '突破', kind: 'breakout' },
  { word: '收拢', kind: 'rally' },
  { word: '重整', kind: 'rally' },
  { word: '集结', kind: 'rally' },
  { word: '休整', kind: 'rally' },
  { word: '恢复', kind: 'rally' },
  { word: '急行', kind: 'move', strong: true },
  { word: '奔袭', kind: 'move', strong: true },
] satisfies ActionKeyword[]).sort((a, b) => b.word.length - a.word.length);

/** 全部行动关键词（供命令自动补全的“是否已开始写行动”判断复用）。 */
export const ACTION_WORDS: readonly string[] = ACTION_KEYWORDS.map((kw) => kw.word);

const TARGET_CONNECTORS =
  /(?:前往|目标|坐标|地点|位置|向|往|至|到|于|在|的|区|点|格|域)/g;

const TARGET_TOKEN_RE = /([A-Z])(\d{1,2})(?:区|点|格|域)?/g;

/**
 * 阵地目标：`A阵地 / A点 / A集结地`。
 * 其后紧跟“全部/各部/全体/所有”时不当作目标（那是 A集团 的选择器写法，如 `A阵地全部转移到B阵地`）。
 */
const POST_TARGET_RE = /([A-D])(?:阵地|点|集结地|集结点)(?!(?:全部|各部|全体|所有))/g;

/** 阵地集团选择器：`C集团 / C集团全部 / C阵地全部 / C点各部` 等。 */
const POST_GROUP_RE = /^([A-D])(?:集团|阵地|点)(?:全部|各部|全体|所有单位|所有部队|全部单位|全部部队)?$/;

/** 解析阵地集团选择器（依赖当前站位：选中该阵地格上的我方存活单位）。非阵地写法返回 null。 */
function resolvePostGroup(
  state: GameState | undefined,
  side: Side,
  token: string,
): SelectorResolution | null {
  const m = POST_GROUP_RE.exec(token);
  if (!m) return null;
  if (!state) return { unitIds: [], error: `无法解析“${token}”：缺少战场状态。` };
  const post = postById(m[1]);
  if (!post) return { unitIds: [], error: `未识别阵地“${token}”；地图上只有 A、B、C、D 四处阵地。` };
  const unitIds = state.unitIds.filter((id) => {
    const u = state.units[id];
    return Boolean(u) && u.side === side && u.strength > 0 && u.cell.col === post.cell.col && u.cell.row === post.cell.row;
  });
  if (unitIds.length === 0) {
    return { unitIds: [], error: `${post.name}当前没有我方单位可指挥。先把部队调到 ${post.name}，或用部队番号直接下令。` };
  }
  return { unitIds };
}

// ---------------------------------------------------------------------------
// 选择器解析
// ---------------------------------------------------------------------------

export interface SelectorResolution {
  unitIds: string[];
  error?: string;
}

interface SelectorContext {
  side: Side;
}

const ALL_ARMY_RE = /^(?:全军|各部|(?:所有|全部|全体)(?:部队|单位))$/;
const TYPE_GROUP_RE = /^(?:所有|全部|全体|各)(师部|师|团部|团|营部|营|排)$/;
const DIV_ALL_RE = /^([1-3])师(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;
const DIV_GROUP_RE = /^([1-3])师(?:各|所有|全部|全体)(师部|师|团部|团|营部|营|排)$/;
const GLOBAL_REG_ALL_RE = /^([1-9])团(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;
const DIV_REG_ALL_RE = /^([1-3])师([1-3])团(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;
const GLOBAL_BN_ALL_RE = /^([1-9])营(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;
const DIV_BN_ALL_RE = /^([1-3])师([1-3])营(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;
const DIV_REG_BN_ALL_RE = /^([1-3])师([1-3])团([1-9])营(?:各部|全体|全部|所有单位|所有部队|全部单位|全部部队)$/;

const uid = (side: Side, kind: 'cmd' | 'div' | 'reg' | 'bn' | 'pl', n?: number): string =>
  n === undefined ? `${side}-${kind}` : `${side}-${kind}-${n}`;

function regIds(side: Side, reg: number): string[] {
  return [uid(side, 'reg', reg), uid(side, 'bn', reg), uid(side, 'pl', reg)];
}

function bnIds(side: Side, bn: number): string[] {
  return [uid(side, 'bn', bn), uid(side, 'pl', bn)];
}

function divisionAllIds(side: Side, division: number): string[] {
  const base = (division - 1) * 3;
  const regs: string[] = [];
  const bns: string[] = [];
  const pls: string[] = [];
  for (let local = 1; local <= 3; local += 1) {
    regs.push(uid(side, 'reg', base + local));
    bns.push(uid(side, 'bn', base + local));
    pls.push(uid(side, 'pl', base + local));
  }
  return [uid(side, 'div', division), ...regs, ...bns, ...pls];
}

function divisionGroupIds(side: Side, division: number, kind: string): string[] {
  const base = (division - 1) * 3;
  const out: string[] = [];
  for (let local = 1; local <= 3; local += 1) {
    const n = base + local;
    if (kind === '师部' || kind === '师') out.push(uid(side, 'div', division));
    else if (kind === '团部' || kind === '团') out.push(uid(side, 'reg', n));
    else if (kind === '营部' || kind === '营') out.push(uid(side, 'bn', n));
    else if (kind === '排') out.push(uid(side, 'pl', n));
  }
  return out;
}

function allArmyIds(side: Side): string[] {
  return unitIdsForSide(side).filter((id) => id !== uid(side, 'cmd'));
}

function typeGroupIds(side: Side, kind: string): string[] {
  const out: string[] = [];
  for (let i = 1; i <= 9; i += 1) {
    if (kind === '师部' || kind === '师') {
      if (i <= 3) out.push(uid(side, 'div', i));
    } else if (kind === '团部' || kind === '团') out.push(uid(side, 'reg', i));
    else if (kind === '营部' || kind === '营') out.push(uid(side, 'bn', i));
    else if (kind === '排') out.push(uid(side, 'pl', i));
  }
  return out;
}

function diagBadSelector(token: string): string {
  // 编制越界 / 不存在的相对番号给出可操作提示
  let m = /^(\d+)师部?$/.exec(token);
  if (m) return `师级番号“${token}”超出编制：全军仅编有 1–3 师（如 2师部）。`;
  m = /^(\d+)团部?$/.exec(token);
  if (m) return `团级番号“${token}”超出编制：全军仅编有 1–9 团（如 6团部）。`;
  m = /^(\d+)营部?$/.exec(token);
  if (m) return `营级番号“${token}”超出编制：全军仅编有 1–9 营（如 6营）。`;
  m = /^(\d+)排$/.exec(token);
  if (m) return `排级番号“${token}”超出编制：全军仅编有 1–9 排（如 6排）。`;
  m = /^([1-3])师(\d+)团部?$/.exec(token);
  if (m) return `${m[1]}师仅编有 3 个团（1–3团），没有${m[2]}团。`;
  m = /^([1-3])师(\d+)营部?$/.exec(token);
  if (m) return `${m[1]}师仅编有 3 个营（1–3营），没有${m[2]}营。`;
  m = /^([1-3])师(\d+)排$/.exec(token);
  if (m) return `${m[1]}师仅编有 3 个排（1–3排），没有${m[2]}排。`;
  m = /^([1-3])师([1-3])团(\d+)营(\d+)排$/.exec(token);
  if (m) {
    if (m[3] !== '1') return `${m[1]}师${m[2]}团仅辖 1 个营（1营），没有${m[3]}营。`;
    return `${m[1]}师${m[2]}团1营仅辖 1 个排（1排），没有${m[4]}排。`;
  }
  m = /^([1-3])师([1-3])团(\d+)营部?$/.exec(token);
  if (m) return `${m[1]}师${m[2]}团仅辖 1 个营（1营），没有${m[3]}营。`;
  m = /^([1-3])师([1-3])营(\d+)排$/.exec(token);
  if (m) return `${m[1]}师${m[2]}营仅辖 1 个排（1排），没有${m[3]}排。`;
  m = /^(\d+)营(\d+)排$/.exec(token);
  if (m) return `${m[1]}营仅辖 1 个排（1排），没有${m[2]}排。`;
  if (/(?:所有|全部|全体|各)连/.test(token)) {
    return `未识别“${token}”：战场上没有连级编制。可用：所有营、所有排、所有团部、所有师部、全军。`;
  }
  if (/^[A-Z](?:阵地|点|集结地|集结点)/.test(token)) {
    return `未识别阵地“${token}”。地图上只有 A、B、C、D 四处阵地（如向B阵地移动）；指挥阵地上的部队请写“C集团”。`;
  }
  if (/(?:所有|全部|全体|各)/.test(token)) {
    return `未识别“${token}”。可用：所有营、所有排、所有团部、所有师部、全军。`;
  }
  return `未识别部队“${token}”。可用：2师3营、2师3团1营、2师各部、1师各排、所有营、全军等。`;
}

/**
 * 解析单个选择器表达式为规范顺序的单位 id 列表（含已歼灭/打散，由调用方过滤）。
 * 优先级：复杂相对番号 → 整建制 → 类型组 → 简单番号。
 */
export function resolveSelector(token: string, side: Side = 'blue'): SelectorResolution {
  const ctx: SelectorContext = { side };
  const t = token.trim();
  if (!t) return { unitIds: [], error: '选择器为空。' };

  // 指挥机关
  if (t === '司令官' || t === '指挥官' || t === '司令' || t === '司令部' || t === '指挥所' || t === '总指挥') {
    return { unitIds: [uid(ctx.side, 'cmd')] };
  }

  // 全军
  if (ALL_ARMY_RE.test(t)) {
    return { unitIds: allArmyIds(ctx.side) };
  }

  let m: RegExpExecArray | null;

  // 整建制：师
  m = DIV_ALL_RE.exec(t);
  if (m) return { unitIds: divisionAllIds(ctx.side, Number(m[1])) };

  // 师内类型组：1师各营 / 1师所有团部 / 1师各排
  m = DIV_GROUP_RE.exec(t);
  if (m) return { unitIds: divisionGroupIds(ctx.side, Number(m[1]), m[2]) };

  // 整建制：团（全局）
  m = GLOBAL_REG_ALL_RE.exec(t);
  if (m) return { unitIds: regIds(ctx.side, Number(m[1])) };

  // 整建制：团（师内相对）
  m = DIV_REG_ALL_RE.exec(t);
  if (m) {
    const d = Number(m[1]);
    const local = Number(m[2]);
    return { unitIds: regIds(ctx.side, (d - 1) * 3 + local) };
  }

  // 整建制：营（全局）
  m = GLOBAL_BN_ALL_RE.exec(t);
  if (m) return { unitIds: bnIds(ctx.side, Number(m[1])) };

  // 整建制：营（师内相对）
  m = DIV_BN_ALL_RE.exec(t);
  if (m) {
    const d = Number(m[1]);
    const local = Number(m[2]);
    return { unitIds: bnIds(ctx.side, (d - 1) * 3 + local) };
  }

  // 整建制：营（师团内相对）
  m = DIV_REG_BN_ALL_RE.exec(t);
  if (m) {
    const d = Number(m[1]);
    const localReg = Number(m[2]);
    const localBn = Number(m[3]);
    if (localBn !== 1) {
      return { unitIds: [], error: `${d}师${localReg}团仅辖 1 个营（1营），没有${localBn}营。` };
    }
    return { unitIds: bnIds(ctx.side, (d - 1) * 3 + localReg) };
  }

  // 全局类型组：所有营 / 各排 / 所有团部 / 所有师部 …
  m = TYPE_GROUP_RE.exec(t);
  if (m) return { unitIds: typeGroupIds(ctx.side, m[1]) };

  // 单单位：排（师团营排）
  m = /^([1-3])师([1-3])团(\d+)营(\d+)排$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const localReg = Number(m[2]);
    const localBn = Number(m[3]);
    const localPl = Number(m[4]);
    if (localBn !== 1) return { unitIds: [], error: `${d}师${localReg}团仅辖 1 个营（1营），没有${localBn}营。` };
    if (localPl !== 1) return { unitIds: [], error: `${d}师${localReg}团1营仅辖 1 个排（1排），没有${localPl}排。` };
    return { unitIds: [uid(ctx.side, 'pl', (d - 1) * 3 + localReg)] };
  }
  // 单单位：排（师营排），如 2师3营1排 / 2师3营排
  m = /^([1-3])师([1-3])营排$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const localBn = Number(m[2]);
    return { unitIds: [uid(ctx.side, 'pl', (d - 1) * 3 + localBn)] };
  }
  m = /^([1-3])师([1-3])营(\d+)排$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const localBn = Number(m[2]);
    const localPl = Number(m[3]);
    if (localPl !== 1) return { unitIds: [], error: `${d}师${localBn}营仅辖 1 个排（1排），没有${localPl}排。` };
    return { unitIds: [uid(ctx.side, 'pl', (d - 1) * 3 + localBn)] };
  }
  // 单单位：排（营排），如 6营1排
  m = /^(\d+)营(\d+)排$/.exec(t);
  if (m) {
    const bn = Number(m[1]);
    const localPl = Number(m[2]);
    if (localPl !== 1) return { unitIds: [], error: `${bn}营仅辖 1 个排（1排），没有${localPl}排。` };
    if (bn < 1 || bn > 9) return { unitIds: [], error: `营级番号“${t}”超出编制：全军仅编有 1–9 营。` };
    return { unitIds: [uid(ctx.side, 'pl', bn)] };
  }
  // 单单位：排（师内相对），如 2师3排 → 6排
  m = /^([1-3])师([1-3])排$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const local = Number(m[2]);
    return { unitIds: [uid(ctx.side, 'pl', (d - 1) * 3 + local)] };
  }
  // 单单位：团（师团内相对），如 2师3团 / 2师3团部 → 6团部
  m = /^([1-3])师([1-3])团部?$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const local = Number(m[2]);
    return { unitIds: [uid(ctx.side, 'reg', (d - 1) * 3 + local)] };
  }
  // 单单位：营（师团内相对），如 2师3团1营 → 6营
  m = /^([1-3])师([1-3])团(\d+)营部?$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const localReg = Number(m[2]);
    const localBn = Number(m[3]);
    if (localBn !== 1) return { unitIds: [], error: `${d}师${localReg}团仅辖 1 个营（1营），没有${localBn}营。` };
    return { unitIds: [uid(ctx.side, 'bn', (d - 1) * 3 + localReg)] };
  }
  // 单单位：营（师营内相对），如 2师3营 / 2师3营部 → 6营
  m = /^([1-3])师([1-3])营部?$/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const local = Number(m[2]);
    return { unitIds: [uid(ctx.side, 'bn', (d - 1) * 3 + local)] };
  }
  // 单单位：师部，如 2师 / 2师部
  m = /^([1-3])师部?$/.exec(t);
  if (m) return { unitIds: [uid(ctx.side, 'div', Number(m[1]))] };

  // 单单位：全局番号
  m = /^([1-9])团部?$/.exec(t);
  if (m) return { unitIds: [uid(ctx.side, 'reg', Number(m[1]))] };
  m = /^([1-9])营部?$/.exec(t);
  if (m) return { unitIds: [uid(ctx.side, 'bn', Number(m[1]))] };
  m = /^([1-9])排$/.exec(t);
  if (m) return { unitIds: [uid(ctx.side, 'pl', Number(m[1]))] };

  return { unitIds: [], error: diagBadSelector(t) };
}

// ---------------------------------------------------------------------------
// 子句解析
// ---------------------------------------------------------------------------

export type TargetSource = 'explicit' | 'auto' | 'base' | 'none';

export interface ParsedClause {
  index: number;
  /** 归一化后的子句原文（含前缀，供错误/预览显示） */
  clause: string;
  /** 行动；无法确定时为 null */
  kind: OrderKind | null;
  /** 显式目标坐标（auto/base 由 orders 解析） */
  target: Coord | null;
  targetKey: CellKey | null;
  targetSource: TargetSource;
  forced: boolean;
  support: boolean;
  /** 解析出的选择器（规范化后）；为空表示缺省（由 orders 决定缺省语义） */
  selectorTokens: string[];
  /** 选择器解析出的单位 id（含已歼灭/打散），按选择器顺序去重 */
  selectorUnitIds: string[];
  /** 选择器相关的错误 */
  selectorErrors: string[];
  /** 结构 + 选择器错误 */
  errors: string[];
  warnings: string[];
}

/** 解析单条已切分的子句（不修改 state；state 仅用于解析“C集团”等依赖当前站位的阵地集团）。 */
export function parseClause(
  rawClause: string,
  index: number,
  side: Side = 'blue',
  state?: GameState,
): ParsedClause {
  const clause = normalizeClause(rawClause);
  const errors: string[] = [];
  const selectorErrors: string[] = [];
  const warnings: string[] = [];

  const base: ParsedClause = {
    index,
    clause,
    kind: null,
    target: null,
    targetKey: null,
    targetSource: 'none',
    forced: false,
    support: false,
    selectorTokens: [],
    selectorUnitIds: [],
    selectorErrors,
    errors,
    warnings,
  };

  // 1. 去前缀
  let work = stripCommandPrefixes(clause);
  // 2. 去括号（保留内容，如 （急行军） / （战斗力降为65%））
  work = work.replace(/[（）()]/g, '');
  // 3. 强制行军 / N 节点内
  let forced = false;
  work = work.replace(/在?(\d+)个?节点内(?:到达|抵达|赶到)?/g, () => {
    forced = true;
    return ',';
  });
  // 4. 忽略无关说明文字，如 “战斗力降为65%”
  work = work.replace(/(?:战斗力?|战力)(?:降为|降至|下降到|下降至|降低到|降低至|下降为|降低为)\d+%?/g, '');

  if (!work.replace(/[,、;]/g, '')) {
    errors.push('命令不完整，例如：2师3营进攻A5区。');
    return base;
  }

  // 5. 扫描行动关键词（最长匹配，移除后以逗号占位避免拼接）
  const kinds: OrderKind[] = [];
  let support = false;
  let cleaned = '';
  {
    let i = 0;
    while (i < work.length) {
      let matched: ActionKeyword | null = null;
      for (const kw of ACTION_KEYWORDS) {
        if (work.startsWith(kw.word, i)) {
          matched = kw;
          break;
        }
      }
      if (matched) {
        kinds.push(matched.kind);
        if (matched.strong) forced = true;
        if (matched.support) support = true;
        cleaned += ',';
        i += matched.word.length;
      } else {
        cleaned += work[i];
        i += 1;
      }
    }
  }
  work = cleaned;

  // 6. 提取目标：先识别 A–D 阵地（A阵地 / A点），再识别坐标（A5区）
  const validTargets: Coord[] = [];
  const seenTargetKeys = new Set<CellKey>();
  let invalidTarget = false;
  work = work.replace(POST_TARGET_RE, (_whole, id: string) => {
    const post = postById(id);
    if (!post) {
      invalidTarget = true;
      errors.push(`未知阵地“${id}阵地”；地图上只有 A、B、C、D 四处阵地。`);
      return ',';
    }
    const c = { col: post.cell.col, row: post.cell.row };
    const key = coordToKey(c);
    if (!seenTargetKeys.has(key)) {
      seenTargetKeys.add(key);
      validTargets.push(c);
    }
    return ',';
  });

  work = work.replace(TARGET_TOKEN_RE, (_whole, letter: string, digits: string) => {
    const col = COLS.indexOf(letter);
    const row = Number(digits) - 1;
    const ok = col >= 0 && col < MAP_COLS && row >= 0 && row < MAP_ROWS;
    if (!ok) {
      invalidTarget = true;
      errors.push(`目标区域 ${letter}${digits} 超出战场范围（A1–K7）。`);
      return ',';
    }
    const c = { col, row };
    const key = coordToKey(c);
    if (!seenTargetKeys.has(key)) {
      seenTargetKeys.add(key);
      validTargets.push(c);
    }
    return ',';
  });

  let target: Coord | null = null;
  if (validTargets.length > 1) {
    errors.push(
      `一条命令只能指定一个目标区域（发现 ${validTargets.map((c) => `${coordToKey(c)}区`).join('、')}）。`,
    );
  } else if (validTargets.length === 1) {
    target = validTargets[0];
  }
  if (invalidTarget && validTargets.length > 1) {
    // 错误已记录，无需额外信息
  }

  // 7. 清理连接词与目标后缀，得到选择器文本
  let selectorRaw = work.replace(TARGET_CONNECTORS, '');
  selectorRaw = selectorRaw.replace(/以及/g, ',');
  selectorRaw = selectorRaw.replace(/[!！?？]/g, '');
  const selectorTokens = selectorRaw
    .split(/[、,和及与]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  // 8. 选择器解析
  const resolvedIds: string[] = [];
  const seenIds = new Set<string>();
  for (const token of selectorTokens) {
    const res = resolvePostGroup(state, side, token) ?? resolveSelector(token, side);
    if (res.error) {
      selectorErrors.push(res.error);
      errors.push(res.error);
      continue;
    }
    for (const id of res.unitIds) {
      if (!seenIds.has(id)) {
        seenIds.add(id);
        resolvedIds.push(id);
      }
    }
  }

  if (selectorTokens.length === 0) {
    errors.push('未指定部队，例如：2师3营向A5区进攻。');
  }

  // 9. 行动数量与结构判定
  const uniqueKinds = Array.from(new Set(kinds));
  let kind: OrderKind | null = null;
  if (uniqueKinds.length > 1) {
    errors.push('一条命令只能包含一个行动。');
  } else {
    if (uniqueKinds.length === 1) {
      kind = uniqueKinds[0];
    } else if (forced || target) {
      // 仅有目标（或仅有“N节点内”）→ 默认行进
      kind = 'move';
    } else {
      errors.push('未指定行动和目标区域，例如：2师3营进攻A5区。');
    }
  }

  // 10. 目标要求
  let targetSource: TargetSource = 'none';
  if (kind !== null) {
    if (kind === 'rally') {
      if (target) {
        errors.push('收拢为原地行动，不能指定目标区域，请去掉目标坐标。');
      }
      target = null;
      targetSource = 'none';
    } else if (kind === 'move' && !target) {
      errors.push('行进需要指定目标区域，例如：2师1营行进至A3区 / 前往A阵地。');
    } else if (kind === 'recon' && !target) {
      errors.push('侦察需要指定目标区域，例如：1排侦察C4区。');
    } else if (support && kind === 'defend' && !target) {
      errors.push('支援需要指定目标区域，例如：2师3营支援A5区。');
    } else if (target) {
      targetSource = 'explicit';
    } else if (kind === 'attack') {
      targetSource = 'auto';
    } else if (kind === 'retreat' || kind === 'breakout') {
      targetSource = 'base';
    } else {
      targetSource = 'none';
    }
  }

  base.kind = kind;
  base.target = target;
  base.targetKey = target ? coordToKey(target) : null;
  base.targetSource = targetSource;
  base.forced = forced;
  base.support = support;
  base.selectorTokens = selectorTokens;
  base.selectorUnitIds = resolvedIds;
  if (warnings.length) base.warnings = warnings;
  return base;
}

export interface ParsedCommand {
  clauses: ParsedClause[];
  /** 原文是否为空（没有任何有效子句） */
  empty: boolean;
}

/** 解析整段命令文本，返回全部子句（不修改 state）。 */
export function parseCommand(state: GameState, text: string, side: Side = 'blue'): ParsedCommand {
  const rawClauses = splitCommandClauses(text);
  if (rawClauses.length === 0) {
    return { clauses: [], empty: true };
  }
  // state 用于解析“C集团”等依赖当前站位的阵地集团；结构与坐标解析仍保持纯函数。
  const clauses = rawClauses.map((c, i) => parseClause(c, i, side, state));
  return { clauses, empty: false };
}

/** 导出全部地图格键（便于测试/UI 复用）。 */
export const ALL_KEYS: CellKey[] = allCellKeys();

/** 把目标坐标转成人类可读的“A5区”。 */
export function formatCell(cell: Coord): string {
  return `${coordToKey(cell)}区`;
}

/** 读取坐标（辅助测试）。 */
export function parseCell(key: string): Coord | null {
  return keyToCoord(key);
}
