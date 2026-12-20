import { useState, type KeyboardEvent } from 'react';
import { Modal } from './Modal';
import { CloseIcon, ShieldIcon, CrosshairIcon, StarIcon, EyeIcon } from './icons';

export type HelpTab = 'rules' | 'commands' | 'keys';

interface HelpModalProps {
  onClose: () => void;
  initialTab?: HelpTab;
  /** 对局中打开时，可把示例直接填入命令终端。 */
  onUseExample?: (text: string) => void;
}

const TABS: { id: HelpTab; label: string; en: string }[] = [
  { id: 'rules', label: '作战规则', en: 'RULES' },
  { id: 'commands', label: '命令语法', en: 'COMMANDS' },
  { id: 'keys', label: '操作与要诀', en: 'KEYS & TIPS' },
];

const EXAMPLES = [
  { text: '2师3营进攻F4区', note: '6营单独向 F4 区进攻；遇敌接战，抵达空目标后转入防守。' },
  { text: '1师各排侦察E3区', note: '1师的 3 个排前出侦察；侦察姿态的排能看到 3 格内的敌军。' },
  { text: '3师各部防守', note: '3师全部 10 个单位原地固守，享受防守加成。' },
  { text: '4营行进至D4区；5排侦察F4区', note: '用分号一次下达两条命令。' },
  { text: 'C集团全部转移到B阵地', note: '把当前站在 C阵地（E5）上的全部我方单位调到 B阵地（F2）。' },
  { text: '3师2营前往A阵地', note: '直接命令 8营 前往 A阵地（E2）；也可以写“去A阵地”。' },
  { text: '1师各部急行至D4区', note: '强行军：速度 +1，但接下来 2 个回合战斗力只有 65%。' },
  { text: '2师3营1排收拢', note: '让打散的 6排 原地收拢；组织度恢复到 25 后即可再次下令。' },
];

export function HelpModal({ onClose, initialTab = 'rules', onUseExample }: HelpModalProps) {
  const [tab, setTab] = useState<HelpTab>(initialTab);

  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = TABS.findIndex((item) => item.id === tab);
    let next = current;
    if (event.key === 'ArrowRight') next = (current + 1) % TABS.length;
    if (event.key === 'ArrowLeft') next = (current - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    const nextTab = TABS[next];
    setTab(nextTab.id);
    document.getElementById(`help-tab-${nextTab.id}`)?.focus();
  };

  return (
    <Modal onClose={onClose} labelledBy="help-title" className="help-modal">
      <header className="modal-head">
        <div>
          <div className="kicker modal-kicker">FIELD MANUAL · 指挥官手册</div>
          <h2 id="help-title" className="modal-title">
            读懂战场，再下达命令。
          </h2>
        </div>
        <button type="button" className="icon-btn icon-btn--paper" onClick={onClose} aria-label="关闭手册">
          <CloseIcon size={20} />
        </button>
      </header>

      <div className="help-tabs" role="tablist" aria-label="手册章节">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            id={`help-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`help-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            data-autofocus={tab === item.id ? '' : undefined}
            className={`help-tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
            onKeyDown={handleTabKey}
          >
            <span className="help-tab__num">0{index + 1}</span>
            <span>{item.label}</span>
            <span className="help-tab__en">{item.en}</span>
          </button>
        ))}
      </div>

      <div className="help-body">
        {tab === 'rules' && (
          <div id="help-panel-rules" role="tabpanel" aria-labelledby="help-tab-rules" className="help-panel">
            <p className="help-lede">
              你指挥蓝方，在 5/10 分钟或 8/12 回合内击溃红方。没有可见的血条、也没有可以点选的士兵——你通过地图、情报和一道道文字命令来指挥。<strong>回合部署没有倒计时，由你按 Enter 手动结束本回合</strong>；对局长度可在简报页选择整局时长或回合数。
            </p>

            <div className="turn-rule-card">
              <div className="turn-rule-card__label">回合与部署 · TURN &amp; DEPLOYMENT</div>
              <p>
                每个回合是一个“节点”。部署期间世界静止，<strong>不会自动结束，也没有部署倒计时</strong>：你可以从容读图、查番号、搜索部队、写下多条命令；
                <strong>按 Enter（或“完成部署”）才结束本回合</strong>，部队移动、交战、侦察与 AI 行动随后一同结算，并进入下一回合。
                不输入直接 <kbd>Enter</kbd> 可跳过本回合。
              </p>
              <p>
                <strong>对局长度二选一：</strong><strong>限时</strong>为 5 或 10 分钟，整局倒计时按真实时间流逝（<kbd>Ctrl</kbd>+<kbd>P</kbd> 可暂停冻结）；
                <strong>回合制</strong>为 8 或 12 回合——双方各 8/12 招，你按 <kbd>Enter</kbd> 8/12 次后，按剩余兵力/存活单位数结算，<strong>没有整局倒计时</strong>。
                顶栏在限时模式显示“剩余时间”，在回合模式显示“剩余回合”（如 <code>06 / 08</code>）。
              </p>
              <p>
                <strong>一回合可安排多个单位：</strong>用分号（<code>；</code>）分隔多条命令，例如
                <code>2师3营进攻F4区；1师各排侦察E3区；3师各部防守</code>，一次 Enter 全部执行。
              </p>
              <p>
                <strong>不需要写“令”字：</strong>直接说 <code>3师2营进攻F4区</code> 即可；旧写法 <code>令3师2营进攻F4区</code> 仍兼容。
                输入时还会出现<strong>模糊搜索下拉</strong>：输入 <code>3</code> 列出相关单位/集团，输入 <code>3师2营</code> 直接找到可操作单位；<kbd>↑</kbd><kbd>↓</kbd> 选择，<kbd>Enter</kbd> 或 <kbd>Tab</kbd> 填入。
              </p>
            </div>

            <section className="help-section">
              <h3 className="help-h3">
                <span>胜负条件</span>
                <span className="help-h3__en">VICTORY CONDITIONS</span>
              </h3>
              <div className="rule-cards">
                <article className="rule-card">
                  <span className="rule-card__icon"><StarIcon size={18} /></span>
                  <div>
                    <h4>击毁司令官</h4>
                    <p>任意一方司令官阵亡，该方立即失败。我方司令官开局位于 B6 后花园内。</p>
                  </div>
                </article>
                <article className="rule-card">
                  <span className="rule-card__icon"><CrosshairIcon size={18} /></span>
                  <div>
                    <h4>打光兵力</h4>
                    <p>双方初始各 7,500 兵力。任意一方总兵力归零，立即失败。</p>
                  </div>
                </article>
                <article className="rule-card">
                  <span className="rule-card__icon"><ShieldIcon size={18} /></span>
                  <div>
                    <h4>后花园 <em>可选规则</em></h4>
                    <p>启用后，任何敌方单位（含打散单位）进入我方后花园任意一格，我方立即失败；反之亦然。后花园四格开局均有守军，敌军须先击溃守军、腾出格子才能踏入。</p>
                  </div>
                </article>
                <article className="rule-card">
                  <span className="rule-card__icon"><EyeIcon size={18} /></span>
                  <div>
                    <h4>时限 / 回合数判定</h4>
                    <p>限时模式：整局倒计时（5 或 10 分钟）按真实时间流逝，归零仍未分出胜负时比较剩余兵力；回合模式：双方各 8 或 12 招（你按 Enter 8/12 次）后立即比较剩余兵力。兵力相等则比较存活单位数；仍相等判平局。</p>
                  </div>
                </article>
              </div>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>编制与兵力</span>
                <span className="help-h3__en">ORDER OF BATTLE</span>
              </h3>
              <p className="help-p">
                每方 31 个单位，合计 7,500 兵力。编制为：3 个师，每师 3 个团，每团 1 个营，每营 1 个排；另有 1 名司令官。
              </p>
              <div className="manual-table-wrap">
                <table className="manual-table">
                  <thead>
                    <tr>
                      <th>单位</th>
                      <th>数量</th>
                      <th>单兵兵力</th>
                      <th>攻击系数</th>
                      <th>机动</th>
                      <th>侦察</th>
                      <th>战场角色</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><span className="type-dot type-dot--cmd" />司令官</td>
                      <td>1</td>
                      <td className="tnum">120</td>
                      <td className="tnum">0.50</td>
                      <td>1 格</td>
                      <td>1 格</td>
                      <td>被击毁即败，必须保护</td>
                    </tr>
                    <tr>
                      <td><span className="type-dot type-dot--hq" />师部</td>
                      <td>3</td>
                      <td className="tnum">300</td>
                      <td className="tnum">0.45</td>
                      <td>1 格</td>
                      <td>1 格</td>
                      <td>团部的上级；被毁则团部失联</td>
                    </tr>
                    <tr>
                      <td><span className="type-dot type-dot--hq" />团部</td>
                      <td>9</td>
                      <td className="tnum">200</td>
                      <td className="tnum">0.55</td>
                      <td>1 格</td>
                      <td>1 格</td>
                      <td>营的上级；被毁则营、排失联</td>
                    </tr>
                    <tr>
                      <td><span className="type-dot type-dot--bn" />营</td>
                      <td>9</td>
                      <td className="tnum">400</td>
                      <td className="tnum">1.00</td>
                      <td>1 格</td>
                      <td>1 格</td>
                      <td>主力作战单位，排的上级</td>
                    </tr>
                    <tr>
                      <td><span className="type-dot type-dot--pl" />排</td>
                      <td>9</td>
                      <td className="tnum">120</td>
                      <td className="tnum">0.35</td>
                      <td>2 格</td>
                      <td>2 格</td>
                      <td>最小单位；唯一能有效前出侦察的兵种</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="help-note">
                指挥链：团部看师部、营看团部、排看营。上级存活时下级攻击 +10%；上级被歼后，下级攻击 −15%、受击伤害 +15%，并显示“失联”。师部、团部与司令官不是战斗单位，不要把它们派去冲锋。
              </p>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>地图、军力部署与阵地</span>
                <span className="help-h3__en">MAP &amp; DEPLOYMENT</span>
              </h3>
              <ul className="help-list">
                <li>
                  <strong>数字 = 全军番号。</strong>我方标记直接写着 <code>6营</code>、<code>2师</code>、<code>6团</code>、<code>6排</code>；例如 <code>6营</code> 就是 <code>2师3营</code>。短番号与完整番号都能直接写进命令。
                </li>
                <li>
                  <strong>图形 = 编制（军力部署）。</strong>每个我方标记下方的小图形直接显示格内部队构成（司令官本身用大星标表示，不再重复图形）：
                  <b className="help-shape help-shape--bn">■</b> 方块=营、<b className="help-shape help-shape--pl">◆</b> 菱形=排、
                  <b className="help-shape help-shape--reg">●</b> 圆形=团部、<b className="help-shape help-shape--div">⬢</b> 六边形=师部。
                  例如 <b>■■■</b> = 3 个营，<b>■■◆◆</b> = 2 个营 + 2 个排；超过 6 个显示 <code>+N</code>。数字显示该格主单位番号，完整列表看小窗或右侧序列。
                </li>
                <li>
                  <strong>悬停小窗 + 点击选中。</strong>鼠标悬停任意部队格（触屏点击）立即弹出小窗，列出完整番号、短番号、状态、兵力与组织度；<strong>直接点击小窗里的单位行</strong>即可选中该单位，终端为空时自动把番号填入命令。也可以直接点击地图上的我方单位格选中主单位；叠放格可在小窗里精确选择。触屏点击后小窗固定在棋盘底部，点右上角 × 关闭。
                </li>
                <li>
                  <strong>A–D 阵地 / 集团。</strong>地图上有四处固定阵地：<code>A阵地</code>（E2）、<code>B阵地</code>（F2）、<code>C阵地</code>（E5）、<code>D阵地</code>（F5），格子带金色虚线框与 <b>A阵地</b>–<b>D阵地</b> 标签。站在某阵地格上的全部我方单位组成同名集团，例如 <code>C集团</code> = 当前站在 C阵地的所有单位。点击地图上的阵地标签可把 <code>C集团 </code> 填进终端；命令示例：<code>C集团全部转移到B阵地</code>、<code>3师2营前往A阵地</code>、<code>A集团防守</code>。空阵地会提示没有我方单位；直接写坐标如 <code>A5区</code> 仍然有效，与 <code>A阵地</code> 不同。
                </li>
                <li>
                  <strong>搜索补全。</strong>输入 <code>3</code> 会列出与 3 相关的单位、建制与集团；输入 <code>3师2营</code> 直接定位单位；输入 <code>C集团</code> 找到集团。按 <kbd>↑</kbd><kbd>↓</kbd> 选择，<kbd>Enter</kbd> 或 <kbd>Tab</kbd> 填入；也可以直接忽略下拉、继续写行动。
                </li>
              </ul>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>迷雾与侦察</span>
                <span className="help-h3__en">FOG OF WAR</span>
              </h3>
              <ul className="help-list">
                <li>
                  <strong>只有自己的单位能照亮战场。</strong>所有单位基础侦察半径为 1 格；排为 2 格；执行“侦察”姿态时额外 +1 格（排 3 格，其余 2 格）。以横、竖、斜的最大格数计算。
                </li>
                <li>
                  <strong>敌军只在目视接触时显形。</strong>没有专门的侦察兵种——排就是你的眼睛。排只有 120 兵力，被营抓住会很快被吃掉。
                </li>
                <li>
                  <strong>失去接触会留下“最后位置”。</strong>地图上用琥珀色虚线标记，约保留 2 个回合；它只是旧情报，不代表敌人还在那里。
                </li>
                <li>
                  <strong>统计只算“现探明”。</strong>“现探明敌方”只统计正在目视接触中的敌军；“现打散敌方”只统计目视到的打散残部。已确认歼敌来自交战结果，未接触的敌军不计入。
                </li>
              </ul>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>交战、姿态与打散</span>
                <span className="help-h3__en">COMBAT & MORALE</span>
              </h3>
              <div className="help-two-col">
                <div>
                  <h4 className="help-h4">姿态修正</h4>
                  <ul className="help-list help-list--tight">
                    <li><strong>进攻</strong>：输出 ×1.15，受击 ×0.95；主动压上、寻找目标。</li>
                    <li><strong>防守</strong>：受击 ×0.78，输出 ×1.0；原地固守最耐打。</li>
                    <li><strong>待命</strong>：受击 ×0.86，输出 ×0.90；原地休整，组织度恢复较快。</li>
                    <li><strong>行进 / 侦察</strong>：火力打折；侦察姿态换来额外 1 格视野。</li>
                    <li><strong>撤退 / 突围</strong>：可脱离与敌接触；突围速度 +1，但持续损耗组织度。</li>
                  </ul>
                </div>
                <div>
                  <h4 className="help-h4">打散与收拢</h4>
                  <ul className="help-list help-list--tight">
                    <li>当组织度降至 0，或兵力降到编制上限的 20% 以下，单位进入<strong>打散</strong>状态并自动向己方基地方向后撤。</li>
                    <li>打散单位无法接受其他命令，必须先<strong>收拢</strong>；在安全状态下也会缓慢自动恢复，组织度回到 40 后重新归队。</li>
                    <li>打散残部更脆弱、可被追击歼灭。用“收拢”保住老兵，或追击敌方的打散单位扩大战果。</li>
                    <li>强行军（“急行”或“1节点内”）速度 +1，但接下 2 个回合（节点）战斗力只有 65%。</li>
                  </ul>
                </div>
              </div>
              <div className="intel-tip">
                <span className="intel-tip__label">情报判读</span>
                <p>
                  敌方番号不会暴露，你只会看到“敌营部 / 敌排 / 敌团部”以及估计兵力。通过兵种数量与位置判断对方主攻方向；别被“最后位置”牵着走。
                </p>
              </div>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>敌军强度</span>
                <span className="help-h3__en">OPPONENT</span>
              </h3>
              <p className="help-p">
                三档难度只改变敌方 AI 的侦察密度、反应速度、协同规模与对后花园的企图，不改变双方兵力与单位数值。
                <strong>新兵</strong>反应迟缓、协同较少；<strong>老练</strong>会集中两三个营进攻并尝试小股穿插；<strong>王牌</strong>更激进，擅长抓住防线空隙直取后花园。
              </p>
            </section>
          </div>
        )}

        {tab === 'commands' && (
          <div id="help-panel-commands" role="tabpanel" aria-labelledby="help-tab-commands" className="help-panel">
            <p className="help-lede">
              所有命令都写成一句中文：“对谁、做什么、去哪里”。<strong>不需要加“令”字</strong>，直接写 <code>2师3营进攻A5区</code>、<code>C集团全部转移到B阵地</code>；旧写法 <code>令2师3营进攻A5区</code> 仍然兼容。多个命令用分号隔开。
            </p>

            <div className="syntax-card">
              <div className="syntax-card__label">命令结构</div>
              <div className="syntax-formula">
                <span className="tok tok--unit">部队 / 集团</span>
                <span className="tok tok--action">行动</span>
                <span className="tok tok--target">目标区 / 阵地</span>
                <span className="syntax-sep">·</span>
                <span className="syntax-example">2师3营 进攻 F4区</span>
              </div>
              <p>
                目标可以写在行动前或行动后，如 <code>向A5区进攻</code> 与 <code>进攻A5区</code> 等价；加上 <code>至/到</code> 也可识别。
                目标还可以是阵地：<code>A阵地 / B阵地 / C阵地 / D阵地</code>（或 <code>A点</code>），例如 <code>3师2营前往A阵地</code>。
                一条命令只能指定一个目标；分号（<code>；</code> / <code>;</code>）、句号或换行可分隔多条命令。
              </p>
              <p>
                <strong>搜索补全：</strong>输入 <code>3</code> 会出现与 3 相关的单位/集团下拉；输入 <code>3师2营</code> 直接定位可操作单位；输入 <code>C集团</code> 找到集团。
                <kbd>↑</kbd><kbd>↓</kbd> 选择，<kbd>Enter</kbd> / <kbd>Tab</kbd> 填入；不打字、继续写行动也可以，下拉会自动收起。
              </p>
            </div>

            <section className="help-section">
              <h3 className="help-h3">
                <span>怎么点兵</span>
                <span className="help-h3__en">SELECTING UNITS</span>
              </h3>
              <div className="manual-table-wrap">
                <table className="manual-table manual-table--compact">
                  <thead>
                    <tr>
                      <th>你写的</th>
                      <th>选中的单位</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td><code>2师3营</code></td><td>6营</td><td>2师第 3 个营（<code>2师3营部</code> 同义）</td></tr>
                    <tr><td><code>2师3营1排</code></td><td>6排</td><td>该营配属排；<code>2师3排</code>、<code>6排</code> 也可</td></tr>
                    <tr><td><code>2师3营各部</code></td><td>6营 + 6排</td><td>营与配属排一起行动</td></tr>
                    <tr><td><code>2师各部</code></td><td>2师全部 10 个单位</td><td>含师部、3 个团部、3 个营、3 个排</td></tr>
                    <tr><td><code>2师3团各部</code></td><td>6团部 + 6营 + 6排</td><td>整团行动</td></tr>
                    <tr><td><code>1师各排</code></td><td>1排、2排、3排</td><td>师内某类型全部单位</td></tr>
                    <tr><td><code>所有排</code></td><td>9 个排</td><td>可写 <code>各排 / 全体排</code></td></tr>
                    <tr><td><code>所有营</code></td><td>9 个营</td><td>不含配属排</td></tr>
                    <tr><td><code>全军</code></td><td>除司令官外全部单位</td><td>也包括师部、团部，慎用</td></tr>
                    <tr><td><code>司令官</code></td><td>司令官本人</td><td>可写 <code>指挥官 / 司令部</code></td></tr>
                    <tr><td><code>6营</code></td><td>6营</td><td>全局番号：1–9 团 / 营 / 排 都可直接用</td></tr>
                    <tr><td><code>C集团</code> / <code>C集团全部</code></td><td>C阵地（E5）上的全部我方单位</td><td>站在 C阵地 格上的单位组成 C集团；A/B/D 同理；空阵地会提示</td></tr>
                    <tr><td><code>C阵地全部</code> / <code>A阵地各部</code></td><td>同上</td><td>也可写“阵地/点 + 全部/各部”；点击地图上的阵地标签可填入集团命令</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="help-note">
                师部、团部、营部都是独立单位：<code>2师</code> 只指 2师部，<code>2师3营</code> 只指 6营。要带上整个建制，记得加“各部”。
                阵地集团与坐标不同：<code>A阵地</code> 固定是 E2，<code>A5区</code> 才是坐标。打散单位不能接受除“收拢”外的命令；批量命令中的打散单位会被跳过并在终端提示。
              </p>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>行动一览</span>
                <span className="help-h3__en">ACTIONS</span>
              </h3>
              <div className="manual-table-wrap">
                <table className="manual-table manual-table--compact">
                  <thead>
                    <tr>
                      <th>行动</th>
                      <th>关键词</th>
                      <th>目标</th>
                      <th>结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td><span className="act act--attack">进攻</span></td><td>进攻 / 攻击 / 突击 / 强攻 / 出击 / 攻打</td><td>可省略</td><td>向目标推进，遇敌接战；省略目标时自动攻击最近的已探明敌军</td></tr>
                    <tr><td><span className="act act--move">行进</span></td><td>行进 / 移动 / 开进 / 前进 / 机动 / 转移 / 到达 / 前往 / 去 / 开往</td><td>必填</td><td>向目标机动，抵达后待命；途中遇敌会停下接战。目标可以是坐标或 A–D 阵地</td></tr>
                    <tr><td><span className="act act--defend">防守</span></td><td>防守 / 防御 / 驻守 / 驻扎 / 固守 / 坚守</td><td>可省略</td><td>原地固守；带目标时先移动到该区再防守</td></tr>
                    <tr><td><span className="act act--hold">待命</span></td><td>待命 / 待机 / 原地待命 / 停止</td><td>可省略</td><td>原地休整；带目标时先移动到该区</td></tr>
                    <tr><td><span className="act act--recon">侦察</span></td><td>侦察 / 搜索 / 探明 / 侦查</td><td>必填</td><td>前出到目标区，侦察半径 +1；火力较弱，避免接敌</td></tr>
                    <tr><td><span className="act act--retreat">撤退</span></td><td>撤退 / 后撤 / 撤离 / 退却</td><td>可省略</td><td>向目标或己方基地后撤，可脱离接触</td></tr>
                    <tr><td><span className="act act--retreat">突围</span></td><td>突围 / 突破</td><td>可省略</td><td>速度 +1 的后撤，可脱离接触；每回合额外损失少量组织度</td></tr>
                    <tr><td><span className="act act--rally">收拢</span></td><td>收拢 / 重整 / 集结 / 休整</td><td>不能带目标</td><td>原地休整，加快组织度恢复；打散单位必须先用它恢复</td></tr>
                    <tr><td><span className="act act--support">支援</span></td><td>支援 / 增援 / 驰援 / 援救</td><td>必填</td><td>“防守”的别名：移动到目标区并固守</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="help-note">
                强行军：在命令中写 <code>急行</code>、<code>强行军</code>，或加上 <code>在1节点内</code> / <code>1节点内到达</code>，移动力 +1；接下来 2 个回合（节点）战斗力只有 65%。这里“节点”即一个部署回合。例如：
                <code>1师各部1节点内到达B4区</code>。
              </p>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>现成命令</span>
                <span className="help-h3__en">READY-MADE ORDERS</span>
              </h3>
              <div className="example-list">
                {EXAMPLES.map((item) => (
                  <div className="example-row" key={item.text}>
                    <div className="example-row__main">
                      <code>{item.text}</code>
                      <span>{item.note}</span>
                    </div>
                    {onUseExample && (
                      <button
                        type="button"
                        className="example-use"
                        onClick={() => onUseExample(item.text)}
                      >
                        填入终端
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>容易出错的地方</span>
                <span className="help-h3__en">COMMON MISTAKES</span>
              </h3>
              <ul className="help-list">
                <li><strong>“2师”不是整个师。</strong>它只指 2师部；全师行动请写 <code>2师各部</code>。</li>
                <li><strong>不需要写“令”。</strong>直接写 <code>3师2营进攻F4区</code> 即可；写了“令”也仍兼容。</li>
                <li><strong>侦察一定要给目标区。</strong>写 <code>1排侦察C4区</code>，而不是只写“侦察”。</li>
                <li><strong>“C集团”是位置，不是番号。</strong>它只包括当前站在 C阵地（E5）上的我方单位；部队移走后就不再属于 C集团。空阵地会报错。</li>
                <li><strong>打散 ≠ 歼灭。</strong>打散的部队还活着，会占着编制、后撤并可能恢复；要彻底消除威胁，需要追击或等它被收拢后再打。</li>
                <li><strong>按 Enter 才结束回合。</strong>命令不会立即生效，回合也不会自动结束；按 Enter（或“完成部署”）后，本回合所有命令一起执行并推进到下一回合。</li>
                <li><strong>一次回合可下多条命令。</strong>用分号写多条命令即可同时安排多个单位；同一条命令只能有一个行动、一个目标。要“先侦察再进攻”，请分成两条命令。</li>
              </ul>
            </section>
          </div>
        )}

        {tab === 'keys' && (
          <div id="help-panel-keys" role="tabpanel" aria-labelledby="help-tab-keys" className="help-panel">
            <p className="help-lede">
              本作的全部操作都可以只用键盘完成：开始对局、切换规则、下达命令、暂停思考、查阅手册与结束复盘。鼠标只是可选的辅助。
            </p>

            <section className="help-section">
              <h3 className="help-h3">
                <span>快捷键</span>
                <span className="help-h3__en">SHORTCUTS</span>
              </h3>
              <div className="shortcut-grid">
                <div className="shortcut-row"><kbd>/</kbd><span>聚焦命令终端（任何时候；在终端内按 / 不会输入字符）</span></div>
                <div className="shortcut-row"><kbd>Enter</kbd><span>搜索下拉中：填入选中建议；否则完成本回合（输入为空时跳过本回合）/ 确认当前选项</span></div>
                <div className="shortcut-row"><kbd>↑</kbd><kbd>↓</kbd><span>搜索下拉打开时选择建议；否则在命令终端中翻阅历史命令</span></div>
                <div className="shortcut-row"><kbd>Tab</kbd><span>在设置、按钮、命令示例、阵地标签与部队序列间移动；搜索下拉中已选中建议时填入</span></div>
                <div className="shortcut-row"><kbd>P</kbd><span>暂停 / 继续对局（焦点不在命令终端时；暂停时仍可输入命令）</span></div>
                <div className="shortcut-row"><kbd>Ctrl</kbd><kbd>P</kbd><span>任意位置暂停 / 继续，包括在命令终端内</span></div>
                <div className="shortcut-row"><kbd>F1</kbd><span>打开 / 关闭指挥官手册</span></div>
                <div className="shortcut-row"><kbd>M</kbd><span>音效开 / 关（焦点不在命令终端时）</span></div>
                <div className="shortcut-row"><kbd>Ctrl</kbd><kbd>M</kbd><span>任意位置切换音效，包括在命令终端内</span></div>
                <div className="shortcut-row"><kbd>Esc</kbd><span>关闭弹窗；输入框有文字时清空；输入框为空或焦点在外时暂停 / 继续</span></div>
              </div>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>纯键盘流程</span>
                <span className="help-h3__en">KEYBOARD FLOW</span>
              </h3>
              <ol className="help-steps">
                <li>
                  <span className="help-step__num">1</span>
                  <div>
                    <strong>简报页</strong>：用 <kbd>Tab</kbd> 移到对局时长 / 轮数（5 分钟、10 分钟、8 回合、12 回合）、后花园、敌军强度，按 <kbd>←</kbd> / <kbd>→</kbd> 或 <kbd>Space</kbd> 切换；按 <kbd>Enter</kbd> 开始对局。
                  </div>
                </li>
                <li>
                  <span className="help-step__num">2</span>
                  <div>
                    <strong>指挥席</strong>：开局后命令终端自动获得焦点。直接写番号与行动（不用写“令”，可多条，分号分隔）；输入时会弹出搜索建议，<kbd>↑</kbd><kbd>↓</kbd> 选择、<kbd>Enter</kbd>/<kbd>Tab</kbd> 填入。按 <kbd>Enter</kbd> 手动结束本回合；不输入直接 <kbd>Enter</kbd> 跳过本回合。焦点在别处时按 <kbd>/</kbd> 回到终端。
                  </div>
                </li>
                <li>
                  <span className="help-step__num">3</span>
                  <div>
                    <strong>查看与点选部队</strong>：鼠标悬停地图上的我方格，小窗里直接点击单位行即可选中并填入番号（终端为空时）；也可点击地图单位格或右侧“战斗序列”行。纯键盘可用 <kbd>Tab</kbd> 到“战斗序列”按 <kbd>Enter</kbd> 填入 <code>X师X营 </code>；也可以直接键入番号。
                  </div>
                </li>
                <li>
                  <span className="help-step__num">4</span>
                  <div>
                    <strong>暂停思考</strong>：按 <kbd>Ctrl</kbd>+<kbd>P</kbd> 可随时暂停（焦点在命令终端内也有效）。暂停时已用时间冻结，你仍可输入命令与查看手册；按 <kbd>Ctrl</kbd>+<kbd>P</kbd> 恢复。回合本身不会自动结束，想结束时按 <kbd>Enter</kbd>；回合模式没有整局倒计时。焦点不在终端时，单按 <kbd>P</kbd> 也可以。
                  </div>
                </li>
                <li>
                  <span className="help-step__num">5</span>
                  <div>
                    <strong>战后复盘</strong>：对局结束后，战报弹窗可用 <kbd>Tab</kbd> 选择“再战一局”“调整部署”或“查看战场”；按 <kbd>Esc</kbd> 可暂时关闭战报查看战场。
                  </div>
                </li>
              </ol>
            </section>

            <section className="help-section">
              <h3 className="help-h3">
                <span>指挥要诀</span>
                <span className="help-h3__en">COMMANDER'S NOTES</span>
              </h3>
              <div className="tips-grid">
                <article className="tip-card">
                  <span className="tip-card__num">01</span>
                  <h4>先派排，再动营。</h4>
                  <p>排只要 120 兵力，却是唯一能看 3 格的单位。开局先让两三个排前出侦察，确认敌军主力的方向再投入营。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">02</span>
                  <h4>集中两三个营打一个点。</h4>
                  <p>防守方有受击减免，单个营硬冲一个固守的营很吃亏。用两到三个营从相邻格同时压上，尽快打出组织度崩溃。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">03</span>
                  <h4>别把师部、团部当步兵用。</h4>
                  <p>它们只有 200–300 兵力且攻击系数低；被毁还会让下级“失联”。把它们留在后方，但别和司令官挤在同一格。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">04</span>
                  <h4>后花园是软肋，也是捷径。</h4>
                  <p>启用规则时，任一敌单位踏入即判负。后花园四格开局均有守军，但敌军会先打守军；用排或营卡住接近路线，别让 B6/A6/A7/B7 被打开缺口。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">05</span>
                  <h4>打散之后要追。</h4>
                  <p>被打散的营还有残部，会自动后撤并可能重组。用射程内的营继续进攻，或者用排追上去确认歼灭，别让残部缓过气来。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">06</span>
                  <h4>看时钟，不要只看地图。</h4>
                  <p>时限或回合数到了会比拼剩余兵力。回合不会自动结束，但限时模式整局倒计时仍在走；回合模式按 Enter 次数结算。领先时别盲目冲进防守方的火力网，落后时必须冒险压上或去摸后花园。</p>
                </article>
                <article className="tip-card">
                  <span className="tip-card__num">07</span>
                  <h4>用阵地集团整体调动。</h4>
                  <p>A–D 四处阵地可当集结点：把部队调到同一阵地后，它们就组成同名集团，例如 <code>C集团全部转移到B阵地</code>，一次带走该格全部单位。</p>
                </article>
              </div>
            </section>
          </div>
        )}
      </div>

      <footer className="modal-foot">
        <span>
          <kbd>Esc</kbd> 关闭手册
        </span>
        <span className="modal-foot__hint">回合手动结束 · Enter 完成部署 · 无部署倒计时</span>
      </footer>
    </Modal>
  );
}
