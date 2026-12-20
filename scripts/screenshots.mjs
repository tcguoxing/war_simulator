// Regenerate the README screenshots in screenshots/final.
//
// Usage (from the repo root):
//   pnpm dev                                  # terminal 1, http://127.0.0.1:5173
//   pnpm build && pnpm preview                # terminal 2, http://127.0.0.1:4173
//   pnpm screenshots
//
// Browser: uses a locally installed Chrome when available, otherwise
// Playwright's bundled Chromium (`pnpm exec playwright install chromium`).
// Override with PLAYWRIGHT_CHROME_PATH if needed.
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEV = process.env.DEV_URL ?? 'http://127.0.0.1:5173';
const PREVIEW = process.env.PREVIEW_URL ?? 'http://127.0.0.1:4173';
const OUT = resolve(ROOT, 'screenshots/final');
mkdirSync(OUT, { recursive: true });

const chromeCandidates = [
  process.env.PLAYWRIGHT_CHROME_PATH,
  process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined,
  process.platform === 'win32' ? 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe' : undefined,
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : undefined,
  process.platform === 'linux' ? '/usr/bin/google-chrome' : undefined,
  process.platform === 'linux' ? '/usr/bin/chromium' : undefined,
  process.platform === 'linux' ? '/usr/bin/chromium-browser' : undefined,
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));

const browser = await chromium.launch({
  ...(chromePath ? { executablePath: chromePath } : {}),
  headless: true,
});

const shot = async (page, name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled' });
  console.log('shot', name);
};

async function newDesktop(width = 1440, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (err) => console.error('PAGEERROR', err.message));
  return page;
}

async function gotoLanding(page, url = DEV) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(450);
}

async function startGame(page, url = DEV) {
  await gotoLanding(page, url);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#command-input');
  await page.waitForTimeout(650);
}

const cell = (page, col, row) => page.locator('.map-cell').nth(row * 11 + col);
const advanceWhile = async (page, predicate, max = 14) => {
  const states = [];
  for (let i = 0; i < max; i += 1) {
    await page.evaluate(() => window.__warSim.advance(1, 0));
    await page.waitForTimeout(120);
    const s = await page.evaluate(() => window.__warSim.state());
    states.push(s);
    if (await predicate(s)) return s;
  }
  return states[states.length - 1];
};

// ---------------------------------------------------------------- landing
{
  const page = await newDesktop();
  await gotoLanding(page);
  await shot(page, 'landing');
  await page.close();
}
{
  const page = await newDesktop();
  await gotoLanding(page);
  await page.getByRole('radio', { name: /8 回合/ }).check({ force: true });
  await page.waitForTimeout(300);
  await shot(page, 'landing-rounds');
  await page.close();
}
{
  const page = await newDesktop();
  await gotoLanding(page);
  await page.getByRole('radio', { name: /5 分钟/ }).check({ force: true });
  await page.getByRole('radio', { name: /关闭/ }).check({ force: true });
  await page.getByRole('radio', { name: /王牌/ }).check({ force: true });
  await page.waitForTimeout(250);
  await shot(page, 'landing-settings');
  await page.close();
}
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await gotoLanding(page);
  await shot(page, 'landing-mobile');
  await context.close();
}

// ---------------------------------------------------------------- game-start / tooltip / search / deploy
{
  const page = await newDesktop();
  await startGame(page);
  await shot(page, 'game-start');

  // hover C6 (6营)
  await cell(page, 2, 5).hover();
  await page.waitForTimeout(400);
  await shot(page, 'game-tooltip');

  // search "3"
  await page.mouse.move(700, 860);
  await page.locator('#command-input').fill('3');
  await page.waitForTimeout(450);
  await shot(page, 'game-search');

  // multi-command preview
  await page.locator('#command-input').fill('2师3营进攻F4区；1师各排侦察E3区；3师各部防守');
  await page.waitForTimeout(400);
  await shot(page, 'game-deploy');
  await page.close();
}

// ---------------------------------------------------------------- post order
{
  const page = await newDesktop();
  await startGame(page);
  await page.locator('.map-post', { hasText: 'C阵地' }).click();
  await page.locator('#command-input').fill('C集团全部转移到B阵地');
  await page.waitForTimeout(450);
  await shot(page, 'game-post-order');
  await page.close();
}

// ---------------------------------------------------------------- paused
{
  const page = await newDesktop();
  await startGame(page);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(350);
  await shot(page, 'game-paused');
  await page.close();
}

// ---------------------------------------------------------------- rounds mode
{
  const page = await newDesktop();
  await gotoLanding(page);
  await page.getByRole('radio', { name: /8 回合/ }).check({ force: true });
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#command-input');
  await page.waitForTimeout(650);
  await shot(page, 'game-rounds');
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__warSim.advance(8, 60000));
  await page.waitForTimeout(700);
  await shot(page, 'report-rounds');
  await page.close();
}

// ---------------------------------------------------------------- enemy tooltip (recon)
{
  const page = await newDesktop();
  await startGame(page);
  await page.locator('#command-input').fill('1师各排侦察E3区');
  await page.locator('#command-input').press('Enter');
  await page.waitForTimeout(350);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  const s = await advanceWhile(page, (st) => st.observation.blue.detectedEnemyIds.length > 0, 8);
  const enemyId = s.observation.blue.detectedEnemyIds[0];
  const enemy = s.units[enemyId];
  await cell(page, enemy.cell.col, enemy.cell.row).hover();
  await page.waitForTimeout(450);
  await shot(page, 'game-tooltip-enemy');
  await page.close();
}

// ---------------------------------------------------------------- skirmish / combat
{
  const page = await newDesktop();
  await startGame(page);
  await page.locator('#command-input').fill('1师各排侦察E3区；2师3营进攻F4区；3师各部防守');
  await page.locator('#command-input').press('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  const contact = await advanceWhile(page, (st) => st.observation.blue.detectedEnemyIds.length > 0, 10);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(400);
  if (contact.observation.blue.detectedEnemyIds.length > 0) {
    await shot(page, 'game-skirmish');
  } else {
    console.warn('no contact for skirmish screenshot; capturing anyway');
    await shot(page, 'game-skirmish');
  }
  await page.close();
}
{
  const page = await newDesktop();
  await startGame(page);
  await page.locator('#command-input').fill('1师各排侦察E3区；2师3营进攻F4区；3师各营进攻F4区；3师各部防守');
  await page.locator('#command-input').press('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  const fought = await advanceWhile(
    page,
    (st) => !st.ended && Array.isArray(st.lastEffects?.combats) && st.lastEffects.combats.length > 0,
    14,
  );
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(450);
  if (fought.ended) {
    console.warn('game ended before combat screenshot');
  }
  await shot(page, 'game-combat');
  await page.close();
}

// ---------------------------------------------------------------- viewports
for (const [w, h, name] of [[1366, 768, 'game-1366'], [1920, 1080, 'game-1920']]) {
  const page = await newDesktop(w, h);
  await startGame(page);
  await shot(page, name);
  await page.close();
}

// ---------------------------------------------------------------- help
{
  const page = await newDesktop();
  await startGame(page);
  await page.keyboard.press('F1');
  await page.waitForTimeout(350);
  const help = page.getByRole('dialog', { name: /读懂战场/ });
  await help.waitFor();
  await page.getByRole('tab', { name: /命令语法/ }).click();
  await page.waitForTimeout(300);
  await shot(page, 'help-commands');
  await page.getByRole('tab', { name: /操作与要诀/ }).click();
  await page.waitForTimeout(300);
  await shot(page, 'help-keys');
  await page.close();
}

// ---------------------------------------------------------------- reports
{
  const page = await newDesktop();
  await startGame(page);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const sim = window.__warSim;
    sim.state().units['red-cmd'].strength = 0;
    sim.advance(1, 42000);
  });
  await page.waitForTimeout(600);
  await shot(page, 'report-win');
  await page.close();
}
{
  const page = await newDesktop();
  await startGame(page);
  await page.keyboard.press('Control+p');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const sim = window.__warSim;
    sim.state().units['blue-cmd'].strength = 0;
    sim.advance(1, 68000);
  });
  await page.waitForTimeout(600);
  await shot(page, 'report-loss');
  await page.close();
}

// ---------------------------------------------------------------- touch
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await gotoLanding(page);
  await page.locator('.start-btn').tap();
  await page.waitForSelector('#command-input');
  await page.waitForTimeout(650);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await shot(page, 'game-mobile');
  await cell(page, 2, 5).tap();
  await page.waitForTimeout(450);
  await shot(page, 'game-tooltip-mobile');
  await context.close();
}

// ---------------------------------------------------------------- production preview
{
  const page = await newDesktop();
  await gotoLanding(page, PREVIEW);
  const hasSim = await page.evaluate(() => typeof window.__warSim !== 'undefined');
  if (hasSim) throw new Error('DEV hook leaked into production build');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#command-input');
  await page.waitForTimeout(700);
  await shot(page, 'game-production');
  const prodSim = await page.evaluate(() => typeof window.__warSim);
  console.log('production __warSim:', prodSim);
  await page.close();
}

await browser.close();
console.log('done');
