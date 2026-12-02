import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImagePlus, Trash2, Upload } from 'lucide-react';
import type { TableBackground } from '../../shared/types';
import { api } from '../lib/api';

async function prepareBackground(file: File): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw new Error('请选择 20MB 以内的 JPG、PNG 或 WebP 图片');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width < 320 || bitmap.height < 180) throw new Error('图片至少需要 320×180 像素');
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器无法处理图片');
    context.fillStyle = '#101714';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('图片处理失败')), 'image/webp', .86));
    if (blob.size > 4 * 1024 * 1024) throw new Error('图片压缩后仍超过 4MB，请换一张图片');
    return blob;
  } finally { bitmap.close(); }
}

export function AdminBackgrounds({ token, onError }: { token: string; onError: (message: string) => void }) {
  const [items, setItems] = useState<TableBackground[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void api<TableBackground[]>('/api/backgrounds').then(setItems).catch((error) => onError(error.message)); }, [onError]);
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!files.length || busy) return;
    setBusy(true);
    const failed: File[] = [];
    let succeeded = 0;
    for (const [index, file] of files.entries()) {
      setStatus(`正在处理 ${index + 1}/${files.length} · ${file.name}`);
      try {
        const body = await prepareBackground(file);
        const item = await api<TableBackground>('/api/admin/backgrounds', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': body.type, 'X-Background-Name': encodeURIComponent(file.name.replace(/\.[^.]+$/, '').slice(0, 40)) }, body });
        setItems((current) => [item, ...current]);
        succeeded++;
      } catch (error) { failed.push(file); onError(`${file.name}：${error instanceof Error ? error.message : '上传失败'}`); }
    }
    setFiles(failed);
    if (!failed.length && input.current) input.current.value = '';
    setStatus(`已上传 ${succeeded} 张${failed.length ? `，${failed.length} 张失败，可重新上传` : '，玩家可在「我的牌桌」中选择'}`);
    setBusy(false);
  }
  async function remove(item: TableBackground) {
    if (busy || !window.confirm(`删除背景「${item.name}」？正在使用此背景的玩家将恢复内置背景。`)) return;
    setBusy(true);
    try {
      await api<void>(`/api/admin/backgrounds/${item.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
    } catch (error) { onError(error instanceof Error ? error.message : '删除失败'); }
    finally { setBusy(false); }
  }
  return <section className="background-admin settings-section" aria-label="背景图库管理">
    <div className="section-heading"><div><h2><ImagePlus size={20} /> 背景图库</h2><p>上传自己的照片或插画，让朋友选择喜欢的牌局背景。</p></div><span>{items.length}/100</span></div>
    <form onSubmit={upload} className="background-upload">
      <label><span>选择背景图片（可多选）</span><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(event) => { const selected = [...event.target.files ?? []]; setFiles(selected.slice(0, 8)); setStatus(selected.length > 8 ? '每批最多 8 张，已选取前 8 张' : ''); }} /></label>
      <p>自动缩放至最长边 1920px、压缩后逐张上传；每次接收限速约 750KB/s。支持 JPG / PNG / WebP，原图最大 20MB。</p>
      {files.length > 0 && <div className="background-file-list">{files.map((file, index) => <span key={`${file.name}-${index}`}>{file.name}</span>)}</div>}
      <button className="primary" disabled={busy || !files.length}><Upload size={16} />{busy ? '上传中…' : `上传${files.length ? ` ${files.length} 张背景` : '背景'}`}</button>
      {status && <p role="status">{status}</p>}
    </form>
    <div className="background-library">{items.map((item) => <article key={item.id}><img src={item.url} alt={item.name} loading="lazy" /><div><strong title={item.name}>{item.name}</strong><span>{item.width}×{item.height} · {Math.ceil(item.size / 1024)} KB</span><button className="icon-button danger-ghost" disabled={busy} aria-label={`删除背景 ${item.name}`} onClick={() => void remove(item)}><Trash2 size={16} /></button></div></article>)}</div>
    {!items.length && <p className="muted">还没有自定义背景，上传后会出现在所有玩家的背景选项中。</p>}
  </section>;
}
