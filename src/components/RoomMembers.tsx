import { useEffect, useRef, useState } from 'react';
import { Crown, Eye, LogOut, ShieldCheck, ThumbsDown, ThumbsUp, Users, X } from 'lucide-react';
import type { KickVoteChoice, RoomView } from '../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

export function RoomMembers({ room, now, disabled, onClose, onKick, onStartVote, onVote }: {
  room: RoomView; now: number; disabled: boolean; onClose: () => void;
  onKick: (targetId: string) => void; onStartVote: (targetId: string) => void;
  onVote: (id: string, choice: KickVoteChoice) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; mode: 'kick' | 'vote' } | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const vote = room.governance?.vote;
  const electionAt = room.governance?.ownerElectionAt;
  const cooldown = Math.max(0, Math.ceil(((room.governance?.voteCooldownUntil ?? 0) - now) / 1000));
  const me = room.players.find((player) => player.id === room.meId && !player.leaving);
  const owner = room.ownerId === room.meId;
  const members = [
    ...room.players.filter((player) => !player.leaving).map((player) => ({ ...player, spectator: false })),
    ...room.spectators.map((spectator) => ({ ...spectator, spectator: true })),
  ];
  const onlinePlayers = room.players.filter((player) => player.connected && !player.leaving);
  const result = room.governance?.lastResult;
  return <>
    <dialog className="members-dialog" ref={ref} aria-labelledby="members-title" onCancel={onClose}>
      <header><div><Users size={21} /><h2 id="members-title">房间成员</h2><span>{members.length} 人</span></div><button className="icon-button" onClick={onClose} aria-label="关闭成员面板" title="关闭"><X size={20} /></button></header>
      <div className="members-content">
        {electionAt != null && <p className="owner-notice"><Crown size={16} />{electionAt > now ? `房主掉线，${Math.ceil((electionAt - now) / 1000)} 秒后自动选举新房主` : '等待在线成员接任房主'}</p>}
        {vote && <section className="kick-vote-panel" aria-label="踢人投票">
          <div className="vote-heading"><strong>投票移出 {vote.targetName}</strong><time>{Math.max(0, Math.ceil((vote.expiresAt - now) / 1000))}s</time></div>
          <p>{vote.initiatorName} 发起 · 需要 {vote.requiredVotes}/{vote.eligibleCount} 票同意</p>
          <div className="vote-counts"><span>同意 <b>{vote.yesVotes}</b></span><span>反对 <b>{vote.noVotes}</b></span></div>
          {vote.canVote ? <div className="vote-buttons"><button className="secondary" disabled={disabled} onClick={() => onVote(vote.id, 'no')}><ThumbsDown size={15} />反对移出</button><button className="primary" disabled={disabled} onClick={() => onVote(vote.id, 'yes')}><ThumbsUp size={15} />同意移出</button></div> : <p className="my-vote">{vote.myVote ? `你已投${vote.myVote === 'yes' ? '同意' : '反对'}票` : vote.targetId === room.meId ? '你是本次投票的目标，不能参与投票' : '你不在本次投票名单中'}</p>}
          <small>投票期间暂停房主直接踢人。</small>
        </section>}
        {!vote && result && <p className="governance-result" role="status">{result.message}</p>}
        {!vote && cooldown > 0 && <p className="vote-cooldown">再次发起投票需等待 {cooldown}s</p>}
        <div className="members-list">{members.map((member) => {
          const self = member.id === room.meId;
          const eligible = onlinePlayers.filter((player) => player.id !== member.id).length;
          const canStart = Boolean(me?.connected && eligible >= 2 && !vote && cooldown === 0);
          return <div className="member-row" key={member.id} data-member-id={member.id}>
            <span className={`member-avatar ${member.connected ? '' : 'offline'}`}>{member.avatarUrl ? <img src={member.avatarUrl} alt="" /> : member.name.slice(0, 1)}</span>
            <div className="member-identity"><strong>{member.name}{self && <small>你</small>}{room.ownerId === member.id && <Crown size={13} aria-label="房主" />}</strong><span>{member.spectator ? <Eye size={11} /> : null}{member.spectator ? '观战' : '牌手'} · {member.connected ? '在线' : '离线'}{room.ownerId === member.id ? ' · 房主' : ''}</span></div>
            {!self && <div className="member-actions">{owner && <button className="member-kick" disabled={disabled || Boolean(vote)} onClick={() => setConfirm({ id: member.id, name: member.name, mode: 'kick' })} aria-label={`移出 ${member.name}`}><LogOut size={13} />移出</button>}{me && <button disabled={disabled || !canStart} title={eligible < 2 ? '至少需要两名其他在线牌手参与' : cooldown > 0 ? '投票冷却中' : '发起踢人投票'} onClick={() => setConfirm({ id: member.id, name: member.name, mode: 'vote' })} aria-label={`投票移出 ${member.name}`}><ShieldCheck size={13} />投票</button>}</div>}
          </div>;
        })}</div>
        <details className="governance-rules"><summary>投票与房主继任规则</summary><p>仅在线牌手参与投票，目标除外；至少两票，且达到投票名单人数的三分之二。每人一票，45 秒内未达门槛则不通过。</p><p>房主掉线保留 30 秒；超时优先由最早入房的在线牌手接任，其次为在线观战者。</p><p>被移出的账号不能重进本房间；已投入的筹码按牌局规则结算，全下手牌仍然有效。</p></details>
      </div>
    </dialog>
    {confirm && <ConfirmDialog title={confirm.mode === 'kick' ? `移出 ${confirm.name}？` : `发起移出 ${confirm.name} 的投票？`} message={confirm.mode === 'kick' ? '对方会离开房间，本房间关闭前不能重新加入。已投入筹码按牌局规则结算。' : '你会自动投同意票。至少需要两票，并达到有资格人数的三分之二。'} confirmLabel={confirm.mode === 'kick' ? '确认移出' : '发起投票'} onClose={() => setConfirm(null)} onConfirm={() => { if (!disabled) { if (confirm.mode === 'kick') onKick(confirm.id); else onStartVote(confirm.id); } setConfirm(null); }} />}
  </>;
}
