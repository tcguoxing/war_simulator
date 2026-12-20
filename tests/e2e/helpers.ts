import { expect, type Page } from '@playwright/test';
import type { GameState } from '../../src/game';

export interface StartOptions {
  duration?: 300 | 600;
  backyard?: boolean;
  difficulty?: 'recruit' | 'veteran' | 'ace';
}

export interface WindowWithSim {
  __warSim?: {
    /** 推进 count 个回合；elapsedMs 为每回合计入的真实时间（默认 0）。 */
    advance(count?: number, elapsedMs?: number): void;
    /** 立即按整体倒计时归零结算（时限判定），不推进回合。 */
    endByTime(): void;
    pause(): void;
    resume(): void;
    state(): GameState;
  };
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      if (!text.includes('favicon') && !text.includes('Download the React DevTools')) errors.push(`console: ${text}`);
    }
  });
  return errors;
}

export async function openLanding(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: '战争模拟器', level: 1 })).toBeVisible();
}

export async function startGame(page: Page, options: StartOptions = {}): Promise<void> {
  await openLanding(page);
  if (options.duration === 300) {
    await page.getByRole('radio', { name: /5 分钟/ }).check({ force: true });
  }
  if (options.duration === 600) {
    await page.getByRole('radio', { name: /10 分钟/ }).check({ force: true });
  }
  if (options.backyard === false) {
    await page.getByRole('radio', { name: /关闭/ }).check({ force: true });
  }
  if (options.difficulty) {
    const labels = { recruit: '新兵', veteran: '老练', ace: '王牌' };
    await page.getByRole('radio', { name: new RegExp(labels[options.difficulty]) }).check({ force: true });
  }
  await page.keyboard.press('Enter');
  const input = page.locator('#command-input');
  await expect(input).toBeVisible();
  await expect(input).toBeFocused();
  // 回合手动结束：不再有部署窗口倒计时；桌面端顶栏显示“手动回合”。
  const viewport = page.viewportSize();
  if (!viewport || viewport.width > 760) {
    await expect(page.locator('.topbar__next-node')).toContainText('手动回合');
  }
}

export async function simState(page: Page): Promise<GameState> {
  const state = await page.evaluate(() => (window as unknown as WindowWithSim).__warSim?.state() ?? null);
  if (!state) throw new Error('__warSim is not available (DEV hook missing)');
  return state as GameState;
}

export async function simAdvance(page: Page, count = 1, elapsedMs = 0): Promise<void> {
  await page.evaluate(({ n, elapsed }) => (window as unknown as WindowWithSim).__warSim?.advance(n, elapsed), {
    n: count,
    elapsed: elapsedMs,
  });
}

export async function simEndByTime(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as WindowWithSim).__warSim?.endByTime());
}

export async function openHelp(page: Page): Promise<void> {
  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: /读懂战场/ })).toBeVisible();
}

export async function submitCommand(page: Page, text: string): Promise<void> {
  const input = page.locator('#command-input');
  await input.fill(text);
  await input.press('Enter');
}

export async function reportOutcome(page: Page): Promise<{ dialogVisible: boolean; title: string }> {
  const dialog = page.locator('[role="dialog"].report-modal');
  await expect(dialog).toBeVisible();
  const title = (await page.locator('.report__title').innerText()).trim();
  return { dialogVisible: await dialog.isVisible(), title };
}

/** 读取当前回合编号（引擎 node 为已完成回合数；界面显示当前回合 = node + 1）。 */
export async function currentTurn(page: Page): Promise<number> {
  const state = await simState(page);
  return state.ended ? state.node : state.node + 1;
}
