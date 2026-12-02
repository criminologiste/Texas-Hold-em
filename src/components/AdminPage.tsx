import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, LogIn, Music2, RefreshCw, Save, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import type { AdminRoomSummary, AppSettings, MusicTrack } from '../../shared/types';
import { api, jsonBody } from '../lib/api';
import { inferTrackName } from '../lib/media';
import { musicPlaybackGain } from '../lib/music-level';
import { AdminBackgrounds } from './AdminBackgrounds';
import { AdminAccounts } from './AdminAccounts';
import { AdminSoundClips } from './AdminSoundClips';

interface AdminPageProps {
  onError: (message: string) => void;
}

export function AdminPage({ onError }: AdminPageProps) {
  const [token, setToken] = useState(() => sessionStorage.getItem('poker-admin-token') || '');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [rooms, setRooms] = useState<AdminRoomSummary[]>([]);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [uploadQueue, setUploadQueue] = useState<Array<{ id: string; file: File; name: string }>>([]);
  const [uploadStatus, setUploadStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const musicInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async (adminToken: string) => {
    const headers = { Authorization: `Bearer ${adminToken}` };
    try {
      const [nextSettings, nextRooms, nextTracks] = await Promise.all([
        api<AppSettings>('/api/admin/settings', { headers }),
        api<AdminRoomSummary[]>('/api/admin/rooms', { headers }),
        api<MusicTrack[]>('/api/music'),
      ]);
      setSettings(nextSettings);
      setRooms(nextRooms);
      setTracks(nextTracks);
    } catch (error) {
      if ((error as Error).message.includes('失效')) {
        sessionStorage.removeItem('poker-admin-token');
        setToken('');
      }
      onError(error instanceof Error ? error.message : '读取管理数据失败');
    }
  }, [onError]);

  useEffect(() => {
    if (!token) return;
    void load(token);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void api<AdminRoomSummary[]>('/api/admin/rooms', { headers: { Authorization: `Bearer ${token}` } }).then(setRooms).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load, token]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api<{ token: string }>('/api/admin/login', { method: 'POST', body: jsonBody({ username, password }) });
      sessionStorage.setItem('poker-admin-token', result.token);
      setToken(result.token);
      setPassword('');
    } catch (error) {
      onError(error instanceof Error ? error.message : '登录失败');
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      const next = await api<AppSettings>('/api/admin/settings', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: jsonBody(settings),
      });
      setSettings(next);
      onError('设置已保存，摊牌时长从下一次摊牌生效');
    } catch (error) {
      onError(error instanceof Error ? error.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function closeRoom(code: string) {
    if (!window.confirm(`确定关闭房间 ${code}？房间内玩家会被断开。`)) return;
    try {
      await api<void>(`/api/admin/rooms/${code}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      await load(token);
    } catch (error) {
      onError(error instanceof Error ? error.message : '关闭房间失败');
    }
  }

  async function uploadMusic(event: FormEvent) {
    event.preventDefault();
    if (!uploadQueue.length) return onError('请先选择音乐文件');
    setBusy(true);
    const failed: typeof uploadQueue = [];
    let uploaded = 0;
    for (const [index, item] of uploadQueue.entries()) {
      setUploadStatus(`${index + 1}/${uploadQueue.length}`);
      try {
        const playbackGain = await musicPlaybackGain(item.file);
        await api<MusicTrack>('/api/admin/music', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': item.file.type || 'application/octet-stream',
            'X-Track-Name': encodeURIComponent(item.name.trim() || inferTrackName(item.file.name)),
            'X-Playback-Gain': String(playbackGain),
          },
          body: item.file,
        });
        uploaded += 1;
      } catch {
        failed.push(item);
      }
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
    setUploadQueue(failed);
    setUploadStatus('');
    if (!failed.length && musicInput.current) musicInput.current.value = '';
    await load(token);
    onError(failed.length ? `已上传 ${uploaded} 首，${failed.length} 首失败并保留在队列` : `已上传 ${uploaded} 首背景音乐`);
    setBusy(false);
  }

  function selectMusicFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = [...(event.target.files ?? [])].slice(0, 12);
    const supported = selected.filter((file) => ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/webm'].includes(file.type) && file.size <= 20 * 1024 * 1024);
    if (supported.length !== selected.length) onError('已忽略不支持或超过 20MB 的文件');
    setUploadQueue(supported.map((file, index) => ({ id: `${file.name}-${file.lastModified}-${index}`, file, name: inferTrackName(file.name) })));
  }

  async function deleteMusic(track: MusicTrack) {
    if (!window.confirm(`确定删除背景音乐“${track.name}”？`)) return;
    try {
      await api<void>(`/api/admin/music/${track.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      await load(token);
    } catch (error) {
      onError(error instanceof Error ? error.message : '删除音乐失败');
    }
  }

  if (!token) {
    return (
      <main className="admin-login-page">
        <a href="/" className="back-link"><ArrowLeft size={17} /> 返回游戏</a>
        <form className="admin-login" onSubmit={login}>
          <ShieldCheck size={32} />
          <div><h1>管理员登录</h1><p>德州夜局控制台</p></div>
          <label><span>用户名</span><input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" /></label>
          <label><span>密码</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>
          <button className="primary wide" disabled={busy}><LogIn size={18} /> {busy ? '正在验证…' : '登录'}</button>
        </form>
      </main>
    );
  }

  return (
    <main className="admin-page">
      <header className="admin-topbar">
        <div><a href="/" className="icon-button" aria-label="返回游戏" title="返回游戏"><ArrowLeft size={20} /></a><div><h1>牌桌管理</h1><span>全局规则与实时房间</span></div></div>
        <button className="secondary" onClick={() => void load(token)}><RefreshCw size={17} /> 刷新</button>
      </header>

      <div className="admin-content">
        <AdminAccounts token={token} onError={onError} />
        <AdminSoundClips token={token} onError={onError} />
        <AdminBackgrounds token={token} onError={onError} />
        {settings && (
          <form className="settings-section" onSubmit={save}>
            <div className="section-heading"><div><h2>牌局规则</h2><p>牌局参数用于新房间；摊牌展示时长从下一次摊牌生效</p></div><button className="primary" disabled={busy}><Save size={17} /> 保存设置</button></div>
            <div className="settings-grid">
              <NumberSetting label="初始筹码" value={settings.initialStack} min={100} max={10_000_000} onChange={(value) => setSettings({ ...settings, initialStack: value })} />
              <NumberSetting label="小盲" value={settings.smallBlind} min={1} max={1_000_000} onChange={(value) => setSettings({ ...settings, smallBlind: value })} />
              <NumberSetting label="大盲" value={settings.bigBlind} min={2} max={2_000_000} onChange={(value) => setSettings({ ...settings, bigBlind: value })} />
              <NumberSetting label="盲注每隔几手增长（0 关闭）" value={settings.blindIncreaseEveryHands} min={0} max={100} onChange={(value) => setSettings({ ...settings, blindIncreaseEveryHands: value })} />
              <NumberSetting label="每阶段盲注倍率" value={settings.blindMultiplier} min={1} max={5} step={0.1} onChange={(value) => setSettings({ ...settings, blindMultiplier: value })} />
              <NumberSetting label="默认入座人数" value={settings.defaultMaxPlayers} min={2} max={22} onChange={(value) => setSettings({ ...settings, defaultMaxPlayers: value })} />
              <NumberSetting label="操作时间（秒）" value={settings.turnSeconds} min={10} max={180} onChange={(value) => setSettings({ ...settings, turnSeconds: value })} />
              <NumberSetting label="手牌间隔（秒）" value={settings.intermissionSeconds} min={3} max={30} onChange={(value) => setSettings({ ...settings, intermissionSeconds: value })} />
              <NumberSetting label="摊牌展示（秒）" value={settings.showdownSeconds ?? 18} min={12} max={45} onChange={(value) => setSettings({ ...settings, showdownSeconds: value })} />
              <NumberSetting label="最大房间数" value={settings.maxRooms} min={1} max={500} onChange={(value) => setSettings({ ...settings, maxRooms: value })} />
              <NumberSetting label="语音上限（秒）" value={settings.maxVoiceSeconds} min={5} max={60} onChange={(value) => setSettings({ ...settings, maxVoiceSeconds: value })} />
              <label className="setting-field quick-field"><span>快捷消息（每行一条）</span><textarea rows={7} value={settings.quickMessages.join('\n')} onChange={(event) => setSettings({ ...settings, quickMessages: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 12) })} /></label>
            </div>
          </form>
        )}

        <section className="music-section">
          <div className="section-heading"><div><h2>背景音乐</h2><p>{tracks.length} 首可用曲目</p></div></div>
          <form className="music-upload" onSubmit={uploadMusic}>
            <label><span>音频文件（最多同时选择 12 首）</span><input ref={musicInput} type="file" multiple accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm" onChange={selectMusicFiles} /></label>
            <button className="primary" disabled={busy || !uploadQueue.length}><Upload size={17} /> {uploadStatus ? `上传 ${uploadStatus}` : uploadQueue.length ? `上传 ${uploadQueue.length} 首` : '上传音乐'}</button>
          </form>
          {uploadQueue.length > 0 && (
            <div className="music-upload-queue">
              {uploadQueue.map((item) => (
                <div key={item.id}>
                  <Music2 size={16} />
                  <label><span>{item.file.name} · {(item.file.size / 1024 / 1024).toFixed(1)} MB</span><input value={item.name} maxLength={40} onChange={(event) => setUploadQueue((current) => current.map((candidate) => candidate.id === item.id ? { ...candidate, name: event.target.value } : candidate))} aria-label={`${item.file.name}曲目名称`} /></label>
                  <button className="icon-button danger-ghost" type="button" onClick={() => setUploadQueue((current) => current.filter((candidate) => candidate.id !== item.id))} aria-label={`移除 ${item.file.name}`} title="移除"><X size={16} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="music-admin-list">
            {tracks.map((track) => (
              <div key={track.id}><Music2 size={18} /><div><strong>{track.name}</strong><span>{(track.size / 1024 / 1024).toFixed(1)} MB · {new Date(track.createdAt).toLocaleDateString('zh-CN')}</span></div><audio controls preload="none" src={track.url} /><button className="icon-button danger-ghost" onClick={() => void deleteMusic(track)} aria-label={`删除音乐 ${track.name}`} title="删除音乐"><Trash2 size={17} /></button></div>
            ))}
            {!tracks.length && <p className="empty-music">暂无背景音乐</p>}
          </div>
        </section>

        <section className="rooms-section">
          <div className="section-heading"><div><h2>实时房间</h2><p>{rooms.length} 个房间 · {rooms.reduce((sum, room) => sum + room.connected, 0)} 人在线</p></div></div>
          <div className="room-table-wrap">
            <table>
              <thead><tr><th>房间</th><th>状态</th><th>玩家/观战</th><th>手数</th><th>创建时间</th><th aria-label="操作" /></tr></thead>
              <tbody>
                {rooms.map((room) => (
                  <tr key={room.code}>
                    <td><strong>{room.name}</strong><span>{room.code} · {room.visibility === 'private' ? '私人' : '公共'}</span></td>
                    <td><span className={`admin-status ${room.status}`}>{statusName(room.status)}</span></td>
                    <td>{room.players}/{room.maxPlayers} 人 · {room.spectators} 观战</td>
                    <td>{room.handNumber}</td>
                    <td>{new Date(room.createdAt).toLocaleString('zh-CN', { hour12: false })}</td>
                    <td><button className="icon-button danger-ghost" onClick={() => void closeRoom(room.code)} aria-label={`关闭房间 ${room.code}`} title="关闭房间"><Trash2 size={18} /></button></td>
                  </tr>
                ))}
                {!rooms.length && <tr><td colSpan={6} className="empty-row">暂无房间</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

function NumberSetting({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void }) {
  return <label className="setting-field"><span>{label}</span><input type="number" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function statusName(status: AdminRoomSummary['status']) {
  return status === 'playing' ? '进行中' : status === 'finished' ? '已结束' : '等待中';
}
