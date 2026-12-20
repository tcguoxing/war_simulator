import { Brand } from './Brand';
import {
  BookIcon,
  FlagIcon,
  PauseIcon,
  PlayIcon,
  RotateIcon,
  SoundOffIcon,
  SoundOnIcon,
} from './icons';
import { getClock, type GameState } from '../game';
import { DIFFICULTY_LABEL } from '../settings';
import { clamp, formatCountdown, formatNumber, getBattleClock } from '../lib/format';

interface TopBarProps {
  state: GameState;
  timeLeftMs: number;
  paused: boolean;
  muted: boolean;
  onTogglePause: () => void;
  onToggleSound: () => void;
  onOpenHelp: () => void;
  onOpenReport: () => void;
  onRequestLeave: () => void;
}

export function TopBar({
  state,
  timeLeftMs,
  paused,
  muted,
  onTogglePause,
  onToggleSound,
  onOpenHelp,
  onOpenReport,
  onRequestLeave,
}: TopBarProps) {
  const durationMs = state.config.durationSec * 1000;
  const ended = state.ended;
  const roundLimit = state.config.roundLimit;
  const roundMode = roundLimit > 0;
  const remainingRounds = roundMode ? Math.max(0, roundLimit - state.node) : 0;
  // 限时模式用实时剩余时间推时钟（随倒计时走动）；回合模式按回合进度推时钟。
  const clock = roundMode ? getClock(state) : getBattleClock(timeLeftMs, durationMs);
  const elapsedRatio = roundMode
    ? clamp(state.node / roundLimit, 0, 1)
    : 1 - clamp(timeLeftMs / durationMs, 0, 1);
  const urgent = !ended && (roundMode ? remainingRounds <= 2 : timeLeftMs <= 60_000);
  const shownTurn = ended ? state.node : state.node + 1;
  const timerLabel = ended
    ? '战斗结束'
    : paused
      ? roundMode
        ? '回合暂停'
        : '时钟暂停'
      : roundMode
        ? '剩余回合'
        : '剩余时间';
  const timerSub = ended ? 'AFTER ACTION' : paused ? 'PAUSED' : roundMode ? 'ROUNDS LEFT' : 'TIME LEFT';

  return (
    <header className="topbar topbar--game on-ink">
      <div className="topbar__brand">
        <Brand compact />
        <span className="topbar__divider" aria-hidden="true" />
        <div className="topbar__mission">
          <span className="topbar__mission-name">拂晓行动</span>
          <span className="topbar__mission-meta">
            <span>OP. DAWN</span>
            <span className="topbar__mission-dot" aria-hidden="true" />
            <span>{DIFFICULTY_LABEL[state.config.difficulty]}敌军</span>
            <span className="topbar__mission-dot" aria-hidden="true" />
            <span>{state.config.backyard ? '后花园启用' : '后花园关闭'}</span>
          </span>
        </div>
      </div>

      <div
        className={`topbar__timer${paused ? ' is-paused' : ''}${urgent ? ' is-urgent' : ''}${ended ? ' is-ended' : ''}`}
      >
        <div className="topbar__timer-side topbar__timer-side--left">
          <span className="topbar__timer-label">{timerLabel}</span>
          <span className="topbar__timer-sub">{timerSub}</span>
        </div>
        <div className="topbar__timer-main">
          {roundMode ? (
            <div
              className="topbar__time-value tnum"
              role="timer"
              aria-label={`剩余回合 ${remainingRounds}，共 ${roundLimit} 回合`}
            >
              {String(remainingRounds).padStart(2, '0')}
              <span className="topbar__time-total"> / {String(roundLimit).padStart(2, '0')}</span>
            </div>
          ) : (
            <div className="topbar__time-value tnum" role="timer" aria-label={`剩余时间 ${formatCountdown(timeLeftMs)}`}>
              {formatCountdown(timeLeftMs)}
            </div>
          )}
          <div className="topbar__timer-bar" aria-hidden="true">
            <span style={{ width: `${elapsedRatio * 100}%` }} />
          </div>
        </div>
        <div className="topbar__timer-side topbar__timer-side--right">
          <div className="topbar__timer-row">
            <span className="topbar__chip">{clock.phase} · {clock.clock}</span>
            <span className="topbar__chip topbar__chip--node tnum">
              {ended
                ? `共 ${state.node} 回合`
                : roundMode
                  ? `回合 ${String(shownTurn).padStart(2, '0')} / ${String(roundLimit).padStart(2, '0')}`
                  : `回合 ${String(shownTurn).padStart(2, '0')}`}
            </span>
          </div>
          <div className="topbar__next-node">
            {ended ? (
              <span>以战报为准</span>
            ) : paused ? (
              <span>按 Ctrl+P 恢复指挥</span>
            ) : (
              <>
                <span className="topbar__node-dot" aria-hidden="true" />
                <span>手动回合</span>
                <span className="topbar__node-hint">Enter 结束本回合</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="topbar__actions">
        {ended ? (
          <button type="button" className="tb-action tb-action--primary" onClick={onOpenReport}>
            <FlagIcon size={16} />
            <span>查看战报</span>
          </button>
        ) : (
          <button
            type="button"
            className="tb-action"
            onClick={onTogglePause}
            aria-pressed={paused}
            aria-label={paused ? '继续作战（P；输入框内用 Ctrl+P）' : '暂停作战（P；输入框内用 Ctrl+P）'}
            title={paused ? '继续作战 · P（输入框内 Ctrl+P）' : '暂停作战 · P（输入框内 Ctrl+P）'}
          >
            {paused ? <PlayIcon size={15} /> : <PauseIcon size={15} />}
            <span className="tb-action__label">{paused ? '继续' : '暂停'}</span>
            <kbd>P</kbd>
          </button>
        )}
        <button
          type="button"
          className="tb-action"
          onClick={onToggleSound}
          aria-pressed={!muted}
          aria-label={muted ? '打开音效（M；输入框内用 Ctrl+M）' : '关闭音效（M；输入框内用 Ctrl+M）'}
          title={muted ? '打开音效 · M（输入框内 Ctrl+M）' : '关闭音效 · M（输入框内 Ctrl+M）'}
        >
          {muted ? <SoundOffIcon size={16} /> : <SoundOnIcon size={16} />}
          <span className="tb-action__label">{muted ? '静音' : '音效'}</span>
        </button>
        <button type="button" className="tb-action" onClick={onOpenHelp} aria-label="打开指挥官手册（F1）">
          <BookIcon size={16} />
          <span className="tb-action__label">手册</span>
          <kbd>F1</kbd>
        </button>
        <button type="button" className="tb-action tb-action--ghost" onClick={onRequestLeave} aria-label="重新部署">
          <RotateIcon size={16} />
          <span className="tb-action__label">重新部署</span>
        </button>
      </div>
      <div className="topbar__sr-summary sr-only">
        我方剩余 {formatNumber(state.stats.blue.remainingStrength)}，已确认歼敌 {formatNumber(state.stats.blue.killedStrength)}。
      </div>
    </header>
  );
}
