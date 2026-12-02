import { useEffect, useRef, useState } from 'react';
import type { AdminAccountView } from '../../shared/types';
import { api, jsonBody } from '../lib/api';

export function ResetPasswordDialog({ account, token, onClose, onSaved }: { account: AdminAccountView; token: string; onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState(''), [repeat, setRepeat] = useState('');
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false), [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy || saved || password !== repeat || password.length < 8) return;
    setBusy(true); setError('');
    try { await api(`/api/admin/accounts/${account.id}/password`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: jsonBody({ password, expectedVersion: account.accessVersion }) }); setSaved(true); setVisible(true); onSaved(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '重置失败'); }
    finally { setBusy(false); }
  }
  return <dialog ref={ref} className="confirm-dialog reset-password-dialog" aria-label={`重置 ${account.username} 的密码`} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <h2>{saved ? '密码已重置' : '重置用户密码'}</h2><p><strong>{account.username}</strong> · {account.displayName}</p>
    {saved ? <><p>旧密码和旧登录已失效。请将新密码交给用户；关闭后无法再次查看。</p><label><span>本次新密码</span><input aria-label="本次新密码" readOnly value={password} /></label><div className="confirm-actions"><button className="secondary" onClick={() => { void navigator.clipboard.writeText(password).then(() => setCopied(true)).catch(() => setError('复制失败，请选中新密码手动复制')); }}>{copied ? '已复制' : '复制新密码'}</button><button className="primary" onClick={onClose}>完成</button></div></> : <form onSubmit={submit}>
      <p>重置后该用户会退出当前牌桌，所有设备需重新登录。重置不会改变审核或禁用状态。</p>
      <label><span>新密码</span><input type={visible ? 'text' : 'password'} aria-label="新密码" autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} required /></label>
      <label><span>再次输入新密码</span><input type={visible ? 'text' : 'password'} autoComplete="new-password" aria-label="再次输入新密码" minLength={8} maxLength={72} value={repeat} onChange={(event) => setRepeat(event.target.value)} disabled={busy} required /></label>
      <div className="password-tools"><label><input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />显示输入</label><button type="button" className="secondary" disabled={busy} onClick={() => { const value = crypto.randomUUID().replaceAll('-', '').slice(0, 20); setPassword(value); setRepeat(value); setVisible(true); }}>生成随机密码</button></div>
      {repeat && password !== repeat && <p className="review-error">两次密码不一致</p>}
      <div className="confirm-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>取消</button><button className="primary" disabled={busy || password.length < 8 || password !== repeat}>{busy ? '正在重置…' : '确认重置密码'}</button></div>
    </form>}
    {error && <p className="review-error" role="alert">{error}</p>}
  </dialog>;
}
