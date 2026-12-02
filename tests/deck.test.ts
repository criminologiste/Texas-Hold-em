import { describe, expect, it } from 'vitest';
import { createDeck, shuffleDeck } from '../server/poker/deck.js';

describe('deck', () => {
  it('contains 52 unique standard cards', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck)).toHaveLength(52);
    expect(deck).toContain('As');
    expect(deck).toContain('2c');
  });

  it('shuffles without changing its contents', () => {
    let value = 0;
    const shuffled = shuffleDeck(createDeck(), () => (value = (value + 0.371) % 1));
    expect(shuffled).not.toEqual(createDeck());
    expect([...shuffled].sort()).toEqual([...createDeck()].sort());
  });
});
