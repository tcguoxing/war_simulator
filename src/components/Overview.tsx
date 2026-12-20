import { BLUE_BACKYARD, type GameState, type UnitType } from '../game';
import { formatNumber, tallyTypes, TYPE_FULL_LABEL } from '../lib/format';
import { AlertIcon, CrosshairIcon, ShieldIcon, SkullIcon, StarIcon } from './icons';

interface OverviewProps {
  state: GameState;
}

const OWN_TYPES: UnitType[] = ['division', 'regiment', 'battalion', 'platoon'];
const ENEMY_TYPES: UnitType[] = ['commander', 'division', 'regiment', 'battalion', 'platoon'];

function chebyshev(a: { col: number; row: number }, b: { col: number; row: number }): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

function TypeCount({ label, value, dim }: { label: string; value: number; dim?: boolean }) {
  return (
    <div className={`type-count${dim ? ' is-dim' : ''}`}>
      <span className="type-count__label">{label}</span>
      <span className="type-count__value tnum">{value}</span>
    </div>
  );
}

export function Overview({ state }: OverviewProps) {
  const stats = state.stats.blue;
  const detected = state.observation.blue.detectedEnemyIds
    .map((id) => state.units[id])
    .filter((unit) => unit && unit.strength > 0);
  const detectedRegular = detected.filter((unit) => unit.state === 'normal');
  const detectedRouted = detected.filter((unit) => unit.state === 'routed');
  const regularCounts = tallyTypes(detectedRegular);
  const routedCounts = tallyTypes(detectedRouted);
  const detectedTotal = detected.length;
  const routedSpotCount = detectedRouted.length;
  const ghostCount = state.observation.blue.ghosts.length;

  const commanderAlive = stats.aliveByType.commander > 0;
  const backyardThreat = state.config.backyard
    ? detected.some((enemy) => BLUE_BACKYARD.some((cell) => chebyshev(enemy.cell, cell) <= 2))
    : false;
  const backyardState = !state.config.backyard ? 'off' : backyardThreat ? 'danger' : 'safe';

  const lostTypes = OWN_TYPES.filter((type) => stats.lostByType[type] > 0);
  const remainingPct = Math.max(0, Math.min(100, (stats.remainingStrength / stats.initialStrength) * 100));
  const killedPct = Math.max(0, Math.min(100, (stats.killedStrength / 7500) * 100));

  return (
    <section className="panel overview" aria-labelledby="overview-title">
      <header className="panel-head">
        <div className="panel-head__title">
          <span className="panel-head__mark" aria-hidden="true" />
          <h2 id="overview-title">战况总览</h2>
          <span className="panel-head__en">SITUATION</span>
        </div>
        <span className="panel-head__side">
          <span className="side-swatch side-swatch--blue" aria-hidden="true" />
          蓝方 · BLUE
        </span>
      </header>

      <div className="overview__hero">
        <div className="big-stat">
          <div className="big-stat__label">我方剩余单位</div>
          <div className="big-stat__value tnum">{formatNumber(stats.remainingStrength)}</div>
          <div className="big-stat__bar" aria-hidden="true">
            <span style={{ width: `${remainingPct}%` }} />
          </div>
          <div className="big-stat__sub">
            <span>总兵力 {formatNumber(stats.initialStrength)}</span>
            <span className="big-stat__sub-sep" aria-hidden="true" />
            <span>{stats.aliveUnits} / 31 个单位</span>
          </div>
        </div>
        <div className="big-stat big-stat--enemy">
          <div className="big-stat__label">我方消灭敌方单位</div>
          <div className="big-stat__value big-stat__value--red tnum">{formatNumber(stats.killedStrength)}</div>
          <div className="big-stat__bar big-stat__bar--red" aria-hidden="true">
            <span style={{ width: `${killedPct}%` }} />
          </div>
          <div className="big-stat__sub">
            <span>毙伤 / 打散 / 歼灭</span>
            <span className="big-stat__sub-sep" aria-hidden="true" />
            <span>敌方残存兵力未知</span>
          </div>
        </div>
      </div>

      <div className="overview__chips">
        <span className={`status-chip${commanderAlive ? ' status-chip--ok' : ' status-chip--danger'}`}>
          <StarIcon size={11} />
          司令官{commanderAlive ? '健在' : '阵亡'}
        </span>
        <span
          className={`status-chip ${
            backyardState === 'danger'
              ? 'status-chip--danger'
              : backyardState === 'safe'
                ? 'status-chip--ok'
                : 'status-chip--muted'
          }`}
        >
          {backyardState === 'danger' ? <AlertIcon size={11} /> : <ShieldIcon size={11} />}
          {backyardState === 'off' ? '后花园未启用' : backyardState === 'danger' ? '后花园告急' : '后花园安全'}
        </span>
        <span className={`status-chip${detectedTotal > 0 ? ' status-chip--amber' : ' status-chip--muted'}`}>
          <CrosshairIcon size={11} />
          {detectedTotal > 0 ? `接触 ${detectedTotal}` : '尚未接触'}
        </span>
        {stats.routedUnits > 0 && (
          <span className="status-chip status-chip--amber">
            <SkullIcon size={11} />
            我方打散 {stats.routedUnits}
          </span>
        )}
      </div>

      <div className="overview__counts">
        <div className="count-block">
          <div className="count-block__head">
            <span>我方现存单位</span>
            <span className="count-block__en">OWN</span>
          </div>
          <div className="count-grid">
            {OWN_TYPES.map((type) => (
              <TypeCount key={type} label={TYPE_FULL_LABEL[type]} value={stats.aliveByType[type]} />
            ))}
          </div>
        </div>
        <div className="count-block">
          <div className="count-block__head">
            <span>现探明敌方单位</span>
            <span className="count-block__en">CONTACTS</span>
          </div>
          {detectedTotal === 0 ? (
            <div className="count-empty">
              <CrosshairIcon size={13} />
              <span>尚未发现敌军</span>
            </div>
          ) : (
            <div className="contact-chips">
              {ENEMY_TYPES.filter((type) => regularCounts[type] > 0).map((type) => (
                <span className="contact-chip" key={type}>
                  <span>{TYPE_FULL_LABEL[type]}</span>
                  <b className="tnum">{regularCounts[type]}</b>
                </span>
              ))}
              {detectedRegular.length === 0 && <span className="contact-chip contact-chip--muted">仅见打散残部</span>}
            </div>
          )}
        </div>
      </div>

      <div className="overview__foot">
        <div className="loss-line">
          <span className="loss-line__label">我方损失</span>
          {lostTypes.length === 0 ? (
            <span className="loss-line__empty">无</span>
          ) : (
            lostTypes.map((type) => (
              <span className="loss-pill" key={type}>
                {TYPE_FULL_LABEL[type]} <b className="tnum">×{stats.lostByType[type]}</b>
              </span>
            ))
          )}
        </div>
        <div className="loss-line">
          <span className="loss-line__label">现打散敌方</span>
          {routedSpotCount === 0 ? (
            <span className="loss-line__empty">无</span>
          ) : (
            ENEMY_TYPES.filter((type) => routedCounts[type] > 0).map((type) => (
              <span className="loss-pill loss-pill--amber" key={type}>
                {TYPE_FULL_LABEL[type]} <b className="tnum">×{routedCounts[type]}</b>
              </span>
            ))
          )}
          {ghostCount > 0 && (
            <span className="loss-line__ghost" title="失去接触的敌军最后位置，约保留 2 个回合">
              失联标记 {ghostCount}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
