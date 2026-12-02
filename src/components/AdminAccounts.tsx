import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Clock3, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import type { AccountReviewStatus, AdminAccountList, AdminAccountView } from '../../shared/types';
import { api, jsonBody } from '../lib/api';
import { ConfirmDialog } from './ConfirmDialog';
import { ResetPasswordDialog } from './ResetPasswordDialog';

export function AdminAccounts({ token, onError }: { token: string; onError: (message: string) => void }) {
  const [status, setStatus] = useState<AccountReviewStatus>('pending');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminAccountList | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{ account: AdminAccountView; decision: 'approve' | 'reject' | 'disable' | 'enable' } | null>(null);
  const [note, setNote] = useState('');
  const [resetAccount, setResetAccount] = useState<AdminAccountView | null>(null);
  const refresh = useCallback(() => setReload((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void api<AdminAccountList>(`/api/admin/accounts?status=${status}&q=${encodeURIComponent(query)}&page=${page}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal }).then((result) => { if (!controller.signal.aborted) { setData(result); setError(''); } }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    }, 150);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [token, status, query, page, reload]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden && !busy && !confirmation && !resetAccount) refresh(); }, 10_000);
    return () => window.clearInterval(timer);
  }, [busy, confirmation, resetAccount, refresh]);
  async function decide() {
    if (!confirmation || busy) return;
    setBusy(true);
    try {
      const { account, decision } = confirmation;
      const access = decision === 'disable' || decision === 'enable';
      await api(`/api/admin/accounts/${account.id}/${access ? 'access' : 'review'}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: jsonBody(access ? { enabled: decision === 'enable', expectedVersion: account.accessVersion, note } : { decision, expectedStatus: account.status, note }) });
      onError(decision === 'disable' ? `已禁用 ${account.username}，登录及牌局会话已撤销` : decision === 'enable' ? `已恢复 ${account.username}，请重新登录` : decision === 'approve' ? `已同意 ${account.username} 注册，可正常登录` : `已拒绝 ${account.username} 的申请`);
    } catch (failure) { onError(failure instanceof Error ? failure.message : '审核失败'); }
    finally { setConfirmation(null); setNote(''); setBusy(false); refresh(); }
  }
  const labels: Record<AccountReviewStatus, string> = { pending: '待审核', approved: '已同意', rejected: '已拒绝', disabled: '已禁用' };
  return <section className="account-review-section settings-section" aria-label="注册审核管理">
    <div className="section-heading"><div><h2><ShieldCheck size={20} /> 注册审核与账号管理</h2><p>同意注册后才可使用。禁用会立即撤销登录、牌局和语音权限，之后可恢复。</p></div><button className="secondary" onClick={refresh} disabled={busy}><RefreshCw size={16} />刷新申请</button></div>
    <div className="account-review-toolbar"><div className="review-tabs" role="tablist" aria-label="审核状态">{(['pending', 'approved', 'rejected', 'disabled'] as const).map((value) => <button key={value} role="tab" aria-selected={status === value} onClick={() => { setStatus(value); setPage(1); setData(null); }}>{labels[value]}<span>{data?.counts[value] ?? '—'}</span></button>)}</div><label className="review-search"><Search size={16} /><input aria-label="搜索注册账号" placeholder="搜索用户名或显示名称" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); setData(null); }} /></label></div>
    {error ? <p className="review-error" role="alert">{error}<button onClick={refresh}>重新加载</button></p> : !data ? <p className="review-empty">正在读取注册申请…</p> : !data.items.length ? <p className="review-empty"><Clock3 size={22} />{query ? '没有符合条件的账号' : status === 'pending' ? '暂时没有待审核申请' : `暂无${labels[status]}的账号`}</p> : <div className="account-review-list">{data.items.map((account) => <article className="account-review-row" key={account.id} data-account-id={account.id}>
      <div className="review-identity"><strong>{account.username}<span className={`review-status ${account.status}`}>{labels[account.status]}</span></strong><span>显示名称：{account.displayName}</span><small>申请于 {new Date(account.createdAt).toLocaleString('zh-CN', { hour12: false })}</small>{account.reviewedAt && <small>{account.reviewedBy} · {new Date(account.reviewedAt).toLocaleString('zh-CN', { hour12: false })}</small>}{account.reviewNote && <p>拒绝原因：{account.reviewNote}</p>}{account.accessChangedAt && <small>{account.status === 'disabled' ? '禁用于' : '恢复于'} {new Date(account.accessChangedAt).toLocaleString('zh-CN', { hour12: false })} · {account.accessChangedBy}</small>}{account.accessNote && <p>禁用原因：{account.accessNote}</p>}</div>
      <div className="review-actions">{account.status === 'pending' && <button className="secondary review-reject" disabled={busy} aria-label={`拒绝 ${account.username}`} onClick={() => { setNote(''); setConfirmation({ account, decision: 'reject' }); }}><X size={15} />拒绝</button>}{(account.status === 'pending' || account.status === 'rejected') && <button className="primary" disabled={busy} aria-label={`同意 ${account.username}`} onClick={() => { setNote(''); setConfirmation({ account, decision: 'approve' }); }}><Check size={15} />同意注册</button>}{account.status === 'approved' && <><span className="review-enabled"><Check size={16} />账号已启用</span><button className="secondary review-reject" disabled={busy} aria-label={`禁用 ${account.username}`} onClick={() => { setNote(''); setConfirmation({ account, decision: 'disable' }); }}>禁用账号</button></>}{account.status === 'disabled' && <button className="primary" disabled={busy} aria-label={`恢复 ${account.username}`} onClick={() => { setNote(''); setConfirmation({ account, decision: 'enable' }); }}><Check size={16} />恢复启用</button>}</div>
      <button type="button" className="secondary reset-password-button" aria-label={`重置 ${account.username} 的密码`} onClick={() => setResetAccount(account)}>重置密码</button>
      {account.credentialChangedAt && <small className="credential-audit">密码重置于 {new Date(account.credentialChangedAt).toLocaleString('zh-CN')} · {account.credentialChangedBy}</small>}
    </article>)}</div>}
    {data && data.total > data.pageSize && <div className="review-pagination"><span>共 {data.total} 条 · 第 {data.page}/{Math.ceil(data.total / data.pageSize)} 页</span><button className="icon-button" aria-label="上一页申请" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}><ChevronLeft size={18} /></button><button className="icon-button" aria-label="下一页申请" disabled={data.page * data.pageSize >= data.total} onClick={() => setPage(data.page + 1)}><ChevronRight size={18} /></button></div>}
    {confirmation?.decision === 'approve' && <ConfirmDialog title={`同意 ${confirmation.account.username} 注册？`} message={`显示名称：${confirmation.account.displayName}。确认后该账号即可登录、建房和加入牌局。`} confirmLabel={busy ? '正在保存…' : '确认同意'} onClose={() => { if (!busy) setConfirmation(null); }} onConfirm={() => void decide()} />}
    {confirmation?.decision === 'reject' && <ReviewRejection username={confirmation.account.username} note={note} onNote={setNote} busy={busy} onClose={() => { if (!busy) setConfirmation(null); }} onConfirm={() => void decide()} />}
    {confirmation?.decision === 'disable' && <ReviewRejection disable username={confirmation.account.username} note={note} onNote={setNote} busy={busy} onClose={() => { if (!busy) setConfirmation(null); }} onConfirm={() => void decide()} />}
    {confirmation?.decision === 'enable' && <ConfirmDialog title={`恢复 ${confirmation.account.username} 的账号？`} message="恢复后可以使用原密码重新登录。之前的登录和牌局会话仍然失效，需要重新入席。" confirmLabel={busy ? '正在保存…' : '确认恢复'} onClose={() => { if (!busy) setConfirmation(null); }} onConfirm={() => void decide()} />}
    {resetAccount && <ResetPasswordDialog account={resetAccount} token={token} onClose={() => setResetAccount(null)} onSaved={refresh} />}
  </section>;
}

function ReviewRejection({ username, note, onNote, busy, onClose, onConfirm, disable = false }: { username: string; note: string; onNote: (value: string) => void; busy: boolean; onClose: () => void; onConfirm: () => void; disable?: boolean }) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { if (dialog && !dialog.open) dialog.showModal(); }, [dialog]);
  return <dialog ref={setDialog} className="confirm-dialog review-rejection" aria-labelledby="review-reject-title" onCancel={(event) => { event.preventDefault(); onClose(); }}><h2 id="review-reject-title">{disable ? `禁用 ${username} 的账号？` : `拒绝 ${username} 的申请？`}</h2><p>{disable ? '立即撤销该账号所有登录和语音权限，并按离桌规则退出当前牌局。其他玩家继续游戏；账号资料会保留，之后可恢复启用。' : '该账号将保持不可用，之后仍可重新同意。'}</p><label><span>{disable ? '禁用' : '拒绝'}原因（选填）</span><textarea maxLength={120} rows={3} value={note} onChange={(event) => onNote(event.target.value)} disabled={busy} placeholder="原因会在用户使用正确密码登录时显示" /></label><div className="confirm-actions"><button className="secondary" disabled={busy} onClick={onClose}>取消</button><button className="primary" disabled={busy} onClick={onConfirm}>{busy ? '正在保存…' : disable ? '确认禁用' : '确认拒绝'}</button></div></dialog>;
}
