import { useMemo, useState } from 'react';
import type { GameState, Unit } from '../game';
import {
  activeOrderCount,
  formatNumber,
  getUnitStatus,
  isChainBroken,
  TYPE_CHAR,
} from '../lib/format';
import { ChevronIcon } from './icons';

interface RosterProps {
  state: GameState;
  selectedUnitId: string | null;
  onPick: (unit: Unit) => void;
}

interface DivisionGroup {
  division: number;
  units: Unit[];
  strength: number;
  active: number;
}

const TYPE_ORDER: Record<string, number> = {
  division: 0,
  regiment: 1,
  battalion: 2,
  platoon: 3,
  commander: -1,
};

function sortForDivision(units: Unit[]): Unit[] {
  return [...units].sort((a, b) => {
    const aLocalReg = a.type === 'division' ? 0 : (a.regiment ?? 0) - ((a.division ?? 1) - 1) * 3;
    const bLocalReg = b.type === 'division' ? 0 : (b.regiment ?? 0) - ((b.division ?? 1) - 1) * 3;
    if (aLocalReg !== bLocalReg) return aLocalReg - bLocalReg;
    const aType = TYPE_ORDER[a.type] ?? 9;
    const bType = TYPE_ORDER[b.type] ?? 9;
    if (aType !== bType) return aType - bType;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
}

export function Roster({ state, selectedUnitId, onPick }: RosterProps) {
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());

  const ownAlive = useMemo(
    () =>
      state.unitIds
        .map((id) => state.units[id])
        .filter((unit) => unit && unit.side === 'blue' && unit.strength > 0),
    [state],
  );

  const commander = ownAlive.find((unit) => unit.type === 'commander') ?? null;
  const groups: DivisionGroup[] = useMemo(() => {
    const list: DivisionGroup[] = [];
    for (const division of [1, 2, 3]) {
      const units = sortForDivision(ownAlive.filter((unit) => unit.division === division));
      if (units.length === 0) continue;
      list.push({
        division,
        units,
        strength: units.reduce((total, unit) => total + unit.strength, 0),
        active: activeOrderCount(units, 'blue'),
      });
    }
    return list;
  }, [ownAlive]);

  const activeCount = activeOrderCount(ownAlive, 'blue');
  const aliveCount = ownAlive.length;

  const toggleGroup = (division: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(division)) next.delete(division);
      else next.add(division);
      return next;
    });
  };

  const renderRow = (unit: Unit, extraClass = '') => {
    const status = getUnitStatus(unit);
    const selected = selectedUnitId === unit.id;
    const broken = isChainBroken(unit, state.units);
    const org = Math.max(0, Math.min(100, unit.org));
    return (
      <button
        key={unit.id}
        type="button"
        className={`unit-row${selected ? ' is-selected' : ''}${unit.state === 'routed' ? ' is-routed' : ''}${extraClass ? ` ${extraClass}` : ''}`}
        onClick={() => onPick(unit)}
        aria-pressed={selected}
        title={`${unit.name} · ${status.text} · 兵力 ${Math.round(unit.strength)}/${unit.maxStrength} · 组织度 ${Math.round(unit.org)}%${unit.fatigue > 0 ? ' · 疲惫（战斗力 65%）' : ''}${broken ? ' · 指挥链中断' : ''}`}
      >
        <span className={`unit-badge unit-badge--${unit.type}`} aria-hidden="true">
          {TYPE_CHAR[unit.type]}
        </span>
        <span className="unit-main">
          <span className="unit-name">{unit.name}</span>
          <span className={`unit-status unit-status--${status.tone}`}>
            <i className="unit-status__dot" aria-hidden="true" />
            <span className="unit-status__text">{status.text}</span>
            {unit.fatigue > 0 && <em className="unit-tag unit-tag--fatigue">疲惫</em>}
            {broken && <em className="unit-tag unit-tag--broken">失联</em>}
          </span>
        </span>
        <span className="unit-metrics">
          <span className="unit-strength tnum" title={`兵力 ${Math.round(unit.strength)}/${unit.maxStrength}`}>
            {Math.round(unit.strength)}
          </span>
          <span
            className={`unit-org${unit.state === 'routed' || org <= 25 ? ' is-low' : ''}`}
            title={`组织度 ${Math.round(unit.org)}%`}
            aria-hidden="true"
          >
            <i style={{ width: `${org}%` }} />
          </span>
        </span>
      </button>
    );
  };

  return (
    <section className="panel roster" aria-labelledby="roster-title">
      <header className="panel-head">
        <div className="panel-head__title">
          <span className="panel-head__mark" aria-hidden="true" />
          <h2 id="roster-title">战斗序列</h2>
          <span className="panel-head__en">ORDER OF BATTLE</span>
        </div>
        <span className="panel-head__side roster__count">
          {aliveCount} 单位
          {activeCount > 0 && <span className="roster__active">· {activeCount} 行动中</span>}
        </span>
      </header>

      <div className="roster__scroll">
        {commander && (
          <div className="roster__command">
            {renderRow(commander, 'unit-row--commander')}
          </div>
        )}
        {groups.map((group) => {
          const isCollapsed = collapsed.has(group.division);
          return (
            <div className="div-group" key={group.division}>
              <button
                type="button"
                className="div-head"
                onClick={() => toggleGroup(group.division)}
                aria-expanded={!isCollapsed}
                aria-controls={`div-body-${group.division}`}
              >
                <span className={`div-head__chevron${isCollapsed ? ' is-collapsed' : ''}`} aria-hidden="true">
                  <ChevronIcon size={12} />
                </span>
                <span className="div-head__name">第 {group.division} 师</span>
                <span className="div-head__en">{group.division === 1 ? '1ST' : group.division === 2 ? '2ND' : '3RD'} DIV</span>
                <span className="div-head__meta">
                  <span className="tnum">{group.units.length} 单位</span>
                  <span className="div-head__sep" aria-hidden="true" />
                  <span className="tnum">{formatNumber(group.strength)}</span>
                </span>
              </button>
              {!isCollapsed && (
                <div className="div-body" id={`div-body-${group.division}`}>
                  {group.units.map((unit) => renderRow(unit))}
                </div>
              )}
            </div>
          );
        })}
        <p className="roster__hint">
          <span className="roster__hint-key">点击 / Enter</span> 选中；终端为空时自动填入番号（不用“令”）· 地图悬停可直接点选
        </p>
      </div>
    </section>
  );
}
