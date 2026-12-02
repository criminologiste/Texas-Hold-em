import { useEffect, useRef, useState } from 'react';
import { History, Play, RefreshCw, X } from 'lucide-react';
import type { HandRecordView, PlayerSession, ShowdownView } from '../../shared/types';
import { api } from '../lib/api';
import { PlayingCard } from './PlayingCard';

export function HandHistory({ session, version, onClose, onReplay }: { session: PlayerSession; version: number; onClose: () => void; onReplay: (view: ShowdownView) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [records, setRecords] = useState<HandRecordView[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void api<HandRecordView[]>('/api/rooms/history', { headers: { Authorization: `Bearer ${session.token}` }, signal: controller.signal }).then((items) => { setRecords(items); setActiveId((id) => items.some((record) => record.id === id) ? id : items[0]?.id ?? null); }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session.token, version, attempt]);
  const selected = records.find((record) => record.id === activeId);
  return <dialog ref={dialog} className="history-dialog" aria-labelledby="history-title" onCancel={onClose}>
    <header><div><History size={20} /><h2 id="history-title">牌局记录</h2></div><button className="icon-button" onClick={onClose} aria-label="关闭牌局记录"><X size={20} /></button></header>
    <p className="history-scope">本房间最近 50 手 · 可跨设备查看，房间关闭后清空</p>
    {error ? <p className="history-error">{error}<button className="secondary" onClick={() => setAttempt((value) => value + 1)}><RefreshCw size={14} />重试</button></p> : !selected ? <p className="history-empty">{loading ? '读取牌局记录…' : '还没有结束的手牌，结算后会记录在这里。'}</p> : <div className="history-layout">
      <nav className="history-list" aria-label="选择手牌记录">{records.map((record) => <button key={record.id} aria-pressed={record.id === activeId} onClick={() => setActiveId(record.id)}><strong>第 {record.handNumber} 手</strong><span>{new Date(record.endedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} · {record.showdown ? '摊牌' : '弃牌结束'}</span><b>底池 {record.pot.toLocaleString()}</b></button>)}</nav>
      <article className="history-detail"><header><h3>第 {selected.handNumber} 手 · {selected.showdown ? '比牌结果' : '无需比牌'}</h3>{selected.showdown && <button className="primary" onClick={() => onReplay(selected.showdown!)}><Play size={14} />重播比牌</button>}</header>
        <div className="history-board"><span>公共牌</span>{selected.community.length ? selected.community.map((card) => <PlayingCard card={card} compact key={card} />) : <small>翻牌前结束</small>}</div>
        <div className="history-players">{selected.players.map((player) => <div className="history-player" key={player.id}><span className="comparison-avatar">{player.avatarUrl ? <img src={player.avatarUrl} alt="" /> : player.name.slice(0, 1)}</span><div><strong>{player.name}</strong><span>{player.disposition === 'folded' ? '已弃牌 · 不参与比较' : player.disposition === 'uncontested' ? '其他玩家弃牌' : selected.showdown?.players.find((entry) => entry.id === player.id)?.description}</span></div><div className="history-hole">{player.cards.map((card, index) => <PlayingCard card={card} compact key={index} />)}</div><b className={player.won > 0 ? 'won' : ''}>{player.won > 0 ? `+${player.won.toLocaleString()}` : '—'}</b></div>)}</div>
        {selected.showdown ? selected.showdown.pots.map((pot) => <section className="history-pot" key={pot.potIndex}><strong>{pot.name} · {pot.amount.toLocaleString()}</strong><p>{pot.reason}</p>{pot.awards.map((award) => <span key={award.playerId}>{selected.players.find((player) => player.id === award.playerId)?.name} +{award.amount.toLocaleString()} </span>)}</section>) : <p className="history-uncontested">其他玩家均已弃牌，剩余玩家直接收池。未公开的手牌不作牌型比较。</p>}
        <p className="history-privacy">仅显示你的手牌和已公开的牌，其他玩家未公开的弃牌保持隐藏。</p>
      </article>
    </div>}
  </dialog>;
}
