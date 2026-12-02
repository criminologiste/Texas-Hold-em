import { describe, expect, it } from 'vitest';
import pokerSolver from 'pokersolver';
import { canonicalEquityInput, cardCode, equityKey, estimateEquity, HoldemRanker, type EquityInput } from '../src/lib/holdem-equity.js';
import { equityStrength, viewerEquityInput } from '../src/lib/equity-input.js';
import type { RoomView } from '../shared/types.js';

const cards = (text: string) => text.split(' ');
const deck = [...'23456789TJQKA'].flatMap((rank) => [...'cdhs'].map((suit) => rank + suit));
function shuffled(seed: number) {
  const output = [...deck]; let state = seed >>> 0;
  for (let i = output.length - 1; i > 0; i--) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; const j = state % (i + 1); [output[i], output[j]] = [output[j], output[i]]; }
  return output;
}
const score = (text: string) => new HoldemRanker().score(cards(text).map(cardCode));

describe('independent fast hand evaluator', () => {
  it('orders all hand categories and handles two trips, three pairs, and the ace-low straight', () => {
    const ranked = ['As Ks Qs Js Ts 2h 3d', 'As Ah Ad Ac Ks 3h 2c', 'As Ah Ad Ks Kh 2h 3c', 'As Js 9s 7s 3s 2h 4c', 'As 2h 3d 4c 5s Qd 9h', 'As Ah Ad Qc 9s 7d 3h', 'As Ah Kd Kh Qc 9s 2h', 'As Ah Kc Qd 9s 7h 2d', 'As Kh Qc 9d 7s 4c 2h'];
    for (let i = 1; i < ranked.length; i++) expect(score(ranked[i - 1])).toBeGreaterThan(score(ranked[i]));
    expect(score('As 2h 3d 4c 5s Qd 9h')).toBeLessThan(score('2s 3h 4d 5c 6s Ad Kh'));
    expect(score('As Ah Ad Ks Kh Kc 2h')).toBe(score('As Ah Ad Ks Kh'));
    expect(score('As Ah Ks Kh Qs Qh 2c')).toBe(score('As Ah Ks Kh Qs'));
    expect(score('As Ah Ad Ac Ks Qh 2d')).toBe(score('As Ah Ad Ac Kh'));
  });
  it('agrees with pokersolver on the category and best five of 5000 random seven-card hands', () => {
    const ranker = new HoldemRanker();
    for (let seed = 1; seed <= 5000; seed++) {
      const hand = shuffled(seed * 982451653).slice(0, 7);
      const oracle = pokerSolver.Hand.solve(hand);
      const expected = (oracle.rank - 1) * 759375 + oracle.cards.slice(0, 5).reduce((sum, card, index) => sum + (card.rank + 1) * 15 ** (4 - index), 0);
      // Straights and repeated ranks use compressed tie-break digits in our score.
      expect(Math.floor(ranker.score(hand.map(cardCode)) / 759375)).toBe(oracle.rank - 1);
      const bestFive = oracle.cards.slice(0, 5).map((card) => (card.value === '1' ? 'A' : card.value) + card.suit);
      expect(ranker.score(hand.map(cardCode))).toBe(ranker.score(bestFive.map(cardCode)));
      if (oracle.name === 'High Card' || oracle.name === 'Flush') expect(ranker.score(hand.map(cardCode))).toBe(expected);
      const opponent = shuffled(seed * 214013 + 2531011).slice(0, 7);
      expect(Math.sign(ranker.score(hand.map(cardCode)) - ranker.score(opponent.map(cardCode)))).toBe(-Math.sign(oracle.compare(pokerSolver.Hand.solve(opponent))) || 0);
    }
  });
});

describe('unknown-opponent equity', () => {
  it('matches a complete independent river enumeration, including split pots', () => {
    const input = { holeCards: cards('As Qh'), community: cards('Ah Kd Js 9c 2d'), opponents: 1 };
    const remaining = deck.filter((card) => ![...input.holeCards, ...input.community].includes(card));
    const hero = pokerSolver.Hand.solve([...input.holeCards, ...input.community]);
    let win = 0, tie = 0;
    for (let i = 0; i < remaining.length - 1; i++) for (let j = i + 1; j < remaining.length; j++) {
      const compared = hero.compare(pokerSolver.Hand.solve([remaining[i], remaining[j], ...input.community]));
      if (compared < 0) win++; else if (compared === 0) tie++;
    }
    const result = estimateEquity(input);
    expect(result.samples).toBe(990); expect(result.method).toBe('exact');
    expect(result.win).toBe(win / 990); expect(result.tie).toBe(tie / 990);
    expect(result.equity).toBe((win + tie / 2) / 990);
  });
  it.each([1, 2, 5, 21])('counts a royal-flush board as a %i-opponent split, not an outright win', (opponents) => {
    const result = estimateEquity({ holeCards: cards('2h 3c'), community: cards('As Ks Qs Js Ts'), opponents });
    expect(result.win).toBe(0); expect(result.tie).toBe(1); expect(result.loss).toBe(0);
    expect(result.equity).toBeCloseTo(1 / (opponents + 1), 10);
    expect(equityStrength(result.equity, opponents, result.tie)).toBe('多为平局');
  });
  it('recognizes an unbeatable private royal flush against any legal table size', () => {
    for (const opponents of [1, 5, 21]) {
      const result = estimateEquity({ holeCards: cards('As Ks'), community: cards('Qs Js Ts 2d 3c'), opponents });
      expect(result.equity).toBe(1); expect(result.win).toBe(1); expect(result.tie).toBe(0);
    }
  });
  it('provides sensible preflop estimates and recalculates for public cards and opponent counts', () => {
    const aces = estimateEquity({ holeCards: cards('As Ah'), community: [], opponents: 1 });
    expect(aces.equity).toBeGreaterThan(.82); expect(aces.equity).toBeLessThan(.88);
    const weak = estimateEquity({ holeCards: cards('7s 2h'), community: [], opponents: 1 });
    expect(weak.equity).toBeLessThan(.40);
    const six = estimateEquity({ holeCards: cards('As Ah'), community: [], opponents: 5 });
    expect(six.equity).toBeLessThan(aces.equity - .2);
    const improved = estimateEquity({ holeCards: cards('As Ah'), community: cards('Ac Ad 2c'), opponents: 5 });
    expect(improved.equity).toBeGreaterThan(.95);
    const turn = estimateEquity({ holeCards: cards('As Ah'), community: cards('Ac Ad 2c 9h'), opponents: 5 });
    expect(turn.equity).toBeGreaterThan(.99);
    expect(aces.win + aces.tie + aces.loss).toBeCloseTo(1);
  });
  it('is stable for the same known information and independent of card ordering', () => {
    const input = { holeCards: cards('Kh Ah'), community: cards('8h Jh 2c'), opponents: 3 };
    const reordered = { ...input, holeCards: [...input.holeCards].reverse(), community: [...input.community].reverse() };
    expect(equityKey(input)).toBe(equityKey(reordered));
    expect(estimateEquity(input)).toEqual(estimateEquity(reordered));
    expect(input.holeCards).toEqual(cards('Kh Ah'));
  });
  it('rejects duplicate, hidden, out-of-range and malformed inputs', () => {
    const input = { holeCards: cards('As Ks'), community: [], opponents: 1 };
    for (const invalid of [{ ...input, opponents: 0 }, { ...input, opponents: 22 }, { ...input, opponents: 1.5 }, { ...input, holeCards: ['XX', 'Ks'] }, { ...input, holeCards: ['As', 'As'] }, { ...input, community: ['As', '2c', '3d'] }, { ...input, community: ['2c'] }]) expect(() => estimateEquity(invalid)).toThrow();
    expect(Object.keys(canonicalEquityInput({ ...input, secret: 'ignored' } as EquityInput))).toEqual(['holeCards', 'community', 'opponents']);
  });
  it('judges strength against the table size instead of a universal 50% threshold', () => {
    expect(equityStrength(.25, 5, 0)).toBe('较强');
    expect(equityStrength(.25, 1, 0)).toBe('偏弱');
  });
});

function view(): RoomView {
  return { meId: 'self', meRole: 'player', status: 'playing', table: { phase: 'flop', community: cards('2c 8d Jh') }, players: [
    { id: 'self', status: 'active', cards: cards('As Ks') },
    { id: 'other', status: 'active', connected: false, get cards() { throw new Error('Must not read opponent cards'); } },
    { id: 'departed', status: 'allin', leaving: true, get cards() { throw new Error('Must not read opponent cards'); } },
    { id: 'folded', status: 'folded', get cards() { throw new Error('Must not read folded cards'); } },
  ] } as unknown as RoomView;
}
describe('viewer-only input isolation', () => {
  it('never reads other players’ cards, the actual deck, or hand histories', () => {
    const room = view();
    Object.defineProperty(room.table!, 'deck', { get() { throw new Error('Must not use actual deck'); } });
    Object.defineProperty(room, 'lastShowdown', { get() { throw new Error('Must not use history'); } });
    const input = viewerEquityInput(room)!;
    expect(input).toEqual({ holeCards: cards('As Ks'), community: cards('2c 8d Jh'), opponents: 2 });
    expect(Object.keys(input)).toEqual(['holeCards', 'community', 'opponents']);
    room.players[1] = { ...room.players[0], id: 'other', cards: cards('Ac Ad'), status: 'active' };
    expect(viewerEquityInput(room)).toEqual(input);
    room.players[1].cards = cards('7d 2h');
    expect(viewerEquityInput(room)).toEqual(input);
    room.players[1].status = 'folded';
    expect(viewerEquityInput(room)?.opponents).toBe(1);
  });
  it('disables estimation for spectators, folds, undealt and completed hands', () => {
    for (const phase of ['waiting', 'complete', 'showdown'] as const) { const room = view(); room.table!.phase = phase; expect(viewerEquityInput(room)).toBeNull(); }
    const spectator = view(); spectator.meRole = 'spectator'; expect(viewerEquityInput(spectator)).toBeNull();
    const folded = view(); folded.players[0].status = 'folded'; expect(viewerEquityInput(folded)).toBeNull();
    const unknown = view(); unknown.players[0].cards = ['XX', 'XX']; expect(viewerEquityInput(unknown)).toBeNull();
  });
});
