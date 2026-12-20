import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BLUE_BACKYARD,
  POSTS,
  RED_BACKYARD,
  postAt,
  type Coord,
  type GameState,
  type GhostContact,
  type OrderKind,
  type PostPoint,
  type Unit,
  type UnitType,
} from '../game';
import {
  CELL_COLS,
  TYPE_CHAR,
  TYPE_FULL_LABEL,
  formatNumber,
  getUnitStatus,
  isChainBroken,
  tallyTypes,
  unitNumberLabel,
  unitShortDesignation,
} from '../lib/format';
import { AlertIcon, CloseIcon, CrosshairIcon, EyeIcon, FlagIcon, StarIcon } from './icons';

interface BattleMapProps {
  state: GameState;
  selectedUnitId: string | null;
  paused: boolean;
  /** 点击地图上的单位（或小窗里的单位行）时选中；终端为空时由上层填入番号。 */
  onPickUnit: (unit: Unit) => void;
  /** 点击 A–D 阵地标签时填入集团命令（如 C集团 ）。 */
  onPickPost: (post: PostPoint) => void;
}

const ROWS = 7;
const COLS = 11;
const VB_W = 1100;
const VB_H = 450;
const CELL_W = VB_W / COLS;
const CELL_H = VB_H / ROWS;

const TYPE_RANK: Record<UnitType, number> = {
  commander: 6,
  division: 5,
  regiment: 4,
  battalion: 3,
  platoon: 2,
};

function keyOf(cell: Coord): string {
  return `${CELL_COLS[cell.col]}${cell.row + 1}`;
}

function pctX(col: number): string {
  return `${((col + 0.5) / COLS) * 100}%`;
}

function pctY(row: number): string {
  return `${((row + 0.5) / ROWS) * 100}%`;
}

function starPoints(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return points.join(' ');
}

const ARROW_STYLE: Record<
  Exclude<OrderKind, 'rally'>,
  { color: string; marker: string; dash?: string; ring: string }
> = {
  attack: { color: '#d84532', marker: 'mapArrowRed', ring: '#d84532' },
  move: { color: '#0a1f27', marker: 'mapArrowInk', ring: '#0a1f27' },
  recon: { color: '#a97816', marker: 'mapArrowAmber', dash: '7 6', ring: '#b9821a' },
  defend: { color: '#0d5b9a', marker: 'mapArrowBlue', dash: '5 5', ring: '#0d5b9a' },
  hold: { color: '#486b73', marker: 'mapArrowGray', dash: '3 5', ring: '#486b73' },
  retreat: { color: '#486b73', marker: 'mapArrowGray', dash: '6 5', ring: '#486b73' },
  breakout: { color: '#486b73', marker: 'mapArrowGray', dash: '6 5', ring: '#486b73' },
};

const ARROW_MARKERS: { id: string; color: string }[] = [
  { id: 'mapArrowRed', color: '#d84532' },
  { id: 'mapArrowInk', color: '#0a1f27' },
  { id: 'mapArrowAmber', color: '#b9821a' },
  { id: 'mapArrowBlue', color: '#0d5b9a' },
  { id: 'mapArrowGray', color: '#486b73' },
];

interface Stack {
  units: Unit[];
  primary: Unit;
  count: number;
  totalStrength: number;
  totalMax: number;
  anyRouted: boolean;
}

interface GhostStack {
  ghosts: GhostContact[];
  type: UnitType;
  count: number;
  anyRouted: boolean;
}

function buildStacks(
  units: Unit[],
  selectedUnitId: string | null,
  includeSelection = false,
): Map<string, Stack> {
  const grouped = new Map<string, Unit[]>();
  for (const unit of units) {
    const key = keyOf(unit.cell);
    const list = grouped.get(key);
    if (list) list.push(unit);
    else grouped.set(key, [unit]);
  }
  const result = new Map<string, Stack>();
  for (const [key, list] of grouped) {
    const selected = includeSelection ? list.find((unit) => unit.id === selectedUnitId) : undefined;
    const primary =
      selected ??
      [...list].sort(
        (a, b) => TYPE_RANK[b.type] - TYPE_RANK[a.type] || b.strength - a.strength,
      )[0];
    result.set(key, {
      units: list,
      primary,
      count: list.length,
      totalStrength: list.reduce((sum, unit) => sum + unit.strength, 0),
      totalMax: list.reduce((sum, unit) => sum + unit.maxStrength, 0),
      anyRouted: list.some((unit) => unit.state === 'routed'),
    });
  }
  return result;
}

function CommanderStar({ side }: { side: 'blue' | 'red' }) {
  return (
    <svg className="commander-star" viewBox="0 0 44 44" aria-hidden="true">
      <polygon
        points={starPoints(22, 23, 20, 8.7)}
        fill={side === 'blue' ? '#1779c8' : '#d84532'}
        stroke="#06161c"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <text
        x="22"
        y="27"
        textAnchor="middle"
        fontSize="12.5"
        fontWeight="800"
        fill="#fffaf0"
        fontFamily="'Noto Sans SC', sans-serif"
      >
        司
      </text>
    </svg>
  );
}

/** 单个编制图形：方块=营、菱形=排、圆形=团部、六边形=师部、星=司令官。 */
function ShapePip({ unit }: { unit: Unit }) {
  return (
    <svg
      className={`pip pip--${unit.type}${unit.state === 'routed' ? ' is-routed' : ''}`}
      viewBox="0 0 10 10"
      fill="currentColor"
      aria-hidden="true"
    >
      {unit.type === 'commander' && (
        <polygon points="5,0.5 6.4,3.4 9.5,3.8 7.2,6 7.9,9.1 5,7.5 2.1,9.1 2.8,6 0.5,3.8 3.6,3.4" />
      )}
      {unit.type === 'division' && <polygon points="5,0.4 9.5,2.7 9.5,7.3 5,9.6 0.5,7.3 0.5,2.7" />}
      {unit.type === 'regiment' && <circle cx="5" cy="5" r="4.2" />}
      {unit.type === 'battalion' && <rect x="0.9" y="0.9" width="8.2" height="8.2" rx="0.7" />}
      {unit.type === 'platoon' && <polygon points="5,0.4 9.6,5 5,9.6 0.4,5" />}
    </svg>
  );
}

const PIP_LIMIT = 6;

/**
 * 格内单位的编制图形（我方）：如 3 个方块=3 个营，2 方块 2 菱形=2 营 2 排。
 * 司令官本身已经用大星标表示，不再重复一个星形图形（也避免星标下方的图形行压到下一行）。
 */
function StackPips({ units }: { units: Unit[] }) {
  const pipUnits = units.filter((unit) => unit.type !== 'commander');
  if (pipUnits.length === 0) return null;
  const sorted = [...pipUnits].sort(
    (a, b) => TYPE_RANK[b.type] - TYPE_RANK[a.type] || a.name.localeCompare(b.name, 'zh-CN'),
  );
  const shown = sorted.slice(0, PIP_LIMIT);
  return (
    <span
      className="marker-pips"
      title="图形=编制：■营 ◆排 ●团部 ⬢师部（司令官以星标表示）"
      aria-hidden="true"
    >
      {shown.map((unit) => (
        <ShapePip key={unit.id} unit={unit} />
      ))}
      {sorted.length > PIP_LIMIT && <em className="marker-pips__more">+{sorted.length - PIP_LIMIT}</em>}
    </span>
  );
}

function UnitMarker({
  stack,
  side,
  selected,
  ghost,
}: {
  stack: Stack | GhostStack;
  side: 'blue' | 'red';
  selected?: boolean;
  ghost?: boolean;
}) {
  if (ghost) {
    const ghostStack = stack as GhostStack;
    const primary = ghostStack.ghosts[0];
    const cell = primary.cell;
    return (
      <div
        className={`ghost-marker ghost-marker--${side}${ghostStack.anyRouted ? ' is-routed' : ''}`}
        style={{ left: pctX(cell.col), top: pctY(cell.row) }}
        aria-hidden="true"
      >
        <span className="ghost-marker__char">{TYPE_CHAR[ghostStack.type]}</span>
        {ghostStack.count > 1 && <span className="marker-count tnum">×{ghostStack.count}</span>}
        <span className="ghost-marker__tag">?</span>
      </div>
    );
  }
  const unitStack = stack as Stack;
  const { primary } = unitStack;
  const cell = primary.cell;
  const strengthPct = Math.max(0, Math.min(100, (unitStack.totalStrength / Math.max(1, unitStack.totalMax)) * 100));
  const isCommander = primary.type === 'commander';
  return (
    <div
      className={[
        'unit-marker',
        `unit-marker--${side}`,
        `unit-marker--${primary.type}`,
        selected ? 'is-selected' : '',
        unitStack.anyRouted ? 'is-routed' : '',
        isCommander ? 'unit-marker--star' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ left: pctX(cell.col), top: pctY(cell.row) }}
      aria-hidden="true"
    >
      {isCommander ? (
        <CommanderStar side={side} />
      ) : side === 'blue' ? (
        <span className="unit-marker__designation">
          <i className="unit-marker__num tnum">{unitNumberLabel(primary)}</i>
          <span className="unit-marker__char">{TYPE_CHAR[primary.type]}</span>
        </span>
      ) : (
        <span className="unit-marker__char">{TYPE_CHAR[primary.type]}</span>
      )}
      {unitStack.count > 1 && <span className="marker-count tnum">×{unitStack.count}</span>}
      {unitStack.anyRouted && <span className="marker-routed">散</span>}
      {!ghost && (
        <span className="unit-marker__bar">
          <i style={{ width: `${strengthPct}%` }} />
        </span>
      )}
      {side === 'blue' && <StackPips units={unitStack.units} />}
    </div>
  );
}

export function BattleMap({ state, selectedUnitId, paused, onPickUnit, onPickPost }: BattleMapProps) {
  const [hover, setHover] = useState<Coord | null>(null);
  /** 触屏点击固定的小窗；桌面端仅悬停，不固定。 */
  const [pinned, setPinned] = useState<Coord | null>(null);
  /** 最近一次按下的指针类型：鼠标点击地图单位=选中，触屏点击=固定小窗。 */
  const pointerTypeRef = useRef<string>('mouse');
  /** 触屏按下待固定的格：等 click 落地后再显示小窗，避免小窗瞬间出现在手指下、吞掉这次点击。 */
  const pendingPinRef = useRef<Coord | null>(null);
  /** 最近一次触屏时间：触屏后浏览器会补发 mouseenter，短时间内忽略它，避免小窗在 click 之前抢走点击。 */
  const lastTouchAtRef = useRef(0);

  const hoverCell = (col: number, row: number) => {
    if (performance.now() - lastTouchAtRef.current < 800) return;
    setHover({ col, row });
  };

  // 回合推进/结算后，之前固定或悬停的格子可能已空或换了部队：收起旧小窗，避免显示过期目标。
  useEffect(() => {
    setPinned(null);
    setHover(null);
  }, [state.node]);

  const derived = useMemo(() => {
    const observedSet = new Set(state.observation.blue.observedCells);
    const detectedSet = new Set(state.observation.blue.detectedEnemyIds);
    const ownAlive = state.unitIds
      .map((id) => state.units[id])
      .filter((unit) => unit && unit.side === 'blue' && unit.strength > 0);
    const detected = state.unitIds
      .map((id) => state.units[id])
      .filter((unit) => unit && unit.side === 'red' && unit.strength > 0 && detectedSet.has(unit.id));
    const ghosts = state.observation.blue.ghosts;
    const ownByCell = buildStacks(ownAlive, selectedUnitId, true);
    const enemyByCell = buildStacks(detected, null, false);
    const ghostByCell = new Map<string, GhostContact[]>();
    for (const ghost of ghosts) {
      const key = keyOf(ghost.cell);
      const list = ghostByCell.get(key);
      if (list) list.push(ghost);
      else ghostByCell.set(key, [ghost]);
    }
    const ghostStacks = new Map<string, GhostStack>();
    for (const [key, list] of ghostByCell) {
      ghostStacks.set(key, {
        ghosts: list,
        type: list[0].type,
        count: list.length,
        anyRouted: list.some((ghost) => ghost.routed),
      });
    }

    const arrowItems: {
      unit: Unit;
      kind: OrderKind;
      target: Coord;
      selected: boolean;
      source: Coord;
    }[] = [];
    const targetPoints: { coord: Coord; color: string; selected: boolean; key: string }[] = [];
    for (const unit of ownAlive) {
      const order = unit.order;
      if (!order || order.status !== 'active' || order.kind === 'rally' || !order.target) continue;
      const target = order.target;
      if (target.col === unit.cell.col && target.row === unit.cell.row) continue;
      const selected = unit.id === selectedUnitId;
      arrowItems.push({ unit, kind: order.kind, target, selected, source: unit.cell });
      const style = ARROW_STYLE[order.kind];
      targetPoints.push({
        coord: target,
        color: style.ring,
        selected,
        key: `${unit.id}-target`,
      });
    }
    arrowItems.sort((a, b) => Number(a.selected) - Number(b.selected));
    targetPoints.sort((a, b) => Number(a.selected) - Number(b.selected));

    return {
      observedSet,
      ownAlive,
      detected,
      ownByCell,
      enemyByCell,
      ghostStacks,
      arrowItems,
      targetPoints,
      coverage: Math.round((observedSet.size / (COLS * ROWS)) * 100),
    };
  }, [state, selectedUnitId]);

  const blueYardKeys = useMemo(() => new Set(BLUE_BACKYARD.map(keyOf)), []);
  const redYardKeys = useMemo(() => new Set(RED_BACKYARD.map(keyOf)), []);

  const selectedUnit =
    selectedUnitId && state.units[selectedUnitId] && state.units[selectedUnitId].strength > 0 && state.units[selectedUnitId].side === 'blue'
      ? state.units[selectedUnitId]
      : null;

  const buildHoverText = (coord: Coord): string => {
    const key = keyOf(coord);
    const observed = derived.observedSet.has(key);
    const parts: string[] = [];
    const own = derived.ownByCell.get(key);
    if (own) {
      parts.push(`我方 ${own.units.map((unit) => `${unit.name}（${Math.round(unit.strength)}）`).join('、')}`);
    }
    const enemies = derived.enemyByCell.get(key);
    if (enemies) {
      const counts = tallyTypes(enemies.units);
      const total = Math.round(enemies.units.reduce((sum, unit) => sum + unit.strength, 0));
      const pieces = Object.entries(counts)
        .filter(([, count]) => count > 0)
        .map(([type, count]) => `${TYPE_FULL_LABEL[type as UnitType]}×${count}`);
      parts.push(`敌 ${pieces.join('、')}（约 ${formatNumber(total)}）`);
    }
    const ghosts = derived.ghostStacks.get(key);
    if (ghosts) {
      const counts = ghosts.ghosts.reduce<Record<string, number>>((acc, ghost) => {
        acc[ghost.type] = (acc[ghost.type] ?? 0) + 1;
        return acc;
      }, {});
      const pieces = Object.entries(counts).map(([type, count]) => `${TYPE_FULL_LABEL[type as UnitType]}×${count}`);
      parts.push(`失联 ${pieces.join('、')}`);
    }
    const post = postAt(coord);
    if (post) parts.push(`${post.name}（可填 ${post.id}集团）`);
    if (blueYardKeys.has(key)) parts.push(state.config.backyard ? '蓝方后花园' : '蓝方司令部');
    if (redYardKeys.has(key)) parts.push(state.config.backyard ? '红方后花园' : '红方司令部');
    if (parts.length === 0) parts.push(observed ? '已照亮 · 无接触' : '无情报');
    return `${key}${observed ? '' : ' · 迷雾'} · ${parts.join(' · ')}`;
  };

  // -------------------------------------------------------------------------
  // 部队小窗：悬停（桌面）或触屏点击固定，立即显示完整番号、短番号与状态。
  // 敌方只显示类型与估计兵力，不暴露番号。
  // -------------------------------------------------------------------------
  const tipCell = pinned ?? hover;
  const tipKey = tipCell ? keyOf(tipCell) : null;
  const tipOwn = tipKey ? derived.ownByCell.get(tipKey) : undefined;
  const tipEnemies = tipKey ? derived.enemyByCell.get(tipKey) : undefined;
  const tipGhosts = tipKey ? derived.ghostStacks.get(tipKey) : undefined;
  const tipPinned = pinned !== null && hover === null;
  const tipVisible = Boolean(tipKey && (tipOwn || tipEnemies || tipGhosts));
  const tipZone = tipKey
    ? blueYardKeys.has(tipKey)
      ? state.config.backyard
        ? '蓝方后花园'
        : '蓝方司令部'
      : redYardKeys.has(tipKey)
        ? state.config.backyard
          ? '红方后花园'
          : '红方司令部'
        : null
    : null;
  const tipPost = tipCell ? postAt(tipCell) : undefined;
  const boardRef = useRef<HTMLDivElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [tipPos, setTipPos] = useState<{ left: number; top: number } | null>(null);
  const ownTipUnits = tipOwn
    ? [...tipOwn.units].sort((a, b) => TYPE_RANK[b.type] - TYPE_RANK[a.type] || a.name.localeCompare(b.name, 'zh-CN'))
    : [];
  const enemyTipUnits = tipEnemies
    ? [...tipEnemies.units].sort((a, b) => TYPE_RANK[b.type] - TYPE_RANK[a.type] || b.strength - a.strength)
    : [];
  const ghostTipUnits = tipGhosts ? [...tipGhosts.ghosts] : [];
  const TIP_LIMIT = 5;
  const tipOwnShown = ownTipUnits.slice(0, TIP_LIMIT);
  const tipEnemyShown = enemyTipUnits.slice(0, TIP_LIMIT);
  const tipGhostShown = ghostTipUnits.slice(0, TIP_LIMIT);
  const tipMore = Math.max(0, ownTipUnits.length - TIP_LIMIT) + Math.max(0, enemyTipUnits.length - TIP_LIMIT) + Math.max(0, ghostTipUnits.length - TIP_LIMIT);
  const tipCountParts: string[] = [];
  if (tipOwn) tipCountParts.push(`我方 ${tipOwn.count} 个单位`);
  if (tipEnemies) tipCountParts.push(`接触敌军 ${tipEnemies.count}`);
  if (tipGhosts) tipCountParts.push(`失联 ${tipGhosts.count}`);
  const closeTip = () => {
    setPinned(null);
    setHover(null);
  };

  // 小窗定位：优先放在格子右侧并垂直居中；靠近边缘时翻到左侧并夹在棋盘内。
  // 位置在 layout 阶段测量后写入，避免小窗被棋盘边缘裁切。
  useLayoutEffect(() => {
    if (!tipVisible || !tipCell) return undefined;
    const measure = () => {
      const board = boardRef.current;
      const tip = tipRef.current;
      if (!board || !tip) return;
      const bw = board.clientWidth;
      const bh = board.clientHeight;
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      if (bw <= 0 || bh <= 0) return;
      const cellW = bw / COLS;
      const cellH = bh / ROWS;
      const cellLeft = tipCell.col * cellW;
      const cellRight = cellLeft + cellW;
      const cellTop = tipCell.row * cellH;
      const cellCenterY = cellTop + cellH / 2;
      let left = cellRight + 8;
      if (left + tw > bw - 8) left = cellLeft - 8 - tw;
      left = Math.max(8, Math.min(left, Math.max(8, bw - tw - 8)));
      let top = cellCenterY - th / 2;
      top = Math.max(8, Math.min(top, Math.max(8, bh - th - 8)));
      setTipPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [tipVisible, tipCell, tipOwn, tipEnemies, tipGhosts, tipPinned, state]);

  let footerText: string;
  if (hover) {
    footerText = buildHoverText(hover);
  } else if (selectedUnit) {
    const status = getUnitStatus(selectedUnit);
    const flags: string[] = [];
    if (selectedUnit.state === 'routed') flags.push('打散');
    if (selectedUnit.fatigue > 0) flags.push('疲惫');
    if (isChainBroken(selectedUnit, state.units)) flags.push('失联');
    footerText = `已选 ${selectedUnit.name} · ${status.text} · 兵力 ${Math.round(selectedUnit.strength)}/${selectedUnit.maxStrength} · 组织 ${Math.round(selectedUnit.org)}%${flags.length ? ` · ${flags.join(' / ')}` : ''}`;
  } else {
    footerText = '数字=全军番号（6营=2师3营）· 图形=编制 · 悬停或点击部队、A–D 阵地';
  }

  const hoverKey = hover ? keyOf(hover) : null;
  const contacts = derived.detected.length;
  const ghostCount = state.observation.blue.ghosts.length;
  const zoneSub = state.config.backyard
    ? '北线战区 · 后花园 A6–B7 / 敌 J1–K2'
    : '北线战区 · 司令部 B6 / 敌 J2';
  const blueTagVisible = !derived.ownByCell.has('B7') && !derived.enemyByCell.has('B7') && !derived.ghostStacks.has('B7');
  const redTagVisible = !derived.enemyByCell.has('J1') && !derived.ownByCell.has('J1') && !derived.ghostStacks.has('J1');

  return (
    <section className="map-card" aria-labelledby="map-title">
      <header className="map-head">
        <div className="map-head__title">
          <span className="live-dot" aria-hidden="true" />
          <h2 id="map-title">战场态势图</h2>
          <span className="map-head__en">TACTICAL MAP</span>
          <span className="map-head__sub">{zoneSub}</span>
        </div>
        <div className="map-head__meta">
          <span className="map-stat" title="己方单位当前照亮的格子占比">
            <EyeIcon size={13} />
            照亮 <b className="tnum">{derived.coverage}%</b>
          </span>
          <span className={`map-stat${contacts > 0 ? ' is-hot' : ''}`} title="当前目视接触中的敌方单位数">
            <CrosshairIcon size={13} />
            接触 <b className="tnum">{contacts}</b>
          </span>
          <span className="map-stat" title="失去接触、仅保留最后位置的敌方单位数">
            <AlertIcon size={13} />
            失联 <b className="tnum">{ghostCount}</b>
          </span>
        </div>
      </header>

      <div className="map-body">
        <div className="map-frame">
          <div className="map-corner" aria-hidden="true">
            <span>▲</span>
          </div>
          <div className="map-col-ruler" aria-hidden="true">
            {Array.from({ length: COLS }).map((_, col) => (
              <span key={CELL_COLS[col]}>{CELL_COLS[col]}</span>
            ))}
          </div>
          <div className="map-row-ruler" aria-hidden="true">
            {Array.from({ length: ROWS }).map((_, row) => (
              <span key={row + 1}>{row + 1}</span>
            ))}
          </div>

          <div
            className="map-board"
            ref={boardRef}
            role="group"
            aria-label={`战场态势图。已照亮 ${derived.coverage}%，当前接触 ${contacts} 个敌方单位，失联标记 ${ghostCount} 个。悬停或点击部队可查看完整番号与状态。`}
            onMouseLeave={() => setHover(null)}
          >
            <div className="map-cells" aria-hidden="true">
              {Array.from({ length: ROWS }).map((_, row) =>
                Array.from({ length: COLS }).map((_, col) => {
                  const key = `${CELL_COLS[col]}${row + 1}`;
                  const observed = derived.observedSet.has(key);
                  const isPost = Boolean(postAt({ col, row }));
                  return (
                    <div
                      key={key}
                      className={[
                        'map-cell',
                        observed ? 'is-observed' : 'is-fog',
                        isPost ? 'is-post' : '',
                        blueYardKeys.has(key) ? 'is-blue-yard' : '',
                        redYardKeys.has(key) ? 'is-red-yard' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onMouseEnter={() => hoverCell(col, row)}
                      onPointerDown={(event) => {
                        pointerTypeRef.current = event.pointerType || 'mouse';
                        // 触屏/手写笔：记录待固定格，等 click 后再显示小窗（避免小窗吞掉同一次点击）。
                        if (event.pointerType === 'mouse') return;
                        lastTouchAtRef.current = performance.now();
                        pendingPinRef.current = { col, row };
                      }}
                      onClick={() => {
                        if (pointerTypeRef.current === 'mouse') {
                          // 桌面鼠标：点击我方部队格 = 选中该格主单位（叠放时可用小窗里的单位行精确选择）。
                          const stack = derived.ownByCell.get(key);
                          if (stack) onPickUnit(stack.primary);
                          return;
                        }
                        // 触屏：固定小窗。
                        const pending = pendingPinRef.current;
                        pendingPinRef.current = null;
                        if (pending) setPinned(pending);
                      }}
                    />
                  );
                }),
              )}
            </div>

            {/* Backyard / command zones */}
            {[
              { side: 'blue' as const, cells: BLUE_BACKYARD, tag: { col: 1, row: 6 } },
              { side: 'red' as const, cells: RED_BACKYARD, tag: { col: 9, row: 0 } },
            ].map((zone) => {
              const cols = zone.cells.map((cell) => cell.col);
              const rows = zone.cells.map((cell) => cell.row);
              const minCol = Math.min(...cols);
              const minRow = Math.min(...rows);
              const maxCol = Math.max(...cols);
              const maxRow = Math.max(...rows);
              return (
                <div
                  key={zone.side}
                  className={`map-zone map-zone--${zone.side}${state.config.backyard ? ' is-active' : ' is-passive'}`}
                  style={{
                    left: `${(minCol / COLS) * 100}%`,
                    top: `${(minRow / ROWS) * 100}%`,
                    width: `${((maxCol - minCol + 1) / COLS) * 100}%`,
                    height: `${((maxRow - minRow + 1) / ROWS) * 100}%`,
                  }}
                  aria-hidden="true"
                />
              );
            })}
            {[
              { side: 'blue' as const, tag: { col: 1, row: 6 }, label: state.config.backyard ? '后花园' : '司令部', visible: blueTagVisible },
              { side: 'red' as const, tag: { col: 9, row: 0 }, label: state.config.backyard ? '敌后花园' : '敌司令部', visible: redTagVisible },
            ]
              .filter((item) => item.visible)
              .map((item) => (
                <div
                  key={`tag-${item.side}`}
                  className={`map-zone__tag map-zone__tag--${item.side}`}
                  style={{ left: pctX(item.tag.col), top: pctY(item.tag.row) }}
                  aria-hidden="true"
                >
                  <StarIcon size={9} />
                  {item.label}
                </div>
              ))}

            {/* A–D 阵地 / 集团标签：点击填入 “A集团” 等集团命令 */}
            {POSTS.map((post) => {
              const resident = derived.ownByCell.get(keyOf(post.cell));
              const count = resident?.count ?? 0;
              return (
                <button
                  key={`post-${post.id}`}
                  type="button"
                  className={`map-post${count > 0 ? ' has-units' : ''}`}
                  style={{ left: `${(post.cell.col / COLS) * 100}%`, top: `${(post.cell.row / ROWS) * 100}%` }}
                  onMouseEnter={() => hoverCell(post.cell.col, post.cell.row)}
                  onClick={() => onPickPost(post)}
                  aria-label={`${post.name}（${keyOf(post.cell)}区），当前我方 ${count} 个单位，点击填入 ${post.id}集团`}
                  title={`${post.name}（${keyOf(post.cell)}区）· 我方 ${count} 个单位 · 点击填入 ${post.id}集团`}
                >
                  <FlagIcon size={8} />
                  <span className="map-post__id">{post.id}</span>
                  <span className="map-post__label">阵地</span>
                </button>
              );
            })}

            {hoverKey && (
              <div
                className="map-hover"
                style={{
                  left: `${(hover!.col / COLS) * 100}%`,
                  top: `${(hover!.row / ROWS) * 100}%`,
                  width: `${(1 / COLS) * 100}%`,
                  height: `${(1 / ROWS) * 100}%`,
                }}
                aria-hidden="true"
              />
            )}

            {/* Order arrows + target rings */}
            <svg
              className="map-arrows"
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                {ARROW_MARKERS.map((marker) => (
                  <marker
                    key={marker.id}
                    id={marker.id}
                    viewBox="0 0 10 10"
                    refX="8.6"
                    refY="5"
                    markerWidth="13"
                    markerHeight="13"
                    markerUnits="userSpaceOnUse"
                    orient="auto-start-reverse"
                  >
                    <path d="M0 0L10 5L0 10L2.6 5z" fill={marker.color} />
                  </marker>
                ))}
              </defs>
              {derived.targetPoints.map((point) => (
                <circle
                  key={point.key}
                  cx={(point.coord.col + 0.5) * CELL_W}
                  cy={(point.coord.row + 0.5) * CELL_H}
                  r={point.selected ? 25 : 18}
                  fill="none"
                  stroke={point.color}
                  strokeWidth={point.selected ? 1.4 : 1}
                  strokeDasharray={point.selected ? '5 4' : '3 4'}
                  opacity={point.selected ? 0.95 : 0.55}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {derived.arrowItems.map((item) => {
                const style = ARROW_STYLE[item.kind as Exclude<OrderKind, 'rally'>];
                const x1 = (item.source.col + 0.5) * CELL_W;
                const y1 = (item.source.row + 0.5) * CELL_H;
                const x2 = (item.target.col + 0.5) * CELL_W;
                const y2 = (item.target.row + 0.5) * CELL_H;
                const dx = x2 - x1;
                const dy = y2 - y1;
                const len = Math.hypot(dx, dy) || 1;
                const startPad = 22;
                const endPad = 25;
                const sx = x1 + (dx / len) * startPad;
                const sy = y1 + (dy / len) * startPad;
                const ex = x2 - (dx / len) * endPad;
                const ey = y2 - (dy / len) * endPad;
                const mx = (sx + ex) / 2;
                const my = (sy + ey) / 2 - (item.selected ? 0 : Math.min(18, len * 0.08));
                return (
                  <path
                    key={item.unit.id}
                    d={`M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`}
                    fill="none"
                    stroke={style.color}
                    strokeWidth={item.selected ? 2.4 : 1.5}
                    strokeDasharray={style.dash}
                    strokeLinecap="round"
                    opacity={item.selected ? 0.98 : 0.55}
                    markerEnd={`url(#${style.marker})`}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>

            {/* Ghost markers under live markers */}
            {Array.from(derived.ghostStacks.entries())
              .filter(([key]) => !derived.enemyByCell.has(key))
              .map(([key, stack]) => (
                <UnitMarker key={`ghost-${key}`} stack={stack} side="red" ghost />
              ))}

            {/* Live enemy markers (detected only) */}
            {Array.from(derived.enemyByCell.entries()).map(([key, stack]) => (
              <UnitMarker key={`enemy-${key}`} stack={stack} side="red" />
            ))}

            {/* Own markers */}
            {Array.from(derived.ownByCell.entries()).map(([key, stack]) => (
              <UnitMarker
                key={`own-${key}`}
                stack={stack}
                side="blue"
                selected={stack.units.some((unit) => unit.id === selectedUnitId)}
              />
            ))}

            {/* Combat effects for the last node */}
            {state.lastEffects.node > 0 &&
              state.lastEffects.combats.map((effect) => {
                const key = effect.cell;
                const col = CELL_COLS.indexOf(key[0]);
                const row = Number(key.slice(1)) - 1;
                if (col < 0 || row < 0 || row >= ROWS) return null;
                return (
                  <div
                    key={`${state.lastEffects.node}-${key}-${effect.side}`}
                    className={`map-effect map-effect--${effect.side}`}
                    style={{ left: pctX(col), top: pctY(row) }}
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 40 40" className="map-effect__burst">
                      <circle cx="20" cy="20" r="17" fill="#f0a52e" opacity=".18" />
                      <path
                        d="M20 3l2.5 8.1 5.8-5.9-2.7 8.2 8.1-2.5-5.9 5.8 8.2 2.8-8.2 2.7 5.9 5.9-8.1-2.6 2.7 8.3-5.8-6L20 37l-2.5-8.2-5.8 6 2.7-8.3-8.1 2.6 5.9-5.9-8.2-2.7 8.2-2.8-5.9-5.8 8.1 2.5-2.7-8.2 5.8 5.9z"
                        fill="#e05a32"
                        stroke="#2a130c"
                        strokeWidth="1.3"
                        strokeLinejoin="round"
                      />
                      <circle cx="20" cy="20" r="5.6" fill="#f2b43c" stroke="#2a130c" strokeWidth="1.1" />
                      <circle cx="20" cy="20" r="2.2" fill="#fff7e3" />
                    </svg>
                    <span className={`map-effect__damage map-effect__damage--${effect.side} tnum`}>
                      -{Math.max(1, Math.round(effect.casualties))}
                    </span>
                  </div>
                );
              })}

            {tipVisible && tipCell && (
              <div
                ref={tipRef}
                className={`map-tip${tipPinned ? ' is-pinned' : ''}`}
                style={tipPos ? { left: tipPos.left, top: tipPos.top } : { left: 0, top: 0, visibility: 'hidden' }}
                role="tooltip"
                aria-label={`${tipKey} 区部队详情`}
              >
                <div className="map-tip__head">
                  <span className="map-tip__coord">{tipKey}</span>
                  {tipPost && <span className="map-tip__zone map-tip__zone--post">{tipPost.name}</span>}
                  {tipZone && <span className="map-tip__zone">{tipZone}</span>}
                  <span className="map-tip__count">{tipCountParts.join(' · ')}</span>
                  {tipPinned && (
                    <button
                      type="button"
                      className="map-tip__close"
                      aria-label="关闭部队小窗"
                      onClick={closeTip}
                    >
                      <CloseIcon size={11} />
                    </button>
                  )}
                </div>
                <ul className="map-tip__list">
                  {tipOwnShown.map((unit) => {
                    const status = getUnitStatus(unit);
                    const broken = isChainBroken(unit, state.units);
                    const flags: string[] = [];
                    if (unit.fatigue > 0) flags.push('疲惫');
                    if (broken) flags.push('失联');
                    return (
                      <li key={unit.id}>
                        <button
                          type="button"
                          className={`map-tip__row map-tip__row--own map-tip__row--pick${selectedUnitId === unit.id ? ' is-selected' : ''}${unit.state === 'routed' ? ' is-routed' : ''}`}
                          onClick={() => {
                            onPickUnit(unit);
                            closeTip();
                          }}
                          aria-label={`选中 ${unit.name}（${unitShortDesignation(unit)}）并填入命令`}
                          title="选中并填入番号（可直接写进命令）"
                        >
                          <span className={`map-tip__icon map-tip__icon--${unit.type}`} aria-hidden="true">
                            {TYPE_CHAR[unit.type]}
                          </span>
                          <span className="map-tip__main">
                            <span className="map-tip__name-line">
                              <span className="map-tip__name">{unit.name}</span>
                              <span className="map-tip__code tnum" title="全军番号，可直接写进命令">
                                {unitShortDesignation(unit)}
                              </span>
                            </span>
                            <span className="map-tip__meta">
                              {status.text} · 兵 {Math.round(unit.strength)}/{unit.maxStrength} · 组织 {Math.round(unit.org)}%
                              {flags.length > 0 ? ` · ${flags.join('/')}` : ''}
                            </span>
                          </span>
                          <span className="map-tip__pick-mark" aria-hidden="true">›</span>
                        </button>
                      </li>
                    );
                  })}
                  {tipEnemyShown.map((unit) => (
                    <li key={unit.id} className={`map-tip__row map-tip__row--enemy${unit.state === 'routed' ? ' is-routed' : ''}`}>
                      <span className={`map-tip__icon map-tip__icon--enemy map-tip__icon--${unit.type}`} aria-hidden="true">
                        {TYPE_CHAR[unit.type]}
                      </span>
                      <span className="map-tip__main">
                        <span className="map-tip__name-line">
                          <span className="map-tip__name">{`敌${TYPE_FULL_LABEL[unit.type]}`}</span>
                          <span className="map-tip__code map-tip__code--unknown tnum" title="敌方番号未探明">
                            ?
                          </span>
                        </span>
                        <span className="map-tip__meta">
                          约 {formatNumber(unit.strength)} 人 · 番号未探明{unit.state === 'routed' ? ' · 打散' : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                  {tipGhostShown.map((ghost, index) => (
                    <li key={`ghost-${index}`} className={`map-tip__row map-tip__row--ghost${ghost.routed ? ' is-routed' : ''}`}>
                      <span className="map-tip__icon map-tip__icon--ghost" aria-hidden="true">
                        {TYPE_CHAR[ghost.type]}
                      </span>
                      <span className="map-tip__main">
                        <span className="map-tip__name-line">
                          <span className="map-tip__name">{`敌${TYPE_FULL_LABEL[ghost.type]}（失联）`}</span>
                          <span className="map-tip__code map-tip__code--unknown tnum" title="敌方番号未探明">
                            ?
                          </span>
                        </span>
                        <span className="map-tip__meta">
                          最后位置 · 约 {formatNumber(ghost.estimatedStrength)} 人{ghost.routed ? ' · 打散' : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                {tipMore > 0 && <div className="map-tip__more">另有 {tipMore} 个单位未列出，完整列表见右侧战斗序列</div>}
                {tipOwn && (
                  <div className="map-tip__hint">
                    <b>点击单位行</b>选中并填入番号 · 数字=全军番号（6营=2师3营）
                  </div>
                )}
                {tipPost && (
                  <div className="map-tip__hint map-tip__hint--post">
                    {tipPost.name}上的我方单位组成 <b>{tipPost.id}集团</b>：可写 <b>{tipPost.id}集团全部转移到B阵地</b>
                  </div>
                )}
                {tipPinned && !tipOwn && <div className="map-tip__hint">点击右上角 × 关闭小窗</div>}
              </div>
            )}

            {paused && (
              <div className="map-pause" role="status" aria-live="polite">
                <span className="map-pause__kicker">TACTICAL FEED PAUSED</span>
                <strong>作战暂停</strong>
                <span className="map-pause__hint">按 Ctrl+P 继续 · 倒计时、部署窗口与敌军均已冻结</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="map-foot">
        <div className="map-legend" aria-label="图例">
          <span className="map-legend__item map-legend__item--own">
            <i className="map-legend__swatch map-legend__swatch--own" />
            我方
            <span className="map-legend__shapes" title="图形=编制：方块=营、菱形=排、圆形=团部、六边形=师部（司令官以星标表示）">
              <b className="lg-shape lg-shape--bn" aria-hidden="true" />营
              <b className="lg-shape lg-shape--pl" aria-hidden="true" />排
              <b className="lg-shape lg-shape--reg" aria-hidden="true" />团部
              <b className="lg-shape lg-shape--div" aria-hidden="true" />师部
            </span>
          </span>
          <span className="map-legend__item"><i className="map-legend__swatch map-legend__swatch--enemy" />已探明敌军</span>
          <span className="map-legend__item"><i className="map-legend__swatch map-legend__swatch--ghost" />失联 / 最后位置</span>
          <span className="map-legend__item"><i className="map-legend__swatch map-legend__swatch--yard" />后花园</span>
          <span className="map-legend__item"><i className="map-legend__swatch map-legend__swatch--fog" />迷雾</span>
          <span className="map-legend__item map-legend__item--post"><FlagIcon size={10} />阵地 A–D</span>
        </div>
        <div className="map-context" title={footerText}>
          {footerText}
        </div>
      </footer>
    </section>
  );
}
