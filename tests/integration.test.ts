import { spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AccountAuthView, AccountProfile, AppSettings, ChatMessage, PlayerSession, RoomListItem, RoomView } from '../shared/types.js';
import { approvedTestAccount } from './approved-account.js';

const port = 3199;
const baseUrl = `http://127.0.0.1:${port}`;
let server: ChildProcess;
let dataDir: string;
let fixtureAdmin: string;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'friend-poker-test-'));
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: path.resolve('.'),
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      ADMIN_USERNAME: 'test-admin',
      ADMIN_PASSWORD: 'test-password',
      SESSION_SECRET: 'integration-test-secret',
      TURN_HOST: 'turn.test.local',
      TURN_SECRET: 'integration-turn-secret',
    },
    stdio: 'pipe',
  });
  await waitForServer();
  fixtureAdmin = (await post<{ token: string }>('/api/admin/login', { username: 'test-admin', password: 'test-password' })).token;
}, 20_000);

afterAll(async () => {
  server?.kill();
  await rm(dataDir, { recursive: true, force: true });
});

describe.sequential('realtime server integration', () => {
  it('runs a private two-player match and synchronizes every chat type', async () => {
    expect((await fetch(`${baseUrl}/api/account/me`)).status).toBe(401);
    const ownerAccount = await register('match_owner', '甲');
    const guestAccount = await register('match_guest', '乙');
    const iceServers = await get<Array<{ urls: string | string[]; username?: string; credential?: string }>>('/api/voice/ice', accountHeaders(ownerAccount));
    expect(iceServers.flatMap((server) => server.urls).some((url) => url.startsWith('stun:'))).toBe(true);
    const turn = iceServers.find((server) => server.username);
    expect(turn?.urls).toContain('turn:turn.test.local:3478?transport=tcp');
    expect(turn?.credential).toBe(createHmac('sha1', 'integration-turn-secret').update(turn!.username!).digest('base64'));
    expect(Number(turn!.username!.split(':')[0])).toBeGreaterThan(Math.floor(Date.now() / 1000));
    const owner = await post<PlayerSession>('/api/rooms', { name: '集成牌桌' }, accountHeaders(ownerAccount));
    const guest = await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(guestAccount));
    expect((await post<PlayerSession>('/api/rooms/resume', { token: owner.token })).playerId).toBe(owner.playerId);
    const relogin = await post<AccountAuthView>('/api/account/login', { username: 'match_owner', password: 'testing-password' });
    expect(relogin.gameSession?.token).toBe(owner.token);

    const ownerSocket = await connect(owner);
    const guestSocket = await connect(guest);
    try {
      expect((await joinVoice(ownerSocket)).peers).toEqual([]);
      const peerJoined = nextEvent<{ socketId: string }>(ownerSocket, 'voice:peer-joined', ({ socketId }) => socketId === guestSocket.id);
      expect((await joinVoice(guestSocket)).peers).toContain(ownerSocket.id);
      await peerJoined;
      const signalReceived = nextEvent<{ fromSocketId: string; signal: { type: string; sdp: string } }>(ownerSocket, 'voice:signal', ({ fromSocketId }) => fromSocketId === guestSocket.id);
      await emitAck(guestSocket, 'voice:signal', { targetSocketId: ownerSocket.id, signal: { type: 'offer', sdp: 'test-sdp' } });
      expect((await signalReceived).signal).toEqual({ type: 'offer', sdp: 'test-sdp' });
      const audioReceived = nextEvent<{ fromSocketId: string; samples: Buffer; sampleRate: number }>(ownerSocket, 'voice:audio', ({ fromSocketId }) => fromSocketId === guestSocket.id);
      guestSocket.emit('voice:audio', { samples: Buffer.alloc(640, 3), sampleRate: 16_000, excludeSocketIds: [] });
      const audioFrame = await audioReceived;
      expect(audioFrame.samples).toHaveLength(640);
      expect(audioFrame.sampleRate).toBe(16_000);
      const peerLeft = nextEvent<{ socketId: string }>(ownerSocket, 'voice:peer-left', ({ socketId }) => socketId === guestSocket.id);
      guestSocket.emit('voice:leave');
      await peerLeft;

      const playingForOwner = nextState(ownerSocket, (state) => state.status === 'playing');
      const playingForGuest = nextState(guestSocket, (state) => state.status === 'playing');
      await emitAck(ownerSocket, 'room:ready', { ready: true });
      await emitAck(guestSocket, 'room:ready', { ready: true });
      const [ownerView, guestView] = await Promise.all([playingForOwner, playingForGuest]);

      const ownerCardsInOwnerView = ownerView.players.find((player) => player.id === owner.playerId)!.cards;
      const ownerCardsInGuestView = guestView.players.find((player) => player.id === owner.playerId)!.cards;
      expect(ownerCardsInOwnerView).toHaveLength(2);
      expect(ownerCardsInOwnerView).not.toContain('XX');
      expect(ownerCardsInGuestView).toEqual(['XX', 'XX']);
      expect(ownerView.handHint).toBeTruthy();
      expect(guestView.handHint).toBeTruthy();

      const textReceived = nextEvent<ChatMessage>(guestSocket, 'chat:new', (message) => message.content === '晚上好');
      await emitAck(ownerSocket, 'chat:send', { kind: 'text', content: '晚上好' });
      expect((await textReceived).playerId).toBe(owner.playerId);

      await delay(500);
      const emojiReceived = nextEvent<ChatMessage>(guestSocket, 'chat:new', (message) => message.kind === 'emoji');
      await emitAck(ownerSocket, 'chat:send', { kind: 'emoji', content: '🔥' });
      expect((await emojiReceived).content).toBe('🔥');

      await delay(500);
      const voiceReceived = nextEvent<ChatMessage>(guestSocket, 'chat:new', (message) => message.kind === 'voice');
      const voiceResponse = await fetch(`${baseUrl}/api/voice`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${owner.token}`,
          'X-Room-Code': owner.roomCode,
          'X-Audio-Duration': '2',
          'Content-Type': 'audio/webm',
        },
        body: Buffer.alloc(256, 7),
      });
      expect(voiceResponse.status).toBe(201);
      const voiceMessage = await voiceReceived;
      expect(voiceMessage.duration).toBe(2);
      expect((await fetch(`${baseUrl}${voiceMessage.content}`)).status).toBe(200);

      let current = ownerView;
      for (let actions = 0; actions < 24 && current.status === 'playing'; actions += 1) {
        if (current.table?.phase === 'complete') {
          const previousHand = current.table.handNumber;
          current = await nextState(ownerSocket, (state) => state.status === 'finished' || (state.table?.handNumber ?? 0) > previousHand);
          continue;
        }
        const turn = current.players.find((player) => player.seat === current.table?.turnSeat)!;
        const actingSocket = turn.id === owner.playerId ? ownerSocket : guestSocket;
        const next = nextState(ownerSocket, (state) => state.table?.handNumber === current.table?.handNumber && (state.table?.phase === 'complete' || state.table?.turnSeat !== current.table?.turnSeat));
        await emitAck(actingSocket, 'game:action', { type: 'allin' });
        current = await next;
      }
      expect(current.status).toBe('finished');
      expect(current.table?.community).toHaveLength(5);
      expect(current.players.reduce((sum, player) => sum + player.stack, 0)).toBe(2000);
      expect(current.players.filter((player) => player.stack === 0)).toHaveLength(1);
      expect(current.players.filter((player) => player.stack > 0)).toHaveLength(1);
      expect(current.players.every((player) => player.cardsVisible)).toBe(true);
    } finally {
      ownerSocket.disconnect();
      guestSocket.disconnect();
    }
  }, 40_000);

  it('lets a player reveal folded hole cards during the result window', async () => {
    const ownerAccount = await register('reveal_owner', '亮牌甲');
    const guestAccount = await register('reveal_guest', '亮牌乙');
    const owner = await post<PlayerSession>('/api/rooms', { name: '亮牌测试桌' }, accountHeaders(ownerAccount));
    const guest = await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(guestAccount));
    const ownerSocket = await connect(owner);
    const guestSocket = await connect(guest);
    try {
      const ownerPlaying = nextState(ownerSocket, (state) => state.status === 'playing');
      await emitAck(ownerSocket, 'room:ready', { ready: true });
      await emitAck(guestSocket, 'room:ready', { ready: true });
      const playing = await ownerPlaying;
      const actor = playing.players.find((player) => player.seat === playing.table?.turnSeat)!;
      const actorSocket = actor.id === owner.playerId ? ownerSocket : guestSocket;
      const observerSocket = actor.id === owner.playerId ? guestSocket : ownerSocket;
      const complete = nextState(observerSocket, (state) => state.table?.phase === 'complete');
      await emitAck(actorSocket, 'game:action', { type: 'fold' });
      const hidden = await complete;
      expect(hidden.players.find((player) => player.id === actor.id)?.cards).toEqual(['XX', 'XX']);
      const observer = actor.id === owner.playerId ? guest : owner;
      const own = actor.id === owner.playerId ? owner : guest;
      const hiddenRecords = await get<import('../shared/types.js').HandRecordView[]>('/api/rooms/history', { Authorization: `Bearer ${observer.token}` });
      expect(hiddenRecords[0].players.find((player) => player.id === actor.id)?.cards).toEqual(['XX', 'XX']);
      const ownRecords = await get<import('../shared/types.js').HandRecordView[]>('/api/rooms/history', { Authorization: `Bearer ${own.token}` });
      expect(ownRecords[0].players.find((player) => player.id === actor.id)?.cards).not.toContain('XX');
      expect((await fetch(`${baseUrl}/api/rooms/history`)).ok).toBe(false);

      const revealed = nextState(observerSocket, (state) => state.players.find((player) => player.id === actor.id)?.revealed === true);
      await emitAck(actorSocket, 'game:reveal', {});
      const view = await revealed;
      expect(view.players.find((player) => player.id === actor.id)?.cards).not.toContain('XX');
      const revealedRecords = await get<import('../shared/types.js').HandRecordView[]>('/api/rooms/history', { Authorization: `Bearer ${observer.token}` });
      expect(revealedRecords[0].players.find((player) => player.id === actor.id)?.cards).not.toContain('XX');
    } finally {
      ownerSocket.disconnect();
      guestSocket.disconnect();
    }
  }, 20_000);

  it('allows a new account to spectate an in-progress match without exposing hole cards', async () => {
    const ownerAccount = await register('watch_owner', '观战桌主');
    const guestAccount = await register('watch_guest', '在座牌手');
    const owner = await post<PlayerSession>('/api/rooms', { name: '观战测试桌' }, accountHeaders(ownerAccount));
    const guest = await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(guestAccount));
    const ownerSocket = await connect(owner);
    const guestSocket = await connect(guest);
    let spectatorSocket: Socket | null = null;
    try {
      const playing = nextState(ownerSocket, (state) => state.status === 'playing');
      await emitAck(ownerSocket, 'room:ready', { ready: true });
      await emitAck(guestSocket, 'room:ready', { ready: true });
      await playing;

      const spectatorAccount = await register('watch_spectator', '后来观战');
      const spectator = await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(spectatorAccount));
      expect(spectator.role).toBe('spectator');
      const spectatorConnection = await connectWithState(spectator);
      spectatorSocket = spectatorConnection.socket;
      const view = spectatorConnection.state;
      expect(view.meRole).toBe('spectator');
      expect(view.players).toHaveLength(2);
      expect(view.spectators.map((member) => member.id)).toContain(spectator.playerId);
      expect(view.players.every((player) => player.cards.every((card) => card === 'XX'))).toBe(true);
      expect(view.handHint).toBeNull();
      await expect(emitAck(spectatorSocket, 'room:ready', { ready: true })).rejects.toThrow('观战状态');
      await expect(emitAck(spectatorSocket, 'game:action', { type: 'fold' })).rejects.toThrow('观战状态');

      const spectatorChat = nextEvent<ChatMessage>(ownerSocket, 'chat:new', (message) => message.playerId === spectator.playerId);
      await emitAck(spectatorSocket, 'chat:send', { kind: 'text', content: '观战加油' });
      expect((await spectatorChat).content).toBe('观战加油');
      await emitAck(spectatorSocket, 'room:leave', {});
    } finally {
      spectatorSocket?.disconnect();
      ownerSocket.disconnect();
      guestSocket.disconnect();
    }
  }, 20_000);

  it('lists public and private rooms without exposing passwords', async () => {
    const publicOwner = await register('directory_public', '公开房主');
    const privateOwner = await register('directory_private', '私人房主');
    const visitor = await register('directory_visitor', '目录访客');
    await post<PlayerSession>('/api/rooms', { name: '公开测试桌', maxPlayers: 8, visibility: 'public' }, accountHeaders(publicOwner));
    const privateRoom = await post<PlayerSession>('/api/rooms', { name: '私人测试桌', maxPlayers: 10, visibility: 'private', password: 'room-secret' }, accountHeaders(privateOwner));

    const rooms = await get<RoomListItem[]>('/api/rooms', {});
    expect(rooms.find((room) => room.name === '公开测试桌')).toMatchObject({ visibility: 'public', maxPlayers: 8 });
    expect(rooms.find((room) => room.name === '私人测试桌')).toMatchObject({ visibility: 'private', maxPlayers: 10 });
    expect(JSON.stringify(rooms)).not.toContain('room-secret');

    const wrong = await fetch(`${baseUrl}/api/rooms/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...accountHeaders(visitor) },
      body: JSON.stringify({ code: privateRoom.roomCode, password: 'wrong-password' }),
    });
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error).toContain('密码错误');
    const joined = await post<PlayerSession>('/api/rooms/join', { code: privateRoom.roomCode, password: 'room-secret' }, accountHeaders(visitor));
    expect(joined.role).toBe('player');
  });

  it('lets a player leave during a hand while the remaining players continue', async () => {
    const accounts = await Promise.all([
      register('leave_player_1', '离桌甲'),
      register('leave_player_2', '离桌乙'),
      register('leave_player_3', '离桌丙'),
    ]);
    const sessions = [
      await post<PlayerSession>('/api/rooms', { name: '离桌测试', maxPlayers: 3 }, accountHeaders(accounts[0])),
    ];
    sessions.push(await post<PlayerSession>('/api/rooms/join', { code: sessions[0].roomCode }, accountHeaders(accounts[1])));
    sessions.push(await post<PlayerSession>('/api/rooms/join', { code: sessions[0].roomCode }, accountHeaders(accounts[2])));
    const sockets = await Promise.all(sessions.map(connect));
    try {
      const started = nextState(sockets[0], (state) => state.status === 'playing');
      for (const socket of sockets) await emitAck(socket, 'room:ready', { ready: true });
      const playing = await started;
      const leaver = playing.players.find((player) => player.seat !== playing.table?.turnSeat)!;
      const leaverIndex = sessions.findIndex((session) => session.playerId === leaver.id);
      const markedLeaving = nextState(sockets[(leaverIndex + 1) % sockets.length], (state) => state.players.find((player) => player.id === leaver.id)?.leaving === true);
      await emitAck(sockets[leaverIndex], 'room:leave', {});
      const marked = await markedLeaving;
      expect(marked.players.find((player) => player.id === leaver.id)?.lastAction).toBe('离桌弃牌');

      const resume = await fetch(`${baseUrl}/api/rooms/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: sessions[leaverIndex].token }),
      });
      expect(resume.status).toBe(400);

      const observer = sockets.find((_, index) => index !== leaverIndex)!;
      const actor = marked.players.find((player) => player.seat === marked.table?.turnSeat)!;
      const actorIndex = sessions.findIndex((session) => session.playerId === actor.id);
      const continued = nextState(observer, (state) => !state.players.some((player) => player.id === leaver.id) && state.players.length === 2);
      await emitAck(sockets[actorIndex], 'game:action', { type: 'fold' });
      const afterLeave = await continued;
      expect(afterLeave.status).toBe('playing');
      expect(afterLeave.players).toHaveLength(2);
    } finally {
      sockets.forEach((socket) => socket.disconnect());
    }
  }, 20_000);

  it('supports configurable tables beyond six seats, queues overflow, and exposes authenticated administration', async () => {
    const ownerAccount = await register('six_player_1', '玩家1');
    const owner = await post<PlayerSession>('/api/rooms', { name: '八人桌', maxPlayers: 8 }, accountHeaders(ownerAccount));
    const seatedSessions: PlayerSession[] = [];
    for (let index = 2; index <= 8; index += 1) {
      const account = await register(`six_player_${index}`, `玩家${index}`);
      seatedSessions.push(await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(account)));
    }
    const overflowAccount = await register('six_player_9', '玩家9');
    const overflow = await post<PlayerSession>('/api/rooms/join', { code: owner.roomCode }, accountHeaders(overflowAccount));
    expect(overflow.role).toBe('spectator');
    const leavingSocket = await connect(seatedSessions[0]);
    await emitAck(leavingSocket, 'room:leave', {});
    leavingSocket.disconnect();
    const { socket: promotedSocket, state: promotedView } = await connectWithState(overflow);
    expect(promotedView.meRole).toBe('player');
    expect(promotedView.players).toHaveLength(8);
    expect(promotedView.spectators).toHaveLength(0);
    promotedSocket.disconnect();

    const rejected = await fetch(`${baseUrl}/api/admin/settings`, { headers: { Authorization: 'Bearer invalid' } });
    expect(rejected.status).toBe(401);
    const login = await post<{ token: string }>('/api/admin/login', { username: 'test-admin', password: 'test-password' });
    const headers = { Authorization: `Bearer ${login.token}`, 'Content-Type': 'application/json' };
    const current = await get<AppSettings>('/api/admin/settings', headers);
    const changed = { ...current, initialStack: 1500, smallBlind: 15, bigBlind: 30, quickMessages: ['你好', '轮到你了'] };
    const saveResponse = await fetch(`${baseUrl}/api/admin/settings`, { method: 'PUT', headers, body: JSON.stringify(changed) });
    expect(saveResponse.status).toBe(200);
    expect((await saveResponse.json()).initialStack).toBe(1500);

    const profileResponse = await fetch(`${baseUrl}/api/account/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...accountHeaders(ownerAccount) },
      body: JSON.stringify({ displayName: '新名字' }),
    });
    expect(profileResponse.status).toBe(200);
    expect(((await profileResponse.json()) as AccountProfile).displayName).toBe('新名字');

    const avatar = Buffer.alloc(256, 0);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(avatar);
    const avatarResponse = await fetch(`${baseUrl}/api/account/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', ...accountHeaders(ownerAccount) },
      body: avatar,
    });
    expect(avatarResponse.status).toBe(201);
    const avatarProfile = (await avatarResponse.json()) as AccountProfile;
    expect(avatarProfile.avatarUrl).toMatch(/^\/avatars\//);
    const { socket: profiledSocket, state: profiledView } = await connectWithState(owner);
    expect(profiledView.players.find((player) => player.id === owner.playerId)).toMatchObject({ name: '新名字', avatarUrl: avatarProfile.avatarUrl });
    profiledSocket.disconnect();
    const mismatchedAvatar = await fetch(`${baseUrl}/api/account/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', ...accountHeaders(ownerAccount) },
      body: avatar,
    });
    expect(mismatchedAvatar.status).toBe(400);

    const wav = Buffer.alloc(1_500_000, 0);
    wav.write('RIFF', 0, 'ascii');
    wav.write('WAVE', 8, 'ascii');
    const uploadStartedAt = Date.now();
    const musicResponse = await fetch(`${baseUrl}/api/admin/music`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${login.token}`, 'Content-Type': 'audio/wav', 'X-Track-Name': encodeURIComponent('深夜验收曲') },
      body: wav,
    });
    expect(musicResponse.status).toBe(201);
    expect(Date.now() - uploadStartedAt).toBeGreaterThanOrEqual(700);
    const track = await musicResponse.json() as { id: string; url: string; name: string };
    expect(track.name).toBe('深夜验收曲');
    expect((await fetch(`${baseUrl}${track.url}`)).status).toBe(200);
    expect((await get<Array<{ id: string }>>('/api/music', {})).some((candidate) => candidate.id === track.id)).toBe(true);
    expect((await fetch(`${baseUrl}/api/admin/music/${track.id}`, { method: 'DELETE', headers })).status).toBe(204);
    const rooms = await get<Array<{ code: string; spectators: number }>>('/api/admin/rooms', headers);
    expect(rooms.some((room) => room.code === owner.roomCode)).toBe(true);
    expect(rooms.find((room) => room.code === owner.roomCode)?.spectators).toBe(0);
    const closeResponse = await fetch(`${baseUrl}/api/admin/rooms/${owner.roomCode}`, { method: 'DELETE', headers });
    expect(closeResponse.status).toBe(204);

    let limitedStatus = 0;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'test-admin', password: 'wrong-password' }),
      });
      limitedStatus = response.status;
    }
    expect(limitedStatus).toBe(429);
  }, 20_000);
});

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error('integration server stopped before startup');
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return;
    } catch {
      // The child process is still starting.
    }
    await delay(100);
  }
  throw new Error('integration server did not start');
}

async function post<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(`${baseUrl}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.json()).error || response.statusText);
  return response.json() as Promise<T>;
}

function register(username: string, displayName: string) {
  return approvedTestAccount(baseUrl, dataDir, 'integration-test-secret', fixtureAdmin, { username, displayName, password: 'testing-password' });
}

function accountHeaders(auth: AccountAuthView) {
  return { Authorization: `Bearer ${auth.token}` };
}

async function get<T>(url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetch(`${baseUrl}${url}`, { headers: url === '/api/rooms' ? { Authorization: `Bearer ${fixtureAdmin}`, ...headers } : headers });
  if (!response.ok) throw new Error((await response.json()).error || response.statusText);
  return response.json() as Promise<T>;
}

async function connect(session: PlayerSession): Promise<Socket> {
  const socket = io(baseUrl, { auth: { token: session.token }, transports: ['websocket'], forceNew: true });
  await nextEvent(socket, 'connect', () => true);
  return socket;
}

async function connectWithState(session: PlayerSession): Promise<{ socket: Socket; state: RoomView }> {
  const socket = io(baseUrl, { auth: { token: session.token }, transports: ['websocket'], forceNew: true, autoConnect: false });
  // The connect packet and first room state can arrive in the same transport
  // batch. Subscribe before connecting so awaiting connect cannot miss the state.
  const initialState = nextState(socket, (state) => state.meId === session.playerId);
  socket.connect();
  try {
    return { socket, state: await initialState };
  } catch (error) {
    socket.disconnect();
    throw error;
  }
}

function nextState(socket: Socket, predicate: (state: RoomView) => boolean) {
  return nextEvent<RoomView>(socket, 'room:state', predicate);
}

function nextEvent<T>(socket: Socket, event: string, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`timeout waiting for ${event}`));
    }, 25_000);
    const listener = (value: T) => {
      if (!predicate(value)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(value);
    };
    socket.on(event, listener);
  });
}

function emitAck(socket: Socket, event: string, payload: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(event, payload, (error: Error | null, result: { ok: boolean; error?: string }) => {
      if (error) reject(error);
      else if (!result?.ok) reject(new Error(result?.error || `${event} failed`));
      else resolve();
    });
  });
}

function joinVoice(socket: Socket): Promise<{ peers: string[] }> {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit('voice:join', (error: Error | null, result: { ok: boolean; peers?: string[]; error?: string }) => {
      if (error) reject(error);
      else if (!result?.ok) reject(new Error(result?.error || 'voice:join failed'));
      else resolve({ peers: result.peers ?? [] });
    });
  });
}

function delay(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
