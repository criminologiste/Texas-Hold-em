import { describe, expect, it } from 'vitest';
import { PokerEngine, PokerRuleError, describeCurrentHand, type EnginePlayer, type PokerState } from '../server/poker/engine.js';

function players(stacks: number[]): EnginePlayer[] {
  return stacks.map((stack, seat) => ({
    id: `p${seat}`,
    name: `玩家${seat}`,
    seat,
    stack,
    committedRound: 0,
    committedHand: 0,
    status: 'sitting',
    holeCards: [],
    lastAction: null,
  }));
}

function showdown(engine: PokerEngine, tablePlayers: EnginePlayer[], state: PokerState) {
  (engine as unknown as { showdown: (players: EnginePlayer[], state: PokerState) => void }).showdown(tablePlayers, state);
}

function showdownState(community: string[]): PokerState {
  return {
    handNumber: 1,
    phase: 'river',
    buttonSeat: 0,
    smallBlindSeat: 1,
    bigBlindSeat: 2,
    turnSeat: null,
    deck: [],
    community,
    currentBet: 0,
    minRaise: 20,
    actedSeats: [],
    pots: [],
    winners: [],
    revealedPlayerIds: [],
    showdown: null,
  };
}

describe('PokerEngine hand setup', () => {
  it('uses dealer as small blind heads-up and deals two cards each', () => {
    const tablePlayers = players([1000, 1000]);
    const state = new PokerEngine(10, 20, () => 0.42).startHand(tablePlayers, null, 1);
    expect(state.buttonSeat).toBe(0);
    expect(state.smallBlindSeat).toBe(0);
    expect(state.bigBlindSeat).toBe(1);
    expect(state.turnSeat).toBe(0);
    expect(tablePlayers.map((player) => player.holeCards.length)).toEqual([2, 2]);
    expect(tablePlayers.map((player) => player.committedRound)).toEqual([10, 20]);
  });

  it('rotates the dealer among funded players and skips busted seats', () => {
    const tablePlayers = players([1000, 0, 1000, 1000]);
    const state = new PokerEngine(10, 20, () => 0.17).startHand(tablePlayers, 0, 4);
    expect(state.buttonSeat).toBe(2);
    expect(state.smallBlindSeat).toBe(3);
    expect(state.bigBlindSeat).toBe(0);
    expect(tablePlayers[1].status).toBe('out');
    expect(tablePlayers[1].holeCards).toEqual([]);
  });

  it('starts preflop action left of the big blind with three players', () => {
    const tablePlayers = players([1000, 1000, 1000]);
    const state = new PokerEngine(10, 20, () => 0.3).startHand(tablePlayers, null, 1);
    expect(state.buttonSeat).toBe(0);
    expect(state.smallBlindSeat).toBe(1);
    expect(state.bigBlindSeat).toBe(2);
    expect(state.turnSeat).toBe(0);
  });

  it('deals unique cards to a full 22-seat standard-deck table', () => {
    const tablePlayers = players(Array.from({ length: 22 }, () => 1000));
    const state = new PokerEngine(10, 20, () => 0.37).startHand(tablePlayers, null, 1);
    const holeCards = tablePlayers.flatMap((player) => player.holeCards);
    expect(holeCards).toHaveLength(44);
    expect(new Set(holeCards)).toHaveLength(44);
    expect(state.deck).toHaveLength(8);
  });
});

describe('current hand hints', () => {
  it('describes the main preflop starting-hand shapes', () => {
    expect(describeCurrentHand(['As', 'Ah'], [])).toBe('口袋对子 · A');
    expect(describeCurrentHand(['Ks', 'Qs'], [])).toBe('同花连张 · K 高');
    expect(describeCurrentHand(['As', '2s'], [])).toBe('同花连张 · A 高');
    expect(describeCurrentHand(['Jc', 'Td'], [])).toBe('连张 · J 高');
    expect(describeCurrentHand(['As', '7d'], [])).toBe('高牌起手 · A');
  });

  it('uses the showdown evaluator after the flop', () => {
    expect(describeCurrentHand(['As', 'Ah'], ['Ac', 'Kd', 'Kh'])).toBe('葫芦');
    expect(describeCurrentHand(['9s', '8s'], ['7s', '6s', '5s'])).toBe('同花顺');
    expect(describeCurrentHand(['As', '2d'], ['7c', '9h', 'Js'])).toBe('高牌');
  });

  it('returns no hint before hole cards exist', () => {
    expect(describeCurrentHand([], [])).toBeNull();
  });
});

describe('PokerEngine betting', () => {
  it('folds a player who leaves while preserving committed chips', () => {
    const tablePlayers = players([1000, 1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    const committed = tablePlayers[1].committedHand;
    expect(engine.withdraw(tablePlayers, state, 'p1')).toBe(false);
    expect(tablePlayers[1]).toMatchObject({ status: 'folded', committedHand: committed, lastAction: '离桌弃牌' });
    expect(state.turnSeat).toBe(0);
  });

  it('rejects an out-of-turn action', () => {
    const tablePlayers = players([1000, 1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    expect(() => engine.act(tablePlayers, state, 'p1', { type: 'call' })).toThrow(PokerRuleError);
  });

  it('rejects checking while facing a bet', () => {
    const tablePlayers = players([1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    expect(() => engine.act(tablePlayers, state, 'p0', { type: 'check' })).toThrow('当前不能过牌');
  });

  it('moves to the flop only after every active player matches and acts', () => {
    const tablePlayers = players([1000, 1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    engine.act(tablePlayers, state, 'p0', { type: 'call' });
    engine.act(tablePlayers, state, 'p1', { type: 'call' });
    expect(state.phase).toBe('preflop');
    engine.act(tablePlayers, state, 'p2', { type: 'check' });
    expect(state.phase).toBe('flop');
    expect(state.community).toHaveLength(3);
    expect(state.turnSeat).toBe(1);
    expect(tablePlayers.every((player) => player.committedRound === 0)).toBe(true);
  });

  it('enforces the minimum full raise', () => {
    const tablePlayers = players([1000, 1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    expect(() => engine.act(tablePlayers, state, 'p0', { type: 'raise', amount: 30 })).toThrow('最少加注到 40');
    engine.act(tablePlayers, state, 'p0', { type: 'raise', amount: 40 });
    expect(state.currentBet).toBe(40);
    expect(state.minRaise).toBe(20);
    expect(tablePlayers[0].lastAction).toBe('加注到 40');
  });

  it('allows a short all-in raise and requires unmatched players to respond', () => {
    const tablePlayers = players([25, 1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    engine.act(tablePlayers, state, 'p0', { type: 'allin' });
    expect(state.currentBet).toBe(25);
    expect(tablePlayers[0].status).toBe('allin');
    expect(state.turnSeat).toBe(1);
  });

  it('caps the largest stack all-in at the largest opponent effective stack', () => {
    const tablePlayers = players([2000, 700, 400]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    const legal = engine.legalActions(tablePlayers, state, 'p0');
    expect(legal.maxRaiseTo).toBe(700);
    engine.act(tablePlayers, state, 'p0', { type: 'allin' });
    expect(tablePlayers[0].stack).toBe(1300);
    expect(tablePlayers[0].status).toBe('active');
    expect(tablePlayers[0].committedRound).toBe(700);
    expect(tablePlayers[0].lastAction).toBe('有效全下 700');
  });

  it('still commits every chip when another player covers the acting stack', () => {
    const tablePlayers = players([500, 1000, 400]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    expect(engine.legalActions(tablePlayers, state, 'p0').maxRaiseTo).toBe(500);
    engine.act(tablePlayers, state, 'p0', { type: 'allin' });
    expect(tablePlayers[0].stack).toBe(0);
    expect(tablePlayers[0].status).toBe('allin');
    expect(tablePlayers[0].lastAction).toBe('全下 500');
  });

  it('awards the complete pot immediately when everyone else folds', () => {
    const tablePlayers = players([1000, 1000]);
    const engine = new PokerEngine(10, 20, () => 0.2);
    const state = engine.startHand(tablePlayers, null, 1);
    engine.act(tablePlayers, state, 'p0', { type: 'fold' });
    expect(state.phase).toBe('complete');
    expect(state.winners).toEqual([{ playerId: 'p1', amount: 30, handName: '其他玩家弃牌', potIndex: 0 }]);
    expect(tablePlayers[1].stack).toBe(1010);
    expect(tablePlayers.reduce((sum, player) => sum + player.stack, 0)).toBe(2000);
  });

  it('runs all five community cards automatically when no further betting is possible', () => {
    const tablePlayers = players([10, 20]);
    const state = new PokerEngine(10, 20, () => 0.2).startHand(tablePlayers, null, 1);
    expect(state.phase).toBe('complete');
    expect(state.community).toHaveLength(5);
    expect(state.winners.length).toBeGreaterThan(0);
    expect(tablePlayers.reduce((sum, player) => sum + player.stack, 0)).toBe(30);
  });
});

describe('PokerEngine showdown and side pots', () => {
  it('selects the strongest seven-card hand', () => {
    const tablePlayers = players([0, 0]);
    Object.assign(tablePlayers[0], { holeCards: ['As', 'Ah'], committedHand: 100, status: 'allin' });
    Object.assign(tablePlayers[1], { holeCards: ['Ks', 'Qs'], committedHand: 100, status: 'allin' });
    const state = showdownState(['2s', '5s', '9s', 'Jd', 'Kc']);
    showdown(new PokerEngine(10, 20), tablePlayers, state);
    expect(state.winners).toHaveLength(1);
    expect(state.winners[0].playerId).toBe('p1');
    expect(tablePlayers[1].stack).toBe(200);
    expect(state.revealedPlayerIds).toEqual(['p0', 'p1']);
  });

  it('splits tied pots without losing an odd chip', () => {
    const tablePlayers = players([0, 0, 0]);
    Object.assign(tablePlayers[0], { holeCards: ['2s', '3c'], committedHand: 51, status: 'allin' });
    Object.assign(tablePlayers[1], { holeCards: ['2h', '4c'], committedHand: 50, status: 'allin' });
    Object.assign(tablePlayers[2], { holeCards: [], committedHand: 1, status: 'folded' });
    const state = showdownState(['As', 'Kd', 'Qh', 'Jc', 'Ts']);
    showdown(new PokerEngine(10, 20), tablePlayers, state);
    expect(tablePlayers.reduce((sum, player) => sum + player.stack, 0)).toBe(102);
    expect(Math.abs(tablePlayers[0].stack - tablePlayers[1].stack)).toBeLessThanOrEqual(2);
  });

  it('builds and awards a main pot plus an unmatched side pot', () => {
    const tablePlayers = players([0, 0, 0]);
    Object.assign(tablePlayers[0], { holeCards: ['2c', '7d'], committedHand: 100, status: 'allin' });
    Object.assign(tablePlayers[1], { holeCards: ['As', 'Ah'], committedHand: 50, status: 'allin' });
    Object.assign(tablePlayers[2], { holeCards: ['Ks', 'Kh'], committedHand: 50, status: 'allin' });
    const state = showdownState(['3c', '4d', '8h', '9s', 'Jc']);
    showdown(new PokerEngine(10, 20), tablePlayers, state);
    expect(state.pots.map((pot) => pot.amount)).toEqual([150, 50]);
    expect(tablePlayers[1].stack).toBe(150);
    expect(tablePlayers[0].stack).toBe(50);
    expect(tablePlayers.reduce((sum, player) => sum + player.stack, 0)).toBe(200);
  });

  it('keeps folded chips in the pot but excludes the folded hand', () => {
    const tablePlayers = players([0, 0, 0]);
    Object.assign(tablePlayers[0], { holeCards: ['2c', '3d'], committedHand: 40, status: 'allin' });
    Object.assign(tablePlayers[1], { holeCards: ['Qs', 'Qd'], committedHand: 40, status: 'allin' });
    Object.assign(tablePlayers[2], { holeCards: ['As', 'Ah'], committedHand: 40, status: 'folded' });
    const state = showdownState(['7c', '8d', '9h', 'Js', 'Qc']);
    showdown(new PokerEngine(10, 20), tablePlayers, state);
    expect(state.winners[0].playerId).toBe('p1');
    expect(tablePlayers[1].stack).toBe(120);
    expect(state.revealedPlayerIds).not.toContain('p2');
  });
});
