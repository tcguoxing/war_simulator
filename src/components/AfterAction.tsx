import { Modal } from './Modal';
import { ArrowRightIcon, CloseIcon, CrosshairIcon, ShieldIcon, SkullIcon, StarIcon } from './icons';
import { getClock, type GameState, type UnitType } from '../game';
import { DIFFICULTY_LABEL } from '../settings';
import { formatCountdown, formatNumber, TYPE_FULL_LABEL } from '../lib/format';

interface AfterActionProps {
  state: GameState;
  onRematch: () => void;
  onAdjust: () => void;
  onInspect: () => void;
}

const LOSS_ORDER: UnitType[] = ['commander', 'division', 'regiment', 'battalion', 'platoon'];
const LOSS_LABEL: Record<UnitType, string> = {
  commander: '司令官',
  division: '师部',
  regiment: '团部',
  battalion: '营部',
  platoon: '排',
};

function buildEvaluation(state: GameState): string {
  const outcome = state.outcome;
  if (!outcome) return '';
  if (outcome.winner === 'blue') {
    if (outcome.reason === 'backyard') return '一支小队撕开了敌方后花园的防线——这是大胆穿插的胜利。';
    if (outcome.reason === 'commander') return '敌方指挥体系被连根拔起，失去司令官的部队随之瓦解。';
    if (outcome.reason === 'force') return '敌军兵力被彻底耗尽，战线从正面崩溃。';
    if (outcome.reason === 'rounds') return '回合数已尽时你握有兵力优势，稳住了战场主动权。';
    return '时限结束时你握有兵力优势，稳住了战场主动权。';
  }
  if (outcome.winner === 'red') {
    if (outcome.reason === 'backyard') return '敌军踏入了后花园。回看通往 A6–B7 的通道，下一次记得用排级单位提前卡住。';
    if (outcome.reason === 'commander') return '司令官阵亡，指挥链随之崩溃。下一局请把司令官留在后方，并保持警戒。';
    if (outcome.reason === 'force') return '我方兵力被消耗殆尽。减少添油式投入，集中两三个营打一个点。';
    if (outcome.reason === 'rounds') return '回合数已尽时兵力落后。领先时别急着进攻，落后时必须更早冒险。';
    return '时限结束时兵力落后。领先时别急着进攻，落后时必须更早冒险。';
  }
  if (outcome.reason === 'rounds') return '双方都没能在回合数内打破僵局，战斗以平局收场。';
  return '双方都没能在时限内打破僵局，战斗以平局收场。';
}

export function AfterAction({ state, onRematch, onAdjust, onInspect }: AfterActionProps) {
  const outcome = state.outcome ?? {
    winner: 'draw' as const,
    reason: 'time' as const,
    node: state.node,
    title: '平局',
    detail: '战斗结束。',
  };
  const resultClass = outcome.winner === 'blue' ? 'win' : outcome.winner === 'red' ? 'lose' : 'draw';
  const sealChar = outcome.winner === 'blue' ? '胜' : outcome.winner === 'red' ? '败' : '和';
  const ownRemaining = Math.round(state.stats.blue.remainingStrength);
  const enemyRemaining = Math.round(state.stats.red.remainingStrength);
  const ownLost = Math.round(state.stats.blue.lostStrength);
  const killed = Math.round(state.stats.blue.killedStrength);
  const elapsedMs = Math.max(0, state.elapsedMs);
  const clock = getClock(state);
  const roundLimit = state.config.roundLimit;

  const ownLostUnits = LOSS_ORDER.filter((type) => state.stats.blue.lostByType[type] > 0);
  const enemyLostUnits = LOSS_ORDER.filter((type) => state.stats.red.lostByType[type] > 0);
  const ownLostCount = ownLostUnits.reduce((sum, type) => sum + state.stats.blue.lostByType[type], 0);
  const enemyLostCount = enemyLostUnits.reduce((sum, type) => sum + state.stats.red.lostByType[type], 0);

  const ownRemainingPct = Math.max(0, Math.min(100, (ownRemaining / 7500) * 100));
  const enemyRemainingPct = Math.max(0, Math.min(100, (enemyRemaining / 7500) * 100));

  return (
    <Modal onClose={onInspect} labelledBy="report-title" className="report-modal">
      <div className={`report report--${resultClass}`}>
        <header className="report__top on-ink">
          <div className="report__top-left">
            <div className="kicker report__kicker">AFTER ACTION REPORT · 战后简报</div>
            <div className="report__op">
              拂晓行动 <span>OP. DAWN · 北线战区</span>
            </div>
          </div>
          <div className="report__meta">
            <span>
              {roundLimit > 0 ? `${roundLimit} 回合对局` : `${state.config.durationSec === 300 ? '5 分钟' : '10 分钟'}对局`}
            </span>
            <span>{DIFFICULTY_LABEL[state.config.difficulty]}敌军</span>
            <span>后花园{state.config.backyard ? '启用' : '关闭'}</span>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn--ink"
            onClick={onInspect}
            aria-label="关闭战报并查看战场"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="report__body">
          <div className="report__verdict">
            <div className="report__label">战斗结果 / VERDICT</div>
            <div className="report__title-row">
              <h2 id="report-title" className="report__title">
                {outcome.title}
              </h2>
              <div className="report__seal" aria-hidden="true">
                <span>{sealChar}</span>
                <small>AFTER ACTION</small>
              </div>
            </div>
            <p className="report__detail">{outcome.detail}</p>
            <p className="report__eval">{buildEvaluation(state)}</p>

            <div className="report__tags">
              <span>
                结束回合 {state.node}
                {roundLimit > 0 ? ` / ${roundLimit}` : ''}
              </span>
              <span>{clock.phase} {clock.clock}</span>
              <span>用时 {formatCountdown(elapsedMs)}</span>
            </div>

            <div className="report__forces">
              <div className="force-row">
                <div className="force-row__head">
                  <span><i className="side-swatch side-swatch--blue" aria-hidden="true" />我方残存</span>
                  <b className="tnum">{formatNumber(ownRemaining)}</b>
                </div>
                <div className="force-row__bar force-row__bar--blue" aria-hidden="true">
                  <span style={{ width: `${ownRemainingPct}%` }} />
                </div>
              </div>
              <div className="force-row">
                <div className="force-row__head">
                  <span><i className="side-swatch side-swatch--red" aria-hidden="true" />敌方残存</span>
                  <b className="tnum">{formatNumber(enemyRemaining)}</b>
                </div>
                <div className="force-row__bar force-row__bar--red" aria-hidden="true">
                  <span style={{ width: `${enemyRemainingPct}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="report__stats">
            <div className="report-card">
              <div className="report-card__label"><StarIcon size={13} /> 我方剩余兵力</div>
              <div className="report-card__value tnum">{formatNumber(ownRemaining)}</div>
              <div className="report-card__sub">总兵力 7,500 · 存活 {state.stats.blue.aliveUnits} / 31 单位</div>
            </div>
            <div className="report-card report-card--red">
              <div className="report-card__label"><CrosshairIcon size={13} /> 已确认歼敌</div>
              <div className="report-card__value tnum">{formatNumber(killed)}</div>
              <div className="report-card__sub">毙伤 / 打散 / 歼灭 · 击毁 {enemyLostCount} 个敌方单位</div>
            </div>
            <div className="report-card">
              <div className="report-card__label"><ShieldIcon size={13} /> 我方损失</div>
              <div className="report-card__value tnum">{formatNumber(ownLost)}</div>
              <div className="report-card__sub">损失 {ownLostCount} 个单位 · 打散 {state.stats.blue.routedUnits} 个</div>
            </div>
            <div className="report-card report-card--amber">
              <div className="report-card__label"><SkullIcon size={13} /> 敌方存活单位</div>
              <div className="report-card__value tnum">{state.stats.red.aliveUnits}<small> / 31</small></div>
              <div className="report-card__sub">我方存活 {state.stats.blue.aliveUnits} / 31 · 敌方损毁 {enemyLostCount} 单位</div>
            </div>
          </div>
        </div>

        <div className="report__losses">
          <div className="report__loss-col">
            <div className="report__loss-head">
              <span>我方损失单位</span>
              <span className="report__loss-en">OUR LOSSES</span>
            </div>
            <div className="report__loss-chips">
              {ownLostUnits.length === 0 ? (
                <span className="report__loss-empty">无 — 全员生还</span>
              ) : (
                ownLostUnits.map((type) => (
                  <span className="loss-pill" key={type}>
                    {LOSS_LABEL[type]} <b className="tnum">×{state.stats.blue.lostByType[type]}</b>
                  </span>
                ))
              )}
            </div>
          </div>
          <div className="report__loss-col">
            <div className="report__loss-head">
              <span>敌方损失单位</span>
              <span className="report__loss-en">ENEMY LOSSES</span>
            </div>
            <div className="report__loss-chips">
              {enemyLostUnits.length === 0 ? (
                <span className="report__loss-empty">无 — 敌军建制完整</span>
              ) : (
                enemyLostUnits.map((type) => (
                  <span className="loss-pill loss-pill--red" key={type}>
                    {TYPE_FULL_LABEL[type]} <b className="tnum">×{state.stats.red.lostByType[type]}</b>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        <footer className="report__actions">
          <div className="report__actions-hint">
            <kbd>Enter</kbd> 再战一局
            <span className="report__actions-sep" aria-hidden="true">·</span>
            <kbd>Esc</kbd> 查看战场
          </div>
          <div className="report__buttons">
            <button type="button" className="btn btn--ghost" onClick={onInspect}>
              查看战场
            </button>
            <button type="button" className="btn" onClick={onAdjust}>
              调整部署
            </button>
            <button type="button" className="btn btn--primary" onClick={onRematch} data-autofocus>
              再战一局
              <ArrowRightIcon size={15} />
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
