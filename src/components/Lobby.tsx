import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, Camera, Check, Clock3, Gamepad2, Globe2, LockKeyhole, LogIn, LogOut, Plus, RefreshCw, Search, Spade, UserPlus, Users } from 'lucide-react';
import type { AccountAuthView, AccountProfile, AppSettings, PlayerSession, RegistrationReceipt, RoomListItem, RoomVisibility } from '../../shared/types';
import sceneRooftop from '../assets/scenes/scene-rooftop.jpg';
import { apiWithTimeout as api, ApiError, jsonBody } from '../lib/api';
import { SeatCountPicker } from './SeatCountPicker';

interface LobbyProps {
  roomNotice?: string | null;
  onDismissNotice?: () => void;
  accountAuth: AccountAuthView | null;
  onAuth: (auth: AccountAuthView) => void;
  onAccountUpdate: (account: AccountProfile) => void;
  onSession: (session: PlayerSession) => void;
  onLogout: () => void;
  onError: (message: string) => void;
  onSuccess?: (message: string) => void;
}

export function Lobby({ accountAuth, roomNotice, onDismissNotice, onAuth, onAccountUpdate, onSession, onLogout, onError, onSuccess = onError }: LobbyProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [roomMode, setRoomMode] = useState<'create' | 'browse'>('create');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [profileName, setProfileName] = useState(accountAuth?.account.displayName ?? '');
  const [roomName, setRoomName] = useState('好友牌局');
  const [maxPlayers, setMaxPlayers] = useState(6);
  const capacityTouched = useRef(false);
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [roomPassword, setRoomPassword] = useState('');
  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [roomQuery, setRoomQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<'all' | 'available' | 'playing'>('all');
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState('');
  const [roomPasswords, setRoomPasswords] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const requestBusy = useRef(false);
  const roomFetch = useRef<AbortController | null>(null);
  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const [roomError, setRoomError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [application, setApplication] = useState<string>(() => sessionStorage.getItem('poker-pending-username') || '');
  const [applicationRejected, setApplicationRejected] = useState(() => sessionStorage.getItem('poker-registration-rejected') === 'true');
  const avatarInput = useRef<HTMLInputElement>(null);
  const loadRooms = useCallback(async () => {
    if (roomFetch.current) return;
    const controller = new AbortController(); roomFetch.current = controller;
    try {
      const next = await api<RoomListItem[]>('/api/rooms', { signal: controller.signal, headers: { Authorization: `Bearer ${accountAuth?.token}` } });
      if (controller.signal.aborted) return;
      setRooms(next);
      setRoomsError('');
    } catch {
      if (!controller.signal.aborted) setRoomsError('房间列表暂时无法加载');
    } finally {
      if (roomFetch.current === controller) { roomFetch.current = null; setRoomsLoading(false); }
    }
  }, [accountAuth?.token]);
  const visibleRooms = rooms.filter((room) => {
    const matchesQuery = `${room.name} ${room.code}`.toLocaleLowerCase().includes(roomQuery.trim().toLocaleLowerCase());
    return matchesQuery && (roomFilter === 'all' || (roomFilter === 'playing' ? room.status === 'playing' : room.status !== 'playing' && room.players < room.maxPlayers));
  });

  useEffect(() => setProfileName(accountAuth?.account.displayName ?? ''), [accountAuth?.account.displayName]);
  useEffect(() => {
    if (!accountAuth) return;
    void api<AppSettings>('/api/config').then((settings) => { if (!capacityTouched.current) setMaxPlayers(settings.defaultMaxPlayers); }).catch(() => undefined);
  }, [accountAuth?.account.id]);
  useEffect(() => {
    if (!accountAuth) return;
    void loadRooms();
    const timer = window.setInterval(() => { if (!document.hidden) void loadRooms(); }, 4_000);
    return () => { window.clearInterval(timer); roomFetch.current?.abort(); roomFetch.current = null; };
  }, [accountAuth, loadRooms]);

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    if (requestBusy.current) return;
    requestBusy.current = true;
    setBusy(true);
    setAuthMessage('');
    try {
      if (authMode === 'register') {
        const receipt = await api<RegistrationReceipt>('/api/account/register', { method: 'POST', headers: { 'X-Registration-Flow': 'approval' }, body: jsonBody({ username, password, displayName }) });
        setApplication(receipt.username);
        setApplicationRejected(false); sessionStorage.removeItem('poker-registration-rejected');
        sessionStorage.setItem('poker-pending-username', receipt.username);
        setAuthMode('login');
      } else {
        const auth = await api<AccountAuthView>('/api/account/login', { method: 'POST', body: jsonBody({ username, password }) });
        sessionStorage.removeItem('poker-pending-username'); sessionStorage.removeItem('poker-registration-rejected'); setApplication(''); onAuth(auth);
      }
      setPassword('');
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : '账号操作失败');
      if (error instanceof ApiError && ['ACCOUNT_PENDING', 'ACCOUNT_REJECTED'].includes(error.code ?? '')) {
        setApplication(username.trim()); sessionStorage.setItem('poker-pending-username', username.trim());
        setApplicationRejected(error.code === 'ACCOUNT_REJECTED'); sessionStorage.setItem('poker-registration-rejected', String(error.code === 'ACCOUNT_REJECTED'));
      }
    } finally {
      requestBusy.current = false;
      setBusy(false);
    }
  }

  async function submitRoom(event: FormEvent) {
    event.preventDefault();
    if (!accountAuth || requestBusy.current) return;
    requestBusy.current = true; setRoomError('');
    setBusy(true);
    try {
      const headers = { Authorization: `Bearer ${accountAuth.token}` };
      const session = await api<PlayerSession>('/api/rooms', {
        method: 'POST',
        headers,
        body: jsonBody({ name: roomName, maxPlayers, visibility, password: visibility === 'private' ? roomPassword : undefined }),
      });
      onSession(session);
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : '创建房间失败，请稍后重试');
    } finally {
      requestBusy.current = false;
      setBusy(false);
    }
  }

  async function joinListedRoom(room: RoomListItem) {
    if (!accountAuth || requestBusy.current) return;
    requestBusy.current = true; setJoiningCode(room.code); setRoomError('');
    setBusy(true);
    try {
      const session = await api<PlayerSession>('/api/rooms/join', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountAuth.token}` },
        body: jsonBody({ code: room.code, password: room.visibility === 'private' ? roomPasswords[room.code] : undefined }),
      });
      onSession(session);
    } catch (error) {
      setRoomError(`${room.name}：${error instanceof Error ? error.message : '进入房间失败，请稍后重试'}`);
    } finally {
      requestBusy.current = false; setJoiningCode(null);
      setBusy(false);
    }
  }

  async function saveProfile() {
    if (!accountAuth || requestBusy.current || profileName.trim() === accountAuth.account.displayName) return;
    requestBusy.current = true;
    setBusy(true);
    try {
      const account = await api<AccountProfile>('/api/account/profile', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accountAuth.token}` },
        body: jsonBody({ displayName: profileName }),
      });
      onAccountUpdate(account);
      onSuccess('显示名称已更新');
    } catch (error) {
      onError(error instanceof Error ? error.message : '更新失败');
    } finally {
      requestBusy.current = false;
      setBusy(false);
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !accountAuth || requestBusy.current) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      return onError('头像仅支持 2MB 内的 JPG、PNG 或 WebP');
    }
    requestBusy.current = true; setBusy(true);
    try {
      const account = await api<AccountProfile>('/api/account/avatar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountAuth.token}`, 'Content-Type': file.type },
        body: file,
      });
      onAccountUpdate(account);
      onSuccess('头像已更新');
    } catch (error) {
      onError(error instanceof Error ? error.message : '头像上传失败');
    } finally {
      requestBusy.current = false;
      setBusy(false);
    }
  }

  return (
    <main className={`lobby-page ${accountAuth ? 'has-account' : 'auth-page'}`}>
      <div className="lobby-texture" style={{ backgroundImage: `url(${sceneRooftop})` }} aria-hidden="true" />
      <header className="brand-lockup">
        <div className="brand-mark" aria-hidden="true"><Spade size={29} fill="currentColor" /></div>
        <div><h1>德州夜局</h1><p>NIGHT TABLE / POKER</p></div>
      </header>

      {!accountAuth ? (
        <section className="lobby-panel" aria-label="账号登录">
          {roomNotice && <div className="room-notice" role="alert"><span>{roomNotice}</span><button onClick={onDismissNotice}>知道了</button></div>}
          <div className="lobby-section-title"><span>入席</span><h2>{authMode === 'login' ? '今晚，来一局。' : '认识一下，新牌友。'}</h2></div>
          <div className="mode-switch" role="tablist" aria-label="账号操作">
            <button className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')} role="tab" aria-selected={authMode === 'login'}><LogIn size={17} /> 登录</button>
            <button className={authMode === 'register' ? 'active' : ''} onClick={() => setAuthMode('register')} role="tab" aria-selected={authMode === 'register'}><UserPlus size={17} /> 注册</button>
          </div>
          {application && (!username || username.trim().toLocaleLowerCase() === application.toLocaleLowerCase()) && <div className="registration-notice" role="status"><Clock3 size={21} /><div><strong>{applicationRejected ? '注册申请未获通过' : '申请已提交，等待管理员同意'}</strong><p>用户名：{application}。{applicationRejected ? '请联系管理员处理，账号暂不可用。' : '审核通过后，请使用原用户名和密码登录。'}</p></div></div>}
          {authMessage && <p className="auth-inline-error" role="alert">{authMessage}</p>}
          <form onSubmit={submitAuth}>
            <label><span>用户名</span><input value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={20} autoComplete="username" placeholder="3–20 位文字、数字或下划线" /></label>
            {authMode === 'register' && <label><span>显示名称</span><input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={12} autoComplete="nickname" placeholder="牌桌上显示的名字" /></label>}
            <label><span>密码</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={authMode === 'register' ? 8 : 1} maxLength={72} autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} placeholder={authMode === 'register' ? '至少 8 位' : '输入密码'} /></label>
            <button className="primary wide" disabled={busy || username.trim().length < 3 || password.length < (authMode === 'register' ? 8 : 1) || (authMode === 'register' && !displayName.trim())}>
              {authMode === 'register' ? <UserPlus size={18} /> : <LogIn size={18} />} {busy ? '请稍候…' : authMode === 'register' ? '提交注册申请' : '登录并继续'}
            </button>
            {authMode === 'register' && <p className="registration-help">提交后需管理员同意，账号才会启用。</p>}
          </form>
        </section>
      ) : (
        <section className="lobby-panel account-lobby" aria-label="进入牌桌">
          {roomNotice && <div className="room-notice" role="alert"><span>{roomNotice}</span><button onClick={onDismissNotice}>知道了</button></div>}
          <div className="account-strip">
            <div className="profile-avatar">
              {accountAuth.account.avatarUrl ? <img src={accountAuth.account.avatarUrl} alt={`${accountAuth.account.displayName}头像`} /> : <span>{accountAuth.account.displayName.slice(0, 1).toUpperCase()}</span>}
              <button className="avatar-edit" onClick={() => avatarInput.current?.click()} aria-label="更换头像" title="更换头像" disabled={busy}><Camera size={14} /></button>
              <input ref={avatarInput} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} />
            </div>
            <label className="profile-name"><span>@{accountAuth.account.username}</span><input value={profileName} maxLength={12} onChange={(event) => setProfileName(event.target.value)} aria-label="显示名称" /></label>
            <button className="icon-button profile-save" onClick={() => void saveProfile()} disabled={busy || !profileName.trim() || profileName.trim() === accountAuth.account.displayName} aria-label="保存显示名称" title="保存名称"><Check size={18} /></button>
            <button className="icon-button danger-ghost" onClick={onLogout} disabled={busy} aria-label="退出账号" title="退出账号"><LogOut size={18} /></button>
          </div>

          <div className="lobby-section-title"><span>THE LOBBY</span><h2>{roomMode === 'create' ? '你的牌桌，你来开场。' : '找一桌，和朋友碰面。'}</h2></div>

          <div className="mode-switch" role="tablist" aria-label="房间操作">
            <button className={roomMode === 'create' ? 'active' : ''} onClick={() => setRoomMode('create')} role="tab" aria-selected={roomMode === 'create'}><Plus size={17} /> 创建房间</button>
            <button className={roomMode === 'browse' ? 'active' : ''} onClick={() => setRoomMode('browse')} role="tab" aria-selected={roomMode === 'browse'}><Users size={17} /> 浏览房间</button>
          </div>
          {roomMode === 'create' ? (
            <form onSubmit={submitRoom}>
              <div className="room-create-fields">
                <label><span>牌桌名称</span><input value={roomName} onChange={(event) => setRoomName(event.target.value)} maxLength={20} placeholder="好友牌局" /></label>
              </div>
              <SeatCountPicker value={maxPlayers} disabled={busy} onChange={(count) => { capacityTouched.current = true; setMaxPlayers(count); }} />
              <div className="room-privacy" role="group" aria-label="房间类型">
                <button type="button" className={visibility === 'public' ? 'active' : ''} onClick={() => setVisibility('public')} aria-pressed={visibility === 'public'}><Globe2 size={16} /> 公共房间</button>
                <button type="button" className={visibility === 'private' ? 'active' : ''} onClick={() => setVisibility('private')} aria-pressed={visibility === 'private'}><LockKeyhole size={16} /> 私人房间</button>
              </div>
              {visibility === 'private' && <label><span>房间密码</span><input type="password" value={roomPassword} onChange={(event) => setRoomPassword(event.target.value)} minLength={4} maxLength={32} autoComplete="new-password" placeholder="至少 4 位" /></label>}
              {roomError && <p className="auth-inline-error" role="alert">{roomError}</p>}
              <button className="primary wide" disabled={busy || !roomName.trim() || (visibility === 'private' && roomPassword.length < 4)}><Gamepad2 size={19} /> {busy ? '正在创建…' : '开一桌'} <ArrowRight size={17} /></button>
            </form>
          ) : (
            <div className="room-browser">
              {roomError && <p className="auth-inline-error" role="alert">{roomError}</p>}
              <div className="room-browser-heading"><label className="room-search"><Search size={17} /><input aria-label="搜索房间" placeholder="搜索房名或房间码" value={roomQuery} onChange={(event) => setRoomQuery(event.target.value)} /></label><button className="icon-button" onClick={() => { setRoomsLoading(true); void loadRooms(); }} disabled={roomsLoading} aria-label="刷新房间列表" title="刷新"><RefreshCw size={17} /></button></div>
              <div className="room-filters" role="group" aria-label="筛选房间">{([{ id: 'all', name: '全部' }, { id: 'available', name: '等待入座' }, { id: 'playing', name: '正在对局' }] as const).map((filter) => <button key={filter.id} aria-pressed={roomFilter === filter.id} onClick={() => setRoomFilter(filter.id)}>{filter.name}</button>)}<span>{visibleRooms.length} 桌</span></div>
              {roomsError && <div className="inline-error" role="alert">{roomsError}<button onClick={() => void loadRooms()}>重试</button></div>}
              <div className="room-list">
                {visibleRooms.map((room) => (
                  <div className="room-list-row" key={room.code}>
                    <span className={`room-visibility ${room.visibility}`}>{room.visibility === 'private' ? <LockKeyhole size={14} /> : <Globe2 size={14} />}</span>
                    <div className="listed-room-info"><strong>{room.name}</strong><span><i className={`status-dot ${room.status}`} />{room.status === 'playing' ? '正在对局' : room.status === 'finished' ? '等待下一场' : '等待开局'} · {room.players}/{room.maxPlayers} 人 · {room.spectators} 观战</span><small>{room.code} · {room.visibility === 'private' ? '私人房间' : '公共房间'}</small></div>
                    {room.visibility === 'private' && <input type="password" value={roomPasswords[room.code] ?? ''} onChange={(event) => setRoomPasswords((current) => ({ ...current, [room.code]: event.target.value }))} maxLength={32} aria-label={`${room.name}房间密码`} placeholder="房间密码" />}
                    <button className="secondary room-join-button" onClick={() => void joinListedRoom(room)} disabled={busy || (room.visibility === 'private' && (roomPasswords[room.code]?.length ?? 0) < 4)}>{joiningCode === room.code ? '正在进入…' : room.status === 'playing' || room.players >= room.maxPlayers ? '观战' : '加入'} <ArrowRight size={15} /></button>
                  </div>
                ))}
                {!visibleRooms.length && !roomsError && <div className="room-list-empty"><Spade size={30} /><strong>{roomsLoading ? '正在寻找牌桌…' : roomQuery || roomFilter !== 'all' ? '没有符合条件的牌桌' : '今晚的第一桌，等你开场'}</strong>{!roomsLoading && !roomQuery && roomFilter === 'all' && <button className="secondary" onClick={() => setRoomMode('create')}><Plus size={16} />创建房间</button>}</div>}
              </div>
            </div>
          )}
          <div className="lobby-notes"><span><Users size={15} /> 好友同局</span><span><LockKeyhole size={15} /> 私人房可加密</span></div>
        </section>
      )}

      <a className="admin-entry" href="/admin" aria-label="管理员登录"><LockKeyhole size={17} /> 管理</a>
    </main>
  );
}
