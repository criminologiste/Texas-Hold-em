import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { nanoid } from 'nanoid';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { AccountAuthView, AccountProfile, ChatKind, GameAction, VoiceSignal } from '../shared/types.js';
import { PokerRuleError } from './poker/engine.js';
import { AdminAuth } from './services/admin-auth.js';
import { RoomManager } from './services/room-manager.js';
import { VoiceHub } from './services/voice-hub.js';
import { AccountDisabledError, AccountError, AccountReviewConflict, AccountReviewRequired, AccountStore } from './storage/accounts.js';
import { MusicStore } from './storage/music.js';
import { BackgroundStore, backgroundDimensions } from './storage/backgrounds.js';
import { SettingsStore } from './storage/settings.js';
import { SoundClipStore, soundClipDuration } from './storage/sound-clips.js';
import { validateProductionEnvironment } from './config.js';

validateProductionEnvironment(process.env);

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const dataDir = path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'));
const voiceDir = path.join(dataDir, 'voice');
const avatarDir = path.join(dataDir, 'avatars');
const musicDir = path.join(dataDir, 'music');
const backgroundDir = path.join(dataDir, 'backgrounds');
const soundDir = path.join(dataDir, 'sound-clips');
const adminUsername = process.env.ADMIN_USERNAME || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || 'admin-change-me';
const sessionSecret = process.env.SESSION_SECRET || 'development-secret-change-me';
const turnHost = process.env.TURN_HOST || '';
const turnSecret = process.env.TURN_SECRET || '';

await Promise.all([mkdir(voiceDir, { recursive: true }), mkdir(avatarDir, { recursive: true }), mkdir(musicDir, { recursive: true })]);
const store = new SettingsStore(dataDir);
await store.load();
const accounts = new AccountStore(dataDir, sessionSecret);
await accounts.load();
const audioProfiles = await readFile(path.join(rootDir, 'dist/audio-profiles.json'), 'utf8').then((raw) => JSON.parse(raw) as { sounds?: Record<string, { url: string; duration: number }>; music?: Record<string, number> }).catch((error) => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return { sounds: {}, music: {} }; });
const music = new MusicStore(dataDir, audioProfiles.music);
await music.load();
await mkdir(backgroundDir, { recursive: true });
const backgrounds = new BackgroundStore(dataDir);
await backgrounds.load();
await mkdir(soundDir, { recursive: true });
const soundClips = new SoundClipStore(dataDir, audioProfiles.sounds);
await soundClips.load();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ws: wss:;");
  next();
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  serveClient: false,
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 100_000,
  pingTimeout: 15_000,
  pingInterval: 20_000,
});
const manager = new RoomManager(io, store, (accountId) => accounts.get(accountId) !== null, soundClips);
const voiceHub = new VoiceHub();
const adminAuth = new AdminAuth(adminUsername, adminPassword, sessionSecret);
const createRoomLimit = rateLimit(60_000, 20);
const joinRoomLimit = rateLimit(60_000, 60);
const voiceLimit = rateLimit(60_000, 40);
const adminLoginLimit = rateLimit(15 * 60_000, 10);
const accountRegisterLimit = rateLimit(60 * 60_000, 30);
const accountLoginLimit = rateLimit(15 * 60_000, 20);
const avatarUploadLimit = rateLimit(60 * 60_000, 12);
const musicUploadLimit = rateLimit(60 * 60_000, 20);
const backgroundUploadLimit = rateLimit(60 * 60_000, 30);
const soundUploadLimit = rateLimit(60 * 60_000, 60);

const nameSchema = z.string().trim().min(1).max(20);
const usernameSchema = z.string().trim().min(3).max(20).regex(/^[\p{L}\p{N}_]+$/u, '用户名只能包含文字、数字和下划线');
const passwordSchema = z.string().min(8).max(72);
const roomCodeSchema = z.string().trim().regex(/^[A-Za-z0-9]{6}$/);
const actionSchema = z.object({
  type: z.enum(['fold', 'check', 'call', 'raise', 'allin']),
  amount: z.number().int().positive().optional(),
});
const voiceSignalSchema = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().min(1).max(60_000) }),
  z.object({
    type: z.literal('candidate'),
    candidate: z.string().max(5_000),
    sdpMid: z.string().max(100).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(100).nullable().optional(),
    usernameFragment: z.string().max(300).nullable().optional(),
  }),
]);
const settingsSchema = z.object({
  initialStack: z.number().int().min(100).max(10_000_000),
  smallBlind: z.number().int().min(1).max(1_000_000),
  bigBlind: z.number().int().min(2).max(2_000_000),
  blindIncreaseEveryHands: z.number().int().min(0).max(100),
  blindMultiplier: z.number().min(1).max(5),
  defaultMaxPlayers: z.number().int().min(2).max(22),
  turnSeconds: z.number().int().min(10).max(180),
  intermissionSeconds: z.number().int().min(3).max(30),
  showdownSeconds: z.number().int().min(12).max(45).default(18),
  maxRooms: z.number().int().min(1).max(500),
  maxVoiceSeconds: z.number().int().min(5).max(60),
  quickMessages: z.array(z.string().trim().min(1).max(30)).min(1).max(12),
}).refine((value) => value.bigBlind > value.smallBlind, { message: '大盲必须大于小盲', path: ['bigBlind'] });

app.get('/api/health', (_request, response) => {
  response.json({ ok: true, service: 'friend-poker', now: Date.now() });
});

app.get('/api/config', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json(store.get());
});

app.get('/api/rooms/history', route((request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json(manager.getHandHistory(bearer(request)));
}));

app.get('/api/music', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json(music.list());
});

app.get('/api/voice/ice', route((request, response) => {
  const account = requireAccountProfile(bearerSafe(request));
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
  ];
  if (turnHost && turnSecret) {
    const username = `${Math.floor(Date.now() / 1000) + 600}:${account.id}`;
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
    iceServers.push({
      urls: [`turn:${turnHost}:3478?transport=udp`, `turn:${turnHost}:3478?transport=tcp`],
      username,
      credential,
    });
  }
  response.setHeader('Cache-Control', 'no-store');
  response.json(iceServers);
}));

app.get('/api/rooms', route((request, response) => {
  if (!adminAuth.verify(bearerSafe(request))) requireAccountProfile(bearerSafe(request));
  response.setHeader('Cache-Control', 'no-store');
  response.json(manager.listJoinableRooms());
}));

app.post('/api/account/register', accountRegisterLimit, express.json({ limit: '20kb' }), route(async (request, response) => {
  const body = z.object({ username: usernameSchema, password: passwordSchema, displayName: nameSchema.max(12) }).strict().parse(request.body);
  const result = await accounts.register(body.username, body.password, body.displayName);
  // Older clients expect any 2xx registration response to log them in.
  // Only clients that understand pending receipts receive a 202 response.
  const understandsApproval = request.headers['x-registration-flow'] === 'approval';
  response.status(understandsApproval ? 202 : 403).json({ ...result, ...(understandsApproval ? {} : { code: 'ACCOUNT_PENDING', error: result.message }) });
}));

app.post('/api/account/login', accountLoginLimit, express.json({ limit: '20kb' }), route(async (request, response) => {
  const body = z.object({ username: usernameSchema, password: z.string().min(1).max(72) }).parse(request.body);
  const result = await accounts.login(body.username, body.password);
  if (!result) return response.status(401).json({ error: '用户名或密码错误' });
  response.json(accountAuthView(result.account, result.token));
}));

app.get('/api/account/me', route((request, response) => {
  const token = bearerSafe(request);
  const account = requireAccountProfile(token);
  response.setHeader('Cache-Control', 'no-store');
  response.json(accountAuthView(account, token!));
}));

app.patch('/api/account/profile', express.json({ limit: '10kb' }), route(async (request, response) => {
  const account = requireAccountProfile(bearerSafe(request));
  const body = z.object({ displayName: nameSchema.max(12) }).parse(request.body);
  const updated = await accounts.updateProfile(account.id, { displayName: body.displayName });
  manager.updateAccountProfile(updated);
  response.json(updated);
}));

const avatarTypes: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
app.post('/api/account/avatar', avatarUploadLimit, express.raw({ type: Object.keys(avatarTypes), limit: '2mb' }), route(async (request, response) => {
  const account = requireAccountProfile(bearerSafe(request));
  const contentType = String(request.headers['content-type'] || '').split(';')[0];
  const extension = avatarTypes[contentType];
  if (!extension) throw new PokerRuleError('头像仅支持 JPG、PNG 或 WebP');
  if (!Buffer.isBuffer(request.body) || request.body.length < 100 || !isSupportedImage(request.body, contentType)) {
    throw new PokerRuleError('头像文件格式与内容不匹配');
  }
  const filename = `${account.id}-${Date.now()}-${nanoid(6)}.${extension}`;
  const output = path.join(avatarDir, filename);
  await writeFile(output, request.body, { flag: 'wx', mode: 0o600 });
  try {
    const updated = await accounts.updateProfile(account.id, { avatarUrl: `/avatars/${filename}` });
    manager.updateAccountProfile(updated);
    if (account.avatarUrl?.startsWith('/avatars/')) {
      await unlink(path.join(avatarDir, path.basename(account.avatarUrl))).catch(() => undefined);
    }
    response.status(201).json(updated);
  } catch (error) {
    await unlink(output).catch(() => undefined);
    throw error;
  }
}));

app.post('/api/rooms', createRoomLimit, express.json({ limit: '20kb' }), route((request, response) => {
  const account = requireAccountProfile(bearerSafe(request));
  const body = z.object({
    name: z.string().trim().max(20).default(''),
    maxPlayers: z.number().int().min(2).max(22).optional(),
    visibility: z.enum(['public', 'private']).default('public'),
    password: z.string().max(32).optional(),
  }).refine((value) => value.visibility === 'public' || Boolean(value.password && value.password.length >= 4), {
    message: '私人房间密码至少 4 位',
    path: ['password'],
  }).parse(request.body);
  response.status(201).json(manager.createRoom(body.name, account, {
    maxPlayers: body.maxPlayers ?? store.get().defaultMaxPlayers,
    visibility: body.visibility,
    password: body.password,
  }));
}));

app.post('/api/rooms/join', joinRoomLimit, express.json({ limit: '20kb' }), route((request, response) => {
  const account = requireAccountProfile(bearerSafe(request));
  const body = z.object({ code: roomCodeSchema, password: z.string().max(32).optional() }).parse(request.body);
  response.json(manager.joinRoom(body.code, account, body.password));
}));

app.post('/api/rooms/resume', express.json({ limit: '10kb' }), route((request, response) => {
  const body = z.object({ token: z.string().min(20).max(100) }).parse(request.body);
  response.json(manager.resume(body.token));
}));

const audioTypes: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'application/octet-stream': 'webm',
};

app.post('/api/voice', voiceLimit, express.raw({ type: Object.keys(audioTypes), limit: '3mb' }), route(async (request, response) => {
  const token = bearer(request);
  const roomCode = String(request.headers['x-room-code'] || '').toUpperCase();
  const duration = Number(request.headers['x-audio-duration'] || 0);
  const { maxSeconds } = manager.validateVoiceSession(token, roomCode);
  if (!Buffer.isBuffer(request.body) || request.body.length < 100) throw new PokerRuleError('语音内容为空');
  if (!Number.isFinite(duration) || duration < 1 || duration > maxSeconds) throw new PokerRuleError('语音时长无效');
  const contentType = String(request.headers['content-type'] || '').split(';')[0];
  const extension = audioTypes[contentType];
  if (!extension) throw new PokerRuleError('不支持的语音格式');
  const filename = `${Date.now()}-${nanoid(12)}.${extension}`;
  const output = path.join(voiceDir, filename);
  await writeFile(output, request.body, { flag: 'wx' });
  try {
    const message = manager.chat(token, 'voice', `/voice/${filename}`, duration);
    response.status(201).json(message);
  } catch (error) {
    await unlink(output).catch(() => undefined);
    throw error;
  }
}));

app.post('/api/admin/login', adminLoginLimit, express.json({ limit: '10kb' }), route((request, response) => {
  const body = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(200) }).parse(request.body);
  const token = adminAuth.login(body.username, body.password);
  if (!token) return response.status(401).json({ error: '用户名或密码错误' });
  response.json({ token, username: body.username });
}));

app.get('/api/admin/settings', requireAdmin, (_request, response) => response.json(store.get()));
app.get('/api/sound-clips', (_request, response) => { response.setHeader('Cache-Control', 'no-store'); response.json(soundClips.list()); });
app.get('/api/admin/sound-clips', requireAdmin, (_request, response) => { response.setHeader('Cache-Control', 'no-store'); response.json(soundClips.list(true)); });
app.put('/api/admin/sound-clips/settings', requireAdmin, express.json({ limit: '3kb' }), route(async (request, response) => {
  const settings = z.object({ enabled: z.boolean(), userCooldownSeconds: z.number().int().min(10).max(120), roomCooldownSeconds: z.number().int().min(3).max(30) }).strict().parse(request.body);
  await soundClips.saveSettings(settings); response.json(settings);
}));
app.post('/api/admin/sound-clips', requireAdmin, soundUploadLimit, throttleUpload(256_000), express.raw({ type: ['audio/wav', 'audio/x-wav'], limit: '1mb' }), route(async (request, response) => {
  if (!Buffer.isBuffer(request.body)) throw new PokerRuleError('请选择音效文件');
  const duration = soundClipDuration(request.body);
  const name = cleanHeaderName(safeDecodeURIComponent(String(request.headers['x-sound-name'] || '')), 30);
  const category = cleanHeaderName(safeDecodeURIComponent(String(request.headers['x-sound-category'] || '自定义')), 20);
  const source = cleanHeaderName(safeDecodeURIComponent(String(request.headers['x-sound-source'] || '管理员上传')), 160);
  if (!name || !category) throw new PokerRuleError('请输入台词名称和分类');
  const filename = `${Date.now()}-${nanoid(12)}.wav`;
  const output = path.join(soundDir, filename);
  await writeFile(output, request.body, { flag: 'wx', mode: 0o600 });
  try { response.status(201).json(await soundClips.add({ name, category, source, duration, url: `/sound-uploads/${filename}` })); }
  catch (error) { await unlink(output).catch(() => undefined); throw error; }
}));
app.patch('/api/admin/sound-clips/:id', requireAdmin, express.json({ limit: '2kb' }), route(async (request, response) => {
  const body = z.object({ enabled: z.boolean() }).strict().parse(request.body);
  await soundClips.setEnabled(String(request.params.id), body.enabled); response.status(204).end();
}));
app.delete('/api/admin/sound-clips/:id', requireAdmin, route(async (request, response) => {
  const item = await soundClips.remove(String(request.params.id));
  await unlink(path.join(soundDir, path.basename(item.url))).catch(() => undefined); response.status(204).end();
}));
app.use('/sound-uploads', express.static(soundDir, { maxAge: '1d', immutable: true }));
app.get('/api/admin/accounts', requireAdmin, route((request, response) => {
  const query = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'disabled']).default('pending'), q: z.string().trim().max(80).default(''), page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).parse(request.query);
  response.setHeader('Cache-Control', 'no-store');
  response.json(accounts.listReviews(query.status, query.q, query.page, query.pageSize));
}));
app.post('/api/admin/accounts/:id/review', requireAdmin, express.json({ limit: '5kb' }), route(async (request, response) => {
  const body = z.object({ decision: z.enum(['approve', 'reject']), expectedStatus: z.enum(['pending', 'rejected']), note: z.string().max(120).default('') }).strict().parse(request.body);
  response.json(await accounts.review(String(request.params.id), body.decision, body.expectedStatus, adminUsername, body.note));
}));
app.post('/api/admin/accounts/:id/access', requireAdmin, express.json({ limit: '5kb' }), route(async (request, response) => {
  const body = z.object({ enabled: z.boolean(), expectedVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1), note: z.string().max(120).default('') }).strict().parse(request.body);
  const account = await accounts.setAccess(String(request.params.id), body.enabled, body.expectedVersion, adminUsername, body.note);
  if (!body.enabled) manager.revokeAccount(account.id, new AccountDisabledError(account.accessNote).message);
  response.json(account);
}));
app.post('/api/admin/accounts/:id/password', requireAdmin, express.json({ limit: '5kb' }), route(async (request, response) => {
  const body = z.object({ password: z.string().min(8).max(72), expectedVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1) }).strict().parse(request.body);
  const account = await accounts.resetPassword(String(request.params.id), body.password, body.expectedVersion, adminUsername);
  manager.revokeAccount(account.id, '管理员已重置你的密码，请使用新密码重新登录', 'account:session-revoked');
  response.setHeader('Cache-Control', 'no-store');
  response.json(account);
}));
app.put('/api/admin/settings', requireAdmin, express.json({ limit: '30kb' }), route(async (request, response) => {
  const settings = settingsSchema.parse(request.body);
  await store.save(settings);
  response.json(settings);
}));
app.get('/api/admin/rooms', requireAdmin, (_request, response) => response.json(manager.listRooms()));
app.delete('/api/admin/rooms/:code', requireAdmin, route((request, response) => {
  if (!manager.closeRoom(String(request.params.code).toUpperCase())) return response.status(404).json({ error: '房间不存在' });
  response.status(204).end();
}));

const musicTypes: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
};
app.post('/api/admin/music', requireAdmin, musicUploadLimit, throttleUpload(1_500_000), express.raw({ type: Object.keys(musicTypes), limit: '20mb' }), route(async (request, response) => {
  const contentType = String(request.headers['content-type'] || '').split(';')[0];
  const extension = musicTypes[contentType];
  if (!extension) throw new PokerRuleError('不支持这个音乐格式');
  if (!Buffer.isBuffer(request.body) || request.body.length < 128 || !isSupportedAudio(request.body, extension)) {
    throw new PokerRuleError('音乐文件格式与内容不匹配');
  }
  const rawName = safeDecodeURIComponent(String(request.headers['x-track-name'] || '背景音乐'));
  const playbackGain = z.coerce.number().min(.03).max(1).parse(request.headers['x-playback-gain'] ?? 1);
  const name = cleanHeaderName(rawName, 40);
  if (!name) throw new PokerRuleError('请输入曲目名称');
  const filename = `${Date.now()}-${nanoid(10)}.${extension}`;
  const output = path.join(musicDir, filename);
  await writeFile(output, request.body, { flag: 'wx', mode: 0o600 });
  try {
    const track = await music.add({ name, url: `/music/${filename}`, mimeType: contentType, size: request.body.length, playbackGain });
    response.status(201).json(track);
  } catch (error) {
    await unlink(output).catch(() => undefined);
    throw error;
  }
}));

app.delete('/api/admin/music/:id', requireAdmin, route(async (request, response) => {
  const track = await music.remove(String(request.params.id));
  if (!track) return response.status(404).json({ error: '曲目不存在' });
  await unlink(path.join(musicDir, path.basename(track.url))).catch(() => undefined);
  response.status(204).end();
}));

app.get('/api/backgrounds', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json(backgrounds.list());
});
const backgroundTypes: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
app.post('/api/admin/backgrounds', requireAdmin, backgroundUploadLimit, throttleUpload(750_000), express.raw({ type: Object.keys(backgroundTypes), limit: '4mb' }), route(async (request, response) => {
  const mime = String(request.headers['content-type'] || '').split(';')[0];
  if (!Buffer.isBuffer(request.body)) throw new PokerRuleError('请选择 JPG、PNG 或 WebP 背景图片');
  const dimensions = backgroundDimensions(request.body, mime);
  const name = cleanHeaderName(safeDecodeURIComponent(String(request.headers['x-background-name'] || '自定义背景')), 40) || '自定义背景';
  const filename = `${Date.now()}-${nanoid(12)}.${backgroundTypes[mime]}`;
  const output = path.join(backgroundDir, filename);
  await writeFile(output, request.body, { flag: 'wx', mode: 0o600 });
  try {
    response.status(201).json(await backgrounds.add({ name, url: `/backgrounds/${filename}`, ...dimensions, size: request.body.length }));
  } catch (error) { await unlink(output).catch(() => undefined); throw error; }
}));
app.delete('/api/admin/backgrounds/:id', requireAdmin, route(async (request, response) => {
  const item = await backgrounds.remove(String(request.params.id));
  if (!item) return response.status(404).json({ error: '背景不存在' });
  await unlink(path.join(backgroundDir, path.basename(item.url))).catch(() => undefined);
  response.status(204).end();
}));
app.use('/backgrounds', express.static(backgroundDir, { maxAge: '7d', immutable: true }));

app.use('/voice', express.static(voiceDir, {
  maxAge: '7d',
  immutable: true,
  setHeaders: (response) => response.setHeader('X-Content-Type-Options', 'nosniff'),
}));
app.use('/avatars', express.static(avatarDir, {
  maxAge: '1d',
  immutable: true,
  setHeaders: (response) => response.setHeader('X-Content-Type-Options', 'nosniff'),
}));
app.use('/music', express.static(musicDir, {
  maxAge: '1d',
  setHeaders: (response) => response.setHeader('X-Content-Type-Options', 'nosniff'),
}));

io.use((socket, next) => {
  try {
    const token = z.string().min(20).max(100).parse(socket.handshake.auth.token);
    manager.resume(token);
    socket.data.playerToken = token;
    next();
  } catch (error) {
    next(new Error(errorMessage(error)));
  }
});

io.on('connection', (socket) => {
  const token = socket.data.playerToken as string;
  manager.connect(socket, token);
  socket.on('room:ready', socketRoute(socket, (payload: unknown) => {
    const { ready } = z.object({ ready: z.boolean() }).parse(payload);
    manager.setReady(token, ready);
  }));
  socket.on('room:kick', socketRoute(socket, (payload: unknown) => {
    const body = z.object({ targetId: z.string().min(1).max(100) }).parse(payload);
    manager.kickMember(token, body.targetId);
  }));
  socket.on('room:vote-kick', socketRoute(socket, (payload: unknown) => {
    const body = z.object({ targetId: z.string().min(1).max(100) }).parse(payload);
    manager.startKickVote(token, body.targetId);
  }));
  socket.on('room:cast-kick-vote', socketRoute(socket, (payload: unknown) => {
    const body = z.object({ voteId: z.string().min(1).max(100), choice: z.enum(['yes', 'no']) }).parse(payload);
    manager.castKickVote(token, body.voteId, body.choice);
  }));
  socket.on('game:action', socketRoute(socket, (payload: unknown) => {
    manager.action(token, actionSchema.parse(payload) as GameAction);
  }));
  socket.on('game:reveal', socketRoute(socket, () => manager.revealHand(token)));
  socket.on('chat:send', socketRoute(socket, (payload: unknown) => {
    const message = z.object({
      kind: z.enum(['text', 'quick', 'emoji']),
      content: z.string().min(1).max(100),
    }).parse(payload);
    manager.chat(token, message.kind as ChatKind, message.content);
  }));
  socket.on('sound:send', (payload: unknown, acknowledge?: (result: unknown) => void) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => undefined;
    try {
      const body = z.object({ clipId: z.string().min(1).max(60) }).strict().parse(payload);
      manager.sendSound(token, body.clipId);
      reply({ ok: true, cooldown: manager.soundCooldown(token) });
    } catch (error) {
      let cooldown;
      try { cooldown = manager.soundCooldown(token); } catch { /* Invalid or revoked membership. */ }
      reply({ ok: false, error: errorMessage(error), cooldown });
    }
  });
  socket.on('voice:join', (acknowledge?: (result: { ok: boolean; peers?: string[]; error?: string }) => void) => {
    try {
      const roomCode = manager.roomCodeForToken(token);
      const peers = voiceHub.join(socket.id, roomCode);
      for (const peerId of peers) io.to(peerId).emit('voice:peer-joined', { socketId: socket.id });
      if (typeof acknowledge === 'function') acknowledge({ ok: true, peers });
    } catch (error) {
      if (typeof acknowledge === 'function') acknowledge({ ok: false, error: errorMessage(error) });
    }
  });
  socket.on('voice:signal', (payload: unknown, acknowledge?: (result: { ok: boolean; error?: string }) => void) => {
    try {
      manager.roomCodeForToken(token);
      const parsed = z.object({ targetSocketId: z.string().min(1).max(100), signal: voiceSignalSchema }).parse(payload);
      if (!voiceHub.canSignal(socket.id, parsed.targetSocketId)) throw new PokerRuleError('语音对象不在当前房间');
      io.to(parsed.targetSocketId).emit('voice:signal', { fromSocketId: socket.id, signal: parsed.signal as VoiceSignal });
      if (typeof acknowledge === 'function') acknowledge({ ok: true });
    } catch (error) {
      if (typeof acknowledge === 'function') acknowledge({ ok: false, error: errorMessage(error) });
    }
  });
  socket.on('voice:audio', (payload: unknown) => {
    try {
      manager.roomCodeForToken(token);
      const parsed = z.object({
        samples: z.instanceof(Buffer).refine((value) => value.length >= 2 && value.length <= 8_192 && value.length % 2 === 0),
        sampleRate: z.literal(16_000),
        excludeSocketIds: z.array(z.string().min(1).max(100)).max(6),
      }).parse(payload);
      const now = Date.now();
      const bucket = socket.data.voiceAudioBucket as { startedAt: number; count: number } | undefined;
      const current = !bucket || now - bucket.startedAt >= 1_000 ? { startedAt: now, count: 0 } : bucket;
      current.count += 1;
      socket.data.voiceAudioBucket = current;
      if (current.count > 30) return;
      const excluded = new Set(parsed.excludeSocketIds);
      for (const peerId of voiceHub.peers(socket.id)) {
        if (!excluded.has(peerId)) io.to(peerId).volatile.emit('voice:audio', { fromSocketId: socket.id, samples: parsed.samples, sampleRate: parsed.sampleRate });
      }
    } catch {
      // Real-time audio frames are lossy by design; malformed frames are dropped.
    }
  });
  socket.on('voice:leave', () => leaveVoice(socket));
  socket.on('room:leave', socketRoute(socket, () => {
    const code = manager.roomCodeForToken(token);
    manager.leave(token);
    leaveVoice(socket);
    socket.leave(code);
  }));
  socket.on('disconnect', () => {
    leaveVoice(socket);
    manager.disconnect(socket);
  });
});

const webDir = path.join(rootDir, 'dist');
app.use(express.static(webDir, { maxAge: '1h', etag: true }));
app.use((request, response, next) => {
  if (request.method === 'GET' && request.accepts('html')) return response.sendFile(path.join(webDir, 'index.html'));
  next();
});
app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  const status = error instanceof AccountReviewRequired || error instanceof AccountDisabledError ? 403 : error instanceof AccountReviewConflict ? 409 : (error as { type?: string })?.type === 'entity.too.large' ? 413 : error instanceof AuthenticationError ? 401 : error instanceof z.ZodError || error instanceof PokerRuleError || error instanceof AccountError ? 400 : 500;
  if (status === 500) console.error(error);
  response.status(status).json({ error: errorMessage(error), ...(error instanceof AccountReviewRequired ? { code: error.status === 'pending' ? 'ACCOUNT_PENDING' : 'ACCOUNT_REJECTED' } : error instanceof AccountDisabledError ? { code: 'ACCOUNT_DISABLED' } : {}) });
});

httpServer.listen(port, host, () => {
  console.log(`德州夜局已启动：http://${host}:${port}`);
});

function bearer(request: Request) {
  const value = request.headers.authorization || '';
  if (!value.startsWith('Bearer ')) throw new PokerRuleError('未登录牌局');
  return value.slice(7);
}

function requireAdmin(request: Request, response: Response, next: NextFunction) {
  if (!adminAuth.verify(bearerSafe(request))) return response.status(401).json({ error: '管理员登录已失效' });
  next();
}

function bearerSafe(request: Request) {
  const value = request.headers.authorization || '';
  return value.startsWith('Bearer ') ? value.slice(7) : undefined;
}

function requireAccountProfile(token: string | undefined): AccountProfile {
  const disabled = accounts.disabledMessage(token);
  if (disabled) { const error = new AccountDisabledError(); error.message = disabled; throw error; }
  const account = accounts.authenticate(token);
  if (!account) throw new AuthenticationError('请先登录账号');
  return account;
}

class AuthenticationError extends Error {}

function accountAuthView(account: AccountProfile, token: string): AccountAuthView {
  return { token, account, gameSession: manager.sessionForAccount(account.id) };
}

function isSupportedImage(buffer: Buffer, contentType: string) {
  if (contentType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === 'image/webp') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

function isSupportedAudio(buffer: Buffer, extension: string) {
  const start = buffer.subarray(0, 12);
  if (extension === 'mp3') return start.subarray(0, 3).toString('ascii') === 'ID3' || (start[0] === 0xff && (start[1] & 0xe0) === 0xe0);
  if (extension === 'ogg') return start.subarray(0, 4).toString('ascii') === 'OggS';
  if (extension === 'wav') return start.subarray(0, 4).toString('ascii') === 'RIFF' && start.subarray(8, 12).toString('ascii') === 'WAVE';
  if (extension === 'webm') return start.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (extension === 'm4a') return start.subarray(4, 8).toString('ascii') === 'ftyp';
  return false;
}

function cleanHeaderName(value: string, maxLength: number) {
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function safeDecodeURIComponent(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new PokerRuleError('曲目名称编码无效');
  }
}

function route(handler: (request: Request, response: Response, next: NextFunction) => unknown) {
  return (request: Request, response: Response, next: NextFunction) => Promise.resolve(handler(request, response, next)).catch(next);
}

function socketRoute(socket: import('socket.io').Socket, handler: (payload?: unknown) => unknown) {
  return (payload?: unknown, acknowledge?: (result: { ok: boolean; error?: string }) => void) => {
    try {
      handler(payload);
      if (typeof acknowledge === 'function') acknowledge({ ok: true });
    } catch (error) {
      const message = errorMessage(error);
      socket.emit('toast', { type: 'error', message });
      if (typeof acknowledge === 'function') acknowledge({ ok: false, error: message });
    }
  };
}

function leaveVoice(socket: import('socket.io').Socket) {
  const left = voiceHub.leave(socket.id);
  if (!left) return;
  for (const peerId of left.peers) io.to(peerId).emit('voice:peer-left', { socketId: socket.id });
}

function errorMessage(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message || '提交内容无效';
  if (error instanceof Error) return error.message;
  return '服务器处理失败';
}

function throttleUpload(bytesPerSecond: number) {
  return (request: Request, _response: Response, next: NextFunction) => {
    const startedAt = Date.now();
    let received = 0;
    let resumeTimer: ReturnType<typeof setTimeout> | null = null;
    const onData = (chunk: Buffer) => {
      received += chunk.length;
      const expectedElapsed = received * 1000 / bytesPerSecond;
      const delay = expectedElapsed - (Date.now() - startedAt);
      if (delay <= 8 || resumeTimer) return;
      request.pause();
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        request.resume();
      }, Math.min(1_000, Math.ceil(delay)));
    };
    const cleanup = () => {
      request.off('data', onData);
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = null;
    };
    request.on('data', onData);
    request.once('end', cleanup);
    request.once('aborted', cleanup);
    next();
  };
}

function rateLimit(windowMs: number, maximum: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  cleanup.unref();

  return (request: Request, response: Response, next: NextFunction) => {
    const key = request.ip || request.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const current = buckets.get(key);
    const bucket = !current || current.resetAt <= now ? { count: 0, resetAt: now + windowMs } : current;
    bucket.count += 1;
    buckets.set(key, bucket);
    response.setHeader('RateLimit-Limit', String(maximum));
    response.setHeader('RateLimit-Remaining', String(Math.max(0, maximum - bucket.count)));
    response.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > maximum) {
      response.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return response.status(429).json({ error: '请求过于频繁，请稍后再试' });
    }
    next();
  };
}
