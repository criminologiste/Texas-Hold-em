import { useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Send, Star, X } from 'lucide-react';
import type { SoundClipLibrary, SoundCooldown } from '../../shared/types';
import { api } from '../lib/api';
import { soundCooldownSeconds } from '../lib/sound-cooldown';
import { NEW_SOUND_NAMES } from '../lib/new-sounds';
import { isPokerClip, readSoundboardPreferences, saveSoundboardPreferences } from '../lib/soundboard-preferences';

export function Soundboard({ cooldown, pending, muted, onClose, onSend, onPreview, onError }: { cooldown: SoundCooldown | null; pending: boolean; muted: boolean; onClose: () => void; onSend: (id: string) => Promise<boolean>; onPreview: (url: string) => Promise<boolean>; onError: (message: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null), sending = useRef(false), alive = useRef(true);
  const [library, setLibrary] = useState<SoundClipLibrary | null>(null), [error, setError] = useState('');
  const [category, setCategory] = useState('打牌'), [now, setNow] = useState(performance.now());
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState(''), [preferences, setPreferences] = useState(readSoundboardPreferences);
  const [sendingId, setSendingId] = useState<string | null>(null), [previewId, setPreviewId] = useState<string | null>(null);
  useEffect(() => { alive.current = true; ref.current?.showModal(); return () => { alive.current = false; }; }, []);
  useEffect(() => { const tick = () => setNow(performance.now()); const timer = setInterval(tick, 200); document.addEventListener('visibilitychange', tick); return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); }; }, []);
  useEffect(() => { const controller = new AbortController(); void api<SoundClipLibrary>('/api/sound-clips', { signal: controller.signal }).then((value) => { setLibrary(value); setError(''); }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); }); return () => controller.abort(); }, [revision]);
  const seconds = soundCooldownSeconds(cooldown, now), remaining = Math.max(seconds.room, seconds.user);
  const categories = ['打牌', '新音效', '收藏', '最近', '全部', '女声'];
  const query = search.trim().toLocaleLowerCase();
  const items = library?.items.filter((item) => (query || category === '全部' || (category === '新音效' ? NEW_SOUND_NAMES.has(item.name) : category === '打牌' ? isPokerClip(item) : category === '收藏' ? preferences.favorites.includes(item.id) : category === '最近' ? preferences.recent.includes(item.id) : item.category.startsWith('女声'))) && `${item.name} ${item.category} ${item.source}`.toLocaleLowerCase().includes(query)) ?? [];
  if (!query && category === '最近') items.sort((a, b) => preferences.recent.indexOf(a.id) - preferences.recent.indexOf(b.id));
  const disabled = pending || !!sendingId || remaining > 0 || !library?.settings.enabled;
  const send = async (id: string) => {
    if (disabled || sending.current) return;
    sending.current = true; setSendingId(id);
    try {
      if (await onSend(id)) {
        const latest = readSoundboardPreferences();
        saveSoundboardPreferences({ ...latest, recent: [id, ...latest.recent.filter((value) => value !== id)].slice(0, 12) });
        if (alive.current) onClose();
      }
    } catch { if (alive.current) onError('发送未成功，请稍后再试'); }
    finally { sending.current = false; if (alive.current) setSendingId(null); }
  };
  const favorite = (id: string) => setPreferences((current) => {
    const next = { ...current, favorites: current.favorites.includes(id) ? current.favorites.filter((value) => value !== id) : [id, ...current.favorites].slice(0, 100) };
    saveSoundboardPreferences(next); return next;
  });
  return <dialog ref={ref} className="soundboard-dialog" aria-label="语音弹幕" onCancel={onClose}>
    <header><div><h2>语音弹幕{library && <small> · {library.items.length} 条</small>}</h2><p>点发送，全桌听见。收藏喜欢的，下次一眼找到。</p></div><button className="icon-button" aria-label="关闭语音弹幕" onClick={onClose}><X size={20} /></button></header>
    <div className="soundboard-status" role="status"><span>{sendingId ? '正在发送…' : library?.settings.enabled === false ? '管理员暂时关闭了语音弹幕' : pending ? '正在连接，请稍候' : remaining > 0 ? '冷却中 · 可以先试听' : '可以发送 · 成功后自动收起'}<small className="soundboard-clocks">全桌等待 {seconds.room} 秒 · 个人冷却 {seconds.user} 秒</small></span><button className="icon-button" aria-label="刷新音效" onClick={() => setRevision((value) => value + 1)}><RefreshCw size={16} /></button></div>
    <input className="soundboard-search" aria-label="搜索语音台词或人物" placeholder="搜索全部台词、人物或电影" value={search} maxLength={50} onChange={(event) => setSearch(event.target.value)} />
    <nav className="soundboard-categories" aria-label="音效分类">{categories.map((value) => <button key={value} type="button" aria-pressed={!query && value === category} onClick={() => { setCategory(value); setSearch(''); }}>{value}</button>)}</nav>
    <div className="soundboard-results">
      {error ? <p role="alert">{error}</p> : !library ? <p>正在加载音效…</p> : !items.length ? <p className="soundboard-empty">{query ? '没有找到，试试人物名或更短的台词。' : category === '收藏' ? '点台词右上角的星星，收藏常用语音。' : category === '最近' ? '成功发送的语音会出现在这里。' : '暂无音效，可请管理员上传原声片段。'}</p> : <div className="soundboard-grid">{items.map((item) => <article key={item.id}>
        <div className="soundboard-card-heading"><strong>{item.name}</strong><button className="soundboard-favorite" aria-label={`${preferences.favorites.includes(item.id) ? '取消收藏' : '收藏'} ${item.name}`} aria-pressed={preferences.favorites.includes(item.id)} onClick={() => favorite(item.id)}><Star size={17} fill={preferences.favorites.includes(item.id) ? 'currentColor' : 'none'} /></button></div>
        <small>{item.category} · {item.duration.toFixed(1)} 秒</small><div className="soundboard-card-actions"><button className="secondary" disabled={muted} aria-label={`试听 ${item.name}`} onClick={() => { setPreviewId(item.id); void onPreview(item.url).then((played) => { if (alive.current && !played) onError('音效暂时无法播放，请稍后再试'); }); }}><Play size={14} />{previewId === item.id ? '再听一次' : '试听'}</button><button className="primary" disabled={disabled} aria-label={`发送 ${item.name}`} onClick={() => { void send(item.id); }}><Send size={14} />{sendingId === item.id ? '发送中' : '发送'}</button></div>
      </article>)}</div>}
    </div>
    {library && <p className="soundboard-help">每人间隔 {library.settings.userCooldownSeconds} 秒 · 全桌间隔至少 {library.settings.roomCooldownSeconds} 秒。试听仅自己可听。{muted && '当前已静音；发送后其他玩家仍可听到。'}</p>}
  </dialog>;
}
