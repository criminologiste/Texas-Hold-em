import pokerSolver, { type Hand } from 'pokersolver';
import type { ShowdownResult, WinnerView } from '../../shared/types.js';
import type { EnginePlayer, SidePot } from './engine.js';

export function handName(hand: Pick<Hand, 'name' | 'descr'>): string {
  if (hand.descr === 'Royal Flush') return '皇家同花顺';
  return ({ 'Royal Flush': '皇家同花顺', 'Straight Flush': '同花顺', 'Four of a Kind': '四条', 'Full House': '葫芦', Flush: '同花', Straight: '顺子', 'Three of a Kind': '三条', 'Two Pair': '两对', Pair: '一对', 'High Card': '高牌' } as Record<string, string>)[hand.name] ?? hand.name;
}
const label = (value: string) => value === 'T' ? '10' : value === '1' ? 'A' : value;
const at = (hand: Hand, index: number) => label(hand.cards[index].value);

export function describeBestHand(hand: Hand): string {
  const name = handName(hand);
  switch (hand.name) {
    case 'Straight Flush': return name === '皇家同花顺' ? name : `${at(hand, 0)} 高同花顺`;
    case 'Straight': return `${at(hand, 0)} 高顺子${hand.cards[4].value === '1' ? '（A 作最小牌）' : ''}`;
    case 'Four of a Kind': return `四条 ${at(hand, 0)} · 踢脚 ${at(hand, 4)}`;
    case 'Full House': return `${at(hand, 0)} 葫芦带 ${at(hand, 3)}`;
    case 'Three of a Kind': return `三条 ${at(hand, 0)} · 踢脚 ${at(hand, 3)} / ${at(hand, 4)}`;
    case 'Two Pair': return `${at(hand, 0)}、${at(hand, 2)} 两对 · 踢脚 ${at(hand, 4)}`;
    case 'Pair': return `一对 ${at(hand, 0)} · 踢脚 ${hand.cards.slice(2, 5).map((card) => label(card.value)).join(' / ')}`;
    default: return `${name} · ${hand.cards.slice(0, 5).map((card) => label(card.value)).join(' / ')}`;
  }
}

export function explainHandDifference(winner: Hand, opponent: Hand): string {
  if (winner.rank !== opponent.rank) return `${handName(winner)}大于${handName(opponent)}`;
  const index = winner.cards.slice(0, 5).findIndex((card, i) => card.rank !== opponent.cards[i].rank);
  if (index < 0) return '最佳五张大小相同，花色不分大小';
  let criterion = `按点数逐张比较，第 ${index + 1} 张`;
  if (winner.name === 'Pair') criterion = index < 2 ? '比较对子' : `对子相同，比较第 ${index - 1} 张踢脚牌`;
  if (winner.name === 'Two Pair') criterion = index < 2 ? '先比较较大的对子' : index < 4 ? '大对子相同，比较较小的对子' : '两对相同，比较踢脚牌';
  if (winner.name === 'Three of a Kind') criterion = index < 3 ? '比较三条' : `三条相同，比较第 ${index - 2} 张踢脚牌`;
  if (winner.name === 'Full House') criterion = index < 3 ? '葫芦先比较三条' : '三条相同，葫芦再比较对子';
  if (winner.name === 'Four of a Kind') criterion = index < 4 ? '比较四条' : '四条相同，比较踢脚牌';
  if (winner.name === 'Straight' || winner.name === 'Straight Flush') criterion = '比较顺子的最高张';
  if (winner.name === 'Flush') criterion = `同花逐张比较，第 ${index + 1} 张`;
  return `${criterion}：${at(winner, index)} 大于 ${at(opponent, index)}`;
}

export function buildShowdownResult(players: EnginePlayer[], community: string[], pots: SidePot[], awards: WinnerView[], solved: Map<string, Hand>): ShowdownResult {
  const contenders = players.filter((player) => solved.has(player.id));
  const boardHand = pokerSolver.Hand.solve(community);
  return {
    community: [...community],
    players: contenders.map((player) => {
      const hand = solved.get(player.id)!;
      return { id: player.id, name: player.name, avatarUrl: null, seat: player.seat, holeCards: [...player.holeCards], bestFive: hand.cards.slice(0, 5).map((card) => `${card.value === '1' ? 'A' : card.value}${card.suit}`), handName: handName(hand), description: describeBestHand(hand), totalWon: awards.filter((award) => award.playerId === player.id).reduce((sum, award) => sum + award.amount, 0) };
    }),
    pots: pots.map((pot, potIndex) => {
      const potAwards = awards.filter((award) => award.potIndex === potIndex);
      const winnerIds = potAwards.map((award) => award.playerId);
      const winners = contenders.filter((player) => winnerIds.includes(player.id));
      const winner = winners[0];
      const eligible = contenders.filter((player) => pot.eligiblePlayerIds.includes(player.id));
      let reason: string;
      if (!winner) reason = '本池没有符合资格的获胜者';
      else if (eligible.length === 1) reason = '本池只有一名有资格的玩家，独得此池；其他玩家未投入到这一层，不能参与此池比较。';
      else {
        const best = solved.get(winner.id)!;
        if (winners.length > 1) {
          const usesBoard = boardHand.compare(best) === 0;
          reason = `${usesBoard ? '公共牌已是最佳五张，手牌未能提升牌型' : '获胜玩家的最佳五张大小完全相同'}，${winners.length} 人平分此池；花色不分大小。`;
          if (pot.amount % winners.length) reason += ' 余下的零头筹码按座位顺序分配。';
        } else {
          const opponents = eligible.filter((player) => player.id !== winner.id);
          const runnerHands = pokerSolver.Hand.winners(opponents.map((player) => solved.get(player.id)!));
          const runner = opponents.find((player) => runnerHands.includes(solved.get(player.id)!))!;
          reason = `${winner.name} 胜出。${eligible.length > 2 ? '对比本池次强的' : '对比'} ${runner.name}：${explainHandDifference(best, solved.get(runner.id)!)}。`;
        }
      }
      return { potIndex, name: potIndex === 0 ? '主池' : `边池 ${potIndex}`, amount: pot.amount, eligiblePlayerIds: [...pot.eligiblePlayerIds], winnerIds, reason, awards: potAwards.map(({ playerId, amount }) => ({ playerId, amount })) };
    }),
  };
}
