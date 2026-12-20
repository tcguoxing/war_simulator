import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameState, PostPoint, Unit } from '../game';
import type { UseGameResult } from '../hooks/useGame';
import { useSound } from '../hooks/useSound';
import { TopBar } from './TopBar';
import { BattleMap } from './BattleMap';
import { CommandConsole } from './CommandConsole';
import { Overview } from './Overview';
import { Roster } from './Roster';
import { IntelLog } from './IntelLog';
import { HelpModal, type HelpTab } from './HelpModal';
import { AfterAction } from './AfterAction';
import { Modal } from './Modal';
import { CloseIcon } from './icons';

interface GameScreenProps {
  game: UseGameResult;
  state: GameState;
  muted: boolean;
  onToggleSound: () => void;
  onLeave: () => void;
  onRematch: () => void;
}

export function GameScreen({ game, state, muted, onToggleSound, onLeave, onRematch }: GameScreenProps) {
  const {
    paused,
    timeLeftMs,
    togglePause,
    pause,
    resume,
    commitTurn,
    preview,
  } = game;
  const [input, setInput] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [helpTab, setHelpTab] = useState<HelpTab | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const autoPausedForHelpRef = useRef(false);
  const autoPausedForLeaveRef = useRef(false);
  const endedSoundRef = useRef(false);
  const prevIntelCountRef = useRef(state.intel.length);
  const { play: playSound } = useSound(muted);

  const ended = state.ended;

  // Open the after-action report when the battle ends.
  useEffect(() => {
    if (ended) setShowReport(true);
  }, [ended]);

  // Report new intel with subtle audio cues (only when not muted).
  useEffect(() => {
    if (ended) {
      prevIntelCountRef.current = state.intel.length;
      if (!endedSoundRef.current) {
        endedSoundRef.current = true;
        const winner = state.outcome?.winner;
        playSound(winner === 'blue' ? 'victory' : winner === 'red' ? 'defeat' : 'draw');
      }
      return;
    }
    const newEntries = state.intel.slice(prevIntelCountRef.current);
    prevIntelCountRef.current = state.intel.length;
    if (newEntries.length === 0) return;
    if (newEntries.some((entry) => entry.kind === 'warning')) playSound('alert');
    else if (newEntries.some((entry) => entry.kind === 'combat' || entry.kind === 'enemy')) playSound('combat');
  }, [ended, state.intel, state.node, state.outcome, playSound]);

  // Clear selection if the selected unit is gone.
  useEffect(() => {
    if (!selectedUnitId) return;
    const unit = state.units[selectedUnitId];
    if (!unit || unit.strength <= 0 || unit.side !== 'blue') setSelectedUnitId(null);
  }, [selectedUnitId, state.units]);

  const focusInput = useCallback((value?: string) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      if (value !== undefined) {
        try {
          el.setSelectionRange(value.length, value.length);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const fillCommand = useCallback(
    (text: string) => {
      if (ended) return;
      setInput(text);
      focusInput(text);
    },
    [ended, focusInput],
  );

  const closeHelp = useCallback(() => {
    setHelpTab(null);
    if (autoPausedForHelpRef.current) {
      autoPausedForHelpRef.current = false;
      resume();
    }
  }, [resume]);

  const openHelp = useCallback(
    (tab: HelpTab) => {
      if (!paused && !ended) {
        autoPausedForHelpRef.current = true;
        pause();
      } else {
        autoPausedForHelpRef.current = false;
      }
      setHelpTab(tab);
    },
    [ended, pause, paused],
  );

  const requestLeave = useCallback(() => {
    if (!paused && !ended) {
      autoPausedForLeaveRef.current = true;
      pause();
    } else {
      autoPausedForLeaveRef.current = false;
    }
    setShowLeaveConfirm(true);
  }, [ended, pause, paused]);

  const cancelLeave = useCallback(() => {
    setShowLeaveConfirm(false);
    if (autoPausedForLeaveRef.current) {
      autoPausedForLeaveRef.current = false;
      resume();
    }
  }, [resume]);

  const confirmLeave = useCallback(() => {
    setShowLeaveConfirm(false);
    autoPausedForLeaveRef.current = false;
    onLeave();
  }, [onLeave]);

  const handleSubmit = useCallback(
    (text: string) => {
      const result = commitTurn(text);
      if (result) playSound(result.ok ? 'command' : 'error');
      return result;
    },
    [commitTurn, playSound],
  );

  const handlePick = useCallback(
    (unit: Unit) => {
      setSelectedUnitId(unit.id);
      if (ended) return;
      if (input.trim().length === 0) {
        // 终端为空时直接填入番号（不再加“令”字），接着写行动与目标即可。
        fillCommand(`${unit.name} `);
      } else {
        focusInput(input);
      }
    },
    [ended, fillCommand, focusInput, input],
  );

  const handlePickPost = useCallback(
    (post: PostPoint) => {
      if (ended) return;
      if (input.trim().length === 0) {
        fillCommand(`${post.id}集团 `);
      } else {
        focusInput(input);
      }
    },
    [ended, fillCommand, focusInput, input],
  );

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (helpTab) {
        if (event.key === 'F1') {
          event.preventDefault();
          closeHelp();
        }
        return;
      }
      if (showLeaveConfirm || showReport) return;
      if (event.key === 'F1') {
        event.preventDefault();
        openHelp('commands');
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (ended) setShowReport(true);
        else togglePause();
        return;
      }
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      const modifier = event.ctrlKey || event.metaKey;
      // Modifier shortcuts work even while the command input is focused.
      // Plain P/M must stay typable inside the input (Chinese IME needs Latin keys).
      if (modifier && (event.key === 'p' || event.key === 'P')) {
        event.preventDefault();
        if (!ended) togglePause();
        return;
      }
      if (modifier && (event.key === 'm' || event.key === 'M')) {
        event.preventDefault();
        onToggleSound();
        return;
      }
      if (event.key === '/' && !modifier && !event.altKey) {
        event.preventDefault();
        focusInput();
        return;
      }
      if (typing) return;
      if (event.key === 'm' || event.key === 'M') {
        event.preventDefault();
        onToggleSound();
        return;
      }
      if (event.key === 'p' || event.key === 'P') {
        event.preventDefault();
        if (!ended) togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeHelp, ended, focusInput, helpTab, onToggleSound, openHelp, showLeaveConfirm, showReport, togglePause]);

  const previewResult = useMemo(
    () => (input.trim() && !ended ? preview(input) : null),
    [ended, input, preview],
  );

  return (
    <div className="game-screen">
      <TopBar
        state={state}
        timeLeftMs={timeLeftMs}
        paused={paused}
        muted={muted}
        onTogglePause={togglePause}
        onToggleSound={onToggleSound}
        onOpenHelp={() => openHelp('commands')}
        onOpenReport={() => setShowReport(true)}
        onRequestLeave={requestLeave}
      />

      <main className="game-main">
        <div className="game-col game-col--left">
          <BattleMap
            state={state}
            selectedUnitId={selectedUnitId}
            paused={paused}
            onPickUnit={handlePick}
            onPickPost={handlePickPost}
          />
          <CommandConsole
            state={state}
            input={input}
            onInputChange={setInput}
            inputRef={inputRef}
            previewResult={previewResult}
            onSubmit={handleSubmit}
            paused={paused}
          />
        </div>

        <aside className="game-col game-col--right" aria-label="战况、战斗序列与情报">
          <Overview state={state} />
          <Roster state={state} selectedUnitId={selectedUnitId} onPick={handlePick} />
          <IntelLog intel={state.intel} />
        </aside>
      </main>

      {helpTab && (
        <HelpModal
          initialTab={helpTab}
          onClose={closeHelp}
          onUseExample={(text) => {
            closeHelp();
            fillCommand(text);
          }}
        />
      )}

      {showReport && ended && (
        <AfterAction
          state={state}
          onRematch={onRematch}
          onAdjust={onLeave}
          onInspect={() => setShowReport(false)}
        />
      )}

      {showLeaveConfirm && (
        <Modal onClose={cancelLeave} labelledBy="confirm-leave-title" className="confirm-modal">
          <header className="modal-head">
            <div>
              <div className="kicker modal-kicker">ABORT OPERATION · 中止作战</div>
              <h2 id="confirm-leave-title" className="modal-title">
                放弃当前战斗？
              </h2>
            </div>
            <button type="button" className="icon-btn icon-btn--paper" onClick={cancelLeave} aria-label="取消">
              <CloseIcon size={20} />
            </button>
          </header>
          <div className="confirm-body">
            <p>
              当前对局尚未结束。返回作战简报后，本局进度不会保留；你可以重新选择对局时长 / 轮数、后花园规则与敌军强度，再进入指挥席。
            </p>
          </div>
          <div className="confirm-actions">
            <button type="button" className="btn btn--danger" onClick={confirmLeave}>
              放弃并返回简报
            </button>
            <button type="button" className="btn btn--primary" onClick={cancelLeave} data-autofocus>
              继续作战
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
