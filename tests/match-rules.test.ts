import { describe, expect, it } from 'vitest';
import { blindsForHand, isMatchFinished } from '../server/services/room-manager.js';

describe('match elimination rule', () => {
  it.each([
    { players: 2, stacks: [2000, 0] },
    { players: 4, stacks: [0, 0, 0, 4000] },
    { players: 6, stacks: [0, 0, 0, 0, 0, 6000] },
  ])('finishes a $players-player match when all but one stack are zero', ({ stacks }) => {
    expect(isMatchFinished(stacks.map((stack) => ({ stack })))).toBe(true);
  });

  it.each([
    { stacks: [1000, 1000] },
    { stacks: [0, 1000, 1000, 0] },
    { stacks: [0, 0, 1500, 1500, 0, 0] },
  ])('continues while at least two players still have chips', ({ stacks }) => {
    expect(isMatchFinished(stacks.map((stack) => ({ stack })))).toBe(false);
  });
});

describe('blind escalation', () => {
  it('raises both blinds after the configured number of hands', () => {
    const settings = { smallBlind: 10, bigBlind: 20, blindIncreaseEveryHands: 3, blindMultiplier: 1.5 };
    expect(blindsForHand(settings, 1)).toEqual({ smallBlind: 10, bigBlind: 20, blindLevel: 0 });
    expect(blindsForHand(settings, 3)).toEqual({ smallBlind: 10, bigBlind: 20, blindLevel: 0 });
    expect(blindsForHand(settings, 4)).toEqual({ smallBlind: 15, bigBlind: 30, blindLevel: 1 });
    expect(blindsForHand(settings, 7)).toEqual({ smallBlind: 23, bigBlind: 45, blindLevel: 2 });
  });

  it('keeps base blinds when escalation is disabled', () => {
    expect(blindsForHand({ smallBlind: 25, bigBlind: 50, blindIncreaseEveryHands: 0, blindMultiplier: 2 }, 99))
      .toEqual({ smallBlind: 25, bigBlind: 50, blindLevel: 0 });
  });
});
