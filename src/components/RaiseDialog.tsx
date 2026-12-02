import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import type { LegalActions } from '../../shared/types';

export function RaiseDialog({ legal, committed, stack, bigBlind, pot, currentBet, preflop, onConfirm, onClose }: {
  legal: LegalActions; committed: number; stack: number; bigBlind: number; pot: number; currentBet: number;
  preflop: boolean; onConfirm: (amount: number) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState(String(legal.minRaiseTo));
  useEffect(() => { dialog.current?.showModal(); }, []);
  const numeric = Number(amount);
  const valid = amount.trim() !== '' && Number.isSafeInteger(numeric) && numeric >= legal.minRaiseTo && numeric <= legal.maxRaiseTo;
  const clamp = (value: number) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, value));
  const choose = (value: number) => setAmount(String(clamp(value)));
  const presets = preflop
    ? [{ name: '最小', value: legal.minRaiseTo }, { name: '3 BB', value: bigBlind * 3 }, { name: '5 BB', value: bigBlind * 5 }, { name: '最大', value: legal.maxRaiseTo }]
    : [{ name: '最小', value: legal.minRaiseTo }, { name: '半池', value: currentBet + Math.ceil((pot + legal.toCall) / 2) }, { name: '满池', value: currentBet + pot + legal.toCall }, { name: '最大', value: legal.maxRaiseTo }];
  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onConfirm(numeric);
  }
  return <dialog ref={dialog} className="raise-dialog" aria-labelledby="raise-dialog-title" onCancel={onClose}>
    <header><div><span>本轮下注</span><h2 id="raise-dialog-title">选择加注金额</h2></div><button className="icon-button" onClick={onClose} aria-label="关闭加注面板" title="关闭"><X size={20} /></button></header>
    <form onSubmit={submit}>
      <label className="raise-value-label" htmlFor="raise-value">加注到</label>
      <div className="raise-stepper">
        <button type="button" className="icon-button" title={`减少 ${bigBlind}`} aria-label="减少一大盲" disabled={valid && numeric <= legal.minRaiseTo} onClick={() => choose((valid ? numeric : legal.minRaiseTo) - bigBlind)}><Minus size={22} /></button>
        <input id="raise-value" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" aria-label="加注金额" aria-invalid={!valid} aria-describedby="raise-range" value={amount} onFocus={(event) => event.target.select()} onChange={(event) => setAmount(event.target.value)} />
        <button type="button" className="icon-button" title={`增加 ${bigBlind}`} aria-label="增加一大盲" disabled={valid && numeric >= legal.maxRaiseTo} onClick={() => choose((valid ? numeric : legal.minRaiseTo) + bigBlind)}><Plus size={22} /></button>
      </div>
      <input className="raise-slider" type="range" aria-label="调整加注金额" min={legal.minRaiseTo} max={legal.maxRaiseTo} step={1} value={valid ? numeric : legal.minRaiseTo} onChange={(event) => setAmount(event.target.value)} />
      <div id="raise-range" className={`raise-range ${valid ? '' : 'invalid'}`}><span>最低 {legal.minRaiseTo.toLocaleString()}</span><span>最高 {legal.maxRaiseTo.toLocaleString()}</span></div>
      <div className="raise-presets" role="group" aria-label="快捷加注">{presets.map((preset) => { const available = preset.value >= legal.minRaiseTo && preset.value <= legal.maxRaiseTo; return <button type="button" key={preset.name} aria-label={preset.name} disabled={!available} title={available ? `加注到 ${preset.value.toLocaleString()}` : `该档位不在可加注范围内（${legal.minRaiseTo.toLocaleString()}–${legal.maxRaiseTo.toLocaleString()}）`} onClick={() => choose(preset.value)} aria-pressed={available && valid && numeric === preset.value}><span>{preset.name}</span><small>{preset.value.toLocaleString()}</small></button>; })}</div>
      <div className="raise-cost"><span>本次再投入 <strong>{valid ? (numeric - committed).toLocaleString() : '--'}</strong></span><span>剩余筹码 <strong>{valid ? (stack - numeric + committed).toLocaleString() : '--'}</strong></span></div>
      <button className="primary raise-confirm" type="submit" disabled={!valid} autoFocus>确认加注{valid && <strong>{numeric.toLocaleString()}</strong>}</button>
    </form>
  </dialog>;
}
