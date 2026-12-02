import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server, Socket } from 'socket.io';
import type { AccountProfile, PlayerSession, RoomView } from '../shared/types.js';
import { RoomManager } from '../server/services/room-manager.js';
import { SettingsStore } from '../server/storage/settings.js';
import { SoundClipStore } from '../server/storage/sound-clips.js';
import { BUILTIN_SOUND_CLIPS } from '../shared/builtin-sound-clips.js';

let manager: RoomManager;
let settingsStore: SettingsStore;
let serial = 0;
const sockets = new Map<string, FakeSocket>();
class FakeSocket {
  id = `socket-${serial++}`;
  data: Record<string, unknown> = {};
  connected = true;
  rooms = new Set<string>();
  state!: RoomView;
  events: Array<{ event: string; value: unknown }> = [];
  join(code: string) { this.rooms.add(code); }
  leave(code: string) { this.rooms.delete(code); }
  emit(event: string, value: unknown) { this.events.push({ event, value }); if (event === 'room:state') this.state = value as RoomView; }
  disconnect() { this.connected = false; this.rooms.clear(); manager.disconnect(this as unknown as Socket); }
}
function connect(session: PlayerSession) {
  const socket = new FakeSocket();
  sockets.set(socket.id, socket);
  manager.connect(socket as unknown as Socket, session.token);
  return socket;
}
function account(): AccountProfile { const id = String(serial++); return { id, username: `account${id}`, displayName: `玩家${id}`, avatarUrl: null, createdAt: Date.now() }; }
function table(count = 4, maxPlayers = count) {
  const accounts = Array.from({ length: count }, account);
  const owner = manager.createRoom('治理测试', accounts[0], { maxPlayers, visibility: 'public' });
  const sessions = [owner];
  const clients = [connect(owner)];
  for (const item of accounts.slice(1)) {
    vi.advanceTimersByTime(1);
    const session = manager.joinRoom(owner.roomCode, item);
    sessions.push(session); clients.push(connect(session));
  }
  return { accounts, sessions, clients, code: owner.roomCode, state: () => clients[0].state };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-08T12:00:00Z')); sockets.clear();
  const io = { sockets: { sockets }, to: (room: string) => ({ emit: (event: string, value: unknown) => { for (const socket of sockets.values()) if (socket.rooms.has(room)) socket.emit(event, value); } }) };
  settingsStore = new SettingsStore('.tmp-unused-governance');
  manager = new RoomManager(io as unknown as Server, settingsStore);
});
afterEach(() => { for (const room of manager.listRooms()) manager.closeRoom(room.code); expect(vi.getTimerCount()).toBe(0); vi.useRealTimers(); });

describe('room owner and kick votes', () => {
  it('rate limits sound bullets by account and room across reconnect, leave and another room', () => {
    const library = new SoundClipStore('.tmp-unused-sound-clips');
    const io = { sockets: { sockets }, to: (code: string) => ({ emit: (event: string, value: unknown) => { for (const socket of sockets.values()) if (socket.rooms.has(code)) socket.emit(event, value); } }) };
    manager = new RoomManager(io as unknown as Server, settingsStore, () => true, library);
    const t = table(3, 2), clip = BUILTIN_SOUND_CLIPS[0];
    const message = manager.sendSound(t.sessions[0].token, clip.id);
    expect(message).toMatchObject({ kind: 'sound', content: clip.name, playerId: t.sessions[0].playerId, sound: { url: clip.url } });
    expect(() => manager.sendSound(t.sessions[0].token, clip.id)).toThrow('冷却');
    expect(() => manager.sendSound(t.sessions[2].token, clip.id)).toThrow('牌桌正在播放');
    const replacement = connect(t.sessions[0]);
    expect(replacement.events.find((item) => item.event === 'sound:cooldown')?.value).toMatchObject({ userUntil: Date.now() + 15000 });
    expect(() => manager.sendSound(t.sessions[0].token, clip.id)).toThrow('冷却');
    vi.advanceTimersByTime(5000);
    expect(manager.sendSound(t.sessions[2].token, clip.id).kind).toBe('sound');
    manager.leave(t.sessions[0].token);
    const another = manager.createRoom('另一桌', t.accounts[0], { maxPlayers: 2, visibility: 'public' }); connect(another);
    expect(() => manager.sendSound(another.token, clip.id)).toThrow('冷却');
    vi.advanceTimersByTime(10000);
    expect(manager.sendSound(another.token, clip.id)).toBeTruthy();
    expect(() => manager.sendSound(t.sessions[0].token, clip.id)).toThrow('失效');
    expect(() => manager.sendSound(t.sessions[1].token, 'forged-clip')).toThrow('不存在');
  });
  it('holds a room for the complete sound duration, beyond the configured minimum gap', () => {
    const library = new SoundClipStore('.tmp-unused-sound-clips');
    vi.spyOn(library, 'get').mockReturnValue({ ...BUILTIN_SOUND_CLIPS[0], duration: 20 });
    const io = { sockets: { sockets }, to: (code: string) => ({ emit: (event: string, value: unknown) => { for (const socket of sockets.values()) if (socket.rooms.has(code)) socket.emit(event, value); } }) };
    manager = new RoomManager(io as unknown as Server, settingsStore, () => true, library);
    const t = table(2); manager.sendSound(t.sessions[0].token, 'long');
    vi.advanceTimersByTime(20000); expect(() => manager.sendSound(t.sessions[1].token, 'long')).toThrow('正在播放');
    vi.advanceTimersByTime(500); expect(manager.sendSound(t.sessions[1].token, 'long')).toBeTruthy();
  });
  it('announces only accepted actions to the room and does not replay them on reconnect', () => {
    const t = table(3); for (const s of t.sessions) manager.setReady(s.token, true);
    const current = t.state().players.find((p) => p.seat === t.state().table!.turnSeat)!;
    const actor = t.sessions.find((s) => s.playerId === current.id)!;
    const wrong = t.sessions.find((s) => s.playerId !== current.id)!;
    expect(() => manager.action(wrong.token, { type: 'check' })).toThrow();
    expect(t.clients[0].events.filter((item) => item.event === 'game:action-performed')).toHaveLength(0);
    manager.action(actor.token, { type: 'call' });
    for (const client of t.clients) expect(client.events.filter((item) => item.event === 'game:action-performed')).toMatchObject([{ value: { playerId: actor.playerId, action: 'call' } }]);
    expect(connect(actor).events.filter((item) => item.event === 'game:action-performed')).toHaveLength(0);
    vi.advanceTimersByTime(settingsStore.get().turnSeconds * 1000);
    expect(t.clients[1].events.filter((item) => item.event === 'game:action-performed').at(-1)?.value).toMatchObject({ action: 'fold' });
  });
  it('revokes a disabled owner even after token access is denied and transfers ownership immediately', () => {
    const disabled = new Set<string>();
    const io = { sockets: { sockets }, to: (code: string) => ({ emit: (event: string, value: unknown) => { for (const socket of sockets.values()) if (socket.rooms.has(code)) socket.emit(event, value); } }) };
    manager = new RoomManager(io as unknown as Server, settingsStore, (id) => !disabled.has(id));
    const t = table(3); for (const s of t.sessions) manager.setReady(s.token, true);
    const total = t.clients[1].state.table!.pot;
    disabled.add(t.accounts[0].id); manager.revokeAccount(t.accounts[0].id, '账号已禁用');
    expect(t.clients[0].connected).toBe(false);
    expect(t.clients[0].events.some((event) => event.event === 'account:disabled')).toBe(true);
    expect(t.clients[1].state.ownerId).toBe(t.sessions[1].playerId);
    expect(t.clients[1].state.table!.pot).toBe(total);
    expect(t.clients[1].state.status).toBe('playing');
    expect(() => manager.resume(t.sessions[0].token)).toThrow();
    disabled.delete(t.accounts[0].id);
    expect(() => manager.resume(t.sessions[0].token)).toThrow();
    expect(manager.sessionForAccount(t.accounts[0].id)).toBeNull();
    const rejoined = manager.joinRoom(t.code, t.accounts[0]);
    expect(connect(rejoined).state.meRole).toBe('spectator');
  });
  it('preserves an all-in pot when an account is disabled and revokes spectators too', () => {
    const t = table(5, 4); for (const s of t.sessions.slice(0, 4)) manager.setReady(s.token, true);
    const first = t.state().players.find((p) => p.seat === t.state().table!.turnSeat)!;
    manager.action(t.sessions.find((s) => s.playerId === first.id)!.token, { type: 'allin' });
    manager.revokeAccount(first.accountId, '账号已禁用');
    manager.revokeAccount(t.accounts[4].id, '账号已禁用');
    expect(t.clients[4].connected).toBe(false);
    expect(t.state().spectators).toHaveLength(0);
    expect(t.state().players.find((p) => p.id === first.id)).toMatchObject({ status: 'allin', leaving: true });
    for (let i = 0; i < 5 && t.state().table!.phase !== 'complete'; i++) {
      const acting = t.state().players.find((p) => p.seat === t.state().table!.turnSeat)!;
      manager.action(t.sessions.find((s) => s.playerId === acting.id)!.token, { type: 'call' });
    }
    expect(t.state().table!.phase).toBe('complete');
    expect(t.state().table!.winners.reduce((sum, w) => sum + w.amount, 0)).toBe(4000);
    expect(t.state().lastShowdown?.players.find((p) => p.id === first.id)?.holeCards).toHaveLength(2);
  });
  it('rejects room capabilities when the account is no longer enabled', () => {
    let enabled = true;
    const io = { sockets: { sockets }, to: (code: string) => ({ emit: (event: string, value: unknown) => { for (const socket of sockets.values()) if (socket.rooms.has(code)) socket.emit(event, value); } }) };
    manager = new RoomManager(io as unknown as Server, settingsStore, () => enabled);
    const t = table(2);
    enabled = false;
    expect(() => manager.resume(t.sessions[0].token)).toThrow('失效');
    expect(() => manager.getHandHistory(t.sessions[0].token)).toThrow('失效');
    expect(() => manager.setReady(t.sessions[0].token, true)).toThrow('失效');
    expect(() => manager.chat(t.sessions[0].token, 'text', '不能发送')).toThrow('失效');
    expect(() => manager.createRoom('不可建房', account(), { maxPlayers: 2, visibility: 'public' })).toThrow('未启用');
    expect(() => manager.joinRoom(t.code, account())).toThrow('未启用');
    expect(() => connect(t.sessions[0])).toThrow('失效');
  });
  it('permits only the online owner, bans the account and invalidates old tokens', () => {
    const t = table(); const [a, b] = t.sessions;
    expect(() => manager.kickMember(b.token, a.playerId)).toThrow('房主');
    expect(() => manager.kickMember(a.token, a.playerId)).toThrow('自己');
    expect(() => manager.kickMember(a.token, 'foreign-member')).toThrow('不在本房间');
    manager.kickMember(a.token, b.playerId);
    expect(t.clients[1].connected).toBe(false);
    expect(t.clients[1].rooms.size).toBe(0);
    expect(t.clients[1].events.some((event) => event.event === 'room:closed')).toBe(true);
    expect(() => manager.resume(b.token)).toThrow('失效');
    expect(() => manager.joinRoom(t.code, { ...t.accounts[1], displayName: '改个名字' })).toThrow('已被移出');
    expect(manager.sessionForAccount(t.accounts[1].id)).toBeNull();
    expect(manager.createRoom('新房间', t.accounts[1], { maxPlayers: 6, visibility: 'public' })).toBeTruthy();
  });
  it('elects after 30 seconds and does not let a returning former owner reclaim', () => {
    const t = table(); t.clients[0].disconnect();
    vi.advanceTimersByTime(29_999);
    expect(t.clients[1].state.ownerId).toBe(t.sessions[0].playerId);
    vi.advanceTimersByTime(1);
    expect(t.clients[1].state.ownerId).toBe(t.sessions[1].playerId);
    const restored = connect(t.sessions[0]);
    expect(restored.state.ownerId).toBe(t.sessions[1].playerId);
    expect(restored.state.governance.ownerElectionAt).toBeNull();
  });
  it('cancels election on reconnect, including the old socket disconnect race', () => {
    const t = table();
    const replacement = connect(t.sessions[0]);
    expect(t.clients[0].connected).toBe(false);
    expect(replacement.state.governance.ownerElectionAt).toBeNull();
    replacement.disconnect(); vi.advanceTimersByTime(20_000);
    const restored = connect(t.sessions[0]); vi.advanceTimersByTime(20_000);
    expect(restored.state.ownerId).toBe(t.sessions[0].playerId);
    expect(restored.state.governance.ownerElectionAt).toBeNull();
  });
  it('waits for online members and permits an online spectator to inherit', () => {
    const t = table(3, 2);
    t.clients[0].disconnect(); t.clients[1].disconnect();
    vi.advanceTimersByTime(30_000);
    expect(t.clients[2].state.ownerId).toBe(t.sessions[2].playerId);
    t.clients[2].disconnect(); vi.advanceTimersByTime(30_000);
    const restored = connect(t.sessions[1]);
    expect(restored.state.ownerId).toBe(t.sessions[1].playerId);
  });
  it('inherits immediately when the owner leaves, prioritizing seated players', () => {
    const t = table(3, 2); manager.leave(t.sessions[0].token);
    expect(t.clients[1].state.ownerId).toBe(t.sessions[1].playerId);
    expect(t.clients[1].state.governance.ownerElectionAt).toBeNull();
  });
  it('requires two eligible voters and excludes spectators and targets', () => {
    const t = table(3, 2);
    expect(() => manager.startKickVote(t.sessions[0].token, t.sessions[1].playerId)).toThrow('至少');
    expect(() => manager.startKickVote(t.sessions[2].token, t.sessions[0].playerId)).toThrow('在座');
    manager.startKickVote(t.sessions[0].token, t.sessions[2].playerId);
    const vote = t.state().governance.vote!;
    expect(vote.requiredVotes).toBe(2);
    expect(() => manager.castKickVote(t.sessions[2].token, vote.id, 'yes')).toThrow('名单');
    manager.castKickVote(t.sessions[1].token, vote.id, 'yes');
    expect(t.clients[2].connected).toBe(false);
  });
  it('protects voters from direct kicks, passes by two thirds, and elects after an owner vote', () => {
    const t = table(5); const [a, b, c, d] = t.sessions;
    manager.startKickVote(b.token, a.playerId);
    const vote = t.clients[1].state.governance.vote!;
    expect(vote).toMatchObject({ requiredVotes: 3, eligibleCount: 4, yesVotes: 1, myVote: 'yes', canVote: false });
    expect(() => manager.kickMember(a.token, b.playerId)).toThrow('投票期间');
    expect(() => manager.startKickVote(c.token, b.playerId)).toThrow('已有');
    expect(() => manager.castKickVote(b.token, vote.id, 'no')).toThrow('一次');
    expect(() => manager.castKickVote(c.token, 'stale-vote', 'yes')).toThrow('已结束');
    manager.castKickVote(c.token, vote.id, 'yes');
    expect(t.clients[1].state.governance.vote?.yesVotes).toBe(2);
    manager.castKickVote(d.token, vote.id, 'yes');
    expect(t.clients[0].connected).toBe(false);
    expect(t.clients[1].state.ownerId).toBe(b.playerId);
    expect(t.clients[1].state.governance.lastResult?.outcome).toBe('passed');
  });
  it('freezes eligibility and threshold despite new joins, leaves and disconnects', () => {
    const t = table(5, 8); const [a, b, c, d] = t.sessions;
    manager.startKickVote(a.token, t.sessions[4].playerId);
    const id = t.state().governance.vote!.id;
    const newcomer = manager.joinRoom(t.code, account()); connect(newcomer);
    expect(() => manager.castKickVote(newcomer.token, id, 'yes')).toThrow('名单');
    t.clients[1].disconnect(); manager.leave(c.token);
    expect(t.state().governance.vote).toMatchObject({ requiredVotes: 3, eligibleCount: 4 });
    expect(() => manager.castKickVote(b.token, id, 'yes')).toThrow('重新连接');
    manager.castKickVote(d.token, id, 'yes');
    expect(t.state().governance.vote?.yesVotes).toBe(2);
    vi.advanceTimersByTime(45_000);
    expect(t.state().governance.lastResult?.outcome).toBe('expired');
  });
  it('rejects impossible votes and enforces cooldown before allowing a new vote', () => {
    const t = table(4); const [a, b, c, target] = t.sessions;
    manager.startKickVote(a.token, target.playerId); const id = t.state().governance.vote!.id;
    manager.castKickVote(b.token, id, 'no'); manager.castKickVote(c.token, id, 'no');
    expect(t.state().governance.lastResult?.outcome).toBe('rejected');
    expect(() => manager.startKickVote(a.token, target.playerId)).toThrow('冷却');
    vi.advanceTimersByTime(60_000); manager.startKickVote(a.token, target.playerId);
    manager.leave(target.token);
    expect(t.state().governance.lastResult?.outcome).toBe('cancelled');
  });
  it('retains ballots when a voter changes devices', () => {
    const t = table(5); manager.startKickVote(t.sessions[0].token, t.sessions[4].playerId);
    const replacement = connect(t.sessions[0]);
    expect(replacement.state.governance.vote?.myVote).toBe('yes');
    expect(() => manager.castKickVote(t.sessions[0].token, replacement.state.governance.vote!.id, 'yes')).toThrow('一次');
  });
  it('folds a kicked player, retains committed chips and lets others continue', () => {
    const t = table(4); for (const s of t.sessions) manager.setReady(s.token, true);
    const before = t.state(); const target = before.players.find((p) => p.seat === before.table!.bigBlindSeat)!;
    const pot = before.table!.pot;
    manager.kickMember(t.sessions[0].token, target.id);
    const after = t.state();
    expect(after.table!.pot).toBe(pot);
    expect(after.players.find((p) => p.id === target.id)).toMatchObject({ leaving: true, status: 'folded', committedHand: 20 });
    expect(after.status).toBe('playing');
    expect(after.players.some((p) => p.seat === after.table!.turnSeat && !p.leaving)).toBe(true);
  });
  it('keeps a kicked all-in hand eligible and settles the full pot without losing its name', () => {
    const t = table(4); for (const s of t.sessions) manager.setReady(s.token, true);
    const first = t.state().players.find((p) => p.seat === t.state().table!.turnSeat)!;
    const token = t.sessions.find((s) => s.playerId === first.id)!.token;
    expect(first.id).not.toBe(t.sessions[0].playerId);
    manager.action(token, { type: 'allin' }); manager.kickMember(t.sessions[0].token, first.id);
    expect(t.state().players.find((p) => p.id === first.id)).toMatchObject({ status: 'allin', leaving: true });
    for (let i = 0; i < 5 && t.state().table!.phase !== 'complete'; i++) {
      const acting = t.state().players.find((p) => p.seat === t.state().table!.turnSeat)!;
      manager.action(t.sessions.find((s) => s.playerId === acting.id)!.token, { type: 'call' });
    }
    expect(t.state().table!.phase).toBe('complete');
    expect(t.state().table!.pot).toBe(4000);
    expect(t.state().table!.winners.reduce((sum, w) => sum + w.amount, 0)).toBe(4000);
    expect(t.state().table!.winners.every((w) => Boolean(w.playerName))).toBe(true);
    expect(t.state().lastShowdown?.players.find((player) => player.id === first.id)?.holeCards).toHaveLength(2);
    expect(manager.getHandHistory(t.sessions[0].token)[0].players.find((player) => player.id === first.id)?.cards).not.toContain('XX');
  });
  it('holds the configured showdown window, preserves history after the next hand and on reconnect', () => {
    const t = table(2); for (const session of t.sessions) manager.setReady(session.token, true);
    for (let i = 0; i < 12 && t.state().table!.phase !== 'complete'; i++) {
      const actor = t.state().players.find((player) => player.seat === t.state().table!.turnSeat)!;
      const session = t.sessions.find((entry) => entry.playerId === actor.id)!;
      manager.action(session.token, { type: manager.legalActions(session.token)!.canCheck ? 'check' : 'call' });
    }
    const snapshot = t.state().lastShowdown!;
    expect(snapshot.endsAt - snapshot.startedAt).toBe(18_000);
    expect(t.state().nextHandAt).toBe(snapshot.endsAt);
    vi.advanceTimersByTime(17_999);
    expect(t.state().table!.phase).toBe('complete');
    const restored = connect(t.sessions[0]);
    expect(restored.state.lastShowdown?.id).toBe(snapshot.id);
    expect(restored.state.lastShowdown?.endsAt).toBe(snapshot.endsAt);
    vi.advanceTimersByTime(1);
    expect(restored.state.table!.handNumber).toBe(2);
    expect(manager.getHandHistory(t.sessions[0].token)[0].showdown?.id).toBe(snapshot.id);
  });
  it('keeps unshown folded hands private and updates history after voluntary reveal', () => {
    const t = table(2); for (const session of t.sessions) manager.setReady(session.token, true);
    const ownCards = [...t.state().players[0].cards];
    manager.action(t.sessions[0].token, { type: 'fold' });
    expect(t.state().lastShowdown).toBeNull();
    expect(manager.getHandHistory(t.sessions[0].token)[0].players[0].cards).toEqual(ownCards);
    const guestView = manager.getHandHistory(t.sessions[1].token)[0];
    expect(guestView.players[0].cards).toEqual(['XX', 'XX']);
    expect(guestView.showdown).toBeNull();
    expect(JSON.stringify(guestView)).not.toContain('accountId');
    manager.revealHand(t.sessions[0].token);
    expect(manager.getHandHistory(t.sessions[1].token)[0].players[0].cards).toEqual(ownCards);
    expect(t.state().nextHandAt! - Date.now()).toBe(7000);
  });
  it('blocks early readiness even after the match ends during a showdown', () => {
    const t = table(2); for (const session of t.sessions) manager.setReady(session.token, true);
    manager.action(t.sessions[0].token, { type: 'allin' }); manager.action(t.sessions[1].token, { type: 'call' });
    if (t.state().status === 'finished') {
      expect(() => manager.setReady(t.sessions[0].token, true)).toThrow('比牌展示');
      vi.advanceTimersByTime(18_000);
      expect(() => manager.setReady(t.sessions[0].token, true)).not.toThrow();
    } else {
      expect(t.state().nextHandAt! - Date.now()).toBe(18_000);
    }
  });
  it('applies a customized duration to the next showdown in an existing room', () => {
    const t = table(2); for (const session of t.sessions) manager.setReady(session.token, true);
    const settings = settingsStore.get();
    vi.spyOn(settingsStore, 'get').mockReturnValue({ ...settings, showdownSeconds: 27 });
    for (let i = 0; i < 12 && t.state().table!.phase !== 'complete'; i++) {
      const player = t.state().players.find((player) => player.seat === t.state().table!.turnSeat)!;
      const session = t.sessions.find((entry) => entry.playerId === player.id)!;
      manager.action(session.token, { type: manager.legalActions(session.token)!.canCheck ? 'check' : 'call' });
    }
    expect(t.state().lastShowdown!.endsAt - t.state().lastShowdown!.startedAt).toBe(27_000);
    vi.mocked(settingsStore.get).mockReturnValue({ ...settings, showdownSeconds: 12 });
    vi.advanceTimersByTime(18_000);
    expect(t.state().table!.phase).toBe('complete');
    vi.advanceTimersByTime(9_000);
    expect(t.state().table!.handNumber).toBe(2);
  });
});
