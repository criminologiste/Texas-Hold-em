export type PlayerStatus = 'sitting' | 'active' | 'folded' | 'allin' | 'out';
export type GamePhase = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';
export type ChatKind = 'text' | 'quick' | 'emoji' | 'voice' | 'sound' | 'system';
export type RoomRole = 'player' | 'spectator';
export type RoomVisibility = 'public' | 'private';

export interface AppSettings {
  initialStack: number;
  smallBlind: number;
  bigBlind: number;
  blindIncreaseEveryHands: number;
  blindMultiplier: number;
  defaultMaxPlayers: number;
  turnSeconds: number;
  intermissionSeconds: number;
  showdownSeconds: number;
  maxRooms: number;
  maxVoiceSeconds: number;
  quickMessages: string[];
}

export interface PublicPlayer {
  id: string;
  accountId: string;
  name: string;
  avatarUrl: string | null;
  seat: number;
  stack: number;
  committedRound: number;
  committedHand: number;
  status: PlayerStatus;
  ready: boolean;
  connected: boolean;
  lastAction: string | null;
  isOwner: boolean;
  cards: string[];
  cardsVisible: boolean;
  revealed: boolean;
  leaving: boolean;
}

export interface PublicSpectator {
  id: string;
  accountId: string;
  name: string;
  avatarUrl: string | null;
  connected: boolean;
  joinedAt: number;
}

export interface WinnerView {
  playerId: string;
  playerName?: string;
  amount: number;
  handName: string;
  potIndex: number;
}

export interface ShowdownPlayer {
  id: string;
  name: string;
  avatarUrl: string | null;
  seat: number;
  holeCards: string[];
  bestFive: string[];
  handName: string;
  description: string;
  totalWon: number;
}

export interface ShowdownPot {
  potIndex: number;
  name: string;
  amount: number;
  eligiblePlayerIds: string[];
  winnerIds: string[];
  reason: string;
  awards: Array<{ playerId: string; amount: number }>;
}

export interface ShowdownResult {
  community: string[];
  players: ShowdownPlayer[];
  pots: ShowdownPot[];
}

export interface ShowdownView extends ShowdownResult {
  id: string;
  handNumber: number;
  startedAt: number;
  endsAt: number;
}

export interface HandRecordView {
  id: string;
  handNumber: number;
  endedAt: number;
  community: string[];
  pot: number;
  winners: WinnerView[];
  showdown: ShowdownView | null;
  players: Array<{ id: string; name: string; avatarUrl: string | null; cards: string[]; disposition: 'showdown' | 'folded' | 'uncontested'; won: number }>;
}

export interface TableView {
  handNumber: number;
  phase: GamePhase;
  buttonSeat: number | null;
  smallBlindSeat: number | null;
  bigBlindSeat: number | null;
  turnSeat: number | null;
  turnDeadline: number | null;
  community: string[];
  pot: number;
  currentBet: number;
  minRaise: number;
  smallBlind: number;
  bigBlind: number;
  blindLevel: number;
  winners: WinnerView[];
}

export interface RoomView {
  code: string;
  name: string;
  status: 'waiting' | 'playing' | 'finished';
  ownerId: string | null;
  governance: RoomGovernanceView;
  lastShowdown: ShowdownView | null;
  serverNow: number;
  historyVersion: number;
  meId: string;
  meRole: RoomRole;
  maxPlayers: number;
  visibility: RoomVisibility;
  players: PublicPlayer[];
  spectators: PublicSpectator[];
  table: TableView | null;
  handHint: string | null;
  settings: AppSettings;
  nextHandAt: number | null;
  createdAt: number;
}

export type KickVoteChoice = 'yes' | 'no';
export interface KickVoteView {
  id: string;
  targetId: string;
  targetName: string;
  initiatorName: string;
  requiredVotes: number;
  eligibleCount: number;
  yesVotes: number;
  noVotes: number;
  myVote: KickVoteChoice | null;
  canVote: boolean;
  expiresAt: number;
}
export interface RoomGovernanceView {
  ownerElectionAt: number | null;
  vote: KickVoteView | null;
  voteCooldownUntil: number;
  lastResult: { id: string; message: string; at: number; outcome: 'passed' | 'rejected' | 'expired' | 'cancelled' } | null;
}

export interface ChatMessage {
  id: string;
  roomCode: string;
  playerId: string | null;
  playerName: string;
  kind: ChatKind;
  content: string;
  duration?: number;
  sound?: { id: string; name: string; category: string; url: string };
  createdAt: number;
}

export interface PlayerSession {
  roomCode: string;
  playerId: string;
  token: string;
  playerName: string;
  role: RoomRole;
}

export interface AccountProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: number;
}

export interface AccountAuthView {
  token: string;
  account: AccountProfile;
  gameSession: PlayerSession | null;
}

export type AccountReviewStatus = 'pending' | 'approved' | 'rejected' | 'disabled';
export interface RegistrationReceipt {
  id: string;
  username: string;
  createdAt: number;
  status: 'pending';
  message: string;
}
export interface AdminAccountView extends AccountProfile {
  status: AccountReviewStatus;
  reviewedAt: number | null;
  reviewedBy: string | null;
  reviewNote: string;
  accessVersion: number;
  accessChangedAt: number | null;
  accessChangedBy: string | null;
  accessNote: string;
  credentialChangedAt: number | null;
  credentialChangedBy: string | null;
}
export interface AdminAccountList {
  items: AdminAccountView[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<AccountReviewStatus, number>;
}

export interface MusicTrack {
  playbackGain?: number;
  id: string;
  name: string;
  url: string;
  mimeType: string;
  size: number;
  createdAt: number;
}

export interface TableBackground {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  size: number;
  createdAt: number;
}

export type VoiceSignal =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'candidate'; candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null };

export interface GameAction {
  type: 'fold' | 'check' | 'call' | 'raise' | 'allin';
  amount?: number;
}

export interface GameActionNotice {
  id: string;
  playerId: string;
  action: GameAction['type'];
}

export interface SoundClip {
  id: string;
  name: string;
  category: string;
  url: string;
  duration: number;
  enabled: boolean;
  source: string;
  builtIn: boolean;
  createdAt: number;
}
export interface SoundClipSettings {
  enabled: boolean;
  userCooldownSeconds: number;
  roomCooldownSeconds: number;
}
export interface SoundClipLibrary {
  items: SoundClip[];
  settings: SoundClipSettings;
}
export interface SoundCooldown {
  serverNow: number;
  userUntil: number;
  roomUntil: number;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  canRaise: boolean;
  canAllIn: boolean;
  toCall: number;
  callAmount: number;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export interface AdminRoomSummary {
  code: string;
  name: string;
  status: RoomView['status'];
  players: number;
  maxPlayers: number;
  visibility: RoomVisibility;
  spectators: number;
  connected: number;
  handNumber: number;
  createdAt: number;
}

export interface RoomListItem {
  code: string;
  name: string;
  status: RoomView['status'];
  visibility: RoomVisibility;
  players: number;
  maxPlayers: number;
  spectators: number;
  createdAt: number;
}
