import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Crown, RotateCcw, Sparkles, X } from 'lucide-react';
import type { ShowdownView } from '../../shared/types';
import { PlayingCard } from './PlayingCard';

export function ShowdownPresentation({ result, now, replay, onClose, onReplay }: { result: ShowdownView; now: number; replay: boolean; onClose: () => void; onReplay: () => void }) {
  const [potIndex, setPotIndex] = useState(0);
  const [selectedId, setSelectedId] = useState(result.pots[0]?.winnerIds[0] ?? result.players[0]?.id);
  const [replayStart, setReplayStart] = useState<number | null>(replay ? now : null);
  const [reducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const panel = useRef<HTMLElement>(null);
  const elapsed = Math.max(0, now - (replayStart ?? result.startedAt));
  const revealed = reducedMotion || elapsed >= 3200;
  const resolved = reducedMotion || elapsed >= 4500;
  const pot = result.pots[potIndex] ?? result.pots[0];
  const selected = result.players.find((player) => player.id === selectedId) ?? result.players[0];
  const winners = result.players.filter((player) => pot?.winnerIds.includes(player.id));
  const secondsLeft = Math.max(0, Math.ceil((result.endsAt - now) / 1000));
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('keydown', escape); previous?.focus?.({ preventScroll: true }); };
  }, []);
  useLayoutEffect(() => {
    if (reducedMotion || replay || elapsed > 900) return;
    const animations: Animation[] = [];
    panel.current?.querySelectorAll<HTMLElement>('[data-showdown-player]').forEach((target) => {
      const source = document.querySelector<HTMLElement>(`.player-seat[data-player-id="${CSS.escape(target.dataset.showdownPlayer!)}"]`);
      if (!source) return;
      const from = source.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      // Manual landscape already rotates the parent, so transform the offset back.
      let dx = from.x + from.width / 2 - to.x - to.width / 2;
      let dy = from.y + from.height / 2 - to.y - to.height / 2;
      if (target.closest('.manual-landscape') && matchMedia('(orientation: portrait)').matches) [dx, dy] = [dy, -dx];
      animations.push(target.animate([{ transform: `translate(${dx}px, ${dy}px) scale(.48)`, opacity: .25 }, { transform: 'none', opacity: 1 }], { duration: Math.max(150, 650 - elapsed), easing: 'cubic-bezier(.2,.8,.2,1)' }));
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, []);
  if (!pot || !selected) return null;
  return <section ref={panel} tabIndex={-1} className={`showdown-presentation players-${result.players.length} ${resolved ? 'resolved' : 'comparing'} ${replay ? 'is-replay' : ''}`} aria-label={replay ? '回看比牌' : '比牌结果'} style={{ '--compare-columns': Math.min(3, result.players.length) } as CSSProperties}>
    <header className="showdown-heading"><div><Sparkles size={19} /><h2>{replay ? `回看第 ${result.handNumber} 手` : resolved ? '摊牌 · 胜负揭晓' : elapsed < 650 ? '最后的较量' : '摊牌 · 依次亮牌'}</h2></div><button className="icon-button" onClick={onClose} aria-label="关闭比牌展示" title="返回牌桌"><X size={19} /></button></header>
    <div className="showdown-scroll">
      <div className="showdown-board"><div><span>第 {result.handNumber} 手</span><strong>公共牌</strong></div><div className="showdown-board-cards">{result.community.map((card) => <div key={card} className={revealed && selected.bestFive.includes(card) ? 'in-best-five' : ''}><PlayingCard card={card} /></div>)}</div><div className="showdown-pot-total"><span>总底池</span><strong>{result.pots.reduce((sum, item) => sum + item.amount, 0).toLocaleString()}</strong></div></div>
      {result.pots.length > 1 && <div className="showdown-pots" role="tablist" aria-label="选择比较底池">{result.pots.map((item, index) => <button role="tab" key={item.potIndex} aria-selected={index === potIndex} onClick={() => { setPotIndex(index); setSelectedId(item.winnerIds[0]); }}>{item.name} <b>{item.amount.toLocaleString()}</b></button>)}</div>}
      <div className="comparison-grid">{result.players.map((player, index) => {
        const isWinner = resolved && pot.winnerIds.includes(player.id);
        const eligible = pot.eligiblePlayerIds.includes(player.id);
        const openCards = reducedMotion || elapsed >= 650 + Math.min(index * 340, 2200);
        const award = pot.awards.find((item) => item.playerId === player.id)?.amount ?? 0;
        return <button key={player.id} className={`comparison-player ${isWinner ? 'winner' : ''} ${selected.id === player.id ? 'selected' : ''} ${eligible ? '' : 'ineligible'}`} data-showdown-player={player.id} onClick={() => setSelectedId(player.id)} aria-label={`查看 ${player.name} 的最佳五张`} aria-pressed={selected.id === player.id}>
          <div className="comparison-identity"><span className="comparison-avatar">{player.avatarUrl ? <img src={player.avatarUrl} alt="" /> : player.name.slice(0, 1)}</span><strong title={player.name}>{player.name}</strong><span className="comparison-award">{isWinner ? <><Crown size={13} />+{award.toLocaleString()}</> : resolved ? eligible ? '未赢此池' : '未参与此池' : '等待比牌'}</span></div>
          <div className="comparison-hand"><div className={`comparison-hole ${openCards ? 'opened' : ''}`}>{player.holeCards.map((card, cardIndex) => <div key={cardIndex} className={revealed && player.bestFive.includes(card) ? 'in-best-five' : ''}><PlayingCard card={openCards ? card : 'XX'} /></div>)}</div><div className="comparison-description"><strong>{openCards ? player.handName : '手牌待揭晓'}</strong><span>{openCards ? player.description : '头像与手牌已就位'}</span></div></div>
          {isWinner && <span className="winner-sparkles" aria-hidden="true"><i /><i /><i /></span>}
        </button>;
      })}</div>
      <div className="showdown-verdict" aria-live="polite"><div className="verdict-title">{resolved ? <><Crown size={17} /><strong>{pot.winnerIds.length > 1 ? `${pot.name} · 平分` : `${winners[0]?.name ?? '玩家'}赢得${pot.name}`}</strong></> : <><Sparkles size={17} /><strong>{revealed ? '比较最佳五张…' : '依次亮出参与摊牌的手牌…'}</strong></>}</div><p>{resolved ? pot.reason : '从两张手牌与五张公共牌中，选出最强的五张。'}</p></div>
      {revealed && <div className="showdown-best"><div><strong>{selected.name}的最佳五张</strong><span>{selected.description}</span></div><div className="best-five-cards">{selected.bestFive.map((card) => <PlayingCard card={card} key={card} compact />)}</div></div>}
    </div>
    <footer className="showdown-footer"><span>{replay ? '回看不会暂停正在进行的牌局' : `展示剩余 ${secondsLeft}s · 关闭仅影响自己`}</span><button className="secondary" onClick={() => replay ? setReplayStart(now) : onReplay()}><RotateCcw size={13} />重播</button><button className="primary" onClick={onClose}>返回牌桌</button></footer>
  </section>;
}
