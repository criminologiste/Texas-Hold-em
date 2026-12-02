import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AudioLines,
  Check,
  CircleUserRound,
  Clipboard,
  Crown,
  Eye,
  Headphones,
  History,
  ListMusic,
  LogOut,
  MessageCircle,
  Mic,
  MicOff,
  Music2,
  Palette,
  Pause,
  Play,
  RectangleHorizontal,
  Repeat1,
  RotateCcw,
  Settings2,
  Shuffle,
  Sparkles,
  Spade,
  Timer,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { ChatKind, ChatMessage, GameAction, KickVoteChoice, LegalActions, MusicTrack, PlayerSession, PublicPlayer, RoomView, ShowdownView, TableBackground } from '../../shared/types';
import type { RealtimeVoiceControls } from '../hooks/useRealtimeVoice';
import type { ActionVoiceControls } from '../hooks/useActionVoice';
import { ACTION_VOICES, ACTION_CLIPS, ACTION_LABELS, actionVoicePack, actionVoiceStyle, type VoiceAction } from '../lib/action-voices';
import { nextTrackId, type MusicPlaybackMode } from '../lib/media';
import { playerActionEmphasis, playerActionLabel } from '../lib/player-action';
import { ChatPanel } from './ChatPanel';
import { LIVE2D_DEALERS, Live2DDealer, type Live2DDealerId } from './Live2DDealer';
import { PlayingCard } from './PlayingCard';
import { ConfirmDialog } from './ConfirmDialog';
import { RaiseDialog } from './RaiseDialog';
import { RoomMembers } from './RoomMembers';
import { ShowdownPresentation } from './ShowdownPresentation';
import { HandHistory } from './HandHistory';
import { EquityHint } from './EquityHint';
import { AvatarPreview } from './AvatarPreview';
import { Soundboard } from './Soundboard';
import type { SoundCooldown } from '../../shared/types';
import { viewerEquityInput } from '../lib/equity-input';

interface PokerTableProps {
  room: RoomView;
  legal: LegalActions | null;
  messages: ChatMessage[];
  session: PlayerSession;
  voice: RealtimeVoiceControls;
  actionVoice: ActionVoiceControls;
  soundCooldown: SoundCooldown | null;
  soundPending: boolean;
  receiveSounds: boolean;
  setReceiveSounds: (value: boolean) => void;
  onSendSound: (id: string) => Promise<boolean>;
  connected: boolean;
  actionPending: boolean;
  muted: boolean;
  setMuted: (muted: boolean) => void;
  onAction: (action: GameAction) => void;
  onReveal: () => void;
  onReady: (ready: boolean) => void;
  onChat: (kind: ChatKind, content: string) => Promise<boolean>;
  onLeave: () => void;
  onKick: (id: string) => void;
  onStartVote: (id: string) => void;
  onVote: (id: string, choice: KickVoteChoice) => void;
  onError: (message: string) => void;
}

const phaseNames: Record<string, string> = {
  preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', complete: '本手结束', showdown: '摊牌', waiting: '等待开始',
};

const actionNames: Record<string, string> = {
  active: '行动中', folded: '已弃牌', allin: '全下', out: '已出局', sitting: '等待中',
};

type FeltTheme = 'emerald' | 'burgundy' | 'midnight' | 'obsidian';

interface TableAppearance {
  backgroundId: string | null;
  felt: FeltTheme;
  dealer: Live2DDealerId;
  danmaku: boolean;
  musicId: string | null;
  musicVolume: number;
  musicMode: MusicPlaybackMode;
  sceneX: number;
  sceneY: number;
  tableX: number;
  tableY: number;
  tableScale: number;
  feltColor: string;
  equityHints: boolean;
}

const APPEARANCE_KEY = 'friend-poker-appearance';
const feltThemes: Array<{ id: FeltTheme; name: string; color: string }> = [
  { id: 'emerald', name: '松石细呢', color: '#22564b' },
  { id: 'burgundy', name: '赤陶麂绒', color: '#714942' },
  { id: 'midnight', name: '深海织纹', color: '#304e64' },
  { id: 'obsidian', name: '石墨竞赛', color: '#343e40' },
];

export function PokerTable({ room, legal, messages, session, voice, actionVoice, soundCooldown, soundPending, receiveSounds, setReceiveSounds, onSendSound, connected, actionPending, muted, setMuted, onAction, onReveal, onReady, onChat, onLeave, onKick, onStartVote, onVote, onError }: PokerTableProps) {
  const [chatOpen, setChatOpen] = useState(false);
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'table' | 'dealer' | 'sound'>('table');
  const [confirmation, setConfirmation] = useState<'leave' | 'allin' | 'fold' | null>(null);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dismissedShowdown, setDismissedShowdown] = useState<string | null>(null);
  const [replayResult, setReplayResult] = useState<ShowdownView | null>(null);
  const [lastReadAt, setLastReadAt] = useState(Date.now());
  const [landscapeMode, setLandscapeMode] = useState(false);
  const shellRef = useRef<HTMLElement>(null);
  const [compactLandscape, setCompactLandscape] = useState(false);
  const landscapeModeRef = useRef(false);
  const nativeFullscreenRef = useRef(false);
  const [appearance, setAppearance] = useState<TableAppearance>(readAppearance);
  const [clockNow, setClockNow] = useState(Date.now());
  const serverOffset = useMemo(() => (room.serverNow ?? Date.now()) - Date.now(), [room.serverNow]);
  const syncedNow = clockNow + serverOffset;
  const showdownHolding = Boolean(room.lastShowdown && syncedNow < room.lastShowdown.endsAt);
  const automaticShowdown = showdownHolding && room.lastShowdown?.id !== dismissedShowdown ? room.lastShowdown : null;
  const presentation = replayResult ?? (!historyOpen ? automaticShowdown : null);
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setCompactLandscape(width > height && height <= 560);
    });
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [backgrounds, setBackgrounds] = useState<TableBackground[]>([]);
  const [failedBackgrounds, setFailedBackgrounds] = useState<string[]>([]);
  const [backgroundStatus, setBackgroundStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [backgroundReload, setBackgroundReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (document.hidden) return;
      void fetch('/api/backgrounds', { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error('backgrounds');
        return response.json() as Promise<TableBackground[]>;
      }).then((items) => {
        if (controller.signal.aborted) return;
        setBackgrounds(items);
        setBackgroundStatus('ready');
        setAppearance((current) => items.some((item) => item.id === current.backgroundId) ? current : { ...current, backgroundId: items[0]?.id ?? null, sceneX: 50, sceneY: 50 });
      }).catch(() => { if (!controller.signal.aborted) setBackgroundStatus('error'); });
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [appearanceOpen, backgroundReload]);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [dealerFocus, setDealerFocus] = useState(false);
  const [speechActive, setSpeechActive] = useState(false);
  useEffect(() => { const update = (event: Event) => setSpeechActive((event as CustomEvent<boolean>).detail); window.addEventListener('poker:speech-activity', update); return () => window.removeEventListener('poker:speech-activity', update); }, []);
  const [bulletins, setBulletins] = useState<Array<{ message: ChatMessage; lane: number }>>([]);
  const audioRef = useRef<HTMLAudioElement>(null);
  const seenMessagesRef = useRef(new Set<string>());
  const messagesInitializedRef = useRef(false);
  const me = room.players.find((player) => player.id === room.meId);
  const equityInput = appearance.equityHints ? viewerEquityInput(room) : null;
  const anchorSeat = me?.seat ?? room.players[0]?.seat ?? 0;
  const unreadCount = messages.filter((message) => message.kind !== 'system' && message.playerId !== room.meId && message.createdAt > lastReadAt).length;
  useEffect(() => { if (chatOpen) setLastReadAt(Date.now()); }, [chatOpen, messages]);
  useEffect(() => { setConfirmation((current) => current === 'leave' ? current : null); }, [room.table?.handNumber, room.table?.phase, room.table?.turnSeat, room.table?.currentBet]);
  useEffect(() => { setRaiseOpen(false); }, [room.table?.handNumber, room.table?.phase, room.table?.turnSeat, room.table?.currentBet]);

  const positionedPlayers = useMemo(() => {
    const ordered = [...room.players].sort((left, right) => {
      const leftDistance = (left.seat - anchorSeat + room.maxPlayers) % room.maxPlayers;
      const rightDistance = (right.seat - anchorSeat + room.maxPlayers) % room.maxPlayers;
      return leftDistance - rightDistance;
    });
    return ordered.map((player, index) => ({ player, position: index, style: seatStyle(ordered.length, index) }));
  }, [anchorSeat, room.maxPlayers, room.players]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!nativeFullscreenRef.current || document.fullscreenElement || !landscapeModeRef.current) return;
      nativeFullscreenRef.current = false;
      landscapeModeRef.current = false;
      setLandscapeMode(false);
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
  }, [appearance]);

  useEffect(() => {
    document.body.classList.toggle('manual-landscape-active', landscapeMode);
    return () => {
      document.body.classList.remove('manual-landscape-active');
      if (!landscapeMode) return;
      landscapeModeRef.current = false;
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      try { orientation.unlock?.(); } catch { /* Browser-managed orientation. */ }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [landscapeMode]);

  useEffect(() => {
    const syncFullscreen = () => {
      if (document.fullscreenElement || !landscapeModeRef.current) return;
      landscapeModeRef.current = false;
      setLandscapeMode(false);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (!appearanceOpen) return;
    fetch('/api/music').then((response) => response.ok ? response.json() : []).then((value) => {
      const nextTracks = value as MusicTrack[];
      setTracks(nextTracks);
      setAppearance((current) => current.musicId && !nextTracks.some((track) => track.id === current.musicId) ? { ...current, musicId: null } : current);
    }).catch(() => setTracks([]));
  }, [appearanceOpen]);

  useEffect(() => {
    if (!messagesInitializedRef.current) {
      if (!messages.length) return;
      messages.forEach((message) => seenMessagesRef.current.add(message.id));
      messagesInitializedRef.current = true;
      return;
    }
    const incoming = messages.filter((message) => !seenMessagesRef.current.has(message.id));
    incoming.forEach((message) => seenMessagesRef.current.add(message.id));
    const visible = incoming.filter((message) => message.kind !== 'system');
    if (!visible.length) return;
    setBulletins((current) => [...current, ...visible.map((message) => ({ message, lane: hashLane(message.id) }))].slice(-12));
    for (const message of visible) {
      window.setTimeout(() => setBulletins((current) => current.filter((entry) => entry.message.id !== message.id)), 7600);
    }
  }, [messages]);

  useEffect(() => {
    if (!appearanceOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAppearanceOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [appearanceOpen]);

  const secondsLeft = room.table?.turnDeadline
    ? Math.max(0, Math.ceil((room.table.turnDeadline - clockNow) / 1000))
    : null;
  const nextHandSeconds = room.nextHandAt ? Math.max(0, Math.ceil((room.nextHandAt - clockNow) / 1000)) : null;
  const turnPlayer = room.players.find((player) => player.seat === room.table?.turnSeat);
  const readyCount = room.players.filter((player) => player.ready).length;
  const spectatorIndex = room.spectators.findIndex((spectator) => spectator.id === room.meId);
  const selectedDealer = LIVE2D_DEALERS.find((dealer) => dealer.id === appearance.dealer) ?? LIVE2D_DEALERS[0];
  const selectedBackground = backgrounds.find((item) => item.id === appearance.backgroundId && !failedBackgrounds.includes(item.id)) ?? backgrounds.find((item) => !failedBackgrounds.includes(item.id));
  useEffect(() => {
    if (!selectedBackground) return;
    const probe = new Image();
    probe.onerror = () => setFailedBackgrounds((current) => current.includes(selectedBackground.id) ? current : [...current, selectedBackground.id]);
    probe.src = selectedBackground.url;
    return () => { probe.onerror = null; };
  }, [selectedBackground?.id, selectedBackground?.url]);
  const selectedTrack = tracks.find((track) => track.id === appearance.musicId) ?? null;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    const target = Math.max(0, Math.min(1, appearance.musicVolume * (selectedTrack?.playbackGain ?? 1) * (speechActive ? .22 : 1)));
    const from = audio.volume, began = performance.now(), duration = speechActive ? 140 : 650;
    const timer = window.setInterval(() => { const fraction = Math.min(1, (performance.now() - began) / duration); audio.volume = from + (target - from) * fraction; if (fraction === 1) clearInterval(timer); }, 25);
    return () => clearInterval(timer);
  }, [appearance.musicVolume, muted, speechActive, selectedTrack?.playbackGain]);

  function selectTrack(trackId: string) {
    const track = tracks.find((candidate) => candidate.id === trackId) ?? null;
    setAppearance((current) => ({ ...current, musicId: track?.id ?? null }));
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setMusicPlaying(false);
    if (!track) return;
    audio.volume = Math.max(0, Math.min(1, appearance.musicVolume * (track.playbackGain ?? 1) * (speechActive ? .22 : 1)));
    audio.src = track.url;
    audio.load();
    void audio.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false));
  }

  function handleMusicEnded() {
    const nextId = nextTrackId(tracks.map((track) => track.id), appearance.musicId, appearance.musicMode);
    const nextTrack = tracks.find((track) => track.id === nextId);
    const audio = audioRef.current;
    if (!audio || !nextTrack) return setMusicPlaying(false);
    audio.volume = Math.max(0, Math.min(1, appearance.musicVolume * (nextTrack.playbackGain ?? 1) * (speechActive ? .22 : 1)));
    setAppearance((current) => ({ ...current, musicId: nextTrack.id }));
    if (audio.src !== new URL(nextTrack.url, location.href).href) audio.src = nextTrack.url;
    audio.currentTime = 0;
    void audio.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false));
  }

  function toggleMusic() {
    const audio = audioRef.current;
    if (!audio || !selectedTrack) return;
    if (musicPlaying) {
      audio.pause();
      setMusicPlaying(false);
    } else {
      if (audio.src !== new URL(selectedTrack.url, location.href).href) audio.src = selectedTrack.url;
      void audio.play().then(() => setMusicPlaying(true)).catch(() => onError('浏览器暂时无法播放这首音乐'));
    }
  }

  async function copyRoomCode() {
    try {
      await navigator.clipboard.writeText(room.code);
      onError('房间码已复制');
    } catch {
      onError(`房间码：${room.code}`);
    }
  }

  function toggleLandscape() {
    const next = !landscapeModeRef.current;
    landscapeModeRef.current = next;
    setLandscapeMode(next);
    const orientation = screen.orientation as ScreenOrientation & { lock?: (value: 'landscape') => Promise<void>; unlock?: () => void };
    if (next) {
      void (async () => {
        try {
          if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
          nativeFullscreenRef.current = Boolean(document.fullscreenElement);
          await orientation.lock?.('landscape');
        } catch {
          // The rotated in-app layout remains available when the browser blocks orientation locking.
        }
      })();
    } else {
      nativeFullscreenRef.current = false;
      window.setTimeout(() => {
        try {
          orientation.unlock?.();
        } catch {
          // Some mobile browsers expose unlock but reject it outside their native shell.
        }
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      }, 0);
    }
  }

  function resetLayout() {
    setAppearance((current) => ({ ...current, sceneX: 50, sceneY: 50, tableX: 0, tableY: 0, tableScale: 1 }));
  }

  const isMyTurn = Boolean(legal?.canFold);

  return (
    <main
      ref={shellRef}
      className={`game-shell table-theme-${appearance.felt} ${selectedBackground ? 'custom-scene' : ''} ${landscapeMode ? 'manual-landscape' : ''} ${compactLandscape ? 'compact-landscape' : ''}`}
      style={{
        backgroundImage: selectedBackground ? `url(${selectedBackground.url})` : 'none',
        backgroundPosition: `${appearance.sceneX}% ${appearance.sceneY}%`,
        '--table-felt': appearance.feltColor,
        '--table-offset-x': `${appearance.tableX}%`,
        '--table-offset-y': `${appearance.tableY}%`,
        '--table-scale': appearance.tableScale,
      } as CSSProperties}
    >
      <header className="game-topbar">
        <div className="room-identity">
          <span className="mini-logo" title="德州夜局"><Spade size={21} fill="currentColor" /></span>
          <div><strong>{room.name}</strong><button className="room-code" data-room-code={room.code} title="复制房间码" onClick={copyRoomCode}><span className="table-brand">德州夜局 · </span>{room.code} <Clipboard size={13} /></button></div>
        </div>
        <div className="topbar-status">
          <span className={`status-dot ${room.status}`} />
          <span>{room.status === 'playing' ? `第 ${room.table?.handNumber ?? 0} 手 · ${phaseNames[room.table?.phase ?? '']} · ${room.spectators.length} 观战` : room.status === 'finished' ? `比赛结束 · ${room.spectators.length} 观战` : `${room.players.length}/${room.maxPlayers} 人 · ${room.spectators.length} 观战`}</span>
        </div>
        <div className="topbar-actions">
          <button className="icon-button soundboard-entry" onClick={() => setSoundboardOpen(true)} aria-label="打开语音弹幕" title="语音弹幕"><AudioLines size={20} /><span>语音梗</span></button>
          <button className="icon-button members-button" onClick={() => setMembersOpen(true)} aria-label="房间成员与管理" title="成员与房主管理"><Users size={20} /></button>
          <button className={`icon-button ${appearanceOpen ? 'active' : ''}`} onClick={() => setAppearanceOpen((open) => !open)} aria-label="更换牌桌外观" title="牌桌外观" aria-expanded={appearanceOpen}><Palette size={20} /></button>
          <button className={`icon-button voice-room-button ${voice.active ? 'active' : ''}`} onClick={() => voice.active ? voice.leave() : void voice.join()} disabled={voice.joining} aria-label={voice.active ? '退出实时语音' : '加入实时语音'} title={voice.active ? '退出实时语音' : '加入实时语音'}><Headphones size={20} />{voice.active && <small>{voice.peerCount + 1}</small>}</button>
          {voice.active && <button className={`icon-button ${voice.micMuted ? 'danger-ghost' : 'active'}`} onClick={voice.toggleMic} aria-label={voice.micMuted ? '打开麦克风' : '关闭麦克风'} title={voice.micMuted ? '打开麦克风' : '关闭麦克风'}>{voice.micMuted ? <MicOff size={19} /> : <Mic size={19} />}</button>}
          <button className="icon-button" onClick={() => setMuted(!muted)} aria-label={muted ? '开启声音' : '静音'} title={muted ? '开启声音' : '静音'}>{muted ? <VolumeX size={20} /> : <Volume2 size={20} />}</button>
          <button className={`icon-button landscape-button ${landscapeMode ? 'active' : ''}`} onClick={() => void toggleLandscape()} aria-label={landscapeMode ? '退出横屏布局' : '开启横屏布局'} title={landscapeMode ? '退出横屏' : '横屏布局'}><RectangleHorizontal size={20} /></button>
          <button className="icon-button mobile-chat" onClick={() => setChatOpen(!chatOpen)} aria-label="打开聊天" title="聊天"><MessageCircle size={20} />{unreadCount > 0 && !chatOpen && <span className="unread-count">{Math.min(unreadCount, 99)}</span>}</button>
          <button className="icon-button danger-ghost" disabled={actionPending} onClick={() => setConfirmation('leave')} aria-label="退出牌桌" title={actionPending ? '正在确认操作…' : '退出牌桌'}><LogOut size={20} /></button>
        </div>
      </header>

      {soundboardOpen && <Soundboard cooldown={soundCooldown} pending={soundPending || !connected} muted={muted} onClose={() => setSoundboardOpen(false)} onSend={onSendSound} onPreview={(url) => actionVoice.playClip(url, true)} onError={onError} />}
      {appearanceOpen && (
        <>
          <button className="appearance-scrim" aria-label="关闭外观设置" onClick={() => setAppearanceOpen(false)} />
          <aside className="appearance-panel" aria-label="牌桌外观设置">
            <div className="appearance-heading">
              <div><strong>我的牌桌</strong></div>
              <button className="icon-button" onClick={() => setAppearanceOpen(false)} aria-label="关闭" title="关闭"><X size={18} /></button>
            </div>
            <div className="settings-tabs" role="tablist" aria-label="牌桌设置分类">{([{ id: 'table', name: '桌面', icon: Palette }, { id: 'dealer', name: '荷官', icon: CircleUserRound }, { id: 'sound', name: '声音', icon: Music2 }] as const).map(({ id, name, icon: Icon }) => <button key={id} role="tab" aria-selected={settingsTab === id} onClick={() => setSettingsTab(id)}><Icon size={16} />{name}</button>)}</div>
            <div hidden={settingsTab !== 'table'}>
            <div className="appearance-group background-library-picker" role="group" aria-label="背景">
              <span>背景</span>
              {backgrounds.length > 0 && <div className="scene-options uploaded-scenes">{backgrounds.map((item) => <button key={item.id} title={item.name} className={selectedBackground?.id === item.id ? 'active' : ''} aria-pressed={selectedBackground?.id === item.id} onClick={() => { setFailedBackgrounds([]); setAppearance((current) => ({ ...current, backgroundId: item.id, sceneX: 50, sceneY: 50 })); }}><img src={item.url} alt="" loading="lazy" /><span>{item.name}</span>{selectedBackground?.id === item.id && <Check size={14} />}</button>)}</div>}
              {backgroundStatus === 'loading' && !backgrounds.length && <p className="appearance-help" role="status">正在加载背景…</p>}
              {backgroundStatus === 'ready' && !backgrounds.length && <p className="background-empty" role="status">暂无背景，请联系管理员上传。</p>}
              {(backgroundStatus === 'error' || (backgrounds.length > 0 && !selectedBackground)) && <div className="background-retry" role="status"><span>背景暂时无法加载</span><button className="secondary" onClick={() => { setFailedBackgrounds([]); setBackgroundReload((current) => current + 1); }}>重新加载背景</button></div>}
              <small className="appearance-help">由管理员上传，选择后仅改变你的画面。</small>
            </div>
            <div className="appearance-group">
              <span>桌布材质</span>
              <div className="theme-options">
                {feltThemes.map((theme) => (
                  <button key={theme.id} className={appearance.felt === theme.id ? 'active' : ''} onClick={() => setAppearance((current) => ({ ...current, felt: theme.id, feltColor: theme.color }))} aria-pressed={appearance.felt === theme.id}>
                    <i className={`felt-swatch felt-${theme.id}`} style={{ backgroundColor: theme.color }} />
                    <span>{theme.name}</span>
                    {appearance.felt === theme.id && <Check size={14} />}
                  </button>
                ))}
              </div>
            </div>
            </div>
            <div hidden={settingsTab !== 'dealer'} className="appearance-group">
              <span>值台荷官 · {LIVE2D_DEALERS.length} 款</span>
              <button className="secondary" onClick={() => setDealerFocus(true)}>大图欣赏 · {selectedDealer.name}</button>
              <div className="featured-dealers" aria-label="新到荷官">{LIVE2D_DEALERS.filter((dealer) => dealer.style).map((dealer) => <button key={dealer.id} aria-label={dealer.name} aria-pressed={appearance.dealer === dealer.id} onClick={() => setAppearance((current) => ({ ...current, dealer: dealer.id }))}><img src={`/live2d/previews/${dealer.id}.png`} alt="" loading="lazy" /><strong>{dealer.name}</strong><small>{dealer.style}</small>{appearance.dealer === dealer.id && <Check size={14} />}</button>)}</div>
              <div className="dealer-options">
                {LIVE2D_DEALERS.filter((dealer) => !dealer.style).map((dealer) => (
                  <button key={dealer.id} className={appearance.dealer === dealer.id ? 'active' : ''} onClick={() => setAppearance((current) => ({ ...current, dealer: dealer.id }))} aria-pressed={appearance.dealer === dealer.id}>
                    <i style={{ color: dealer.accent }}><CircleUserRound size={23} /></i>
                    <span>{dealer.name}</span>
                    {appearance.dealer === dealer.id && <Check size={14} />}
                  </button>
                ))}
              </div>
            </div>
            <div hidden={settingsTab !== 'table'} className="appearance-group layout-appearance">
              <div className="appearance-group-heading"><span>背景与牌桌布局</span><button className="icon-button" onClick={resetLayout} aria-label="恢复默认布局" title="恢复默认"><RotateCcw size={15} /></button></div>
              <LayoutSlider label="背景左右" value={appearance.sceneX} min={0} max={100} onChange={(sceneX) => setAppearance((current) => ({ ...current, sceneX }))} />
              <LayoutSlider label="背景上下" value={appearance.sceneY} min={0} max={100} onChange={(sceneY) => setAppearance((current) => ({ ...current, sceneY }))} />
              <LayoutSlider label="牌桌左右" value={appearance.tableX} min={-20} max={20} onChange={(tableX) => setAppearance((current) => ({ ...current, tableX }))} />
              <LayoutSlider label="牌桌上下" value={appearance.tableY} min={-18} max={18} onChange={(tableY) => setAppearance((current) => ({ ...current, tableY }))} />
              <LayoutSlider label="牌桌缩放" value={Math.round(appearance.tableScale * 100)} min={75} max={115} onChange={(value) => setAppearance((current) => ({ ...current, tableScale: value / 100 }))} />
              <label className="felt-color-control"><span>自定义桌布颜色</span><input type="color" value={appearance.feltColor} onChange={(event) => setAppearance((current) => ({ ...current, feltColor: event.target.value }))} aria-label="自定义桌布颜色" /></label>
              <label className="appearance-toggle"><span>参考胜率提示</span><input type="checkbox" checked={appearance.equityHints} onChange={(event) => setAppearance((current) => ({ ...current, equityHints: event.target.checked }))} /></label>
            </div>
            <div hidden={settingsTab !== 'sound'} className="appearance-group sound-appearance">
              <label className="appearance-toggle"><span>播放收到的语音弹幕</span><input type="checkbox" checked={receiveSounds} onChange={(event) => setReceiveSounds(event.target.checked)} /></label>
              <span>动作语音</span>
              <label className="appearance-toggle"><span>动作趣味原声</span><input type="checkbox" checked={actionVoice.enabled} onChange={(event) => actionVoice.setEnabled(event.target.checked)} /></label>
              <div className="action-voice-picker"><label><span>语音类型 · {ACTION_VOICES.length} 种</span><select aria-label="动作语音类型" value={actionVoice.style} onChange={(event) => actionVoice.setStyle(actionVoiceStyle(event.target.value))}>{ACTION_VOICES.map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.description}</option>)}</select></label><button type="button" className="secondary" disabled={muted} onClick={() => { void actionVoice.preview().then((played) => { if (!played) onError('语音暂时无法播放，请再试一次'); }); }}><Play size={15} />试听语音</button></div>
              <label className="music-volume"><span>语音音量</span><input aria-label="动作语音音量" type="range" min="0" max="1" step="0.05" value={actionVoice.volume} onChange={(event) => actionVoice.setVolume(Number(event.target.value))} /></label>
              <p className="soundboard-help">五种动作都有原声。台词负责调侃，实际操作以牌桌文字为准。领衔音包包含其他角色助阵，每句来源见下方；使用原片音轨，非 AI 仿声。</p>
              <div className="action-original-coverage">{(Object.keys(ACTION_LABELS) as VoiceAction[]).map((action) => { const clip = ACTION_CLIPS[actionVoicePack(actionVoice.style).clips[action]]; return <button key={action} type="button" className="secondary" aria-label={`试听${ACTION_LABELS[action]}原声`} disabled={muted} onClick={() => { void actionVoice.preview(action).then((played) => { if (!played) onError('语音暂时无法播放，请再试一次'); }); }}><span>{ACTION_LABELS[action]}<Play size={13} /></span><strong>{clip.caption}</strong><small>{clip.speaker}</small></button>; })}</div>
              {muted && <small className="appearance-help">当前已静音，开启声音后可试听。</small>}
              <span>背景音乐</span>
              <div className="music-picker">
                <select value={appearance.musicId ?? ''} onChange={(event) => selectTrack(event.target.value)} aria-label="选择背景音乐">
                  <option value="">关闭背景音乐</option>
                  {tracks.map((track) => <option value={track.id} key={track.id}>{track.name}</option>)}
                </select>
                <button className="icon-button" onClick={toggleMusic} disabled={!selectedTrack} aria-label={musicPlaying ? '暂停背景音乐' : '播放背景音乐'} title={musicPlaying ? '暂停' : '播放'}>{musicPlaying ? <Pause size={17} /> : <Play size={17} />}</button>
              </div>
              <div className="music-modes" role="group" aria-label="背景音乐播放模式">
                <button className={appearance.musicMode === 'single' ? 'active' : ''} onClick={() => setAppearance((current) => ({ ...current, musicMode: 'single' }))} aria-pressed={appearance.musicMode === 'single'} title="单曲循环"><Repeat1 size={15} /><span>单曲</span></button>
                <button className={appearance.musicMode === 'sequence' ? 'active' : ''} onClick={() => setAppearance((current) => ({ ...current, musicMode: 'sequence' }))} aria-pressed={appearance.musicMode === 'sequence'} title="顺序播放"><ListMusic size={15} /><span>顺序</span></button>
                <button className={appearance.musicMode === 'shuffle' ? 'active' : ''} onClick={() => setAppearance((current) => ({ ...current, musicMode: 'shuffle' }))} aria-pressed={appearance.musicMode === 'shuffle'} title="随机播放"><Shuffle size={15} /><span>随机</span></button>
              </div>
              <label className="music-volume"><Music2 size={15} /><input type="range" min="0" max="1" step="0.05" value={appearance.musicVolume} onChange={(event) => setAppearance((current) => ({ ...current, musicVolume: Number(event.target.value) }))} aria-label="背景音乐音量" /></label>
              <label className="appearance-toggle"><span>聊天弹幕</span><input type="checkbox" checked={appearance.danmaku} onChange={(event) => setAppearance((current) => ({ ...current, danmaku: event.target.checked }))} /></label>
            </div>
          </aside>
        </>
      )}

      <div className="game-workspace">
        <section className="table-area" aria-label="德州牌桌">
          <div className="round-strip"><span className={connected ? 'connection-online' : 'connection-offline'}><i />{connected ? room.meRole === 'spectator' ? '观战席' : '已入座' : '正在重连…'}</span><strong>{room.table ? `第 ${room.table.handNumber} 手 · ${phaseNames[room.table.phase]}` : '等待准备'}</strong><span>{room.players.length}/{room.maxPlayers} 人{room.table ? ` · 盲注 ${room.table.smallBlind}/${room.table.bigBlind}` : ''}</span><button className="hand-history-button" aria-label="牌局记录" onClick={() => { if (room.lastShowdown) setDismissedShowdown(room.lastShowdown.id); setReplayResult(null); setHistoryOpen(true); }}><History size={14} />记录</button></div>
          {(room.governance?.vote || room.governance?.ownerElectionAt != null) && <div className="governance-banner" role="status"><span>{room.governance.vote ? `投票移出 ${room.governance.vote.targetName} · 同意 ${room.governance.vote.yesVotes}/${room.governance.vote.requiredVotes}` : `房主离线 · ${Math.max(0, Math.ceil(((room.governance.ownerElectionAt ?? 0) - clockNow) / 1000))}s 后自动继任`}</span><button onClick={() => setMembersOpen(true)}>{room.governance.vote?.canVote ? '参与投票' : '查看成员'}</button></div>}
          <div className={`table-arena ${room.players.length > 8 ? 'crowded-arena' : ''}`}>
          {appearance.danmaku && <DanmakuLayer entries={bulletins} />}
          {room.spectators.length > 0 && (
            <div className="spectator-strip" aria-label={`${room.spectators.length} 人观战`}>
              <Eye size={14} />
              <strong>{room.spectators.length}</strong>
              <span>{room.spectators.slice(0, 3).map((spectator) => spectator.name).join(' · ')}</span>
            </div>
          )}
          <DealerStage dealer={selectedDealer} table={room.table} playerCount={room.players.length} focus={dealerFocus} onFocus={() => setDealerFocus(true)} onCloseFocus={() => setDealerFocus(false)} />
          <div className={`poker-table ${room.players.length > 8 ? 'dense-table' : ''}`}>
            <div className="table-rail" aria-hidden="true" />
            <div className="table-center">
              {room.table ? (
                <>
                  <div className="pot-label"><span>总底池</span><strong>{room.table.pot.toLocaleString()}</strong></div>
                  <div className="community-cards">
                    {Array.from({ length: 5 }, (_, index) => <PlayingCard key={index} card={room.table?.community[index]} />)}
                  </div>
                  {nextHandSeconds !== null && <div className="next-hand">下一手 {nextHandSeconds}s</div>}
                </>
              ) : (
                <div className="waiting-center">
                  <span className="table-wordmark">德州夜局</span><span>等待准备</span>
                  <strong>{readyCount}/{room.players.length}</strong>
                </div>
              )}
            </div>

            {room.players.length <= 8 && positionedPlayers.filter(({ player }) => player.id !== me?.id).map(({ player, position, style }) => (
              <PlayerSeat
                key={player.id}
                player={player}
                position={position}
                style={style}
                isMe={player.id === room.meId}
                isTurn={player.seat === room.table?.turnSeat}
                secondsLeft={player.seat === room.table?.turnSeat ? secondsLeft : null}
                turnSeconds={room.settings.turnSeconds}
                dealer={player.seat === room.table?.buttonSeat}
                blind={player.seat === room.table?.smallBlindSeat ? 'SB' : player.seat === room.table?.bigBlindSeat ? 'BB' : null}
              />
            ))}

          </div>

          {room.players.length > 8 && <div className="seat-gallery" aria-label="在座玩家">{positionedPlayers.filter(({ player }) => player.id !== me?.id).map(({ player, position }) => <PlayerSeat key={player.id} player={player} position={position} style={{}} isMe={false} isTurn={player.seat === room.table?.turnSeat} secondsLeft={player.seat === room.table?.turnSeat ? secondsLeft : null} turnSeconds={room.settings.turnSeconds} dealer={player.seat === room.table?.buttonSeat} blind={player.seat === room.table?.bigBlindSeat ? 'BB' : player.seat === room.table?.smallBlindSeat ? 'SB' : null} />)}</div>}

          {room.table?.winners.length && !presentation ? (
            <div className="winner-banner" role="status">
              <Crown size={21} />
              <span>{winnerText(room)}</span>
            </div>
          ) : null}
          </div>
          <div className={`player-console ${isMyTurn ? 'your-turn' : ''}`}>
          {me && <div className="personal-hand" aria-label="我的手牌">
            <div className="personal-seat"><PlayerSeat player={room.table ? me : { ...me, stack: room.settings.initialStack }} position={0} style={{}} isMe isTurn={isMyTurn} secondsLeft={null} turnSeconds={room.settings.turnSeconds} dealer={me.seat === room.table?.buttonSeat} blind={me.seat === room.table?.bigBlindSeat ? 'BB' : me.seat === room.table?.smallBlindSeat ? 'SB' : null} /></div>
            <div className={`personal-cards ${me.status === 'folded' ? 'folded-hand' : ''}`}>{me.cards.length ? me.cards.map((card, index) => <PlayingCard key={`${card}-${index}`} card={card} />) : <><PlayingCard /><PlayingCard /></>}</div>
            <div className="personal-summary"><span>{room.table ? '我的手牌' : '等待发牌'}</span>{room.handHint && <div className="hand-hint" aria-live="polite"><Sparkles size={12} /><span>{room.handHint}</span></div>}{equityInput && <EquityHint input={equityInput} onDisable={() => setAppearance((current) => ({ ...current, equityHints: false }))} />}</div>
          </div>}
          <div className="decision-area">
          {room.status === 'playing' && <div className={`turn-announcement ${isMyTurn ? 'active' : ''}`}><Timer size={14} /><span>{!connected ? '连接恢复后可继续操作' : actionPending ? '正在确认操作…' : isMyTurn ? '轮到你了' : turnPlayer ? phaseNames[room.table?.phase ?? 'waiting'] : nextHandSeconds !== null ? `下一手 ${nextHandSeconds}s` : '本手已结束'}</span>{isMyTurn && secondsLeft !== null && <strong>{secondsLeft}s</strong>}</div>}
          <fieldset className={`action-dock ${legal?.canFold ? 'betting-actions' : ''}`} disabled={!connected || actionPending}>
            {room.meRole === 'spectator' ? (
              <div className="spectator-dock"><Eye size={19} /><div><strong>观战中</strong><span>{room.status === 'playing' ? '本场结束并有空位后自动入座' : '有空位时自动进入准备席'}</span></div><small>排队 {Math.max(1, spectatorIndex + 1)}</small></div>
            ) : room.status !== 'playing' ? (
              <div className="ready-dock">
                <div><strong>{room.status === 'finished' ? '再来一场' : me!.ready ? '已准备' : '等待开局'}</strong><span>{room.players.length < 2 ? '等待朋友加入' : `${readyCount}/${room.players.length} 已准备`}</span></div>
                <button className={me!.ready ? 'secondary ready-button' : 'primary ready-button'} onClick={() => onReady(!me!.ready)} disabled={!me!.connected || showdownHolding}>
                  <Check size={19} /> {showdownHolding ? `比牌展示 ${Math.max(0, Math.ceil(((room.lastShowdown?.endsAt ?? 0) - syncedNow) / 1000))}s` : me!.ready ? '取消准备' : '准备'}
                </button>
              </div>
            ) : room.table?.phase === 'complete' && !me!.revealed && me!.cards.length === 2 ? (
              <div className="reveal-dock"><span>本手已结算</span><button className="secondary reveal-button" onClick={onReveal}><Eye size={18} /> 展示手牌</button></div>
            ) : legal?.canFold ? (
              <>
                <button className="action-button fold" onClick={() => legal.canCheck ? setConfirmation('fold') : onAction({ type: 'fold' })}>弃牌</button>
                <button className="action-button call" onClick={() => onAction({ type: legal.canCheck ? 'check' : 'call' })}>
                  {legal.canCheck ? '过牌' : `跟注 ${legal.callAmount}`}
                </button>
                {legal.canRaise && <button className="action-button raise" onClick={() => setRaiseOpen(true)} aria-haspopup="dialog">加注</button>}
                {legal.canAllIn && <button className="action-button allin" onClick={() => setConfirmation('allin')}><span>全下</span><strong>{Math.max(0, legal.maxRaiseTo - (me?.committedRound ?? 0)).toLocaleString()}</strong></button>}
              </>
            ) : (
              <div className="waiting-action"><span className="thinking-dots"><i /><i /><i /></span>{turnPlayer ? `等待 ${turnPlayer.name} 操作` : nextHandSeconds !== null ? '正在整理牌桌' : '等待下一轮'}</div>
            )}
          </fieldset>
          </div>
          </div>
          {presentation && <ShowdownPresentation key={`${presentation.id}-${replayResult ? 'replay' : 'live'}`} result={presentation} now={syncedNow} replay={Boolean(replayResult)} onReplay={() => setReplayResult(presentation)} onClose={() => { setDismissedShowdown(presentation.id); setReplayResult(null); }} />}
        </section>

        <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} messages={messages} quickMessages={room.settings.quickMessages} session={session} maxVoiceSeconds={room.settings.maxVoiceSeconds} muted={muted} connected={connected} send={onChat} onOpenSounds={() => setSoundboardOpen(true)} onPlaySound={(url) => actionVoice.playClip(url, true)} onError={onError} />
      </div>
      {raiseOpen && legal?.canRaise && connected && !actionPending && me && <RaiseDialog legal={legal} committed={me.committedRound} stack={me.stack} bigBlind={room.table?.bigBlind ?? room.settings.bigBlind} pot={room.table?.pot ?? 0} currentBet={room.table?.currentBet ?? 0} preflop={room.table?.phase === 'preflop'} onClose={() => setRaiseOpen(false)} onConfirm={(amount) => { onAction({ type: 'raise', amount }); setRaiseOpen(false); }} />}
      {confirmation && <ConfirmDialog title={confirmation === 'leave' ? '离开这张牌桌？' : confirmation === 'allin' ? '确认全下？' : '当前可以过牌'} message={confirmation === 'leave' ? room.meRole === 'spectator' ? '确认退出观战并离开房间？其他玩家不受影响。' : room.status === 'playing' ? me?.status === 'allin' ? '你已全下，离开后这手牌仍会正常结算，其他玩家继续。' : '离开后本手按弃牌处理，已投入的筹码留在底池，其他玩家继续。' : '确认离开房间？再次游玩需要重新加入。' : confirmation === 'allin' ? `本次投入 ${Math.max(0, (legal?.maxRaiseTo ?? 0) - (me?.committedRound ?? 0)).toLocaleString()} 筹码。` : '过牌无需投入筹码，仍要放弃这手牌吗？'} confirmLabel={confirmation === 'leave' ? '确认离桌' : confirmation === 'allin' ? '确认全下' : '仍然弃牌'} onClose={() => setConfirmation(null)} onConfirm={() => { if (confirmation === 'leave') onLeave(); else if (connected && !actionPending && legal?.canFold) onAction({ type: confirmation }); setConfirmation(null); }} />}
      {membersOpen && <RoomMembers room={room} now={clockNow} disabled={!connected || actionPending} onClose={() => setMembersOpen(false)} onKick={onKick} onStartVote={onStartVote} onVote={onVote} />}
      {historyOpen && <HandHistory session={session} version={room.historyVersion} onClose={() => setHistoryOpen(false)} onReplay={(result) => { setHistoryOpen(false); setReplayResult(result); }} />}
      <audio ref={audioRef} loop={appearance.musicMode === 'single'} onEnded={handleMusicEnded} preload="none" />
      <div className="remote-voice-audio" aria-hidden="true">
        {voice.remoteStreams.map((entry) => <RemoteVoiceAudio key={entry.socketId} stream={entry.stream} muted={muted} />)}
      </div>
    </main>
  );
}

function DanmakuLayer({ entries }: { entries: Array<{ message: ChatMessage; lane: number }> }) {
  return (
    <div className="danmaku-layer" aria-live="polite">
      {entries.map(({ message, lane }) => <div key={message.id} className={`lane-${lane} ${message.kind === 'sound' ? 'sound-danmaku' : ''}`}><strong>{message.kind === 'sound' ? '♫ ' : ''}{message.playerName}</strong><span>{message.kind === 'voice' ? '发送了一条语音' : message.content}</span></div>)}
    </div>
  );
}

function RemoteVoiceAudio({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay muted={muted} />;
}

function DealerStage({ dealer, table, playerCount, focus, onFocus, onCloseFocus }: {
  dealer: (typeof LIVE2D_DEALERS)[number];
  table: RoomView['table'];
  playerCount: number;
  focus: boolean;
  onFocus: () => void;
  onCloseFocus: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fullScene, setFullScene] = useState(false);
  useEffect(() => { if (focus) dialog.current?.showModal(); else setFullScene(false); }, [focus]);
  const phase = table?.phase;
  const dealCount = phase === 'preflop'
    ? Math.min(44, playerCount * 2)
    : phase === 'flop'
      ? 3
      : phase === 'turn' || phase === 'river'
        ? 1
        : 0;
  const animationKey = `${table?.handNumber ?? 0}-${phase ?? 'waiting'}-${table?.community.length ?? 0}`;
  const activeTargets = Array.from({ length: playerCount }, (_, index) => {
    const point = seatPoint(playerCount, index);
    return { x: (point.x - 50) * 5.1, y: 85 + point.y * 1.25 };
  });

  return (
    <div className="dealer-stage">
      <div className="dealer-portrait">
        {!focus && <Live2DDealer dealerId={dealer.id} />}
        <span>{dealer.name}</span>
        <button className="dealer-enlarge" aria-label="欣赏荷官大图" title="欣赏荷官大图" onClick={onFocus}><Eye size={15} /></button>
      </div>
      {focus && <dialog ref={dialog} className="dealer-showcase" aria-label="荷官展示" onCancel={onCloseFocus}><header><strong>{dealer.name}</strong><button className="secondary" onClick={() => setFullScene((value) => !value)}>{fullScene ? '人像特写' : '完整立绘'}</button><button className="icon-button" aria-label="关闭荷官展示" onClick={onCloseFocus}><X size={20} /></button></header><Live2DDealer dealerId={dealer.id} showcase={fullScene} /><p>移动指针与荷官互动 · 牌局继续进行</p></dialog>}
      <div className="deal-stream" key={animationKey} aria-hidden="true">
        {Array.from({ length: dealCount }, (_, index) => {
          const boardDeal = phase !== 'preflop';
          const target = boardDeal
            ? { x: (index - (dealCount - 1) / 2) * 34, y: 125 }
            : activeTargets[index % activeTargets.length];
          return <i key={index} style={{ '--deal-x': `${target.x}px`, '--deal-y': `${target.y}px`, '--deal-delay': `${index * 70}ms` } as CSSProperties} />;
        })}
      </div>
    </div>
  );
}

function PlayerSeat({ player, position, style, isMe, isTurn, secondsLeft, turnSeconds, dealer, blind }: {
  player: PublicPlayer;
  position: number;
  style: CSSProperties;
  isMe: boolean;
  isTurn: boolean;
  secondsLeft: number | null;
  turnSeconds: number;
  dealer: boolean;
  blind: string | null;
}) {
  const [preview, setPreview] = useState(false);
  const hue = [...player.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  const emphasizedAction = playerActionEmphasis(player.status, player.lastAction, player.leaving);
  return (
    <div data-player-id={player.id} className={`player-seat dynamic-seat seat-pos-${position} ${isMe ? 'is-me' : ''} ${isTurn ? 'is-turn' : ''} ${!player.connected ? 'offline' : ''} ${player.leaving ? 'leaving' : ''} ${emphasizedAction ? `action-${emphasizedAction}` : ''}`} style={style}>
      {!isMe && <div className="hole-cards">
        {player.cards.map((card, index) => <PlayingCard card={card} compact key={`${card}-${index}`} />)}
      </div>}
      <button type="button" className="player-avatar" aria-label={`查看 ${player.name} 的头像`} title="点击查看头像大图" onClick={() => setPreview(true)} style={{ backgroundColor: `hsl(${hue} 42% 38%)` }}>
        {player.avatarUrl ? <img src={player.avatarUrl} alt={`${player.name}头像`} /> : player.name.slice(0, 1).toUpperCase()}
        {!player.connected && <WifiOff size={14} />}
        {secondsLeft !== null && <span className="turn-ring" style={{ '--progress': `${Math.max(0, Math.min(100, secondsLeft * 100 / turnSeconds))}%` } as CSSProperties} />}
      </button>
      {preview && <AvatarPreview name={player.name} url={player.avatarUrl} onClose={() => setPreview(false)} />}
      <div className="player-info">
        <div className="player-name" title={player.name}>{player.isOwner && <Crown size={12} />}<span>{player.name}</span>{isMe && <small>你</small>}</div>
        <strong>{player.stack.toLocaleString()}</strong>
      </div>
      {dealer && <span className="dealer-chip">D</span>}
      {blind && <span className="blind-chip">{blind}</span>}
      {player.ready && player.status === 'sitting' && !player.cards.length && <span className="seat-ready"><Check size={12} />已准备</span>}
      {secondsLeft !== null && <span className="seat-countdown" aria-label={`${player.name}剩余 ${secondsLeft} 秒`}>{secondsLeft}s</span>}
      {player.committedRound > 0 && <span className="seat-bet">{player.committedRound}</span>}
      {emphasizedAction && <span key={player.lastAction} className="player-action-emphasis" title={player.lastAction ?? ''} aria-label={`${player.name}${playerActionLabel(emphasizedAction)}`}>{playerActionLabel(emphasizedAction)}{player.committedRound > 0 && emphasizedAction !== 'fold' && <b>{player.committedRound.toLocaleString()}</b>}</span>}
      {!emphasizedAction && (player.leaving ? '已离桌' : player.lastAction) && <span className="last-action">{player.leaving ? '已离桌' : player.lastAction}</span>}
      {!emphasizedAction && !player.lastAction && player.status !== 'sitting' && <span className="last-action">{actionNames[player.status]}</span>}
    </div>
  );
}

function winnerText(room: RoomView) {
  const totals = new Map<string, { amount: number; hand: string; name: string }>();
  room.table?.winners.forEach((winner) => {
    const current = totals.get(winner.playerId) || { amount: 0, hand: winner.handName, name: winner.playerName ?? room.players.find((player) => player.id === winner.playerId)?.name ?? '已离桌玩家' };
    current.amount += winner.amount;
    totals.set(winner.playerId, current);
  });
  return [...totals.values()].map((result) => `${result.name} 赢得 ${result.amount} · ${result.hand}`).join('，');
}

function LayoutSlider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <label className="layout-slider"><span>{label}</span><input type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /><output>{value}</output></label>;
}

function seatPoint(count: number, index: number): { x: number; y: number } {
  const presets: Record<number, Array<[number, number]>> = {
    1: [[50, 103]],
    2: [[50, 103], [82, 20]],
    3: [[50, 103], [0, 30], [100, 30]],
    4: [[50, 103], [0, 32], [82, 20], [100, 83]],
    5: [[50, 103], [0, 80], [0, 20], [100, 20], [100, 80]],
    6: [[50, 103], [0, 85], [0, 18], [78, 15], [100, 50], [85, 90]],
  };
  const preset = presets[count]?.[index];
  if (preset) return { x: preset[0], y: preset[1] };
  if (index === 0) return { x: 50, y: 103 };
  const arcOffset = ((index - 1) / (count - 2)) * 230;
  const angle = 120 + arcOffset + (arcOffset > 115 ? 70 : 0);
  const radians = angle * Math.PI / 180;
  return { x: 50 + Math.cos(radians) * 58, y: 50 + Math.sin(radians) * 52 };
}

function seatStyle(count: number, index: number): CSSProperties {
  const point = seatPoint(count, index);
  return { left: `${point.x}%`, top: `${point.y}%`, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)' };
}

function readAppearance(): TableAppearance {
  const fallback: TableAppearance = { backgroundId: null, felt: 'emerald', dealer: 'vert', danmaku: true, musicId: null, musicVolume: 0.35, musicMode: 'sequence', sceneX: 50, sceneY: 50, tableX: 0, tableY: 0, tableScale: 1, feltColor: '#22564b', equityHints: true };
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = JSON.parse(localStorage.getItem(APPEARANCE_KEY) || 'null') as (Partial<TableAppearance> & { theme?: FeltTheme }) | null;
    const storedFelt = stored?.felt ?? stored?.theme;
    const felt = feltThemes.some((option) => option.id === storedFelt) ? storedFelt! : fallback.felt;
    const dealer = LIVE2D_DEALERS.some((option) => option.id === stored?.dealer) ? stored!.dealer! : fallback.dealer;
    return {
      equityHints: typeof stored?.equityHints === 'boolean' ? stored.equityHints : true,
      backgroundId: typeof stored?.backgroundId === 'string' ? stored.backgroundId : null,
      felt,
      dealer,
      danmaku: typeof stored?.danmaku === 'boolean' ? stored.danmaku : fallback.danmaku,
      musicId: typeof stored?.musicId === 'string' ? stored.musicId : null,
      musicVolume: typeof stored?.musicVolume === 'number' && stored.musicVolume >= 0 && stored.musicVolume <= 1 ? stored.musicVolume : fallback.musicVolume,
      musicMode: ['single', 'sequence', 'shuffle'].includes(stored?.musicMode ?? '') ? stored!.musicMode! : fallback.musicMode,
      sceneX: bounded(stored?.sceneX, 0, 100, fallback.sceneX),
      sceneY: bounded(stored?.sceneY, 0, 100, fallback.sceneY),
      tableX: bounded(stored?.tableX, -20, 20, fallback.tableX),
      tableY: bounded(stored?.tableY, -18, 18, fallback.tableY),
      tableScale: bounded(stored?.tableScale, 0.75, 1.15, fallback.tableScale),
      feltColor: typeof stored?.feltColor === 'string' && /^#[0-9a-f]{6}$/i.test(stored.feltColor) && !['#12624b', '#702f39', '#244f66', '#34312a'].includes(stored.feltColor) ? stored.feltColor : feltThemes.find((theme) => theme.id === felt)?.color ?? fallback.feltColor,
    };
  } catch {
    return fallback;
  }
}

function bounded(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

function hashLane(value: string) {
  return [...value].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 5;
}
