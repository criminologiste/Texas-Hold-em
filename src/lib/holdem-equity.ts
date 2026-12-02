/** Local information only. Never add room state or opponents' cards here. */
export interface EquityInput {
  holeCards: string[];
  community: string[];
  opponents: number;
}
export interface EquityResult {
  equity: number;
  win: number;
  tie: number;
  loss: number;
  samples: number;
  method: 'exact' | 'simulation';
}
export const EQUITY_RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
export function cardCode(card: string): number {
  if (!/^[2-9TJQKA][cdhs]$/.test(card)) throw new Error('无效的已知牌');
  return EQUITY_RANKS.indexOf(card[0]) * 4 + SUITS.indexOf(card[1]);
}
export function canonicalEquityInput(input: EquityInput): EquityInput {
  if (!Array.isArray(input.holeCards) || input.holeCards.length !== 2 || !Array.isArray(input.community) || ![0, 3, 4, 5].includes(input.community.length)) throw new Error('已知牌数量无效');
  if (!Number.isInteger(input.opponents) || input.opponents < 1 || input.opponents > 21) throw new Error('对手人数无效');
  const codes = [...input.holeCards, ...input.community].map(cardCode);
  if (new Set(codes).size !== codes.length) throw new Error('已知牌不能重复');
  const sort = (a: string, b: string) => cardCode(a) - cardCode(b);
  return { holeCards: [...input.holeCards].sort(sort), community: [...input.community].sort(sort), opponents: input.opponents };
}
export function equityKey(input: EquityInput): string {
  const known = canonicalEquityInput(input);
  return `${known.holeCards.join(',')}|${known.community.join(',')}|${known.opponents}`;
}

const pack = (category: number, a = 0, b = 0, c = 0, d = 0, e = 0) => category * 759375 + a * 50625 + b * 3375 + c * 225 + d * 15 + e;
function straightHigh(mask: number) {
  for (let high = 12; high >= 4; high--) if (((mask >> (high - 4)) & 31) === 31) return high + 2;
  return (mask & 0x100f) === 0x100f ? 5 : 0;
}

/** Best-five ranking with reusable buffers for 5–7 distinct cards. Higher wins. */
export class HoldemRanker {
  private counts = new Uint8Array(13);
  private suits = new Uint8Array(4);
  private masks = new Uint16Array(4);
  private high = new Uint8Array(5);
  private top(mask: number, excludeA = -1, excludeB = -1) {
    this.high.fill(0);
    let count = 0;
    for (let rank = 12; rank >= 0 && count < 5; rank--) if (rank !== excludeA && rank !== excludeB && (mask & (1 << rank))) this.high[count++] = rank + 2;
    return this.high;
  }
  score(cards: ArrayLike<number>): number {
    this.counts.fill(0); this.suits.fill(0); this.masks.fill(0);
    let mask = 0;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i], rank = card >> 2, suit = card & 3;
      this.counts[rank]++; this.suits[suit]++; this.masks[suit] |= 1 << rank; mask |= 1 << rank;
    }
    let flushSuit = -1;
    for (let suit = 0; suit < 4; suit++) if (this.suits[suit] >= 5) {
      flushSuit = suit;
      const high = straightHigh(this.masks[suit]);
      if (high) return pack(8, high);
    }
    let four = -1, triple = -1, firstPair = -1, secondPair = -1;
    for (let rank = 12; rank >= 0; rank--) {
      const count = this.counts[rank];
      if (count === 4) four = rank;
      if (count >= 3 && triple < 0) triple = rank;
      if (count >= 2) { if (firstPair < 0) firstPair = rank; else if (secondPair < 0) secondPair = rank; }
    }
    if (four >= 0) return pack(7, four + 2, this.top(mask, four)[0]);
    if (triple >= 0) {
      const pair = firstPair === triple ? secondPair : firstPair;
      if (pair >= 0) return pack(6, triple + 2, pair + 2);
    }
    if (flushSuit >= 0) { const h = this.top(this.masks[flushSuit]); return pack(5, h[0], h[1], h[2], h[3], h[4]); }
    const straight = straightHigh(mask);
    if (straight) return pack(4, straight);
    if (triple >= 0) { const h = this.top(mask, triple); return pack(3, triple + 2, h[0], h[1]); }
    if (secondPair >= 0) return pack(2, firstPair + 2, secondPair + 2, this.top(mask, firstPair, secondPair)[0]);
    if (firstPair >= 0) { const h = this.top(mask, firstPair); return pack(1, firstPair + 2, h[0], h[1], h[2]); }
    const h = this.top(mask); return pack(0, h[0], h[1], h[2], h[3], h[4]);
  }
}

function seedFor(key: string) {
  let value = 2166136261;
  for (const char of key) { value ^= char.charCodeAt(0); value = Math.imul(value, 16777619); }
  return value >>> 0;
}
function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function estimateEquity(input: EquityInput): EquityResult {
  const known = canonicalEquityInput(input);
  const hero = known.holeCards.map(cardCode), board = known.community.map(cardCode);
  const blocked = new Set([...hero, ...board]);
  const deck = Uint8Array.from(Array.from({ length: 52 }, (_, code) => code).filter((code) => !blocked.has(code)));
  const ranker = new HoldemRanker();
  const heroHand = new Uint8Array(7), otherHand = new Uint8Array(7);
  heroHand.set(hero); heroHand.set(board, 2); otherHand.set(board, 2);
  let wins = 0, ties = 0, shares = 0, samples = 0;
  const record = (beaten: boolean, equals: number) => {
    samples++;
    if (beaten) return;
    if (equals) ties++; else wins++;
    shares += 1 / (equals + 1);
  };
  const exact = board.length === 5 && known.opponents === 1;
  if (exact) {
    const heroScore = ranker.score(heroHand);
    for (let i = 0; i < deck.length - 1; i++) for (let j = i + 1; j < deck.length; j++) {
      otherHand[0] = deck[i]; otherHand[1] = deck[j];
      const otherScore = ranker.score(otherHand);
      record(otherScore > heroScore, otherScore === heroScore ? 1 : 0);
    }
  } else {
    const random = randomFrom(seedFor(equityKey(known)));
    const missing = 5 - board.length;
    const draws = missing + known.opponents * 2;
    const count = Math.min(6000, Math.max(1200, Math.floor(48000 / (known.opponents + 1))));
    for (let trial = 0; trial < count; trial++) {
      // Partial Fisher–Yates: distinct cards within each hypothetical deal.
      for (let i = 0; i < draws; i++) {
        const j = i + Math.floor(random() * (deck.length - i));
        const temporary = deck[i]; deck[i] = deck[j]; deck[j] = temporary;
      }
      for (let i = 0; i < missing; i++) { heroHand[board.length + 2 + i] = deck[i]; otherHand[board.length + 2 + i] = deck[i]; }
      const heroScore = ranker.score(heroHand);
      let beaten = false, equals = 0;
      for (let opponent = 0; opponent < known.opponents; opponent++) {
        otherHand[0] = deck[missing + opponent * 2]; otherHand[1] = deck[missing + opponent * 2 + 1];
        const score = ranker.score(otherHand);
        if (score > heroScore) { beaten = true; break; }
        if (score === heroScore) equals++;
      }
      record(beaten, equals);
    }
  }
  return { equity: shares / samples, win: wins / samples, tie: ties / samples, loss: (samples - wins - ties) / samples, samples, method: exact ? 'exact' : 'simulation' };
}
