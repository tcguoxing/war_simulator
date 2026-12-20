import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { getClock, type CommandPreview, type GameState, type SubmitResult } from '../game';
import {
  applySuggestion,
  buildCommandSuggestions,
  getSuggestionContext,
  type CommandSuggestion,
} from '../lib/suggestions';
import { SendIcon } from './icons';

interface CommandConsoleProps {
  state: GameState;
  input: string;
  onInputChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  previewResult: CommandPreview | null;
  /** 玩家手动结束本回合并推进（空字符串=不部署直接结束本回合）。 */
  onSubmit: (text: string) => SubmitResult | null;
  paused: boolean;
}

interface HistoryEntry {
  id: number;
  text: string;
  node: number;
  clock: string;
}

interface Feedback {
  tone: 'ok' | 'error' | 'info';
  text: string;
}

export function CommandConsole({
  state,
  input,
  onInputChange,
  inputRef,
  previewResult,
  onSubmit,
  paused,
}: CommandConsoleProps) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  /** 暂停中提交等即时反馈优先于输入预览显示。 */
  const [forceFeedback, setForceFeedback] = useState(false);
  const [composing, setComposing] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState<number | null>(null);
  const composingRef = useRef(false);
  const draftRef = useRef('');
  const historyIdRef = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);
  const composeRef = useRef<HTMLFormElement>(null);
  const suggestListRef = useRef<HTMLDivElement>(null);
  const inputRefLocal = inputRef;

  const ended = state.ended;
  const trimmed = input.trim();
  const roundLimit = state.config.roundLimit;
  const currentTurn = ended ? state.node : state.node + 1;
  const turnLabel =
    roundLimit > 0
      ? `回合 ${String(currentTurn).padStart(2, '0')} / ${String(roundLimit).padStart(2, '0')}`
      : `回合 ${String(currentTurn).padStart(2, '0')}`;

  const suggestions = useMemo(
    () => (ended ? [] : buildCommandSuggestions(state, input)),
    [ended, input, state],
  );
  const suggestionsVisible =
    !ended && suggestOpen && suggestions.length > 0 && getSuggestionContext(input) !== null;

  useEffect(() => {
    const el = logRef.current;
    if (el && history.length > 0) el.scrollTop = el.scrollHeight;
  }, [history.length]);

  useEffect(() => {
    setActiveSuggestion((current) => (current !== null && current >= suggestions.length ? null : current));
  }, [suggestions.length]);

  useEffect(() => {
    if (activeSuggestion === null || !suggestionsVisible) return;
    const el = document.getElementById(`command-suggestion-${activeSuggestion}`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeSuggestion, suggestionsVisible]);

  // 点击终端以外区域时收起下拉建议。
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!composeRef.current?.contains(event.target as Node)) {
        setSuggestOpen(false);
        setActiveSuggestion(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const dynamicExamples = useMemo(() => {
    const alive = state.unitIds
      .map((id) => state.units[id])
      .filter((unit) => unit && unit.side === 'blue' && unit.strength > 0);
    const examples: string[] = [];
    const normal = alive.filter((unit) => unit.state === 'normal');
    const battalion =
      normal.find((unit) => unit.type === 'battalion' && unit.division === 2) ??
      normal.find((unit) => unit.type === 'battalion');
    const platoon =
      normal.find((unit) => unit.type === 'platoon' && unit.division === 2) ??
      normal.find((unit) => unit.type === 'platoon');
    const division =
      [3, 2, 1].find((div) => normal.some((unit) => unit.division === div)) ??
      [1, 2, 3].find((div) => alive.some((unit) => unit.division === div));
    if (battalion) examples.push(`${battalion.name}进攻F4区`);
    if (platoon) examples.push(`${platoon.name}侦察E3区`);
    if (division) examples.push(`${division}师各部防守`);
    return examples.slice(0, 3);
  }, [state]);

  const filterWarnings = (warnings: string[]) =>
    warnings.filter((warning) => !warning.includes('目标超出 1 节点机动范围'));

  const focusInput = useCallback(
    (value?: string) => {
      requestAnimationFrame(() => {
        const el = inputRefLocal.current;
        if (!el) return;
        el.focus();
        if (value !== undefined) {
          const len = value.length;
          try {
            el.setSelectionRange(len, len);
          } catch {
            // ignore
          }
        }
      });
    },
    [inputRefLocal],
  );

  const applyInput = useCallback(
    (value: string, clearFeedback = true) => {
      if (clearFeedback) setFeedback(null);
      setForceFeedback(false);
      setHistoryIndex(null);
      setSuggestOpen(false);
      setActiveSuggestion(null);
      onInputChange(value);
      focusInput(value);
    },
    [focusInput, onInputChange],
  );

  const handleChange = (value: string) => {
    setHistoryIndex(null);
    draftRef.current = '';
    setFeedback(null);
    setForceFeedback(false);
    setActiveSuggestion(null);
    setSuggestOpen(true);
    onInputChange(value);
  };

  const applySuggestionChoice = (suggestion: CommandSuggestion) => {
    const next = applySuggestion(input, suggestion);
    setFeedback(null);
    setForceFeedback(false);
    setHistoryIndex(null);
    setActiveSuggestion(null);
    setSuggestOpen(false);
    onInputChange(next);
    focusInput(next);
  };

  const performSubmit = (rawText: string) => {
    if (ended) {
      setFeedback({ tone: 'error', text: '战斗已结束，无法再下达命令。' });
      return;
    }
    if (paused) {
      setFeedback({ tone: 'info', text: '已暂停：按 Ctrl+P 恢复后再完成部署。' });
      setForceFeedback(true);
      setSuggestOpen(false);
      return;
    }
    if (composingRef.current) return;
    const text = rawText.trim();
    const result = onSubmit(text);
    setSuggestOpen(false);
    setActiveSuggestion(null);
    if (!result) {
      setFeedback({ tone: 'error', text: '战斗已结束，无法再下达命令。' });
      return;
    }
    if (!result.ok) {
      const firstError = result.errors[0]?.message ?? '命令无法识别，请检查番号与行动写法。';
      setFeedback({ tone: 'error', text: firstError });
      return;
    }
    const usefulWarnings = filterWarnings(result.warnings);
    const warningText = usefulWarnings.length > 0 ? ` ${usefulWarnings.join(' ')}` : '';
    if (text.length > 0) {
      const clock = getClock(state);
      historyIdRef.current += 1;
      setHistory((prev) => [
        ...prev.slice(-39),
        { id: historyIdRef.current, text, node: state.node + 1, clock: clock.clock },
      ]);
    }
    setHistoryIndex(null);
    setForceFeedback(false);
    draftRef.current = '';
    if (text.length > 0) {
      setFeedback({ tone: 'ok', text: `${result.message} 本回合已推进。${warningText}`.trim() });
    } else {
      setFeedback({ tone: 'info', text: `${result.message}${warningText}`.trim() });
    }
    onInputChange('');
    focusInput('');
  };

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    performSubmit(input);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      if (composingRef.current || event.nativeEvent.isComposing) {
        event.preventDefault();
        return;
      }
      if (suggestionsVisible && activeSuggestion !== null && suggestions[activeSuggestion]) {
        event.preventDefault();
        event.stopPropagation();
        applySuggestionChoice(suggestions[activeSuggestion]);
        return;
      }
      return; // native form submit -> handleSubmit
    }
    if (event.key === 'Escape') {
      if (input.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        applyInput('');
        setFeedback(null);
      }
      return;
    }
    if (suggestionsVisible) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveSuggestion((prev) => (prev === null ? 0 : (prev + 1) % suggestions.length));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveSuggestion((prev) => (prev === null ? suggestions.length - 1 : (prev - 1 + suggestions.length) % suggestions.length));
        return;
      }
      if (event.key === 'Tab' && !event.shiftKey && activeSuggestion !== null && suggestions[activeSuggestion]) {
        event.preventDefault();
        applySuggestionChoice(suggestions[activeSuggestion]);
        return;
      }
    }
    if (event.key === 'ArrowUp') {
      if (history.length === 0) return;
      event.preventDefault();
      if (historyIndex === null) {
        draftRef.current = input;
        const next = history.length - 1;
        setHistoryIndex(next);
        setFeedback(null);
        setForceFeedback(false);
        onInputChange(history[next].text);
      } else if (historyIndex > 0) {
        const next = historyIndex - 1;
        setHistoryIndex(next);
        setFeedback(null);
        setForceFeedback(false);
        onInputChange(history[next].text);
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      if (historyIndex === null) return;
      event.preventDefault();
      setFeedback(null);
      if (historyIndex < history.length - 1) {
        const next = historyIndex + 1;
        setHistoryIndex(next);
        setForceFeedback(false);
        onInputChange(history[next].text);
      } else {
        setHistoryIndex(null);
        setForceFeedback(false);
        onInputChange(draftRef.current);
      }
    }
  };

  const previewErrors = previewResult && !previewResult.ok ? previewResult.errors : [];
  const previewItems = previewResult?.ok ? previewResult.items : [];
  const previewWarnings = filterWarnings(previewResult?.warnings ?? []);

  let feedbackTone: 'ok' | 'error' | 'info' | 'preview' = 'info';
  let feedbackContent: ReactNode = null;
  let feedbackTitle = '';

  if (suggestionsVisible) {
    // 正在输入番号/集团片段：不让“未识别部队 3”这类预览错误打断搜索。
    feedbackTone = 'info';
    feedbackContent = (
      <>
        <span className="console__fb-icon console__fb-icon--info" aria-hidden="true">⌕</span>
        <span>↑↓ 选择下拉，Enter / Tab 填入；或继续输入行动与目标（如 进攻F4区）</span>
      </>
    );
  } else if (!forceFeedback && trimmed && previewResult) {
    if (previewErrors.length > 0) {
      feedbackTone = 'error';
      feedbackTitle = previewErrors.map((error) => error.message).join(' ');
      feedbackContent = (
        <>
          <span className="console__fb-icon" aria-hidden="true">!</span>
          <span>{previewErrors[0].message}</span>
          {previewErrors.length > 1 && <span className="console__fb-more">另有 {previewErrors.length - 1} 处问题</span>}
        </>
      );
    } else if (previewItems.length > 0) {
      feedbackTone = 'preview';
      const summaries = previewItems.map((item) => item.summary);
      const shown = summaries.length > 2 ? `${summaries.slice(0, 2).join('；')} 等 ${summaries.length} 条` : summaries.join('；');
      feedbackTitle = `本回合部署：${summaries.join('；')}${previewWarnings.length ? ` ${previewWarnings.join(' ')}` : ''}`;
      feedbackContent = (
        <>
          <span className="console__fb-icon" aria-hidden="true">✓</span>
          <span className="console__fb-text">{`本回合部署：${shown}`}</span>
          {previewWarnings.length > 0 && <span className="console__fb-warn">{previewWarnings[0]}</span>}
          <span className="console__fb-action" aria-hidden="true">Enter 完成部署</span>
        </>
      );
    }
  } else if (feedback) {
    feedbackTone = feedback.tone;
    feedbackTitle = feedback.text;
    feedbackContent = (
      <>
        <span className="console__fb-icon" aria-hidden="true">{feedback.tone === 'ok' ? '✓' : feedback.tone === 'error' ? '!' : '›'}</span>
        <span className="console__fb-text">{feedback.text}</span>
      </>
    );
  } else if (paused) {
    feedbackTone = 'info';
    feedbackContent = (
      <>
        <span className="console__fb-icon console__fb-icon--info" aria-hidden="true">›</span>
        <span>已暂停：计时已冻结。可先输入命令，按 Ctrl+P 恢复后再按 Enter 完成部署。</span>
      </>
    );
  } else {
    feedbackTone = 'info';
    feedbackContent = (
      <>
        <span className="console__fb-icon console__fb-icon--info" aria-hidden="true">›</span>
        <span>本回合可部署多个单位 · 多条命令用分号分隔 · Enter 完成部署并推进 · 不输入直接 Enter 结束本回合</span>
      </>
    );
  }

  const statusText = ended ? '战斗结束' : paused ? '已暂停 · 可预先输入' : '等待部署';

  return (
    <section
      className={`panel console on-ink${paused ? ' is-paused' : ''}${ended ? ' is-ended' : ''}${suggestionsVisible ? ' is-suggesting' : ''}`}
      aria-labelledby="console-title"
    >
      <header className="console__head">
        <div className="console__title">
          <span className={`console__status-dot${ended ? ' is-ended' : paused ? ' is-paused' : ''}`} aria-hidden="true" />
          <h2 id="console-title">指挥终端</h2>
          <span className="console__en">COMMAND TERMINAL</span>
        </div>
        <div className="console__status">
          <span>{statusText}</span>
          <span className="console__status-sep" aria-hidden="true" />
          <span className="tnum">{turnLabel}</span>
          {!ended && !paused && (
            <>
              <span className="console__status-sep" aria-hidden="true" />
              <span className="console__status-manual">手动结束</span>
            </>
          )}
        </div>
      </header>

      <div className="console__log" ref={logRef} aria-label="已下达命令记录">
        {history.length === 0 ? (
          ended ? (
            <div className="console__empty">
              <span className="console__empty-mark" aria-hidden="true">⌘</span>
              <span>战斗已经结束。查看战报，复盘这一局的侦察、兵力与后花园。</span>
            </div>
          ) : (
            <div className="console__starter">
              <div className="console__starter-head">
                <span className="console__empty-mark" aria-hidden="true">⌘</span>
                <span>
                  {roundLimit > 0
                    ? `尚未下达本回合命令。本局共 ${roundLimit} 回合（双方各 ${roundLimit} 招），按 Enter 完成并推进；回合不会自动结束。`
                    : '尚未下达本回合命令。直接写番号与行动，按 Enter 完成并推进；回合不会自动结束。'}
                </span>
              </div>
              <div className="console__starter-cards">
                <div className="starter-card">
                  <span className="starter-card__num">01</span>
                  <div>
                    <b>先侦察</b>
                    <p>让排前出；侦察姿态的排可照亮 3 格内的敌军。</p>
                  </div>
                </div>
                <div className="starter-card">
                  <span className="starter-card__num">02</span>
                  <div>
                    <b>再集中</b>
                    <p>用两三个营打一个点；防守方受击减免更高。</p>
                  </div>
                </div>
                <div className="starter-card">
                  <span className="starter-card__num">03</span>
                  <div>
                    <b>用阵地</b>
                    <p>A–D 阵地可集结部队；C集团全部转移到B阵地。</p>
                  </div>
                </div>
              </div>
            </div>
          )
        ) : (
          history.map((entry) => (
            <div className="cmd-row" key={entry.id}>
              <span className="cmd-row__time tnum">{entry.clock}</span>
              <span className="cmd-row__node tnum">N{String(entry.node).padStart(2, '0')}</span>
              <span className="cmd-row__mark" aria-hidden="true">›</span>
              <span className="cmd-row__text">{entry.text}</span>
            </div>
          ))
        )}
      </div>

      <form className="console__compose" ref={composeRef} onSubmit={handleSubmit}>
        <div className="console__prompt-row">
          <label htmlFor="command-input" className="console__prompt">
            <span className="console__prompt-mark" aria-hidden="true">›</span>
            指挥官，请部署本回合
          </label>
          <span className="console__keys" aria-hidden="true">
            <kbd>Enter</kbd> 完成部署
            <span className="console__keys-sep">·</span>
            <kbd>↑</kbd><kbd>↓</kbd> 历史 / 选建议
            <span className="console__keys-sep">·</span>
            <kbd>Ctrl</kbd><kbd>P</kbd> 暂停
            <span className="console__keys-sep">·</span>
            <kbd>F1</kbd> 手册
          </span>
        </div>

        <div className="console__field-wrap">
          <div className="console__field">
            <span className="console__field-mark" aria-hidden="true">❯</span>
            <input
              ref={inputRefLocal}
              id="command-input"
              className="console__input"
              type="text"
              value={input}
              onChange={(event) => handleChange(event.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => {
                if (input.trim().length > 0 && !/\s$/.test(input)) setSuggestOpen(true);
              }}
              onBlur={(event) => {
                const next = event.relatedTarget as Node | null;
                if (!composeRef.current?.contains(next)) {
                  setSuggestOpen(false);
                  setActiveSuggestion(null);
                }
              }}
              onCompositionStart={() => {
                composingRef.current = true;
                setComposing(true);
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
                setComposing(false);
              }}
              placeholder={
                ended
                  ? '战斗已结束，无法下达命令。'
                  : paused
                    ? '已暂停：可先输入命令，按 Ctrl+P 恢复后再按 Enter 完成部署'
                    : '例如：2师3营进攻F4区；1师各排侦察E3区 · 输入 3 可搜索部队/集团'
              }
              aria-label="本回合部署命令"
              aria-describedby="command-feedback"
              aria-autocomplete="list"
              aria-expanded={suggestionsVisible}
              aria-controls="command-suggestions"
              aria-activedescendant={
                suggestionsVisible && activeSuggestion !== null ? `command-suggestion-${activeSuggestion}` : undefined
              }
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="send"
              disabled={ended}
              autoFocus
            />
            {composing && <span className="console__composing">输入中…</span>}
            <button
              type="submit"
              className="console__send"
              disabled={ended}
              aria-label={trimmed ? '完成本回合部署并推进' : '不部署，直接结束本回合'}
            >
              <SendIcon size={14} />
              <span>{trimmed ? '完成部署' : '结束回合'}</span>
            </button>
          </div>

          {suggestionsVisible && (
            <div
              className="console__suggest"
              id="command-suggestions"
              role="listbox"
              aria-label="部队、集团与阵地搜索建议"
              onMouseDown={(event) => event.preventDefault()}
            >
              <div className="console__suggest-head">
                <span>
                  匹配 <b className="tnum">{suggestions.length}</b> 项
                  {getSuggestionContext(input)?.raw ? <em>「{getSuggestionContext(input)?.raw}」</em> : null}
                </span>
                <span className="console__suggest-keys">
                  <kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>Enter</kbd> 填入
                </span>
              </div>
              <div className="console__suggest-list" ref={suggestListRef}>
                {suggestions.map((suggestion, index) => (
                  <button
                    key={suggestion.key}
                    type="button"
                    id={`command-suggestion-${index}`}
                    role="option"
                    aria-selected={index === activeSuggestion}
                    className={`suggest-item${index === activeSuggestion ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    onPointerDown={(event) => {
                      // 保持输入框焦点，避免下拉在 click 之前因 blur 收起；真正的填入在 onClick。
                      event.preventDefault();
                    }}
                    onClick={() => applySuggestionChoice(suggestion)}
                  >
                    <span className={`suggest-item__icon suggest-item__icon--${suggestion.tone}`} aria-hidden="true">
                      {suggestion.icon}
                    </span>
                    <span className="suggest-item__main">
                      <span className="suggest-item__label">{suggestion.label}</span>
                      <span className="suggest-item__detail">{suggestion.detail}</span>
                    </span>
                    <span className={`suggest-item__badge tnum${suggestion.kind === 'formation' ? ' is-count' : ''}`}>
                      {suggestion.badge}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div
          id="command-feedback"
          className={`console__feedback console__feedback--${feedbackTone}`}
          role="status"
          aria-live="polite"
          title={feedbackTitle || undefined}
        >
          {feedbackContent}
        </div>

        {dynamicExamples.length > 0 && !ended && (
          <div className="console__examples" aria-label="命令示例">
            <span className="console__examples-label">试例</span>
            {dynamicExamples.map((example) => (
              <button
                key={example}
                type="button"
                className="example-chip"
                onClick={() => applyInput(example)}
                title="填入命令终端"
              >
                {example}
              </button>
            ))}
            <span className="console__examples-hint">
              {paused ? '已暂停，计时已冻结' : '输入番号自动搜索 · 分号分隔多条命令'}
            </span>
          </div>
        )}
      </form>
    </section>
  );
}
