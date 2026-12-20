import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Game,
  type CommandPreview,
  type GameState,
  type SubmitResult,
} from '../game';
import type { GameSettings } from '../settings';

export interface UseGameResult {
  state: GameState | null;
  /** Increments whenever a new battle is created; used as a React key to reset UI state. */
  sessionId: number;
  paused: boolean;
  isRunning: boolean;
  /** 整局剩余时间（限时模式；回合模式不使用，顶栏改为显示剩余回合）。 */
  timeLeftMs: number;
  start: (settings: GameSettings) => void;
  leave: () => void;
  togglePause: () => void;
  pause: () => void;
  resume: () => void;
  /**
   * 玩家手动结束本回合：
   *  - 文本非空：先校验/写入命令，成功后按本回合实际耗时推进一个回合；校验失败不推进。
   *  - 文本为空：不部署，直接推进一个回合（结束本回合）。
   * 已暂停时拒绝推进；由 UI 提示先恢复。
   */
  commitTurn: (text: string) => SubmitResult | null;
  preview: (text: string) => CommandPreview | null;
}

const EMPTY_TURN_RESULT: SubmitResult = {
  ok: true,
  items: [],
  errors: [],
  warnings: [],
  message: '本回合未下达新命令，已结束部署并推进。',
};

const PAUSED_ERROR = '已暂停：按 Ctrl+P 恢复后再完成部署。';

/**
 * 玩家回合节奏（手动结束回合）：
 *  - 回合部署没有倒计时，也不会自动结束；玩家按 Enter / “完成部署” 或空 Enter 才推进；
 *  - 限时模式（roundLimit=0）：整局倒计时（5/10 分钟）按真实时间流逝，推进时扣除实际耗时，归零立即结算；
 *  - 回合模式（roundLimit=8/12）：没有整局倒计时，双方各走完 N 招（玩家按 Enter N 次）后由引擎按剩余兵力结算；
 *  - 暂停（Ctrl+P / 帮助 / 确认弹窗）冻结已消耗时间；推进时 `elapsedMs` 不含暂停时间。
 *
 * DEV 暴露 window.__warSim：advance(count, elapsedMs) / endByTime() / pause() / resume() / state()。
 */
export function useGame(): UseGameResult {
  const gameRef = useRef<Game | null>(null);
  const [snap, setSnap] = useState<GameState | null>(null);
  const [paused, setPaused] = useState(false);
  const [runId, setRunId] = useState(0);
  const [timeLeftMs, setTimeLeftMs] = useState(0);

  const pausedRef = useRef(false);
  const turnStartedAtRef = useRef(0);
  const pausedElapsedRef = useRef(0);

  /** 以本回合已消耗的真实时间推进一个回合。 */
  const advanceAfterTurn = useCallback((elapsedMs: number) => {
    const game = gameRef.current;
    if (!game || game.state.ended) return;
    game.advanceNode(elapsedMs);
    const now = performance.now();
    turnStartedAtRef.current = now;
    pausedElapsedRef.current = 0;
    setSnap({ ...game.state });
    setTimeLeftMs(game.state.remainingMs);
  }, []);

  const start = useCallback((settings: GameSettings) => {
    // Fresh seed per battle for replay variety; engine tests pass explicit seeds.
    const seed = ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    const game = new Game({
      durationSec: settings.durationSec,
      backyard: settings.backyard,
      difficulty: settings.difficulty,
      seed,
      timing: 'turn',
      // 0 = 手动结束回合：没有部署倒计时；整局倒计时仍照常流逝（除非 roundLimit > 0）。
      turnLimitMs: 0,
      roundLimit: settings.roundLimit,
    });
    const now = performance.now();
    gameRef.current = game;
    pausedRef.current = false;
    turnStartedAtRef.current = now;
    pausedElapsedRef.current = 0;
    setPaused(false);
    setSnap({ ...game.state });
    setTimeLeftMs(game.state.remainingMs);
    setRunId((value) => value + 1);
  }, []);

  const leave = useCallback(() => {
    gameRef.current = null;
    pausedRef.current = false;
    setPaused(false);
    setSnap(null);
    setTimeLeftMs(0);
    setRunId((value) => value + 1);
  }, []);

  const pause = useCallback(() => {
    const game = gameRef.current;
    if (!game || game.state.ended || pausedRef.current) return;
    const elapsed = Math.max(0, performance.now() - turnStartedAtRef.current);
    pausedElapsedRef.current = elapsed;
    pausedRef.current = true;
    setPaused(true);
    setTimeLeftMs(Math.max(0, game.state.remainingMs - elapsed));
  }, []);

  const resume = useCallback(() => {
    const game = gameRef.current;
    if (!game || game.state.ended || !pausedRef.current) return;
    const now = performance.now();
    turnStartedAtRef.current = now - pausedElapsedRef.current;
    pausedRef.current = false;
    setPaused(false);
  }, []);

  const togglePause = useCallback(() => {
    const game = gameRef.current;
    if (!game || game.state.ended) return;
    if (pausedRef.current) resume();
    else pause();
  }, [pause, resume]);

  const commitTurn = useCallback(
    (text: string): SubmitResult | null => {
      const game = gameRef.current;
      if (!game || game.state.ended) return null;
      if (pausedRef.current) {
        return {
          ok: false,
          items: [],
          errors: [{ index: 0, clause: '', message: PAUSED_ERROR }],
          warnings: [],
          message: PAUSED_ERROR,
        };
      }
      const now = performance.now();
      const elapsed = Math.max(0, now - turnStartedAtRef.current);
      const trimmed = text.trim();
      if (trimmed.length > 0) {
        const result = game.submit(trimmed);
        if (!result.ok) return result;
        advanceAfterTurn(elapsed);
        return result;
      }
      advanceAfterTurn(elapsed);
      return { ...EMPTY_TURN_RESULT };
    },
    [advanceAfterTurn],
  );

  const preview = useCallback((text: string): CommandPreview | null => {
    const game = gameRef.current;
    if (!game) return null;
    return game.preview(text);
  }, []);

  // Smooth overall countdown + overall time-up (time mode only).
  // Round mode has no match clock: the engine ends the match after roundLimit rounds.
  useEffect(() => {
    if (!gameRef.current) return undefined;
    const timer = window.setInterval(() => {
      const game = gameRef.current;
      if (!game || pausedRef.current) return;
      if (game.state.ended) return;
      const now = performance.now();
      const elapsed = Math.max(0, now - turnStartedAtRef.current);
      const timeLeft = Math.max(0, game.state.remainingMs - elapsed);
      if (game.state.config.roundLimit === 0 && timeLeft <= 0) {
        game.endByTime();
        turnStartedAtRef.current = now;
        pausedElapsedRef.current = 0;
        setSnap({ ...game.state });
        setTimeLeftMs(0);
        return;
      }
      setTimeLeftMs(timeLeft);
    }, 100);
    return () => window.clearInterval(timer);
  }, [runId]);

  // Dev-only automation hook for browser tests.
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const api = {
      advance: (count = 1, elapsedMs = 0) => {
        const game = gameRef.current;
        if (!game) return;
        for (let i = 0; i < count && !game.state.ended; i += 1) game.advanceNode(elapsedMs);
        const now = performance.now();
        turnStartedAtRef.current = now;
        pausedElapsedRef.current = 0;
        setSnap({ ...game.state });
        setTimeLeftMs(game.state.remainingMs);
      },
      endByTime: () => {
        const game = gameRef.current;
        if (!game || game.state.ended) return;
        game.endByTime();
        turnStartedAtRef.current = performance.now();
        pausedElapsedRef.current = 0;
        setSnap({ ...game.state });
        setTimeLeftMs(0);
      },
      pause,
      resume,
      state: () => gameRef.current?.state ?? null,
    };
    (window as unknown as { __warSim?: typeof api }).__warSim = api;
    return () => {
      delete (window as unknown as { __warSim?: typeof api }).__warSim;
    };
  }, [pause, resume]);

  return {
    state: snap,
    sessionId: runId,
    paused,
    isRunning: Boolean(snap) && !paused && !snap?.ended,
    timeLeftMs,
    start,
    leave,
    togglePause,
    pause,
    resume,
    commitTurn,
    preview,
  };
}
