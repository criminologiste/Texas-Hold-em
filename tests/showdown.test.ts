import { describe, expect, it } from 'vitest';
import pokerSolver from 'pokersolver';
import { buildShowdownResult, describeBestHand, explainHandDifference, handName } from '../server/poker/showdown.js';
import type { EnginePlayer } from '../server/poker/engine.js';

const solve = (cards: string) => pokerSolver.Hand.solve(cards.split(' '));
describe('showdown explanations from the actual poker evaluator', () => {
  it.each([
    ['As Ks 9s 5s 2s', 'Ah Ad Kc Qc 9h', '同花大于一对'],
    ['As Ah Kc Qd 9s', 'Ks Kh Ac Qc 9h', '比较对子：A 大于 K'],
    ['As Ah Kc Qd 9s', 'Ad Ac Qh Js 9h', '第 1 张踢脚牌：K 大于 Q'],
    ['As Ah Kc Qd 9s', 'Ad Ac Kh Js 9h', '第 2 张踢脚牌：Q 大于 J'],
    ['As Ah Kc Qd 9s', 'Ad Ac Kh Qs 8h', '第 3 张踢脚牌：9 大于 8'],
    ['As Ah 9c 9d Ks', 'Kd Kc Qh Qs Ah', '较大的对子：A 大于 K'],
    ['As Ah Kc Kd Qs', 'Ad Ac Qh Qd Kh', '较小的对子：K 大于 Q'],
    ['As Ah Kc Kd Qs', 'Ad Ac Kh Ks Jh', '比较踢脚牌：Q 大于 J'],
    ['As Ah Ad Kc Qd', 'Ks Kh Kd Ac Qh', '比较三条：A 大于 K'],
    ['As Ah Ad Kc Qd', 'Ac As Ah Kd Jh', '第 2 张踢脚牌：Q 大于 J'],
    ['As Ah Ad Kc Kd', 'Ks Kh Kd Ac Ah', '葫芦先比较三条：A 大于 K'],
    ['As Ah Ad Kc Kd', 'Ac As Ah Qd Qh', '葫芦再比较对子：K 大于 Q'],
    ['As Ah Ad Ac Kd', 'As Ah Ad Ac Qh', '四条相同，比较踢脚牌：K 大于 Q'],
    ['6s 5h 4c 3d 2s', 'As 2h 3c 4d 5s', '顺子的最高张：6 大于 5'],
    ['As Ks Qs 9s 7s', 'Ah Kh Qh 9h 6h', '同花逐张比较，第 5 张：7 大于 6'],
    ['As Kc Qd 9s 7h', 'Ah Kh Qh 9c 6s', '第 5 张：7 大于 6'],
  ])('explains %s over %s', (winningCards, losingCards, text) => {
    const winner = solve(winningCards), loser = solve(losingCards);
    expect(winner.compare(loser)).toBeLessThan(0);
    expect(explainHandDifference(winner, loser)).toContain(text);
  });
  it('recognizes royal flushes and describes a wheel correctly', () => {
    expect(handName(solve('As Ks Qs Js Ts'))).toBe('皇家同花顺');
    expect(describeBestHand(solve('As 2h 3c 4d 5s'))).toBe('5 高顺子（A 作最小牌）');
  });
  it('explains ties using only the best five and ignores suits and sixth cards', () => {
    expect(explainHandDifference(solve('As Kc Qd 9s 7h'), solve('Ah Kh Qh 9c 7s'))).toContain('花色不分大小');
    expect(explainHandDifference(solve('As Ks Qs Js 9s 8s 2s'), solve('Ah Kh Qh Jh 9h 7h 3h'))).toContain('最佳五张大小相同');
  });
  it('builds public snapshots, maps wheel aces back to real cards, and explains separate pots', () => {
    const community = '3c 4d 5s Kh Kc'.split(' ');
    const players: EnginePlayer[] = [['As', '2d'], ['Kd', 'Qs'], ['Qd', 'Qh']].map((cards, seat) => ({ id: `p${seat}`, name: `玩家${seat}`, seat, stack: 0, committedHand: 100, committedRound: 0, status: seat === 2 ? 'folded' : 'allin', holeCards: cards, lastAction: null }));
    const solved = new Map(players.slice(0, 2).map((player) => [player.id, pokerSolver.Hand.solve([...player.holeCards, ...community])]));
    const result = buildShowdownResult(players, community, [{ amount: 150, eligiblePlayerIds: ['p0', 'p1'] }, { amount: 50, eligiblePlayerIds: ['p1'] }], [{ playerId: 'p0', amount: 150, potIndex: 0, handName: '顺子' }, { playerId: 'p1', amount: 50, potIndex: 1, handName: '三条' }], solved);
    expect(result.players.map((player) => player.id)).toEqual(['p0', 'p1']);
    expect(result.players[0].bestFive).toContain('As');
    expect(result.players[0].bestFive).not.toContain('1s');
    expect(result.pots[0].reason).toContain('顺子大于三条');
    expect(result.pots[1].reason).toContain('只有一名有资格');
    players[0].holeCards.length = 0;
    expect(result.players[0].holeCards).toEqual(['As', '2d']);
  });
  it('explains a shared board and accounts for odd chips in split pots', () => {
    const community = 'As Kd Qh Jc Ts'.split(' ');
    const players: EnginePlayer[] = [['2h', '3d'], ['4c', '5s']].map((holeCards, seat) => ({ id: `p${seat}`, name: `玩家${seat}`, seat, stack: 0, committedHand: 100, committedRound: 0, status: 'allin', holeCards, lastAction: null }));
    const solved = new Map(players.map((player) => [player.id, pokerSolver.Hand.solve([...player.holeCards, ...community])]));
    const result = buildShowdownResult(players, community, [{ amount: 201, eligiblePlayerIds: ['p0', 'p1'] }], [{ playerId: 'p0', amount: 101, potIndex: 0, handName: '顺子' }, { playerId: 'p1', amount: 100, potIndex: 0, handName: '顺子' }], solved);
    expect(result.pots[0].reason).toContain('公共牌已是最佳五张');
    expect(result.pots[0].reason).toContain('2 人平分');
    expect(result.pots[0].reason).toContain('零头筹码');
  });
});
