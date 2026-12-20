import { expect, test } from '@playwright/test';
import {
  collectErrors,
  openLanding,
  reportOutcome,
  simAdvance,
  simEndByTime,
  simState,
  startGame,
  submitCommand,
  type WindowWithSim,
} from './helpers';

const mapCell = (page: import('@playwright/test').Page, col: number, row: number) =>
  page.locator('.map-cell').nth(row * 11 + col);

test.describe('战争模拟器 · 核心流程', () => {
  test('落地页：信息、设置切换、F1 手册与手动回合', async ({ page }) => {
    const errors = collectErrors(page);
    await openLanding(page);
    await expect(page.getByRole('button', { name: /进入指挥席/ })).toBeVisible();
    await expect(page.locator('.briefing__notice')).toContainText('后花园规则已启用');
    await expect(page.locator('.briefing__turn-note')).toContainText('无部署倒计时');
    await expect(page.locator('.briefing__turn-note')).toContainText('Enter 手动结束本回合');
    await expect(page.getByRole('radio', { name: /10 分钟/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /8 回合/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /12 回合/ })).toBeVisible();
    await expect(page.locator('.setting-group__legend').filter({ hasText: '对局时长 / 轮数' })).toBeVisible();

    // F1 opens the field manual on the rules tab (no 令; manual turns; map shapes; posts).
    await page.keyboard.press('F1');
    const help = page.getByRole('dialog', { name: /读懂战场/ });
    await expect(help).toBeVisible();
    await expect(page.getByRole('tab', { name: /作战规则/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('回合与部署')).toBeVisible();
    await expect(help).toContainText('不需要写“令”字');
    await expect(help).toContainText('图形 = 编制');
    await expect(help).toContainText('A–D 阵地');
    await page.getByRole('tab', { name: /命令语法/ }).click();
    await expect(page.getByRole('heading', { name: '怎么点兵' })).toBeVisible();
    await expect(help).toContainText('不需要加“令”字');
    await expect(help).toContainText('C集团全部转移到B阵地');
    await page.getByRole('tab', { name: /操作与要诀/ }).click();
    await expect(page.getByRole('heading', { name: '快捷键' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();

    // Settings: 5 minutes, backyard off, ace AI.
    await page.getByRole('radio', { name: /5 分钟/ }).check({ force: true });
    await page.getByRole('radio', { name: /关闭/ }).check({ force: true });
    await page.getByRole('radio', { name: /王牌/ }).check({ force: true });
    await expect(page.locator('.briefing__notice')).toContainText('后花园规则未启用');

    await page.keyboard.press('Enter');
    await expect(page.locator('#command-input')).toBeFocused();
    const state = await simState(page);
    expect(state.config.durationSec).toBe(300);
    expect(state.config.backyard).toBe(false);
    expect(state.config.difficulty).toBe('ace');
    expect(state.config.timing).toBe('turn');
    // UI 使用 0 = 手动结束回合（无部署倒计时）；整局倒计时仍为 5 分钟；roundLimit=0 表示限时模式。
    expect(state.config.turnLimitMs).toBe(0);
    expect(state.config.roundLimit).toBe(0);
    expect(state.totalNodes).toBe(0);
    await expect(page.locator('.topbar__mission-meta')).toContainText('王牌敌军');
    await expect(page.locator('.topbar__mission-meta')).toContainText('后花园关闭');
    await expect(page.locator('.topbar__time-value')).toHaveText(/04:5\d|05:00/);
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 01');
    await expect(page.locator('.topbar__next-node')).toContainText('手动回合');
    await expect(page.locator('.topbar__window-value')).toHaveCount(0);
    await expect(page.locator('.console__status')).toContainText('手动结束');
    await expect(page.locator('.map-head__sub')).toContainText('司令部 B6');
    await expect(page.locator('.overview')).toContainText('后花园未启用');

    // Ctrl+P works even while the command input is focused; overall timer freezes.
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeVisible();
    const pausedTimer = await page.locator('.topbar__time-value').innerText();
    await page.waitForTimeout(1200);
    await expect(page.locator('.topbar__time-value')).toHaveText(pausedTimer);
    expect((await simState(page)).node).toBe(0);
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('回合部署：不用“令”、一回合多条命令、Enter 推进、原子拒绝与历史', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    const input = page.locator('#command-input');

    // No “令”: directly write selector + action + target; one batch can contain several units.
    await input.fill('2师3营进攻F4区；1师各排侦察E3区');
    await expect(page.locator('.console__feedback--preview')).toContainText('本回合部署：');
    await expect(page.locator('.console__feedback--preview')).toContainText('2师3营 → 进攻 F4区');
    await expect(page.locator('.console__feedback--preview')).toContainText('1师各排 → 侦察 E3区');
    await expect(page.locator('.console__feedback')).not.toContainText('目标超出');
    await expect(page.locator('.console__send')).toHaveText(/完成部署/);
    await input.press('Enter');

    await expect(input).toHaveValue('');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    await expect(page.locator('.console__feedback--ok')).toContainText('本回合已推进');
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 02');
    const afterValid = await simState(page);
    expect(afterValid.node).toBe(1);
    expect(afterValid.units['blue-bn-6'].order?.kind).toBe('attack');
    expect(afterValid.units['blue-bn-6'].order?.targetKey).toBe('F4');
    expect(afterValid.units['blue-pl-1'].order?.kind).toBe('recon');
    expect(afterValid.units['blue-pl-1'].order?.targetKey).toBe('E3');
    expect(afterValid.units['blue-bn-6'].cell).not.toEqual({ col: 2, row: 5 });

    // One bad clause rejects the whole batch and does NOT advance the turn.
    await input.fill('2师3营进攻A5区；4师进攻A5区');
    await expect(page.locator('.console__feedback--error')).toContainText('4师');
    await input.press('Enter');
    await expect(input).toHaveValue('2师3营进攻A5区；4师进攻A5区');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    expect((await simState(page)).node).toBe(1);
    expect((await simState(page)).units['blue-bn-6'].order?.targetKey).toBe('F4');

    // Clear with Escape, then commit another batch and walk history.
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await input.fill('3师各部防守');
    await input.press('Enter');
    await expect(page.locator('.cmd-row')).toHaveCount(2);
    await expect(input).toHaveValue('');
    expect((await simState(page)).node).toBe(2);

    await input.press('ArrowUp');
    await expect(input).toHaveValue('3师各部防守');
    await input.press('ArrowUp');
    await expect(input).toHaveValue('2师3营进攻F4区；1师各排侦察E3区');
    await input.press('ArrowDown');
    await expect(input).toHaveValue('3师各部防守');
    await input.press('ArrowDown');
    await expect(input).toHaveValue('');

    // No ambiguous empty-subject commands: still must name a unit.
    await input.fill('向A5区进攻');
    await expect(page.locator('.console__feedback--error')).toContainText('未指定部队');
    await input.press('Enter');
    await expect(page.locator('.cmd-row')).toHaveCount(2);
    await expect(input).toHaveValue('向A5区进攻');
    expect((await simState(page)).node).toBe(2);
    expect(errors).toEqual([]);
  });

  test('键盘：暂停冻结整局计时、手动回合、空 Enter 跳过、静音与聚焦', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    const input = page.locator('#command-input');

    // Inside the command input, p/m are text (Chinese IME needs Latin keys).
    await page.keyboard.type('p');
    await expect(input).toHaveValue('p');
    await expect(page.locator('.map-pause')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(input).toHaveValue('');

    // "/" keeps focus in the input and never inserts a slash.
    await page.keyboard.press('/');
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();

    // Blur, then "/" refocuses the command input.
    await page.locator('.map-head').click();
    await page.keyboard.press('/');
    await expect(input).toBeFocused();

    // Manual turn: waiting does NOT advance the turn; only Enter does.
    await page.waitForTimeout(1400);
    expect((await simState(page)).node).toBe(0);

    // Ctrl+P freezes the overall countdown while input is focused.
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeVisible();
    await expect(page.locator('.map-pause')).toContainText('Ctrl+P');
    const pausedTimer = await page.locator('.topbar__time-value').innerText();
    await page.waitForTimeout(1300);
    expect((await simState(page)).node).toBe(0);
    await expect(page.locator('.topbar__time-value')).toHaveText(pausedTimer);
    // Enter while paused must not advance the turn.
    await input.press('Enter');
    await expect(page.locator('.console__feedback')).toContainText('已暂停');
    expect((await simState(page)).node).toBe(0);
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeHidden();

    // Resume: the overall countdown runs again; turn still waits for Enter.
    await page.waitForTimeout(1300);
    await expect(page.locator('.topbar__time-value')).not.toHaveText(pausedTimer);
    expect((await simState(page)).node).toBe(0);

    // Empty Enter = skip deployment and advance one turn.
    await input.press('Enter');
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 02');
    await expect(page.locator('.console__feedback')).toContainText('本回合未下达新命令');
    await expect(input).toHaveValue('');
    await expect(page.locator('.cmd-row')).toHaveCount(0);
    expect((await simState(page)).node).toBe(1);

    // Plain P works when focus is outside the command input.
    await page.locator('.map-head').click();
    await page.keyboard.press('p');
    await expect(page.locator('.map-pause')).toBeVisible();
    await page.keyboard.press('p');
    await expect(page.locator('.map-pause')).toBeHidden();

    // M toggles sound outside the input.
    const soundBtn = page.locator('.tb-action[aria-label*="音效"]');
    const before = await soundBtn.getAttribute('aria-pressed');
    await page.locator('.map-head').click();
    await page.keyboard.press('m');
    await expect(soundBtn).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    expect(errors).toEqual([]);
  });

  test('地图军力部署：编制图形、A–D 阵地、悬停小窗可直接点击部队', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);

    // 30 non-commander units are shown as shape pips; 29 markers (2 stacked cells).
    // The commander is already a big star marker and does not repeat a star pip.
    expect(await page.locator('.unit-marker--blue').count()).toBe(29);
    expect(await page.locator('.marker-pips .pip').count()).toBe(30);
    await expect(page.locator('.unit-marker--star .marker-pips')).toHaveCount(0);
    // D2 = 2排 + 8排 → two diamonds (markers are siblings of grid cells, not children).
    const d2Marker = page.locator('.unit-marker--blue').filter({ hasText: '2排' });
    await expect(d2Marker).toHaveCount(1);
    expect(await d2Marker.locator('.pip--platoon').count()).toBe(2);
    // E2 = A阵地上的 8营 → one square; E5 = C阵地上的 9营 → one square.
    expect(await page.locator('.unit-marker--blue').filter({ hasText: '8营' }).locator('.pip--battalion').count()).toBe(1);
    expect(await page.locator('.unit-marker--blue').filter({ hasText: '9营' }).locator('.pip--battalion').count()).toBe(1);
    // 4 posts, labelled A–D.
    const posts = page.locator('.map-post');
    await expect(posts).toHaveCount(4);
    for (const name of ['A阵地', 'B阵地', 'C阵地', 'D阵地']) {
      await expect(posts.filter({ hasText: name })).toHaveCount(1);
    }
    await expect(page.locator('.map-legend')).toContainText('阵地 A–D');
    await expect(page.locator('.map-legend')).toContainText('团部');

    // Hover C6 (6营): tooltip shows full + short designation, and its row is clickable.
    await mapCell(page, 2, 5).hover();
    const tip = page.locator('.map-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('2师3营');
    await expect(tip).toContainText('6营');
    await expect(tip).toContainText('点击单位行');
    await page.locator('.map-tip__row--pick').first().click();
    await expect(page.locator('#command-input')).toHaveValue('2师3营 ');
    await expect(page.locator('#command-input')).toBeFocused();
    await expect(page.locator('.unit-marker.is-selected')).toHaveCount(1);
    await expect(page.locator('.roster .unit-row.is-selected')).toContainText('2师3营');

    // Clear; then click the D2 stack cell directly: selects the primary unit and fills its designation.
    await page.locator('#command-input').press('Escape');
    await expect(page.locator('#command-input')).toHaveValue('');
    await mapCell(page, 3, 1).click();
    await expect(page.locator('#command-input')).toHaveValue(/^(1师2营1排|3师2营1排) $/);
    await expect(page.locator('.roster .unit-row.is-selected')).toHaveCount(1);

    // Hover C阵地 (E5): post label + group hint.
    await mapCell(page, 4, 4).hover();
    await expect(page.locator('.map-tip')).toContainText('C阵地');
    await expect(page.locator('.map-tip')).toContainText('C集团全部转移到B阵地');
    expect(errors).toEqual([]);
  });

  test('模糊搜索：输入 3 / 3师2营 / C集团 出现下拉，键盘填入并下令', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    const input = page.locator('#command-input');

    // "3" → related units + formations; no red "unrecognized" error while searching.
    await input.fill('3');
    const dropdown = page.locator('.console__suggest');
    await expect(dropdown).toBeVisible();
    await expect(dropdown).toContainText('3师部');
    await expect(dropdown).toContainText('1师3营');
    await expect(dropdown).toContainText('3师各部');
    expect(await page.locator('.suggest-item').count()).toBeGreaterThan(8);
    await expect(page.locator('.console__feedback--error')).toHaveCount(0);
    await expect(page.locator('.console__feedback')).toContainText('选择下拉');

    // "3师2营" → unit first; ArrowDown + Enter fills it; dropdown closes.
    await input.fill('3师2营');
    await expect(dropdown).toBeVisible();
    await expect(page.locator('.suggest-item').first()).toContainText('3师2营');
    await expect(page.locator('.suggest-item').first()).toContainText('8营');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('3师2营 ');
    await expect(dropdown).toHaveCount(0);

    // Finish the order; dropdown must not reappear once an action is typed.
    await page.keyboard.type('进攻F4区');
    await expect(dropdown).toHaveCount(0);
    await expect(page.locator('.console__feedback--preview')).toContainText('3师2营 → 进攻 F4区');
    await input.press('Enter');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    const s = await simState(page);
    expect(s.node).toBe(1);
    expect(s.units['blue-bn-8'].order?.kind).toBe('attack');
    expect(s.units['blue-bn-8'].order?.targetKey).toBe('F4');

    // C集团 is searchable and clickable; fills "C集团 ".
    await input.fill('C集团');
    await expect(dropdown).toBeVisible();
    await expect(dropdown).toContainText('C集团');
    await page.locator('.suggest-item', { hasText: 'C集团' }).first().click();
    await expect(input).toHaveValue('C集团 ');
    await expect(dropdown).toHaveCount(0);

    // Escape clears input and closes suggestions.
    await input.fill('3');
    await expect(dropdown).toBeVisible();
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await expect(dropdown).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('阵地集团：C集团全部转移到B阵地；点击阵地填入；3师2营前往D阵地', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    const input = page.locator('#command-input');

    // Click the C阵地 tag → fills "C集团 ".
    await page.locator('.map-post', { hasText: 'C阵地' }).click();
    await expect(input).toHaveValue('C集团 ');
    await expect(input).toBeFocused();

    // Order the whole group to B阵地 (F2): preview names B阵地 and its cell.
    await input.fill('C集团全部转移到B阵地');
    await expect(page.locator('.console__feedback--preview')).toContainText('C集团全部 → 行进 B阵地（F2区）');
    await input.press('Enter');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    await expect(page.locator('.cmd-row')).toContainText('C集团全部转移到B阵地');
    const afterGroup = await simState(page);
    expect(afterGroup.node).toBe(1);
    expect(afterGroup.units['blue-bn-9'].order?.kind).toBe('move');
    expect(afterGroup.units['blue-bn-9'].order?.targetKey).toBe('F2');
    expect(afterGroup.units['blue-bn-9'].cell).not.toEqual({ col: 4, row: 4 });

    // Empty B阵地 group gives an actionable error and does not advance.
    await input.fill('B集团防守');
    await input.press('Enter');
    await expect(page.locator('.console__feedback--error')).toContainText('B阵地当前没有我方单位');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    expect((await simState(page)).node).toBe(1);

    // Direct unit → post: 3师2营前往D阵地 (F5).
    await input.fill('3师2营前往D阵地');
    await expect(page.locator('.console__feedback--preview')).toContainText('3师2营 → 行进 D阵地（F5区）');
    await input.press('Enter');
    const afterMove = await simState(page);
    expect(afterMove.node).toBe(2);
    expect(afterMove.units['blue-bn-8'].order?.kind).toBe('move');
    expect(afterMove.units['blue-bn-8'].order?.targetKey).toBe('F5');

    // Coordinate form still works alongside post names.
    await input.fill('1师1营前往A5区');
    await expect(page.locator('.console__feedback--preview')).toContainText('1师1营 → 行进 A5区');
    expect(errors).toEqual([]);
  });

  test('迷雾与侦察：排前出后敌军显形，敌方小窗不暴露番号', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    await expect(page.locator('.map-cell.is-fog').first()).toBeVisible();
    expect(await page.locator('.unit-marker--red').count()).toBe(0);
    expect(await page.locator('.ghost-marker').count()).toBe(0);
    const intelBefore = await page.locator('.intel-row').count();

    await submitCommand(page, '1师各排侦察E3区');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeVisible();
    await simAdvance(page, 3, 0);
    await page.waitForTimeout(500);

    const state = await simState(page);
    expect(state.node).toBe(4);
    expect(state.observation.blue.detectedEnemyIds.length).toBeGreaterThan(0);
    const redMarkers = await page.locator('.unit-marker--red').count();
    expect(redMarkers).toBeGreaterThan(0);
    expect(redMarkers).toBeLessThanOrEqual(state.observation.blue.detectedEnemyIds.length);
    // Enemy markers do not show pips or designations.
    expect(await page.locator('.unit-marker--red .marker-pips').count()).toBe(0);
    await expect(page.locator('.map-stat.is-hot')).toContainText('接触');
    await expect(page.locator('.overview')).toContainText('现探明敌方单位');
    await expect(page.locator('.intel__scroll')).toContainText(/发现敌方/);
    expect(await page.locator('.intel-row').count()).toBeGreaterThan(intelBefore);
    expect(await page.locator('.map-cell.is-fog').count()).toBeGreaterThan(0);
    const intelText = await page.locator('.intel__scroll').innerText();
    expect(intelText).not.toMatch(/敌\s*[123]师\s*[1231]/);

    // Enemy tooltip: type + estimated strength + “番号未探明”; no full name, not clickable.
    const firstEnemy = state.units[state.observation.blue.detectedEnemyIds[0]];
    await mapCell(page, firstEnemy.cell.col, firstEnemy.cell.row).hover();
    const enemyTip = page.locator('.map-tip');
    await expect(enemyTip).toBeVisible();
    await expect(enemyTip).toContainText('番号未探明');
    await expect(enemyTip.locator('.map-tip__row--pick')).toHaveCount(0);
    const enemyTipText = await enemyTip.innerText();
    expect(enemyTipText).not.toContain(firstEnemy.name);
    expect(enemyTipText).not.toMatch(/[123]师[123]营/);
    expect(errors).toEqual([]);
  });

  test('部队序列填入与手册示例（均不带“令”）', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    const input = page.locator('#command-input');

    const row = page.locator('.unit-row', { hasText: '1师1营' }).first();
    await row.click();
    await expect(input).toHaveValue('1师1营 ');
    await expect(input).toBeFocused();
    await expect(row).toHaveClass(/is-selected/);

    await page.keyboard.press('F1');
    const help = page.getByRole('dialog', { name: /读懂战场/ });
    await expect(help).toBeVisible();
    await expect(page.getByRole('tab', { name: /命令语法/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.map-pause')).toBeVisible();
    await page.getByRole('button', { name: '填入终端' }).first().click();
    await expect(help).toBeHidden();
    await expect(page.locator('.map-pause')).toBeHidden();
    await expect(input).toHaveValue('2师3营进攻F4区');
    await expect(input).toBeFocused();
    await input.press('Enter');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    expect((await simState(page)).node).toBe(1);
    await expect.poll(async () => (await simState(page)).units['blue-bn-6'].order?.kind).toBe('attack');
    expect(errors).toEqual([]);
  });

  test('战后简报：结束、查看战场、Esc 重开与再战一局', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 01');
    await page.keyboard.press('Control+p');
    await expect(page.locator('.map-pause')).toBeVisible();
    await simEndByTime(page);
    await page.waitForTimeout(700);
    const outcome = await reportOutcome(page);
    expect(outcome.dialogVisible).toBe(true);
    expect(['胜利', '战败', '平局']).toContain(outcome.title);
    const dialog = page.locator('[role="dialog"].report-modal');
    await expect(dialog).toContainText('战斗结果');
    await expect(dialog).toContainText('我方剩余兵力');
    await expect(dialog).toContainText('结束回合');
    await expect(dialog).toContainText(/再战一局/);

    await page.getByRole('button', { name: '查看战场', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '查看战报' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    await page.getByRole('button', { name: /再战一局/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#command-input')).toBeFocused();
    const fresh = await simState(page);
    expect(fresh.node).toBe(0);
    expect(fresh.ended).toBe(false);
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 01');
    expect(errors).toEqual([]);
  });

  test('胜利战报与退出确认', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    await page.keyboard.press('Control+p');
    await page.evaluate(() => {
      const sim = (window as unknown as WindowWithSim).__warSim;
      if (!sim) throw new Error('missing sim');
      const state = sim.state();
      state.units['red-cmd'].strength = 0;
      sim.advance(1, 0);
    });
    await expect(page.locator('.report__title')).toHaveText('胜利');
    await expect(page.locator('.report__seal')).toContainText('胜');
    await page.getByRole('button', { name: '调整部署' }).click();
    await expect(page.getByRole('heading', { name: '战争模拟器', level: 1 })).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(page.locator('#command-input')).toBeFocused();
    await page.getByRole('button', { name: '重新部署' }).click();
    const confirm = page.getByRole('dialog', { name: '放弃当前战斗？' });
    await expect(confirm).toBeVisible();
    await expect(page.locator('.map-pause')).toBeVisible();
    await page.getByRole('button', { name: '继续作战', exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.map-pause')).toBeHidden();

    await page.getByRole('button', { name: '重新部署' }).click();
    await page.getByRole('button', { name: '放弃并返回简报' }).click();
    await expect(page.getByRole('heading', { name: '战争模拟器', level: 1 })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('对局轮数：8 回合（双方各 8 招）不按整局时间结束，Enter 8 次后按剩余兵力结算；可改选 12 回合', async ({ page }) => {
    const errors = collectErrors(page);
    await page.clock.install();
    await openLanding(page);
    await expect(page.getByRole('radio', { name: /8 回合/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /12 回合/ })).toBeVisible();
    await page.getByRole('radio', { name: /8 回合/ }).check({ force: true });
    await expect(page.locator('.setting-note').first()).toContainText('双方各 8 招');
    await expect(page.locator('.briefing__copy')).toContainText('8 回合');
    await expect(page.locator('.briefing__copy')).toContainText('没有整局倒计时');
    await page.keyboard.press('Enter');
    await expect(page.locator('#command-input')).toBeFocused();
    let state = await simState(page);
    expect(state.config.roundLimit).toBe(8);
    expect(state.config.turnLimitMs).toBe(0);
    await expect(page.locator('.topbar__timer-label')).toHaveText('剩余回合');
    await expect(page.locator('.topbar__timer-sub')).toHaveText('ROUNDS LEFT');
    await expect(page.locator('.topbar__time-value')).toContainText('08');
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 01 / 08');
    await expect(page.locator('.console__status')).toContainText('回合 01 / 08');

    // 回合模式没有整局倒计时：空等 11+ 分钟也不会按时间结束。
    await page.clock.fastForward(700_000);
    await page.waitForTimeout(500);
    state = await simState(page);
    expect(state.node).toBe(0);
    expect(state.ended).toBe(false);
    await expect(page.locator('.topbar__time-value')).toContainText('08');

    // 前 7 次 Enter 只是完成回合，不结束；第 8 次才按剩余兵力结算。
    for (let i = 0; i < 7; i += 1) {
      await page.locator('#command-input').press('Enter');
      await page.waitForTimeout(160);
    }
    state = await simState(page);
    expect(state.node).toBe(7);
    expect(state.ended).toBe(false);
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 08 / 08');
    await expect(page.locator('.topbar__time-value')).toContainText('01');

    await page.locator('#command-input').press('Enter');
    await page.waitForTimeout(700);
    state = await simState(page);
    expect(state.node).toBe(8);
    expect(state.ended).toBe(true);
    expect(state.outcome?.reason).toBe('rounds');
    expect(state.outcome?.detail).toContain('双方各 8 招');
    const dialog = page.locator('[role="dialog"].report-modal');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('8 回合对局');
    await expect(dialog).toContainText('结束回合 8 / 8');
    await expect(dialog).toContainText('双方各 8 招');

    // 返回简报，改选 12 回合。
    await page.getByRole('button', { name: '调整部署' }).click();
    await expect(page.getByRole('heading', { name: '战争模拟器', level: 1 })).toBeVisible();
    await page.getByRole('radio', { name: /12 回合/ }).check({ force: true });
    await expect(page.locator('.setting-note').first()).toContainText('双方各 12 招');
    await page.keyboard.press('Enter');
    await expect(page.locator('#command-input')).toBeFocused();
    state = await simState(page);
    expect(state.config.roundLimit).toBe(12);
    await expect(page.locator('.topbar__time-value')).toContainText('12');
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 01 / 12');
    await expect(page.locator('.topbar__timer-label')).toHaveText('剩余回合');
    expect(errors).toEqual([]);
  });

  test('无部署倒计时：等 2.5 分钟不会自动推进；Enter 才结束回合；整局倒计时归零才结算', async ({ page }) => {
    const errors = collectErrors(page);
    await page.clock.install();
    await startGame(page);
    const input = page.locator('#command-input');

    // Write a valid command but DO NOT press Enter for 150 seconds (longer than the old 2-min window).
    await input.fill('2师3营进攻F4区；1师1营防守');
    await expect(page.locator('.console__feedback--preview')).toContainText('本回合部署：');
    await page.clock.fastForward(150_000);
    await page.waitForTimeout(600);
    let state = await simState(page);
    expect(state.node, '等待 2.5 分钟仍未推进').toBe(0);
    await expect(page.locator('.cmd-row')).toHaveCount(0);
    await expect(input).toHaveValue('2师3营进攻F4区；1师1营防守');
    await expect(page.locator('.topbar__window-value')).toHaveCount(0);
    await expect(page.locator('.topbar__time-value')).toHaveText(/07:2\d|07:30/);

    // Manual Enter ends the turn, applying the batch and deducting actual elapsed time.
    await input.press('Enter');
    await page.waitForTimeout(400);
    await expect(input).toHaveValue('');
    await expect(page.locator('.cmd-row')).toHaveCount(1);
    await expect(page.locator('.topbar__chip--node')).toContainText('回合 02');
    state = await simState(page);
    expect(state.node).toBe(1);
    expect(state.remainingMs).toBeLessThanOrEqual(450_000);
    expect(state.units['blue-bn-6'].order?.kind).toBe('attack');
    expect(state.units['blue-bn-1'].order?.kind).toBe('defend');

    // Let the overall match countdown reach zero: it settles by remaining strength (no extra turn).
    await page.clock.fastForward(700_000);
    await page.waitForTimeout(900);
    state = await simState(page);
    expect(state.ended).toBe(true);
    expect(state.outcome?.reason).toBe('time');
    expect(state.node).toBe(1);
    await expect(page.locator('[role="dialog"].report-modal')).toBeVisible();
    await expect(page.locator('.report__title')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('触屏 · 部队小窗与阵地', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('点击我方部队固定小窗，显示番号，× 关闭；点击阵地标签填入集团', async ({ page }) => {
    const errors = collectErrors(page);
    await startGame(page);
    // 窄屏顶栏收起回合信息，但终端标题仍显示回合与“手动结束”。
    await expect(page.locator('.console__status')).toContainText('回合 01');
    await expect(page.locator('.console__status')).toContainText('手动结束');
    await expect(page.locator('.topbar__window-value')).toHaveCount(0);

    // 点击 C6（6营）→ 小窗固定在棋盘底部浮层。
    await mapCell(page, 2, 5).tap();
    const tip = page.locator('.map-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveClass(/is-pinned/);
    await expect(tip).toContainText('2师3营');
    await expect(tip).toContainText('6营');
    await expect(tip).toContainText('兵 400/400');
    await expect(tip).toContainText('点击单位行');

    const pos = await page.evaluate(() => {
      const t = document.querySelector('.map-tip')?.getBoundingClientRect();
      const b = document.querySelector('.map-board')?.getBoundingClientRect();
      if (!t || !b) return null;
      return {
        inside: t.left >= b.left - 1 && t.right <= b.right + 1 && t.top >= b.top - 1 && t.bottom <= b.bottom + 1,
        nearBottom: Math.abs(b.bottom - t.bottom) <= 12,
        closeVisible: Boolean(document.querySelector('.map-tip__close')),
      };
    });
    expect(pos).not.toBeNull();
    expect(pos!.inside, '触屏小窗应在棋盘内').toBe(true);
    expect(pos!.nearBottom, '触屏小窗应贴近棋盘底部').toBe(true);
    expect(pos!.closeVisible).toBe(true);

    // × 关闭后小窗消失。
    await page.locator('.map-tip__close').tap();
    await expect(tip).toHaveCount(0);

    // 点击 C阵地 标签 → 终端填入 C集团。
    await page.locator('.map-post', { hasText: 'C阵地' }).tap();
    await expect(page.locator('#command-input')).toHaveValue('C集团 ');
    expect(errors).toEqual([]);
  });
});
