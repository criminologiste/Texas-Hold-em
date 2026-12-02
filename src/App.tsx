import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { AccountAuthView, AccountProfile, ChatKind, ChatMessage, GameAction, LegalActions, PlayerSession, RoomView } from '../shared/types';
import { AdminPage } from './components/AdminPage';
import { Lobby } from './components/Lobby';
import { PokerTable } from './components/PokerTable';
import { useRealtimeVoice } from './hooks/useRealtimeVoice';
import { useSound } from './hooks/useSound';
import { useActionVoice } from './hooks/useActionVoice';
import type { GameActionNotice } from '../shared/types';
import type { SoundCooldown } from '../shared/types';
import { receiveSoundCooldown } from './lib/sound-cooldown';

const SESSION_KEY = 'friend-poker-session';
const ACCOUNT_KEY = 'friend-poker-account';

function readSession(): PlayerSession | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as PlayerSession | null;
  } catch {
    return null;
  }
}

function readAccount(): AccountAuthView | null {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null') as AccountAuthView | null;
  } catch {
    return null;
  }
}

export default function App() {
  const [accountAuth, setAccountAuthState] = useState<AccountAuthView | null>(readAccount);
  const [session, setSessionState] = useState<PlayerSession | null>(() => readAccount() ? readSession() : null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [legal, setLegal] = useState<LegalActions | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [toast, setToast] = useState<{ message: string; type: 'info' | 'error' } | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [roomNotice, setRoomNotice] = useState<string | null>(null);
  const actionLock = useRef(false);
  const previousRoomRef = useRef<RoomView | null>(null);
  const { muted, setMuted, play } = useSound();
  const actionVoice = useActionVoice(muted);
  const announceAction = actionVoice.announce;
  const stopActionVoice = actionVoice.stop;
  const playSoundClip = actionVoice.playClip;
  const [soundCooldown, setSoundCooldown] = useState<SoundCooldown | null>(null);
  const [soundPending, setSoundPending] = useState(false);
  const soundLock = useRef(false);
  const [receiveSounds, setReceiveSounds] = useState(() => localStorage.getItem('poker-receive-sounds') !== 'false');
  const receiveSoundsRef = useRef(receiveSounds); receiveSoundsRef.current = receiveSounds;
  const changeReceiveSounds = (value: boolean) => { localStorage.setItem('poker-receive-sounds', String(value)); setReceiveSounds(value); if (!value) stopActionVoice(); };

  const notify = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
    window.setTimeout(() => setToast((current) => current?.message === message ? null : current), 2600);
  }, []);
  const voiceError = useCallback((message: string) => notify(message, 'error'), [notify]);
  const adminNotice = useCallback((message: string) => notify(message, message.includes('已') ? 'info' : 'error'), [notify]);
  const voice = useRealtimeVoice(socket, accountAuth?.token, muted, voiceError);

  const setSession = useCallback((next: PlayerSession | null) => {
    if (next) { localStorage.setItem(SESSION_KEY, JSON.stringify(next)); setRoomNotice(null); }
    else localStorage.removeItem(SESSION_KEY);
    setSessionState((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    if (!next) {
      previousRoomRef.current = null;
      setRoom(null);
      setMessages([]);
      setLegal(null);
    }
  }, []);

  const setAccountAuth = useCallback((next: AccountAuthView | null) => {
    if (next) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    else localStorage.removeItem(ACCOUNT_KEY);
    setAccountAuthState(next);
    if (next?.gameSession) setSession(next.gameSession);
    if (!next) setSession(null);
  }, [setSession]);

  const updateAccount = useCallback((account: AccountProfile) => {
    setAccountAuthState((current) => {
      if (!current) return current;
      const next = { ...current, account };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    if (!accountAuth) return;
    const controller = new AbortController();
    const token = accountAuth.token;
    let inFlight = false;
    let initial = true;
    async function validate() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const response = await fetch('/api/account/me', { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, cache: 'no-store' });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setAccountAuth(null); setRoomNotice(body.error || '登录已失效，请重新登录');
        } else if (response.ok && initial) {
          // Restore once; subsequent status checks must not reclaim another device's room.
          initial = false; setAccountAuth(body); setSession(body.gameSession);
        }
      } catch { /* A temporary network failure must not sign out a valid account. */ }
      finally { inFlight = false; }
    }
    void validate();
    const timer = window.setInterval(() => void validate(), 10_000);
    const onFocus = () => void validate();
    window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onFocus);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [accountAuth?.token, setAccountAuth, setSession]);

  useEffect(() => {
    if (!session || location.pathname.startsWith('/admin')) return;
    const socket = io({ auth: { token: session.token }, reconnection: true, reconnectionAttempts: Infinity });
    socketRef.current = socket;
    setSocket(socket);
    const unlock = () => { actionLock.current = false; setActionPending(false); };
    let winTimer: ReturnType<typeof setTimeout> | undefined;
    const heardActions = new Set<string>();
    const heardSounds = new Set<string>();
    socket.on('sound:cooldown', (value: SoundCooldown) => setSoundCooldown((current) => current && current.serverNow > value.serverNow ? current : receiveSoundCooldown(value)));
    socket.on('game:action-performed', (notice: GameActionNotice) => {
      if (heardActions.has(notice.id)) return;
      heardActions.add(notice.id);
      if (heardActions.size > 100) heardActions.delete(heardActions.values().next().value!);
      void announceAction(notice.action);
    });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => { setConnected(false); unlock(); soundLock.current = false; setSoundPending(false); });
    socket.on('room:state', (next: RoomView) => {
      const previous = previousRoomRef.current;
      const nextTurnSeat = next.table?.turnSeat;
      if (nextTurnSeat !== null && nextTurnSeat !== undefined && nextTurnSeat === next.players.find((player) => player.id === next.meId)?.seat && previous?.table?.turnSeat !== nextTurnSeat) play('turn');
      if (next.table?.winners.length && !previous?.table?.winners.length) {
        clearTimeout(winTimer);
        const delay = next.lastShowdown?.handNumber === next.table.handNumber ? Math.max(0, 4500 - (next.serverNow - next.lastShowdown.startedAt)) : 0;
        winTimer = setTimeout(() => play('win'), delay);
      }
      previousRoomRef.current = next;
      setRoom(next);
    });
    socket.on('room:messages', (next: ChatMessage[]) => setMessages(next));
    socket.on('chat:new', (message: ChatMessage) => {
      setMessages((current) => [...current.slice(-99), message]);
      if (message.kind === 'sound' && message.sound && !heardSounds.has(message.id)) {
        heardSounds.add(message.id); if (heardSounds.size > 100) heardSounds.delete(heardSounds.values().next().value!);
        if (receiveSoundsRef.current) void playSoundClip(message.sound.url);
      } else if (message.kind !== 'sound' && message.playerId !== session.playerId) play('message');
    });
    socket.on('game:legal', (next: LegalActions | null) => setLegal(next));
    socket.on('toast', (payload: { type: 'error' | 'info'; message: string }) => notify(payload.message, payload.type));
    socket.on('room:closed', (message: string) => {
      setRoomNotice(message);
      notify(message, 'error');
      setSession(null);
    });
    socket.on('account:disabled', (message: string) => {
      setAccountAuth(null); setRoomNotice(message); notify(message, 'error');
    });
    socket.on('account:session-revoked', (message: string) => {
      setAccountAuth(null); setRoomNotice(message); notify(message, 'error');
    });
    socket.on('connect_error', (error) => {
      if (error.message.includes('失效')) setSession(null);
      notify(error.message || '无法连接服务器', 'error');
    });
    return () => {
      clearTimeout(winTimer);
      stopActionVoice();
      socket.disconnect();
      socketRef.current = null;
      setSoundCooldown(null); soundLock.current = false; setSoundPending(false);
      setSocket(null);
      setConnected(false);
      unlock();
    };
  }, [notify, play, session, setSession, setAccountAuth, announceAction, stopActionVoice, playSoundClip]);

  const sendSound = (clipId: string): Promise<boolean> => {
    const current = socketRef.current;
    if (!current?.connected) { notify('正在重新连接服务器', 'error'); return Promise.resolve(false); }
    if (soundLock.current) return Promise.resolve(false);
    soundLock.current = true; setSoundPending(true);
    return new Promise((resolve) => current.timeout(6000).emit('sound:send', { clipId }, (error: Error | null, result?: { ok: boolean; error?: string; cooldown?: SoundCooldown }) => {
      if (socketRef.current !== current) { resolve(false); return; }
      soundLock.current = false; setSoundPending(false);
      if (result?.cooldown) { const value = result.cooldown; setSoundCooldown((current) => current && current.serverNow > value.serverNow ? current : receiveSoundCooldown(value)); }
      if (error || !result?.ok) notify(result?.error || '发送确认超时，请查看聊天记录', 'error');
      resolve(!error && result?.ok === true);
    }));
  };

  const emit = useCallback((event: string, payload: unknown = {}) => {
    const socket = socketRef.current;
    if (!socket?.connected) return notify('正在重新连接服务器', 'error');
    const isAction = event !== 'chat:send';
    if (isAction && actionLock.current) return;
    if (isAction) { actionLock.current = true; setActionPending(true); }
    socket.timeout(6000).emit(event, payload, (error: Error | null, result?: { ok: boolean; error?: string }) => {
      if (socketRef.current !== socket) return;
      if (isAction) { actionLock.current = false; setActionPending(false); }
      if (error) notify('操作确认超时，请查看牌桌当前状态', 'error');
      else if (!result?.ok) notify(result?.error || '操作未成功', 'error');
      else if (event === 'game:action') play('chips');
    });
  }, [notify, play]);

  const sendChat = useCallback((kind: ChatKind, content: string): Promise<boolean> => {
    const current = socketRef.current;
    if (!current?.connected) { notify('连接恢复后才能发送，文字已保留', 'error'); return Promise.resolve(false); }
    return new Promise((resolve) => current.timeout(6000).emit('chat:send', { kind, content }, (error: Error | null, result?: { ok: boolean; error?: string }) => {
      if (socketRef.current !== current) { resolve(false); return; }
      if (error || !result?.ok) notify(error ? '未收到发送确认，文字已保留；请先查看聊天记录，避免重复发送' : result?.error || '发送失败，文字已保留', 'error');
      resolve(!error && result?.ok === true);
    }));
  }, [notify]);

  const leave = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return notify('正在重新连接服务器', 'error');
    if (actionLock.current) return;
    actionLock.current = true; setActionPending(true);
    socket.timeout(6000).emit('room:leave', {}, (error: Error | null, result?: { ok: boolean; error?: string }) => {
      if (socketRef.current !== socket) return;
      actionLock.current = false; setActionPending(false);
      if (!error && result?.ok) setSession(null);
      else notify(error ? '离桌确认超时，请刷新确认当前房间状态' : result?.error || '离开房间失败', 'error');
    });
  }, [notify, setSession]);

  if (location.pathname.startsWith('/admin')) {
    return <><AdminPage onError={adminNotice} />{toast && <Toast {...toast} />}</>;
  }

  return (
    <>
      {session && room ? (
        <PokerTable
          room={room}
          legal={legal}
          messages={messages}
          session={session}
          voice={voice}
          actionVoice={actionVoice}
          soundCooldown={soundCooldown}
          soundPending={soundPending}
          receiveSounds={receiveSounds}
          setReceiveSounds={changeReceiveSounds}
          onSendSound={sendSound}
          connected={connected}
          actionPending={actionPending}
          muted={muted}
          setMuted={setMuted}
          onAction={(action: GameAction) => emit('game:action', action)}
          onReveal={() => emit('game:reveal')}
          onReady={(ready) => emit('room:ready', { ready })}
          onChat={sendChat}
          onLeave={leave}
          onKick={(targetId) => emit('room:kick', { targetId })}
          onStartVote={(targetId) => emit('room:vote-kick', { targetId })}
          onVote={(voteId, choice) => emit('room:cast-kick-vote', { voteId, choice })}
          onError={notify}
        />
      ) : session ? (
        <main className="loading-screen"><span className="brand-mark">♠</span><p>正在连接牌桌…</p></main>
      ) : (
        <Lobby
          accountAuth={accountAuth}
          roomNotice={roomNotice}
          onDismissNotice={() => setRoomNotice(null)}
          onAuth={setAccountAuth}
          onAccountUpdate={updateAccount}
          onSession={setSession}
          onLogout={() => setAccountAuth(null)}
          onError={(message) => notify(message, 'error')}
          onSuccess={(message) => notify(message, 'info')}
        />
      )}
      {toast && <Toast {...toast} />}
    </>
  );
}

function Toast({ message, type }: { message: string; type: 'info' | 'error' }) {
  return <div className={`toast ${type}`} role="status">{message}</div>;
}
