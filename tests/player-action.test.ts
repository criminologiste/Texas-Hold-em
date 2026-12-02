import { describe, expect, it } from 'vitest';
import { playerActionEmphasis, playerActionLabel } from '../src/lib/player-action.js';

describe('player action emphasis', () => {
  it.each([
    ['folded', '弃牌', 'fold'],
    ['allin', '全下 500', 'allin'],
    ['active', '有效全下 700', 'allin'],
    ['active', '加注到 120', 'raise'],
    ['active', '跟注 20', 'call'],
    ['active', '超时过牌', 'check'],
  ] as const)('classifies %s / %s as %s', (status, lastAction, expected) => {
    expect(playerActionEmphasis(status, lastAction)).toBe(expected);
    expect(playerActionLabel(expected)).not.toBe('');
  });

  it('prioritizes a leaving player as folded and ignores blind labels', () => {
    expect(playerActionEmphasis('active', '大盲 20', true)).toBe('fold');
    expect(playerActionEmphasis('active', '大盲 20')).toBeNull();
  });
});
