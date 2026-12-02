import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Info, RefreshCw, X } from 'lucide-react';
import type { EquityInput, EquityResult } from '../lib/holdem-equity';
import { equityStrength } from '../lib/equity-input';
import { useEquityEstimate } from '../hooks/useEquityEstimate';
import { PlayingCard } from './PlayingCard';

function percent(value: number, exact: boolean) {
  if (value > .99 && !(exact && value === 1)) return '>99%';
  if (value < .01 && !(exact && value === 0)) return '<1%';
  return `${Math.round(value * 100)}%`;
}

export function EquityHint({ input, onDisable }: { input: EquityInput; onDisable: () => void }) {
  const [open, setOpen] = useState(false);
  const { result, error, retry } = useEquityEstimate(input, true);
  const strength = result ? equityStrength(result.equity, input.opponents, result.tie) : '';
  const value = result ? percent(result.equity, result.method === 'exact') : error ? '—' : '计算中';
  return <>
    <button type="button" className={`equity-hint ${result ? 'ready' : 'pending'}`} aria-label="查看参考胜率" title="仅根据自己的手牌与公共牌估算" onClick={() => setOpen(true)} data-opponents={input.opponents} data-method={result?.method} data-strength={strength}>
      <span className="equity-heading">参考胜率 <Info size={11} /></span>
      <span className="equity-value"><strong>{result ? '≈ ' : ''}{value}</strong><small>{strength}</small></span>
      <span className="equity-meter" aria-hidden="true" style={{ '--average': `${100 / (input.opponents + 1)}%` } as CSSProperties}>{Array.from({ length: 5 }, (_, index) => <i key={index}><b style={{ width: `${Math.max(0, Math.min(1, (result?.equity ?? 0) * 5 - index)) * 100}%` }} /></i>)}<em /></span>
    </button>
    {open && <EquityDetails input={input} result={result} error={error} retry={retry} strength={strength} onClose={() => setOpen(false)} onDisable={onDisable} />}
  </>;
}

function EquityDetails({ input, result, error, retry, strength, onClose, onDisable }: { input: EquityInput; result?: EquityResult; error?: string; retry: () => void; strength: string; onClose: () => void; onDisable: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="equity-dialog" aria-labelledby="equity-title" onCancel={onClose}>
    <header><div><span>给新手的一点牌感</span><h2 id="equity-title">参考胜率</h2></div><button className="icon-button" aria-label="关闭胜率说明" onClick={onClose}><X size={20} /></button></header>
    <div className="equity-overview"><strong>{result ? `≈ ${percent(result.equity, result.method === 'exact')}` : error ? '暂时无法估算' : '正在估算…'}</strong><span>{result ? strength : '根据当前已知牌计算'}</span></div>
    <p className="equity-opponents">面对 {input.opponents} 位随机未知对手 · 本桌平均份额 {Math.round(100 / (input.opponents + 1))}%</p>
    <div className="equity-known"><span>仅使用</span><div>{input.holeCards.map((card) => <PlayingCard card={card} compact key={card} />)}</div><span>+</span><div>{input.community.length ? input.community.map((card) => <PlayingCard card={card} compact key={card} />) : <small>公共牌尚未发出</small>}</div></div>
    {result && <div className="equity-outcomes">{([{ name: '独赢', value: result.win }, { name: '平局', value: result.tie }, { name: '落败', value: result.loss }]).map((item) => <div key={item.name}><strong>{percent(item.value, result.method === 'exact')}</strong><span>{item.name}机会</span></div>)}</div>}
    {error && <button className="secondary equity-retry" onClick={retry}><RefreshCw size={14} />重新估算</button>}
    <div className="equity-explanation"><p>把未知手牌当作随机牌，假设余下对手都跟到摊牌，补齐公共牌后比较最佳五张。完全不使用对手的真实底牌。</p><p>平局按分得的份额计入：两人完全打平时记为 50%。刻度金线表示当前人数的平均份额。</p><p>不考虑对手下注习惯、弃牌范围及边池金额，不代表实际胜率或收益保证。</p></div>
    <footer><span>{result ? result.method === 'exact' ? '已遍历河牌单挑的全部未知组合' : `${result.samples.toLocaleString()} 次模拟 · 百分比为近似值` : '公牌和对手人数变化后自动更新'}</span><button onClick={onDisable}>关闭此提示</button></footer>
  </dialog>;
}
