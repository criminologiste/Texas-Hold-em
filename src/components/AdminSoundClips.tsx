import { useEffect, useRef, useState } from 'react';
import type { SoundClipLibrary, SoundClipSettings } from '../../shared/types';
import { api, jsonBody } from '../lib/api';
import { decodeSoundFile, prepareSoundUpload } from '../lib/sound-upload';

export function AdminSoundClips({ token, onError }: { token: string; onError: (message: string) => void }) {
  const [library, setLibrary] = useState<SoundClipLibrary | null>(null), [settings, setSettings] = useState<SoundClipSettings | null>(null);
  const [name, setName] = useState(''), [category, setCategory] = useState('自定义'), [source, setSource] = useState('');
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null), [start, setStart] = useState(0), [end, setEnd] = useState(0);
  const [busy, setBusy] = useState(false), [revision, setRevision] = useState(0), [error, setError] = useState('');
  const player = useRef<HTMLAudioElement | null>(null), previewUrl = useRef<string | null>(null);
  useEffect(() => () => { player.current?.pause(); if (previewUrl.current) URL.revokeObjectURL(previewUrl.current); }, []);
  useEffect(() => { const controller = new AbortController(); void api<SoundClipLibrary>('/api/admin/sound-clips', { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }).then((result) => { if (!controller.signal.aborted) { setLibrary(result); setSettings(result.settings); setError(''); } }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); }); return () => controller.abort(); }, [revision, token]);
  const headers = { Authorization: `Bearer ${token}` };
  async function play(url: string) { player.current?.pause(); player.current = new Audio(url); await player.current.play().catch(() => onError('音效暂时无法播放')); }
  async function upload() {
    if (!buffer || busy) return; setBusy(true);
    try {
      const blob = await prepareSoundUpload(buffer, start, end);
      await api('/api/admin/sound-clips', { method: 'POST', headers: { ...headers, 'Content-Type': 'audio/wav', 'X-Sound-Name': encodeURIComponent(name.trim()), 'X-Sound-Category': encodeURIComponent(category.trim()), 'X-Sound-Source': encodeURIComponent(source.trim() || '管理员上传') }, body: blob });
      setBuffer(null); setName(''); setRevision((value) => value + 1); onError('语音音效已上传');
    } catch (failure) { onError(failure instanceof Error ? failure.message : '上传失败'); }
    finally { setBusy(false); }
  }
  async function change(id: string, enabled: boolean) {
    setBusy(true); try { await api(`/api/admin/sound-clips/${id}`, { method: 'PATCH', headers, body: jsonBody({ enabled }) }); setRevision((value) => value + 1); }
    catch (failure) { onError(failure instanceof Error ? failure.message : '操作失败'); } finally { setBusy(false); }
  }
  return <section className="settings-section admin-sound-clips" aria-label="语音弹幕管理"><h2>语音弹幕与原声音效</h2><p>支持 0.3–20 秒完整台词，上传时自动平衡音量与柔化边缘。请保留句首、尾音，试听确认后再上传。</p>
    {error && <p role="alert">{error}<button type="button" onClick={() => setRevision((value) => value + 1)}>重试</button></p>}
    {settings && <div className="sound-admin-settings"><label><input type="checkbox" aria-label="允许语音弹幕" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />允许语音弹幕</label><label>个人冷却（秒）<input type="number" aria-label="个人语音弹幕冷却秒数" min={10} max={120} value={settings.userCooldownSeconds} onChange={(event) => setSettings({ ...settings, userCooldownSeconds: Number(event.target.value) })} /></label><label>房间间隔（秒）<input type="number" aria-label="房间语音弹幕间隔秒数" min={3} max={30} value={settings.roomCooldownSeconds} onChange={(event) => setSettings({ ...settings, roomCooldownSeconds: Number(event.target.value) })} /></label><button className="primary" type="button" disabled={busy} onClick={() => { setBusy(true); void api('/api/admin/sound-clips/settings', { method: 'PUT', headers, body: jsonBody(settings) }).then(() => { onError('语音弹幕频率已保存'); setRevision((value) => value + 1); }).catch((failure) => onError(failure.message)).finally(() => setBusy(false)); }}>保存语音弹幕设置</button></div>}
    <div className="sound-upload-form"><label>选择原声素材<input type="file" accept="audio/*" aria-label="选择原声音效" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; setBusy(true); void decodeSoundFile(file).then((decoded) => { setBuffer(decoded); setStart(0); setEnd(Math.min(20, decoded.duration)); setName(file.name.replace(/\.[^.]+$/, '').slice(0, 30)); }).catch((failure) => onError(failure.message)).finally(() => setBusy(false)); }} /></label>
    {buffer && <><label>台词名称<input aria-label="音效台词名称" value={name} maxLength={30} onChange={(event) => setName(event.target.value)} /></label><label>分类<input aria-label="音效分类" list="sound-categories" value={category} maxLength={20} onChange={(event) => setCategory(event.target.value)} /><datalist id="sound-categories"><option value="法国赌神" /><option value="周星驰" /><option value="周润发" /><option value="互动音效" /></datalist></label><label>来源备注<input aria-label="音效来源备注" value={source} maxLength={160} onChange={(event) => setSource(event.target.value)} placeholder="电影名称、片段链接或自己的录音" /></label><div className="sound-trim"><label>开始秒数<input type="number" aria-label="音效开始秒数" min={0} max={buffer.duration} step={.1} value={start} onChange={(event) => setStart(Number(event.target.value))} /></label><label>结束秒数<input type="number" aria-label="音效结束秒数" min={0} max={buffer.duration} step={.1} value={end} onChange={(event) => setEnd(Number(event.target.value))} /></label><small>原素材 {buffer.duration.toFixed(1)} 秒 · 选中 {(end - start).toFixed(1)} 秒</small></div><div className="sound-upload-actions"><button className="secondary" type="button" disabled={busy} onClick={() => { void prepareSoundUpload(buffer, start, end).then((blob) => { if (previewUrl.current) URL.revokeObjectURL(previewUrl.current); previewUrl.current = URL.createObjectURL(blob); return play(previewUrl.current); }).catch((failure) => onError(failure.message)); }}>试听裁剪</button><button className="primary" type="button" disabled={busy || !name.trim() || !category.trim()} onClick={() => void upload()}>{busy ? '正在处理…' : '上传原声音效'}</button></div></>}
    </div>
    <div className="sound-admin-list">{library?.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong><small>{item.category} · {item.duration.toFixed(1)} 秒 · {item.enabled ? '已启用' : '已停用'}{item.builtIn ? ' · 内置' : ''}</small><p>{item.source}</p></div><div className="sound-admin-actions"><button className="secondary" type="button" onClick={() => void play(item.url)}>试听</button><button className="secondary" type="button" disabled={busy} aria-label={`${item.enabled ? '停用' : '启用'}音效 ${item.name}`} onClick={() => void change(item.id, !item.enabled)}>{item.enabled ? '停用' : '启用'}</button>{!item.builtIn && <button className="secondary" type="button" disabled={busy} aria-label={`删除音效 ${item.name}`} onClick={() => { if (!window.confirm(`删除音效“${item.name}”？`)) return; setBusy(true); void api(`/api/admin/sound-clips/${item.id}`, { method: 'DELETE', headers }).then(() => setRevision((value) => value + 1)).catch((failure) => onError(failure.message)).finally(() => setBusy(false)); }}>删除</button>}</div></article>)}</div>
  </section>;
}
