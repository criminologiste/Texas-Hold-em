import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { nanoid } from 'nanoid';
import type { Server, Socket } from 'socket.io';
import type {
  AccountProfile,
  AdminRoomSummary,
  AppSettings,
  ChatKind,
  ChatMessage,
  GameAction,
  LegalActions,
  KickVoteChoice,
  RoomGovernanceView,
  PlayerSession,
  RoomListItem,
  RoomRole,
  RoomVisibility,
  RoomView,
  ShowdownView,
  HandRecordView,
} from '../../shared/types.js';
import { PokerEngine, PokerRuleError, describeCurrentHand, getPotTotal, type EnginePlayer, type PokerState } from '../poker/engine.js';
import type { SettingsStore } from '../storage/settings.js';
import type { SoundClipStore } from '../storage/sound-clips.js';
import type { SoundCooldown } from '../../shared/types.js';

interface RoomMember {
  id: string;
  accountId: string;
  name: string;
  avatarUrl: string | null;
  token: string;
  connected: boolean;
  socketId: string | null;
  joinedAt: number;
  disconnectedAt: number | null;
}

interface RoomPlayer extends EnginePlayer, RoomMember {
  ready: boolean;
  leaving: boolean;
}

interface RoomSpectator extends RoomMember {}

interface HandRecord extends Omit<HandRecordView, 'players'> {
  revealedIds: string[];
  players: Array<HandRecordView['players'][number] & { accountId: string }>;
}

interface KickVote {
  id: string;
  targetId: string;
  targetName: string;
  initiatorName: string;
  eligibleIds: string[];
  ballots: Map<string, KickVoteChoice>;
  requiredVotes: number;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
}

export const GOVERNANCE_RULES = { ownerGraceMs: 30_000, voteDurationMs: 45_000, voteCooldownMs: 60_000 } as const;

interface Room {
  code: string;
  name: string;
  ownerId: string | null;
  ownerElectionAt: number | null;
  ownerTimer: ReturnType<typeof setTimeout> | null;
  bannedAccounts: Set<string>;
  kickVote: KickVote | null;
  voteCooldownUntil: number;
  lastGovernanceResult: RoomGovernanceView['lastResult'];
  status: 'waiting' | 'playing' | 'finished';
  maxPlayers: number;
  visibility: RoomVisibility;
  passwordSalt: string | null;
  passwordHash: string | null;
  players: RoomPlayer[];
  spectators: RoomSpectator[];
  table: PokerState | null;
  messages: ChatMessage[];
  settings: ReturnType<SettingsStore['get']>;
  createdAt: number;
  turnDeadline: number | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  nextHandAt: number | null;
  nextHandTimer: ReturnType<typeof setTimeout> | null;
  lastShowdown: ShowdownView | null;
  handHistory: HandRecord[];
  historyVersion: number;
}

const EMOJIS = new Set(['👍', '👏', '😂', '😅', '😎', '🤔', '🔥', '❤️', '🎉', '🍀', '💪', '🙌']);

function cleanName(value: string, maxLength: number) {
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function roomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

function systemMessage(room: Room, content: string): ChatMessage {
  return {
    id: nanoid(),
    roomCode: room.code,
    playerId: null,
    playerName: '系统',
    kind: 'system',
    content,
    createdAt: Date.now(),
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly tokenIndex = new Map<string, { roomCode: string; memberId: string }>();
  private readonly chatAt = new Map<string, number>();
  private readonly soundAccountUntil = new Map<string, number>();
  private readonly soundRoomUntil = new Map<string, number>();

  constructor(private readonly io: Server, private readonly store: SettingsStore, private readonly accountEnabled: (accountId: string) => boolean = () => true, private readonly soundClips?: SoundClipStore) {}

  createRoom(name: string, account: AccountProfile, options: { maxPlayers: number; visibility: RoomVisibility; password?: string }): PlayerSession {
    if (!this.accountEnabled(account.id)) throw new PokerRuleError('账号未启用或已失效');
    if (this.rooms.size >= this.store.get().maxRooms) throw new PokerRuleError('房间数量已达上限');
    if (this.findByAccount(account.id)) throw new PokerRuleError('你已经在一个房间中');
    let code = roomCode();
    while (this.rooms.has(code)) code = roomCode();
    const player = this.createPlayer(account, 0);
    const settings = this.store.get();
    const room: Room = {
      code,
      name: cleanName(name, 20) || `${player.name}的牌桌`,
      ownerId: player.id,
      ownerElectionAt: null,
      ownerTimer: null,
      bannedAccounts: new Set(),
      kickVote: null,
      voteCooldownUntil: 0,
      lastGovernanceResult: null,
      status: 'waiting',
      maxPlayers: options.maxPlayers,
      visibility: options.visibility,
      passwordSalt: options.visibility === 'private' ? randomBytes(16).toString('base64url') : null,
      passwordHash: null,
      players: [player],
      spectators: [],
      table: null,
      messages: [],
      settings,
      createdAt: Date.now(),
      turnDeadline: null,
      turnTimer: null,
      nextHandAt: null,
      nextHandTimer: null,
      lastShowdown: null,
      handHistory: [],
      historyVersion: 0,
    };
    if (room.passwordSalt && options.password) room.passwordHash = hashRoomPassword(options.password, room.passwordSalt);
    this.rooms.set(code, room);
    this.tokenIndex.set(player.token, { roomCode: code, memberId: player.id });
    this.scheduleOwnerElection(room);
    this.addMessage(room, systemMessage(room, `${player.name} 创建了房间`));
    return this.session(room, player, 'player');
  }

  joinRoom(codeInput: string, account: AccountProfile, password?: string): PlayerSession {
    if (!this.accountEnabled(account.id)) throw new PokerRuleError('账号未启用或已失效');
    const code = codeInput.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) throw new PokerRuleError('房间不存在，请检查房间码');
    if (room.bannedAccounts.has(account.id)) throw new PokerRuleError('你已被移出此房间，该房间关闭前无法再次加入');
    const existing = this.findByAccount(account.id);
    if (existing) {
      if (existing.room.code === code) return this.session(existing.room, existing.member, existing.role);
      throw new PokerRuleError('你已经在另一个房间中');
    }
    if (room.visibility === 'private' && !this.validRoomPassword(room, password)) {
      throw new PokerRuleError('房间密码错误');
    }
    if (this.members(room).some((member) => member.accountId !== account.id && member.name.toLowerCase() === account.displayName.toLowerCase())) {
      throw new PokerRuleError('房间里已经有同名玩家');
    }
    const canSit = room.status !== 'playing' && room.players.length < room.maxPlayers;
    const member: RoomPlayer | RoomSpectator = canSit
      ? this.createPlayer(account, this.freeSeat(room))
      : this.createSpectator(account);
    const role: RoomRole = canSit ? 'player' : 'spectator';
    if (role === 'player') room.players.push(member as RoomPlayer);
    else room.spectators.push(member as RoomSpectator);
    this.tokenIndex.set(member.token, { roomCode: code, memberId: member.id });
    this.addMessage(room, systemMessage(room, role === 'player' ? `${member.name} 加入了房间` : `${member.name} 进入观战`));
    this.broadcast(room);
    return this.session(room, member, role);
  }

  resume(token: string): PlayerSession {
    const found = this.findByToken(token);
    if (!found) throw new PokerRuleError('牌局会话已失效');
    return this.session(found.room, found.member, found.role);
  }

  sessionForAccount(accountId: string): PlayerSession | null {
    const found = this.findByAccount(accountId);
    return found ? this.session(found.room, found.member, found.role) : null;
  }

  updateAccountProfile(account: AccountProfile): void {
    const found = this.findByAccount(account.id);
    if (!found) return;
    found.member.name = cleanName(account.displayName, 12);
    found.member.avatarUrl = account.avatarUrl;
    this.broadcast(found.room);
  }

  roomCodeForToken(token: string): string {
    return this.requireMember(token).room.code;
  }

  connect(socket: Socket, token: string): void {
    const found = this.findByToken(token);
    if (!found) throw new PokerRuleError('牌局会话已失效，请重新加入');
    const previousSocketId = found.member.socketId;
    found.member.socketId = socket.id;
    found.member.connected = true;
    found.member.disconnectedAt = null;
    if (previousSocketId && previousSocketId !== socket.id) this.io.sockets.sockets.get(previousSocketId)?.disconnect(true);
    socket.data.playerToken = token;
    socket.data.accountId = found.member.accountId;
    socket.join(found.room.code);
    socket.emit('room:messages', found.room.messages);
    socket.emit('sound:cooldown', this.soundCooldown(token));
    if (found.room.ownerId === found.member.id && (found.room.ownerElectionAt === null || found.room.ownerElectionAt > Date.now())) {
      this.clearOwnerTimer(found.room);
    } else if (found.room.ownerId === null || (found.room.ownerElectionAt !== null && found.room.ownerElectionAt <= Date.now())) {
      this.electOwner(found.room);
    }
    this.broadcast(found.room);
  }

  disconnect(socket: Socket): void {
    const found = this.findByToken(socket.data.playerToken as string);
    if (!found || found.member.socketId !== socket.id) return;
    found.member.connected = false;
    found.member.socketId = null;
    found.member.disconnectedAt = Date.now();
    if (found.room.ownerId === found.member.id) this.scheduleOwnerElection(found.room);
    this.broadcast(found.room);
  }

  setReady(token: string, ready: boolean): void {
    const { room, player } = this.requirePlayer(token);
    if (room.status === 'playing') throw new PokerRuleError('牌局进行中不能修改准备状态');
    if (ready && room.lastShowdown && Date.now() < room.lastShowdown.endsAt) throw new PokerRuleError('比牌展示中，请稍后准备');
    player.ready = ready;
    player.lastAction = ready ? '已准备' : null;
    this.broadcast(room);
    this.tryStartMatch(room);
  }

  action(token: string, action: GameAction): void {
    const { room, player } = this.requirePlayer(token);
    if (!room.table || room.status !== 'playing') throw new PokerRuleError('牌局尚未开始');
    const engine = this.engine(room);
    engine.act(room.players, room.table, player.id, action);
    this.announceAction(room, player, action.type);
    this.afterAction(room);
  }

  private announceAction(room: Room, player: RoomPlayer, fallback: GameAction['type']): void {
    const action = player.lastAction?.includes('弃牌') ? 'fold' : player.lastAction?.includes('全下') || player.status === 'allin' ? 'allin' : player.lastAction?.includes('过牌') ? 'check' : player.lastAction?.includes('跟注') ? 'call' : player.lastAction?.includes('加注') ? 'raise' : fallback;
    this.io.to(room.code).emit('game:action-performed', { id: nanoid(12), playerId: player.id, action });
  }

  revealHand(token: string): void {
    const { room, player } = this.requirePlayer(token);
    if (!room.table || room.table.phase !== 'complete' || player.holeCards.length !== 2) {
      throw new PokerRuleError('只能在本手结束后展示手牌');
    }
    if (room.table.revealedPlayerIds.includes(player.id)) throw new PokerRuleError('手牌已经展示');
    room.table.revealedPlayerIds.push(player.id);
    const record = room.handHistory[0];
    if (record && record.endedAt === room.table.settledAt) {
      record.revealedIds.push(player.id);
      room.historyVersion++;
    }
    this.addMessage(room, systemMessage(room, `${player.name} 展示了手牌`));
    this.broadcast(room);
  }

  legalActions(token: string): LegalActions | null {
    const { room, player } = this.requirePlayer(token);
    return room.table ? this.engine(room).legalActions(room.players, room.table, player.id) : null;
  }

  chat(token: string, kind: ChatKind, rawContent: string, duration?: number): ChatMessage {
    const { room, member } = this.requireMember(token);
    const previous = this.chatAt.get(token) ?? 0;
    if (Date.now() - previous < 450) throw new PokerRuleError('发送太快了，请稍后');
    this.chatAt.set(token, Date.now());
    let content = cleanName(rawContent, 100);
    if (kind === 'emoji' && !EMOJIS.has(content)) throw new PokerRuleError('不支持这个表情');
    if (kind === 'quick' && !room.settings.quickMessages.includes(content)) throw new PokerRuleError('快捷语已更新');
    if (!['text', 'quick', 'emoji', 'voice'].includes(kind)) throw new PokerRuleError('消息类型无效');
    if (!content) throw new PokerRuleError('消息不能为空');
    if (kind === 'voice' && (!duration || duration < 1 || duration > room.settings.maxVoiceSeconds)) {
      throw new PokerRuleError('语音时长无效');
    }
    const message: ChatMessage = {
      id: nanoid(),
      roomCode: room.code,
      playerId: member.id,
      playerName: member.name,
      kind,
      content,
      duration: kind === 'voice' ? Math.ceil(duration ?? 1) : undefined,
      createdAt: Date.now(),
    };
    this.addMessage(room, message);
    this.io.to(room.code).emit('chat:new', message);
    return message;
  }

  soundCooldown(token: string): SoundCooldown {
    const { room, member } = this.requireMember(token);
    return { serverNow: Date.now(), userUntil: this.soundAccountUntil.get(member.accountId) ?? 0, roomUntil: this.soundRoomUntil.get(room.code) ?? 0 };
  }

  sendSound(token: string, clipId: string): ChatMessage {
    const { room, member } = this.requireOnlineMember(token);
    const library = this.soundClips?.list();
    if (!library?.settings.enabled) throw new PokerRuleError('管理员已关闭语音弹幕');
    const clip = this.soundClips?.get(clipId);
    if (!clip) throw new PokerRuleError('该音效已停用或不存在，请刷新列表');
    const now = Date.now();
    const userUntil = this.soundAccountUntil.get(member.accountId) ?? 0;
    const roomUntil = this.soundRoomUntil.get(room.code) ?? 0;
    if (now < userUntil) throw new PokerRuleError(`语音弹幕冷却中，请 ${Math.ceil((userUntil - now) / 1000)} 秒后再发`);
    if (now < roomUntil) throw new PokerRuleError(`牌桌正在播放语音，请 ${Math.ceil((roomUntil - now) / 1000)} 秒后再发`);
    for (const [id, until] of this.soundAccountUntil) if (until <= now) this.soundAccountUntil.delete(id);
    this.soundAccountUntil.set(member.accountId, now + library.settings.userCooldownSeconds * 1000);
    this.soundRoomUntil.set(room.code, now + Math.max(library.settings.roomCooldownSeconds * 1000, clip.duration * 1000 + 500));
    const message: ChatMessage = { id: nanoid(), roomCode: room.code, playerId: member.id, playerName: member.name, kind: 'sound', content: clip.name, duration: clip.duration, sound: { id: clip.id, name: clip.name, category: clip.category, url: clip.url }, createdAt: now };
    this.addMessage(room, message);
    this.io.to(room.code).emit('chat:new', message);
    for (const recipient of this.members(room)) {
      const socket = recipient.socketId ? this.io.sockets.sockets.get(recipient.socketId) : undefined;
      if (socket) socket.emit('sound:cooldown', { serverNow: now, userUntil: this.soundAccountUntil.get(recipient.accountId) ?? 0, roomUntil: this.soundRoomUntil.get(room.code) ?? 0 });
    }
    return message;
  }

  leave(token: string): void {
    const { room, member, role } = this.requireMember(token);
    this.leaveMember(room, member, role);
  }

  revokeAccount(accountId: string, message: string, event: 'account:disabled' | 'account:session-revoked' = 'account:disabled'): void {
    const sockets = [...this.io.sockets.sockets.values()].filter((socket) => socket.data.accountId === accountId);
    const found = this.findByAccount(accountId);
    // Called after the durable account change, so public token validation already denies access.
    if (found) this.leaveMember(found.room, found.member, found.role);
    for (const socket of sockets) {
      socket.emit(event, message);
      socket.emit('room:closed', message);
      socket.disconnect(true);
    }
  }

  private leaveMember(room: Room, member: RoomMember, role: RoomRole): void {
    if (room.kickVote?.targetId === member.id) this.finishVote(room, 'cancelled', `${member.name} 已离开，投票取消`);
    if (role === 'player' && room.status === 'playing') {
      this.leavePlayingRoom(room, member as RoomPlayer);
      return;
    }
    if (role === 'player') room.players = room.players.filter((candidate) => candidate.id !== member.id);
    else room.spectators = room.spectators.filter((candidate) => candidate.id !== member.id);
    this.tokenIndex.delete(member.token);
    this.addMessage(room, systemMessage(room, `${member.name} 离开了房间`));
    if (room.status !== 'playing') this.promoteSpectators(room);
    if (this.members(room).length === 0) {
      this.destroyRoom(room.code);
      return;
    }
    this.reassignOwner(room, member.id);
    this.broadcast(room);
  }

  kickMember(token: string, targetId: string): void {
    const { room, member } = this.requireOnlineMember(token);
    if (room.ownerId !== member.id) throw new PokerRuleError('只有当前房主可以直接踢人');
    if (room.kickVote) throw new PokerRuleError('投票期间暂停房主直接踢人');
    if (targetId === member.id) throw new PokerRuleError('不能踢出自己，请使用退出牌桌');
    const target = this.presentMembers(room).find((candidate) => candidate.id === targetId);
    if (!target) throw new PokerRuleError('目标成员已离开或不在本房间');
    this.ejectMember(room, target, '房主');
  }

  startKickVote(token: string, targetId: string): void {
    const { room, member, role } = this.requireOnlineMember(token);
    if (role !== 'player') throw new PokerRuleError('只有在线在座牌手可以发起投票');
    if (room.kickVote) throw new PokerRuleError('房间已有踢人投票进行中');
    if (Date.now() < room.voteCooldownUntil) throw new PokerRuleError('踢人投票冷却中，请稍后再试');
    if (targetId === member.id) throw new PokerRuleError('不能对自己发起投票');
    const target = this.presentMembers(room).find((candidate) => candidate.id === targetId);
    if (!target) throw new PokerRuleError('目标成员已离开或不在本房间');
    const eligibleIds = room.players.filter((player) => player.connected && !player.leaving && player.id !== targetId).map((player) => player.id);
    if (eligibleIds.length < 2) throw new PokerRuleError('除目标外，至少需要两名在线牌手参与投票');
    const id = nanoid();
    room.kickVote = {
      id, targetId, targetName: target.name, initiatorName: member.name,
      eligibleIds, requiredVotes: Math.max(2, Math.ceil(eligibleIds.length * 2 / 3)),
      ballots: new Map([[member.id, 'yes']]), expiresAt: Date.now() + GOVERNANCE_RULES.voteDurationMs,
      timer: setTimeout(() => {
        if (this.rooms.get(room.code) !== room || room.kickVote?.id !== id) return;
        this.finishVote(room, 'expired', `移出 ${target.name} 的投票超时，未达到通过票数`);
        this.broadcast(room);
      }, GOVERNANCE_RULES.voteDurationMs),
    };
    this.announce(room, `${member.name} 发起移出 ${target.name} 的投票，需要 ${room.kickVote.requiredVotes} 票同意`);
    this.broadcast(room);
  }

  castKickVote(token: string, voteId: string, choice: KickVoteChoice): void {
    const { room, member, role } = this.requireOnlineMember(token);
    const vote = room.kickVote;
    if (!vote || vote.id !== voteId) throw new PokerRuleError('该投票已结束，请查看最新状态');
    if (Date.now() >= vote.expiresAt) {
      this.finishVote(room, 'expired', `移出 ${vote.targetName} 的投票超时，未达到通过票数`);
      this.broadcast(room);
      throw new PokerRuleError('该投票已超时');
    }
    if (role !== 'player' || !vote.eligibleIds.includes(member.id)) throw new PokerRuleError('你不在本次投票名单内');
    if (vote.ballots.has(member.id)) throw new PokerRuleError('已经投票，每人只能投一次');
    if (choice !== 'yes' && choice !== 'no') throw new PokerRuleError('投票选项无效');
    vote.ballots.set(member.id, choice);
    const yes = [...vote.ballots.values()].filter((ballot) => ballot === 'yes').length;
    const no = vote.ballots.size - yes;
    if (yes >= vote.requiredVotes) {
      const target = this.presentMembers(room).find((candidate) => candidate.id === vote.targetId);
      this.finishVote(room, target ? 'passed' : 'cancelled', target ? `投票通过，${vote.targetName} 已被移出房间` : '目标已离开，投票取消');
      if (target) this.ejectMember(room, target, '房间投票');
    } else if (vote.eligibleIds.length - no < vote.requiredVotes) {
      this.finishVote(room, 'rejected', `移出 ${vote.targetName} 的投票未通过`);
    }
    if (this.rooms.has(room.code)) this.broadcast(room);
  }

  private ejectMember(room: Room, target: RoomMember, source: string): void {
    const socket = target.socketId ? this.io.sockets.sockets.get(target.socketId) : undefined;
    room.bannedAccounts.add(target.accountId);
    this.announce(room, `${target.name} 被${source}移出房间`);
    this.leave(target.token);
    socket?.emit('room:closed', `你已被${source}移出「${room.name}」，该房间关闭前不能重新加入`);
    socket?.leave(room.code);
    socket?.disconnect(true);
  }

  private finishVote(room: Room, outcome: NonNullable<RoomGovernanceView['lastResult']>['outcome'], message: string): void {
    if (!room.kickVote) return;
    clearTimeout(room.kickVote.timer);
    room.lastGovernanceResult = { id: room.kickVote.id, outcome, message, at: Date.now() };
    room.kickVote = null;
    room.voteCooldownUntil = Date.now() + GOVERNANCE_RULES.voteCooldownMs;
    this.announce(room, message);
  }

  getMessages(token: string): ChatMessage[] {
    return [...this.requireMember(token).room.messages];
  }

  getHandHistory(token: string): HandRecordView[] {
    const { room, member } = this.requireMember(token);
    return room.handHistory.map(({ revealedIds, players, ...record }) => ({
      ...record,
      players: players.map(({ accountId, cards, ...player }) => ({ ...player, cards: accountId === member.accountId || revealedIds.includes(player.id) ? [...cards] : cards.map(() => 'XX') })),
    }));
  }

  listRooms(): AdminRoomSummary[] {
    return [...this.rooms.values()].map((room) => ({
      code: room.code,
      name: room.name,
      status: room.status,
      players: room.players.length,
      maxPlayers: room.maxPlayers,
      visibility: room.visibility,
      spectators: room.spectators.length,
      connected: this.members(room).filter((member) => member.connected).length,
      handNumber: room.table?.handNumber ?? 0,
      createdAt: room.createdAt,
    }));
  }

  listJoinableRooms(): RoomListItem[] {
    return [...this.rooms.values()]
      .sort((left, right) => right.createdAt - left.createdAt)
      .map((room) => ({
        code: room.code,
        name: room.name,
        status: room.status,
        visibility: room.visibility,
        players: room.players.filter((player) => !player.leaving).length,
        maxPlayers: room.maxPlayers,
        spectators: room.spectators.length,
        createdAt: room.createdAt,
      }));
  }

  closeRoom(code: string): boolean {
    const room = this.rooms.get(code);
    if (!room) return false;
    this.io.to(code).emit('room:closed', '管理员已关闭房间');
    for (const member of this.members(room)) {
      this.tokenIndex.delete(member.token);
      if (member.socketId) this.io.sockets.sockets.get(member.socketId)?.disconnect(true);
    }
    this.destroyRoom(code);
    return true;
  }

  validateVoiceSession(token: string, roomCode: string) {
    const found = this.requireMember(token);
    if (found.room.code !== roomCode.toUpperCase()) throw new PokerRuleError('房间会话不匹配');
    return { maxSeconds: found.room.settings.maxVoiceSeconds };
  }

  private createPlayer(account: AccountProfile, seat: number): RoomPlayer {
    const name = cleanName(account.displayName, 12);
    if (!name) throw new PokerRuleError('请输入昵称');
    return {
      id: nanoid(12),
      accountId: account.id,
      avatarUrl: account.avatarUrl,
      token: randomBytes(32).toString('base64url'),
      name,
      seat,
      stack: 0,
      committedRound: 0,
      committedHand: 0,
      status: 'sitting',
      holeCards: [],
      lastAction: null,
      ready: false,
      leaving: false,
      connected: false,
      socketId: null,
      joinedAt: Date.now(),
      disconnectedAt: null,
    };
  }

  private createSpectator(account: AccountProfile): RoomSpectator {
    const name = cleanName(account.displayName, 12);
    if (!name) throw new PokerRuleError('请输入昵称');
    return {
      id: nanoid(12),
      accountId: account.id,
      avatarUrl: account.avatarUrl,
      token: randomBytes(32).toString('base64url'),
      name,
      connected: false,
      socketId: null,
      joinedAt: Date.now(),
      disconnectedAt: null,
    };
  }

  private validRoomPassword(room: Room, password: string | undefined): boolean {
    if (!room.passwordSalt || !room.passwordHash || !password) return false;
    const expected = Buffer.from(room.passwordHash, 'base64url');
    const actual = Buffer.from(hashRoomPassword(password, room.passwordSalt), 'base64url');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  private members(room: Room): RoomMember[] {
    return [...room.players, ...room.spectators];
  }

  private presentMembers(room: Room): RoomMember[] {
    return [...room.players.filter((player) => !player.leaving), ...room.spectators];
  }

  private roleOf(room: Room, member: RoomMember): RoomRole {
    return room.players.some((player) => player.id === member.id) ? 'player' : 'spectator';
  }

  private freeSeat(room: Room): number {
    return Array.from({ length: room.maxPlayers }, (_, seat) => seat)
      .find((seat) => !room.players.some((player) => player.seat === seat))!;
  }

  private promoteSpectators(room: Room): void {
    while (room.status !== 'playing' && room.players.length < room.maxPlayers && room.spectators.length > 0) {
      const spectator = room.spectators.shift()!;
      const player: RoomPlayer = {
        ...spectator,
        seat: this.freeSeat(room),
        stack: 0,
        committedRound: 0,
        committedHand: 0,
        status: 'sitting',
        holeCards: [],
        lastAction: null,
        ready: false,
        leaving: false,
      };
      room.players.push(player);
      this.addMessage(room, systemMessage(room, `${player.name} 已从观战席入座`));
    }
  }

  private tryStartMatch(room: Room): void {
    if (room.players.length < 2) return;
    if (room.players.some((player) => !player.ready || !player.connected)) return;
    room.settings = this.store.get();
    for (const player of room.players) {
      player.stack = room.settings.initialStack;
      player.status = 'sitting';
      player.ready = true;
    }
    room.status = 'playing';
    room.table = null;
    this.addMessage(room, systemMessage(room, '所有玩家已准备，比赛开始'));
    this.startNextHand(room);
  }

  private startNextHand(room: Room): void {
    room.nextHandAt = null;
    room.nextHandTimer = null;
    const previousButton = room.table?.buttonSeat ?? null;
    const handNumber = (room.table?.handNumber ?? 0) + 1;
    room.table = this.engine(room, handNumber).startHand(room.players, previousButton, handNumber);
    this.addMessage(room, systemMessage(room, `第 ${handNumber} 手牌开始`));
    this.afterAction(room);
  }

  private afterAction(room: Room): void {
    this.clearTurnTimer(room);
    if (!room.table) return;
    if (room.table.phase === 'complete') {
      if (room.table.settledAt === undefined) {
        room.table.settledAt = Date.now();
        if (room.table.showdown) {
          const startedAt = room.table.settledAt;
          room.settings.showdownSeconds = this.store.get().showdownSeconds;
          room.lastShowdown = { ...room.table.showdown, id: nanoid(12), handNumber: room.table.handNumber, startedAt, endsAt: startedAt + room.settings.showdownSeconds * 1000, players: room.table.showdown.players.map((player) => ({ ...player, avatarUrl: room.players.find((member) => member.id === player.id)?.avatarUrl ?? null })) };
        }
      }
      room.table.winners = room.table.winners.map((winner) => ({ ...winner, playerName: winner.playerName ?? room.players.find((player) => player.id === winner.playerId)?.name ?? '已离桌玩家' }));
      if (!room.handHistory.some((record) => record.endedAt === room.table!.settledAt && record.handNumber === room.table!.handNumber)) {
        const winners = room.table.winners.map((winner) => ({ ...winner }));
        room.handHistory.unshift({
          id: nanoid(12), handNumber: room.table.handNumber, endedAt: room.table.settledAt!, community: [...room.table.community], pot: room.table.pots.reduce((sum, pot) => sum + pot.amount, 0), winners, showdown: room.table.showdown ? room.lastShowdown : null, revealedIds: [...room.table.revealedPlayerIds],
          players: room.players.filter((player) => player.holeCards.length === 2).map((player) => ({ id: player.id, accountId: player.accountId, name: player.name, avatarUrl: player.avatarUrl, cards: [...player.holeCards], disposition: room.table!.showdown?.players.some((entry) => entry.id === player.id) ? 'showdown' : winners.some((winner) => winner.playerId === player.id) ? 'uncontested' : 'folded', won: winners.filter((winner) => winner.playerId === player.id).reduce((sum, winner) => sum + winner.amount, 0) })),
        });
        room.handHistory = room.handHistory.slice(0, 50);
        room.historyVersion++;
      }
      const summary = room.table.winners
        .map((winner) => `${room.players.find((player) => player.id === winner.playerId)?.name ?? '玩家'} +${winner.amount}（${winner.handName}）`)
        .join('，');
      this.addMessage(room, systemMessage(room, summary));
      this.removeDepartedPlayers(room);
      const survivors = room.players.filter((player) => player.stack > 0);
      if (isMatchFinished(room.players)) {
        room.status = 'finished';
        room.nextHandAt = null;
        for (const player of room.players) player.ready = false;
        this.addMessage(room, systemMessage(room, survivors[0] ? `${survivors[0].name} 赢得本场比赛` : '本场结束，剩余玩家已无可用筹码'));
        this.promoteSpectators(room);
        if (this.members(room).length === 0) {
          this.destroyRoom(room.code);
          return;
        }
      } else {
        room.nextHandAt = Math.max(Date.now() + room.settings.intermissionSeconds * 1000, room.table.showdown ? room.lastShowdown?.endsAt ?? 0 : 0);
        room.nextHandTimer = setTimeout(() => this.startNextHand(room), room.nextHandAt - Date.now());
      }
    } else if (room.table.turnSeat !== null) {
      this.startTurnTimer(room);
    }
    this.broadcast(room);
  }

  private startTurnTimer(room: Room): void {
    if (!room.table) return;
    const handNumber = room.table.handNumber;
    const turnSeat = room.table.turnSeat;
    room.turnDeadline = Date.now() + room.settings.turnSeconds * 1000;
    room.turnTimer = setTimeout(() => {
      if (!room.table || room.table.handNumber !== handNumber || room.table.turnSeat !== turnSeat) return;
      try {
        const acting = room.players.find((player) => player.seat === turnSeat);
        this.engine(room).timeout(room.players, room.table);
        if (acting) this.announceAction(room, acting, 'fold');
      } finally {
        this.afterAction(room);
      }
    }, room.settings.turnSeconds * 1000);
  }

  private clearTurnTimer(room: Room): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = null;
  }

  private engine(room: Room, handNumber = room.table?.handNumber ?? 1) {
    const blinds = blindsForHand(room.settings, handNumber);
    return new PokerEngine(blinds.smallBlind, blinds.bigBlind);
  }

  private leavePlayingRoom(room: Room, player: RoomPlayer): void {
    player.leaving = true;
    player.ready = false;
    player.connected = false;
    player.socketId = null;
    this.tokenIndex.delete(player.token);
    this.addMessage(room, systemMessage(room, `${player.name} 退出了牌桌`));
    this.reassignOwner(room, player.id);

    if (!room.table || room.table.phase === 'complete') {
      this.removeDepartedPlayers(room);
      this.finishIfTooFewPlayers(room);
      return;
    }

    const advanced = this.engine(room).withdraw(room.players, room.table, player.id);
    if (advanced) this.afterAction(room);
    else this.broadcast(room);
  }

  private removeDepartedPlayers(room: Room): void {
    room.players = room.players.filter((player) => !player.leaving);
  }

  private finishIfTooFewPlayers(room: Room): void {
    if (room.players.filter((player) => player.stack > 0).length >= 2) {
      this.broadcast(room);
      return;
    }
    this.clearTurnTimer(room);
    if (room.nextHandTimer) clearTimeout(room.nextHandTimer);
    room.nextHandTimer = null;
    room.nextHandAt = null;
    room.status = 'finished';
    for (const player of room.players) player.ready = false;
    this.promoteSpectators(room);
    if (this.members(room).length === 0) this.destroyRoom(room.code);
    else this.broadcast(room);
  }

  private reassignOwner(room: Room, departingId: string): void {
    if (room.ownerId !== departingId) return;
    this.clearOwnerTimer(room);
    room.ownerId = null;
    this.electOwner(room, departingId);
  }

  private clearOwnerTimer(room: Room): void {
    if (room.ownerTimer) clearTimeout(room.ownerTimer);
    room.ownerTimer = null;
    room.ownerElectionAt = null;
  }

  private scheduleOwnerElection(room: Room): void {
    if (room.ownerElectionAt !== null) return;
    room.ownerElectionAt = Date.now() + GOVERNANCE_RULES.ownerGraceMs;
    room.ownerTimer = setTimeout(() => {
      if (this.rooms.get(room.code) !== room) return;
      room.ownerTimer = null;
      this.electOwner(room);
      this.broadcast(room);
    }, GOVERNANCE_RULES.ownerGraceMs);
  }

  private electOwner(room: Room, excludedId?: string): void {
    const candidates = [
      ...room.players.filter((player) => player.connected && !player.leaving && player.id !== excludedId).sort((a, b) => a.joinedAt - b.joinedAt),
      ...room.spectators.filter((member) => member.connected && member.id !== excludedId).sort((a, b) => a.joinedAt - b.joinedAt),
    ];
    const candidate = candidates[0];
    if (!candidate) return;
    const changed = room.ownerId !== candidate.id;
    room.ownerId = candidate.id;
    this.clearOwnerTimer(room);
    if (changed) this.announce(room, `${candidate.name} 已接任房主`);
  }

  private announce(room: Room, message: string): void {
    const entry = systemMessage(room, message);
    this.addMessage(room, entry);
    this.io.to(room.code).emit('chat:new', entry);
  }

  private addMessage(room: Room, message: ChatMessage): void {
    room.messages.push(message);
    if (room.messages.length > 100) room.messages.shift();
  }

  private broadcast(room: Room): void {
    for (const member of this.members(room)) {
      if (!member.socketId) continue;
      const socket = this.io.sockets.sockets.get(member.socketId);
      if (!socket) continue;
      const role = this.roleOf(room, member);
      socket.emit('room:state', this.view(room, member, role));
      socket.emit('game:legal', role === 'player' ? this.legalActions(member.token) : null);
    }
  }

  private view(room: Room, viewer: RoomMember, viewerRole: RoomRole): RoomView {
    const revealed = new Set(room.table?.phase === 'complete' ? room.table.revealedPlayerIds : []);
    const viewerPlayer = viewerRole === 'player' ? room.players.find((player) => player.id === viewer.id) ?? null : null;
    return {
      code: room.code,
      name: room.name,
      status: room.status,
      ownerId: room.ownerId,
      governance: this.governanceView(room, viewer),
      lastShowdown: room.lastShowdown,
      serverNow: Date.now(),
      historyVersion: room.historyVersion,
      meId: viewer.id,
      meRole: viewerRole,
      maxPlayers: room.maxPlayers,
      visibility: room.visibility,
      players: [...room.players].sort(bySeat).map((player) => {
        const cardsVisible = viewerPlayer?.id === player.id || revealed.has(player.id);
        return {
          id: player.id,
          accountId: player.accountId,
          name: player.name,
          avatarUrl: player.avatarUrl,
          seat: player.seat,
          stack: player.stack,
          committedRound: player.committedRound,
          committedHand: player.committedHand,
          status: player.status,
          ready: player.ready,
          connected: player.connected,
          lastAction: player.lastAction,
          isOwner: player.id === room.ownerId,
          cards: cardsVisible ? [...player.holeCards] : player.holeCards.map(() => 'XX'),
          cardsVisible,
          revealed: revealed.has(player.id),
          leaving: player.leaving,
        };
      }),
      spectators: room.spectators.map((spectator) => ({
        id: spectator.id,
        accountId: spectator.accountId,
        name: spectator.name,
        avatarUrl: spectator.avatarUrl,
        connected: spectator.connected,
        joinedAt: spectator.joinedAt,
      })),
      table: room.table ? {
        handNumber: room.table.handNumber,
        phase: room.table.phase,
        buttonSeat: room.table.buttonSeat,
        smallBlindSeat: room.table.smallBlindSeat,
        bigBlindSeat: room.table.bigBlindSeat,
        turnSeat: room.table.turnSeat,
        turnDeadline: room.turnDeadline,
        community: [...room.table.community],
        pot: room.table.phase === 'complete' ? room.table.pots.reduce((sum, pot) => sum + pot.amount, 0) : getPotTotal(room.players),
        currentBet: room.table.currentBet,
        minRaise: room.table.minRaise,
        ...blindsForHand(room.settings, room.table.handNumber),
        winners: [...room.table.winners],
      } : null,
      handHint: room.table && viewerPlayer ? describeCurrentHand(viewerPlayer.holeCards, room.table.community) : null,
      settings: { ...room.settings, quickMessages: [...room.settings.quickMessages] },
      nextHandAt: room.nextHandAt,
      createdAt: room.createdAt,
    };
  }

  private findByToken(token: string | undefined): { room: Room; member: RoomMember; role: RoomRole } | null {
    if (!token) return null;
    const index = this.tokenIndex.get(token);
    if (!index) return null;
    const room = this.rooms.get(index.roomCode);
    if (!room) return null;
    const player = room.players.find((candidate) => candidate.id === index.memberId);
    if (player) return this.accountEnabled(player.accountId) ? { room, member: player, role: 'player' } : null;
    const spectator = room.spectators.find((candidate) => candidate.id === index.memberId);
    return spectator && this.accountEnabled(spectator.accountId) ? { room, member: spectator, role: 'spectator' } : null;
  }

  private governanceView(room: Room, viewer: RoomMember): RoomGovernanceView {
    const vote = room.kickVote;
    const choices = vote ? [...vote.ballots.values()] : [];
    return {
      ownerElectionAt: room.ownerElectionAt,
      voteCooldownUntil: room.voteCooldownUntil,
      lastResult: room.lastGovernanceResult,
      vote: vote ? {
        id: vote.id, targetId: vote.targetId, targetName: vote.targetName, initiatorName: vote.initiatorName,
        requiredVotes: vote.requiredVotes, eligibleCount: vote.eligibleIds.length,
        yesVotes: choices.filter((choice) => choice === 'yes').length,
        noVotes: choices.filter((choice) => choice === 'no').length,
        myVote: vote.ballots.get(viewer.id) ?? null,
        canVote: viewer.connected && vote.eligibleIds.includes(viewer.id) && !vote.ballots.has(viewer.id),
        expiresAt: vote.expiresAt,
      } : null,
    };
  }

  private findByAccount(accountId: string): { room: Room; member: RoomMember; role: RoomRole } | null {
    for (const room of this.rooms.values()) {
      const player = room.players.find((candidate) => candidate.accountId === accountId && !candidate.leaving);
      if (player) return { room, member: player, role: 'player' };
      const spectator = room.spectators.find((candidate) => candidate.accountId === accountId);
      if (spectator) return { room, member: spectator, role: 'spectator' };
    }
    return null;
  }

  private requirePlayer(token: string): { room: Room; player: RoomPlayer } {
    const found = this.findByToken(token);
    if (!found) throw new PokerRuleError('牌局会话已失效');
    if (found.role !== 'player') throw new PokerRuleError('观战状态不能进行牌局操作');
    return { room: found.room, player: found.member as RoomPlayer };
  }

  private requireMember(token: string): { room: Room; member: RoomMember; role: RoomRole } {
    const found = this.findByToken(token);
    if (!found) throw new PokerRuleError('牌局会话已失效');
    return found;
  }

  private requireOnlineMember(token: string) {
    const found = this.requireMember(token);
    if (!found.member.connected) throw new PokerRuleError('请先重新连接房间');
    return found;
  }

  private session(room: Room, member: RoomMember, role: RoomRole): PlayerSession {
    return { roomCode: room.code, playerId: member.id, token: member.token, playerName: member.name, role };
  }

  private destroyRoom(code: string) {
    this.soundRoomUntil.delete(code);
    const room = this.rooms.get(code);
    if (!room) return;
    this.clearTurnTimer(room);
    if (room.nextHandTimer) clearTimeout(room.nextHandTimer);
    this.clearOwnerTimer(room);
    if (room.kickVote) clearTimeout(room.kickVote.timer);
    this.rooms.delete(code);
  }
}

function bySeat(a: RoomPlayer, b: RoomPlayer) {
  return a.seat - b.seat;
}

function hashRoomPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString('base64url');
}

export function isMatchFinished(players: Array<{ stack: number }>): boolean {
  return players.filter((player) => player.stack > 0).length <= 1;
}

export function blindsForHand(settings: Pick<AppSettings, 'smallBlind' | 'bigBlind' | 'blindIncreaseEveryHands' | 'blindMultiplier'>, handNumber: number) {
  const blindLevel = settings.blindIncreaseEveryHands > 0
    ? Math.floor(Math.max(0, handNumber - 1) / settings.blindIncreaseEveryHands)
    : 0;
  const factor = settings.blindMultiplier ** blindLevel;
  const smallBlind = Math.min(2_000_000_000, Math.max(1, Math.round(settings.smallBlind * factor)));
  const bigBlind = Math.min(2_000_000_000, Math.max(smallBlind + 1, Math.round(settings.bigBlind * factor)));
  return { smallBlind, bigBlind, blindLevel };
}
