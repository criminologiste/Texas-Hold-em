declare module 'pokersolver' {
  export class Hand {
    name: string;
    descr: string;
    rank: number;
    cards: Array<{ value: string; suit: string; rank: number }>;
    compare(hand: Hand): number;
    static solve(cards: string[]): Hand;
    static winners(hands: Hand[]): Hand[];
  }
  const pokerSolver: { Hand: typeof Hand };
  export default pokerSolver;
}
