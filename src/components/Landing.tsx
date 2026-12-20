import type { ChangeEvent, ReactNode } from 'react';
import { Brand } from './Brand';
import { TacticalSchematic } from './TacticalSchematic';
import { ArrowRightIcon, BookIcon, ShieldIcon } from './icons';
import {
  DIFFICULTY_LABEL,
  DIFFICULTY_NOTE,
  DURATION_LABEL,
  ROUND_LIMIT_LABEL,
  type GameSettings,
} from '../settings';
import type { Difficulty } from '../game/types';

interface LandingProps {
  settings: GameSettings;
  onChange: (patch: Partial<GameSettings>) => void;
  onStart: () => void;
  onHelp: () => void;
}

type MatchLengthKey = 'time-300' | 'time-600' | 'rounds-8' | 'rounds-12';

const MATCH_NOTE: Record<MatchLengthKey, string> = {
  'time-300': '快节奏：整局 5 分钟真实倒计时；回合不自动结束，按 Enter 手动推进，适合已熟悉操作后速战。',
  'time-600': '推荐：整局 10 分钟真实倒计时；回合不自动结束，可从容读图、搜索部队、下达多条命令，再按 Enter 推进。',
  'rounds-8': '8 回合：双方各 8 招，按 Enter 8 次后按剩余兵力结算；没有整局倒计时，可从容部署。',
  'rounds-12': '12 回合：双方各 12 招，按 Enter 12 次后按剩余兵力结算；没有整局倒计时，适合打完整场攻防。',
};

function SegmentedOption({
  name,
  value,
  checked,
  onChange,
  children,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className={`seg-option${checked ? ' is-checked' : ''}`}>
      <input
        type="radio"
        className="sr-only"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
      />
      <span className="seg-option__face">
        <span className="seg-option__label">{children}</span>
        {hint && <span className="seg-option__hint">{hint}</span>}
      </span>
    </label>
  );
}

export function Landing({ settings, onChange, onStart, onHelp }: LandingProps) {
  const backyardOn = settings.backyard;
  const roundLimit = settings.roundLimit;
  const matchKey: MatchLengthKey =
    roundLimit === 8
      ? 'rounds-8'
      : roundLimit === 12
        ? 'rounds-12'
        : settings.durationSec === 300
          ? 'time-300'
          : 'time-600';

  return (
    <div className="landing">
      <div className="landing__backdrop" aria-hidden="true">
        <svg className="landing__topo" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <g fill="none" stroke="#0f262d" strokeWidth="1" opacity=".16">
            <path d="M-80 720C120 610 250 700 380 640s220-160 380-110 240 200 440 120 280-170 360-150" />
            <path d="M-60 770C150 670 260 750 400 690s210-140 360-100 250 180 450 100 270-150 350-130" />
            <path d="M-40 820C170 730 280 800 420 740s200-120 340-90 260 160 460 80 260-130 340-110" />
            <path d="M-120 560C80 470 210 540 340 480s230-130 400-80 260 140 470 80" />
            <path d="M1180 -40C1140 80 1220 150 1160 250s-40 180 60 260 80 160 20 240" />
            <path d="M1230 -40C1190 80 1270 150 1210 250s-40 180 60 260 80 160 20 240" />
          </g>
          <g fill="none" stroke="#f8f4e9" strokeWidth="1.2" opacity=".35">
            <path d="M-100 650C110 540 240 630 370 570s220-150 380-100 240 190 440 110" />
            <path d="M1160 0C1120 120 1200 190 1140 290s-40 180 60 260" />
          </g>
        </svg>
        <div className="landing__dial">
          <svg viewBox="0 0 520 520" width="100%" height="100%">
            <g fill="none" stroke="#0a1f27" opacity=".22">
              <circle cx="260" cy="260" r="250" strokeWidth="1" />
              <circle cx="260" cy="260" r="205" strokeWidth="1" strokeDasharray="2 7" />
              <circle cx="260" cy="260" r="150" strokeWidth="1" />
              <circle cx="260" cy="260" r="88" strokeWidth="1" strokeDasharray="3 5" />
              <path d="M260 0v520M0 260h520" strokeWidth="1" />
              <path d="M86 86l348 348M434 86L86 434" strokeWidth="1" opacity=".5" />
            </g>
            <g fill="#0a1f27" opacity=".34" fontFamily="Bahnschrift, sans-serif" fontSize="11" letterSpacing="2">
              <text x="260" y="24" textAnchor="middle">NORTH</text>
              <text x="260" y="508" textAnchor="middle">SOUTH</text>
              <text x="18" y="264">WEST</text>
              <text x="502" y="264" textAnchor="end">EAST</text>
            </g>
            <circle cx="260" cy="260" r="4" fill="#d84532" opacity=".7" />
            <path d="M260 60v34M260 426v34" stroke="#0a1f27" strokeWidth="1" opacity=".3" />
          </svg>
        </div>
        <div className="landing__side-label">
          <span>NORTHERN THEATRE</span>
          <span className="landing__side-rule" />
          <span>OPERATION NO. 001</span>
        </div>
        <span className="crop-mark crop-mark--tl" />
        <span className="crop-mark crop-mark--tr" />
        <span className="crop-mark crop-mark--bl" />
        <span className="crop-mark crop-mark--br" />
      </div>

      <header className="topbar topbar--landing on-ink">
        <Brand subtitle="北线战区 · 作战指挥系统" />
        <div className="topbar__spacer" />
        <div className="topbar__meta">
          <span className="topbar__meta-label">TEXT-COMMAND WARFARE</span>
          <span className="topbar__meta-divider" />
          <span>北线战区 · 想定 001</span>
        </div>
        <button type="button" className="topbar-btn" onClick={onHelp}>
          <BookIcon size={16} />
          <span>作战手册</span>
          <kbd>F1</kbd>
        </button>
      </header>

      <main className="landing__main">
        <section className="hero" aria-labelledby="landing-title">
          <div className="hero__eyebrow">
            <span className="live-dot" />
            <span>文字指挥 · 迷雾战场</span>
            <span className="hero__eyebrow-en">NO MAP. NO HEALTH BARS. JUST ORDERS.</span>
          </div>

          <div className="hero__title-wrap">
            <h1 id="landing-title" className="hero__title">
              战争模拟器
            </h1>
            <div className="hero__seal" aria-hidden="true">
              <span>绝密</span>
              <small>TOP SECRET</small>
            </div>
          </div>

          <div className="hero__title-en">
            <span>WAR SIMULATOR</span>
            <span className="hero__title-rule" />
            <span className="hero__title-issue">ISSUE 001 / 2026</span>
          </div>

          <p className="hero__lede">
            你是指挥官。没有可以点选的士兵，也没有一目了然的血条——只有一张被迷雾覆盖的作战地图，和 7,500 名看不见的部下。
            <strong>用中文命令调遣师、团、营、排，在时限或回合数内击毁敌方司令官、耗尽敌军兵力，或先一步踏入敌方后花园。</strong>
          </p>

          <ul className="hero__features" aria-label="游戏特色">
            <li className="feature">
              <span className="feature__num">01</span>
              <div>
                <h2>文字指挥</h2>
                <p>不用写“令”：直接写番号与行动，一回合可下多条命令；输入 3 即可搜索部队/集团。</p>
              </div>
            </li>
            <li className="feature">
              <span className="feature__num">02</span>
              <div>
                <h2>战争迷雾</h2>
                <p>敌军只在目视瞬间显形。排是唯一的眼睛，派它们去勘测。</p>
              </div>
            </li>
            <li className="feature">
              <span className="feature__num">03</span>
              <div>
                <h2>后花园</h2>
                <p>可选规则：任何敌军踏入后花园即告负，逼你分兵守卫。</p>
              </div>
            </li>
            <li className="feature">
              <span className="feature__num">04</span>
              <div>
                <h2>纯键盘</h2>
                <p>从搜索番号、下令、暂停到查阅手册，双手不必离开键盘；鼠标悬停可点选单位。</p>
              </div>
            </li>
          </ul>

          <TacticalSchematic />
        </section>

        <aside className="briefing" aria-label="作战简报与对局设置">
          <div className="briefing__sheet">
            <div className="briefing__top">
              <div>
                <div className="kicker briefing__kicker">OPERATION BRIEF · 作战简报</div>
                <h2 className="briefing__title">拂晓行动</h2>
                <p className="briefing__meta">北线战区 · 第 1 日 05:00 · 蓝方指挥席</p>
              </div>
              <div className="stamp stamp--secret" aria-hidden="true">
                <span>绝密</span>
                <small>TOP SECRET</small>
              </div>
            </div>

            <div className="briefing__rule" />

            <p className="briefing__copy">
              指挥官：敌军正在北线集结。你部 <strong>7,500</strong> 人已于拂晓进入阵地。击毁敌方司令官，或使其兵力归零，即可结束战斗{backyardOn ? '；若你部突入敌方后花园，同样立即取胜' : ''}。
              {roundLimit > 0 ? (
                <>
                  本局为 <strong>{roundLimit} 回合</strong>制：双方各 {roundLimit} 招，按 <strong>Enter</strong> {roundLimit} 次后按剩余兵力判定胜负；回合不会自动结束，也<strong>没有整局倒计时</strong>。
                </>
              ) : (
                <>
                  回合部署<strong>没有倒计时，也不会自动结束</strong>：写下本回合命令（可多条，分号分隔；不必写“令”）后按 <strong>Enter</strong> 手动结束并推进；不输入直接 Enter 可跳过本回合。整局倒计时照常流逝，归零则以剩余兵力判定胜负。
                </>
              )}
            </p>

            <div className={`briefing__notice${backyardOn ? ' is-on' : ''}`}>
              {backyardOn ? <ShieldIcon size={16} /> : <span className="briefing__notice-dot" />}
              <p>
                {backyardOn ? (
                  <>
                    <strong>后花园规则已启用。</strong>任何敌方单位进入我方后花园（A6–B7）即告负；反过来，你部踏入敌方后花园（J1–K2）也立即取胜。
                  </>
                ) : (
                  <>
                    <strong>后花园规则未启用。</strong>本局只以司令官安危与剩余兵力判定胜负。
                  </>
                )}
              </p>
            </div>

            <fieldset className="setting-group">
              <legend className="setting-group__legend">
                <span>对局时长 / 轮数</span>
                <span className="setting-group__en">DURATION / ROUNDS</span>
              </legend>
              <div className="segmented segmented--4">
                {([300, 600] as const).map((value) => (
                  <SegmentedOption
                    key={value}
                    name="matchLength"
                    value={`time-${value}`}
                    checked={roundLimit === 0 && settings.durationSec === value}
                    onChange={() => onChange({ durationSec: value, roundLimit: 0 })}
                    hint={value === 300 ? '快节奏' : '推荐'}
                  >
                    {DURATION_LABEL[value]}
                  </SegmentedOption>
                ))}
                {([8, 12] as const).map((value) => (
                  <SegmentedOption
                    key={`rounds-${value}`}
                    name="matchLength"
                    value={`rounds-${value}`}
                    checked={roundLimit === value}
                    onChange={() => onChange({ roundLimit: value })}
                    hint={`各 ${value} 招`}
                  >
                    {ROUND_LIMIT_LABEL[value]}
                  </SegmentedOption>
                ))}
              </div>
              <p className="setting-note">{MATCH_NOTE[matchKey]}</p>
            </fieldset>

            <fieldset className="setting-group">
              <legend className="setting-group__legend">
                <span>后花园规则</span>
                <span className="setting-group__en">BACKYARD RULE</span>
              </legend>
              <div className="segmented segmented--2">
                <SegmentedOption
                  name="backyard"
                  value="on"
                  checked={settings.backyard}
                  onChange={() => onChange({ backyard: true })}
                  hint="推荐"
                >
                  启用
                </SegmentedOption>
                <SegmentedOption
                  name="backyard"
                  value="off"
                  checked={!settings.backyard}
                  onChange={() => onChange({ backyard: false })}
                  hint="纯歼灭"
                >
                  关闭
                </SegmentedOption>
              </div>
              <p className="setting-note">
                {backyardOn
                  ? '后花园四格开局均有守军，但别让守军被打穿：留意通往 A6–B7 的路线，也可以派一支快速排去摸敌方 J1–K2。'
                  : '没有后花园顾虑，全力寻找并击毁敌方司令官，或耗尽对方兵力。'}
              </p>
            </fieldset>

            <fieldset className="setting-group">
              <legend className="setting-group__legend">
                <span>敌军强度</span>
                <span className="setting-group__en">OPPONENT</span>
              </legend>
              <div className="segmented segmented--3">
                {(['recruit', 'veteran', 'ace'] as Difficulty[]).map((value) => (
                  <SegmentedOption
                    key={value}
                    name="difficulty"
                    value={value}
                    checked={settings.difficulty === value}
                    onChange={() => onChange({ difficulty: value })}
                  >
                    {DIFFICULTY_LABEL[value]}
                  </SegmentedOption>
                ))}
              </div>
              <p className="setting-note">{DIFFICULTY_NOTE[settings.difficulty]}</p>
            </fieldset>

            <button type="button" className="start-btn" onClick={onStart}>
              <span className="start-btn__badge">ENTER</span>
              <span className="start-btn__label">进入指挥席</span>
              <span className="start-btn__en">COMMENCE OPERATION</span>
              <ArrowRightIcon size={20} className="start-btn__arrow" />
            </button>

            <div className="briefing__foot">
              <span><kbd>Enter</kbd> 开始</span>
              <span><kbd>Tab</kbd> 切换选项</span>
              <span><kbd>F1</kbd> 作战手册</span>
            </div>
            <p className="briefing__turn-note">
              <span className="briefing__turn-dot" aria-hidden="true" />
              {roundLimit > 0
                ? `回合制部署：${roundLimit} 回合（各 ${roundLimit} 招）· Enter 手动结束 · 无部署倒计时 · 输入番号自动搜索`
                : '回合制部署：无部署倒计时 · Enter 手动结束本回合 · 输入番号自动搜索 · 图形=编制 · A–D 阵地集团'}
            </p>

            <div className="briefing__perforation" aria-hidden="true" />
            <div className="briefing__sign">
              <span>核准 / APPROVED</span>
              <span>北线战区司令部 · 绝密</span>
            </div>
          </div>
          <div className="briefing__shadow" aria-hidden="true" />
        </aside>
      </main>

      <footer className="landing__footer">
        <span>WAR SIMULATOR · 北线战区 · v1.0</span>
        <span className="landing__footer-mid">只用键盘，也能指挥一场战争。</span>
        <span>文字指挥 / 迷雾 / 后花园 / 5–10 分钟 · 8–12 回合</span>
      </footer>
    </div>
  );
}
