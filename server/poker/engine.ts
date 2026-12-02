import pokerSolver, { type Hand as SolvedHand } from 'pokersolver';
import type { GameAction, GamePhase, LegalActions, PlayerStatus, ShowdownResult, WinnerView } from '../../shared/types.js';
import { createDeck, shuffleDeck, type Card } from './deck.js';
import { buildShowdownResult, handName } from './showdown.js';

const { Hand } = pokerSolver;

export interface EnginePlayer {
  id: string;
  name: string;
  seat: number;
  stack: number;
  committedRound: number;
  committedHand: number;
  status: PlayerStatus;
  holeCards: Card[];
  lastAction: string | null;
}

export interface SidePot {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface PokerState {
  handNumber: number;
  phase: GamePhase;
  buttonSeat: number;
  smallBlindSeat: number;
  bigBlindSeat: number;
  turnSeat: number | null;
  deck: Card[];
  community: Card[];
  currentBet: number;
  minRaise: number;
  actedSeats: number[];
  pots: SidePot[];
  winners: WinnerView[];
  revealedPlayerIds: string[];
  showdown: ShowdownResult | null;
  settledAt?: number;
}

export class PokerRuleError extends Error {}

function bySeat(a: EnginePlayer, b: EnginePlayer) {
  return a.seat - b.seat;
}

function nextPlayer(
  players: EnginePlayer[],
  afterSeat: number,
  predicate: (player: EnginePlayer) => boolean,
): EnginePlayer | undefined {
  const sorted = [...players].sort(bySeat);
  return (
    sorted.find((player) => player.seat > afterSeat && predicate(player)) ??
    sorted.find((player) => predicate(player))
  );
}

function takeCards(state: PokerState, count: number): Card[] {
  const cards = state.deck.splice(0, count);
  if (cards.length !== count) throw new PokerRuleError('牌堆数量不足');
  return cards;
}

function contribute(player: EnginePlayer, requested: number): number {
  const amount = Math.max(0, Math.min(player.stack, Math.floor(requested)));
  player.stack -= amount;
  player.committedRound += amount;
  player.committedHand += amount;
  if (player.stack === 0 && player.status === 'active') player.status = 'allin';
  return amount;
}

function totalPot(players: EnginePlayer[]) {
  return players.reduce((sum, player) => sum + player.committedHand, 0);
}

function effectiveMaxTo(players: EnginePlayer[], player: EnginePlayer): number {
  const ownMaximum = player.committedRound + player.stack;
  const opponentMaximum = Math.max(
    0,
    ...players
      .filter((candidate) => candidate.id !== player.id && candidate.status !== 'folded' && candidate.status !== 'out')
      .map((candidate) => candidate.committedRound + candidate.stack),
  );
  return opponentMaximum > 0 ? Math.min(ownMaximum, opponentMaximum) : ownMaximum;
}

export class PokerEngine {
  constructor(
    readonly smallBlind: number,
    readonly bigBlind: number,
    private readonly random: () => number = Math.random,
  ) {
    if (!Number.isInteger(smallBlind) || !Number.isInteger(bigBlind) || smallBlind < 1 || bigBlind <= smallBlind) {
      throw new PokerRuleError('盲注配置无效');
    }
  }

  startHand(players: EnginePlayer[], previousButton: number | null, handNumber: number): PokerState {
    const funded = players.filter((player) => player.stack > 0).sort(bySeat);
    if (funded.length < 2) throw new PokerRuleError('至少需要两名有筹码的玩家');

    for (const player of players) {
      player.committedRound = 0;
      player.committedHand = 0;
      player.holeCards = [];
      player.lastAction = null;
      player.status = player.stack > 0 ? 'active' : 'out';
    }

    const dealer = previousButton === null
      ? funded[0]
      : nextPlayer(funded, previousButton, () => true)!;
    const smallBlindPlayer = funded.length === 2
      ? dealer
      : nextPlayer(funded, dealer.seat, () => true)!;
    const bigBlindPlayer = nextPlayer(funded, smallBlindPlayer.seat, () => true)!;

    const state: PokerState = {
      handNumber,
      phase: 'preflop',
      buttonSeat: dealer.seat,
      smallBlindSeat: smallBlindPlayer.seat,
      bigBlindSeat: bigBlindPlayer.seat,
      turnSeat: null,
      deck: shuffleDeck(createDeck(), this.random),
      community: [],
      currentBet: 0,
      minRaise: this.bigBlind,
      actedSeats: [],
      pots: [],
      winners: [],
      revealedPlayerIds: [],
      showdown: null,
    };

    let dealAfterSeat = dealer.seat;
    for (let round = 0; round < 2; round += 1) {
      for (let index = 0; index < funded.length; index += 1) {
        const recipient = nextPlayer(funded, dealAfterSeat, () => true)!;
        recipient.holeCards.push(takeCards(state, 1)[0]);
        dealAfterSeat = recipient.seat;
      }
      dealAfterSeat = dealer.seat;
    }

    contribute(smallBlindPlayer, this.smallBlind);
    smallBlindPlayer.lastAction = `小盲 ${smallBlindPlayer.committedRound}`;
    contribute(bigBlindPlayer, this.bigBlind);
    bigBlindPlayer.lastAction = `大盲 ${bigBlindPlayer.committedRound}`;
    state.currentBet = Math.max(smallBlindPlayer.committedRound, bigBlindPlayer.committedRound);
    state.turnSeat = nextPlayer(players, bigBlindPlayer.seat, (player) => player.status === 'active')?.seat ?? null;

    this.autoRunoutIfNeeded(players, state);
    return state;
  }

  legalActions(players: EnginePlayer[], state: PokerState, playerId: string): LegalActions {
    const player = players.find((candidate) => candidate.id === playerId);
    const isTurn = Boolean(player && player.status === 'active' && state.turnSeat === player.seat);
    const toCall = player ? Math.max(0, state.currentBet - player.committedRound) : 0;
    const maxRaiseTo = player ? effectiveMaxTo(players, player) : 0;
    const minRaiseTo = state.currentBet + state.minRaise;
    return {
      canFold: isTurn,
      canCheck: isTurn && toCall === 0,
      canCall: isTurn && toCall > 0 && Boolean(player?.stack),
      canRaise: isTurn && maxRaiseTo > state.currentBet && maxRaiseTo >= minRaiseTo,
      canAllIn: isTurn && Boolean(player?.stack),
      toCall,
      callAmount: player ? Math.min(toCall, player.stack) : 0,
      minRaiseTo,
      maxRaiseTo,
    };
  }

  act(players: EnginePlayer[], state: PokerState, playerId: string, action: GameAction): void {
    if (!['preflop', 'flop', 'turn', 'river'].includes(state.phase)) {
      throw new PokerRuleError('当前不在下注阶段');
    }
    const player = players.find((candidate) => candidate.id === playerId);
    if (!player || state.turnSeat !== player.seat || player.status !== 'active') {
      throw new PokerRuleError('还没轮到你');
    }

    const toCall = Math.max(0, state.currentBet - player.committedRound);
    const oldBet = state.currentBet;
    let fullRaise = false;

    switch (action.type) {
      case 'fold':
        player.status = 'folded';
        player.lastAction = '弃牌';
        break;
      case 'check':
        if (toCall !== 0) throw new PokerRuleError('当前不能过牌');
        player.lastAction = '过牌';
        break;
      case 'call': {
        if (toCall === 0) throw new PokerRuleError('无需跟注');
        const paid = contribute(player, toCall);
        player.lastAction = paid < toCall ? `全下 ${paid}` : `跟注 ${paid}`;
        break;
      }
      case 'raise': {
        const raiseTo = Math.floor(action.amount ?? 0);
        const maximumStackTo = player.committedRound + player.stack;
        const maxRaiseTo = effectiveMaxTo(players, player);
        if (raiseTo <= state.currentBet || raiseTo > maxRaiseTo) throw new PokerRuleError('加注金额无效');
        const raiseSize = raiseTo - state.currentBet;
        const isAllIn = raiseTo === maximumStackTo;
        if (raiseSize < state.minRaise && !isAllIn) throw new PokerRuleError(`最少加注到 ${state.currentBet + state.minRaise}`);
        contribute(player, raiseTo - player.committedRound);
        state.currentBet = raiseTo;
        if (raiseSize >= state.minRaise) {
          state.minRaise = raiseSize;
          fullRaise = true;
        }
        player.lastAction = player.stack === 0 ? `全下 ${raiseTo}` : `加注到 ${raiseTo}`;
        break;
      }
      case 'allin': {
        const raiseTo = effectiveMaxTo(players, player);
        if (raiseTo <= 0) throw new PokerRuleError('没有可投入的筹码');
        contribute(player, raiseTo - player.committedRound);
        if (raiseTo > state.currentBet) {
          const raiseSize = raiseTo - state.currentBet;
          state.currentBet = raiseTo;
          if (raiseSize >= state.minRaise) {
            state.minRaise = raiseSize;
            fullRaise = true;
          }
        }
        player.lastAction = player.stack === 0 ? `全下 ${raiseTo}` : `有效全下 ${raiseTo}`;
        break;
      }
      default:
        throw new PokerRuleError('未知操作');
    }

    if (fullRaise && state.currentBet > oldBet) state.actedSeats = [];
    if (!state.actedSeats.includes(player.seat)) state.actedSeats.push(player.seat);
    this.progress(players, state, player.seat);
  }

  timeout(players: EnginePlayer[], state: PokerState): void {
    const player = players.find((candidate) => candidate.seat === state.turnSeat);
    if (!player) return;
    const toCall = Math.max(0, state.currentBet - player.committedRound);
    this.act(players, state, player.id, { type: toCall === 0 ? 'check' : 'fold' });
    player.lastAction = toCall === 0 ? '超时过牌' : '超时弃牌';
  }

  withdraw(players: EnginePlayer[], state: PokerState, playerId: string): boolean {
    if (!['preflop', 'flop', 'turn', 'river'].includes(state.phase)) return false;
    const player = players.find((candidate) => candidate.id === playerId);
    if (!player || player.status === 'folded' || player.status === 'out') return false;
    if (player.status === 'allin') {
      player.lastAction = '已离桌 · 手牌继续有效';
      return false;
    }

    const wasTurn = state.turnSeat === player.seat;
    player.status = 'folded';
    player.lastAction = '离桌弃牌';
    const contenders = players.filter((candidate) => candidate.status === 'active' || candidate.status === 'allin');
    if (contenders.length === 1) {
      this.awardUncontested(players, state, contenders[0]);
      return true;
    }
    if (wasTurn) {
      this.progress(players, state, player.seat);
      return true;
    }
    return false;
  }

  private progress(players: EnginePlayer[], state: PokerState, afterSeat: number): void {
    const contenders = players.filter((player) => player.status === 'active' || player.status === 'allin');
    if (contenders.length === 1) {
      this.awardUncontested(players, state, contenders[0]);
      return;
    }

    const activePlayers = players.filter((player) => player.status === 'active');
    const roundComplete = activePlayers.every(
      (player) => player.committedRound === state.currentBet && state.actedSeats.includes(player.seat),
    );

    if (!roundComplete) {
      state.turnSeat = nextPlayer(players, afterSeat, (player) => player.status === 'active')?.seat ?? null;
      return;
    }

    this.advanceStreet(players, state);
  }

  private advanceStreet(players: EnginePlayer[], state: PokerState): void {
    if (state.phase === 'river') {
      this.showdown(players, state);
      return;
    }

    for (const player of players) player.committedRound = 0;
    state.currentBet = 0;
    state.minRaise = this.bigBlind;
    state.actedSeats = [];

    if (state.phase === 'preflop') {
      state.community.push(...takeCards(state, 3));
      state.phase = 'flop';
    } else if (state.phase === 'flop') {
      state.community.push(...takeCards(state, 1));
      state.phase = 'turn';
    } else {
      state.community.push(...takeCards(state, 1));
      state.phase = 'river';
    }

    state.turnSeat = nextPlayer(players, state.buttonSeat, (player) => player.status === 'active')?.seat ?? null;
    this.autoRunoutIfNeeded(players, state);
  }

  private autoRunoutIfNeeded(players: EnginePlayer[], state: PokerState): void {
    const contenders = players.filter((player) => player.status === 'active' || player.status === 'allin');
    if (contenders.length === 1) {
      this.awardUncontested(players, state, contenders[0]);
      return;
    }
    if (players.filter((player) => player.status === 'active').length > 1) return;
    while (state.community.length < 5) state.community.push(...takeCards(state, state.community.length === 0 ? 3 : 1));
    this.showdown(players, state);
  }

  private buildPots(players: EnginePlayer[]): SidePot[] {
    const levels = [...new Set(players.map((player) => player.committedHand).filter((amount) => amount > 0))]
      .sort((a, b) => a - b);
    let previous = 0;
    return levels.map((level) => {
      const participants = players.filter((player) => player.committedHand >= level);
      const eligible = participants.filter((player) => player.status !== 'folded' && player.status !== 'out');
      const pot = {
        amount: (level - previous) * participants.length,
        eligiblePlayerIds: eligible.map((player) => player.id),
      };
      previous = level;
      return pot;
    });
  }

  private showdown(players: EnginePlayer[], state: PokerState): void {
    state.phase = 'showdown';
    state.turnSeat = null;
    state.pots = this.buildPots(players);
    const solved = new Map<string, SolvedHand>();
    const contenders = players.filter((candidate) => candidate.status !== 'folded' && candidate.status !== 'out');
    state.revealedPlayerIds = contenders.map((player) => player.id);
    for (const player of contenders) {
      solved.set(player.id, Hand.solve([...player.holeCards, ...state.community]));
    }

    for (const [potIndex, pot] of state.pots.entries()) {
      const eligible = pot.eligiblePlayerIds
        .map((id) => ({ player: players.find((candidate) => candidate.id === id)!, hand: solved.get(id)! }))
        .filter(({ player, hand }) => Boolean(player && hand));
      if (eligible.length === 0) continue;
      const winningHands = Hand.winners(eligible.map(({ hand }) => hand));
      const winners = eligible.filter(({ hand }) => winningHands.includes(hand));
      const share = Math.floor(pot.amount / winners.length);
      let remainder = pot.amount % winners.length;
      const seatSpan = Math.max(1, ...players.map((player) => player.seat + 1));
      const ordered = [...winners].sort((left, right) => {
        const leftDistance = (left.player.seat - state.buttonSeat + seatSpan) % seatSpan;
        const rightDistance = (right.player.seat - state.buttonSeat + seatSpan) % seatSpan;
        return leftDistance - rightDistance;
      });
      for (const { player, hand } of ordered) {
        const amount = share + (remainder > 0 ? 1 : 0);
        remainder -= remainder > 0 ? 1 : 0;
        player.stack += amount;
        state.winners.push({ playerId: player.id, amount, handName: handName(hand), potIndex });
      }
    }

    state.showdown = buildShowdownResult(players, state.community, state.pots, state.winners, solved);
    state.phase = 'complete';
    for (const player of players) {
      player.committedRound = 0;
      player.status = player.stack > 0 ? 'sitting' : 'out';
    }
  }

  private awardUncontested(players: EnginePlayer[], state: PokerState, winner: EnginePlayer): void {
    const amount = totalPot(players);
    winner.stack += amount;
    state.pots = [{ amount, eligiblePlayerIds: [winner.id] }];
    state.winners = [{ playerId: winner.id, amount, handName: '其他玩家弃牌', potIndex: 0 }];
    state.revealedPlayerIds = [];
    state.turnSeat = null;
    state.phase = 'complete';
    for (const player of players) {
      player.committedRound = 0;
      player.status = player.stack > 0 ? 'sitting' : 'out';
    }
  }
}

export function getPotTotal(players: EnginePlayer[]): number {
  return totalPot(players);
}

export function describeCurrentHand(holeCards: Card[], community: Card[]): string | null {
  if (holeCards.length !== 2) return null;
  const available = [...holeCards, ...community];
  if (available.length >= 5) return handName(Hand.solve(available));

  const rankOrder = '23456789TJQKA';
  const rankLabel: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };
  const [first, second] = holeCards;
  const firstRank = first[0];
  const secondRank = second[0];
  const firstIndex = rankOrder.indexOf(firstRank);
  const secondIndex = rankOrder.indexOf(secondRank);
  const highRank = firstIndex >= secondIndex ? firstRank : secondRank;
  const suited = first[1] === second[1];
  const gap = Math.abs(firstIndex - secondIndex);
  const connected = gap === 1 || (Math.max(firstIndex, secondIndex) === 12 && Math.min(firstIndex, secondIndex) === 0);
  const label = rankLabel[highRank] || highRank;

  if (firstRank === secondRank) return `口袋对子 · ${label}`;
  if (suited && connected) return `同花连张 · ${label} 高`;
  if (suited) return `同花起手 · ${label} 高`;
  if (connected) return `连张 · ${label} 高`;
  return `高牌起手 · ${label}`;
}
