import { describe, expect, it } from 'vitest';
import { Game, createGame, advanceNode } from '../../src/game';

describe('smoke', () => {
  it('createGame + advanceNode runs a short battle and produces intel', () => {
    const game = new Game({ durationSec: 40, backyard: true, difficulty: 'veteran', seed: 1 });
    expect(game.state.units['blue-cmd'].strength).toBe(120);
    for (let i = 0; i < 12 && !game.state.ended; i += 1) game.advanceNode();
    expect(game.state.node).toBeGreaterThan(0);
    expect(game.state.intel.length).toBeGreaterThan(2);
    expect(game.state.intel[0].text).toContain('作战开始');
    const s = createGame({ durationSec: 20, backyard: false, difficulty: 'recruit', seed: 2 });
    advanceNode(s);
    expect(s.node).toBe(1);
    expect(Object.values(s.units).filter((u) => u.side === 'red' && u.order).length).toBeGreaterThan(0);
  });
});
