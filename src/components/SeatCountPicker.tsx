import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

export function SeatCountPicker({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const select = (next: number) => { const count = Math.max(2, Math.min(22, Math.round(next))); setDraft(String(count)); onChange(count); };
  return <fieldset className="seat-count-picker" disabled={disabled}>
    <legend>入座人数</legend>
    <div className="seat-count-stepper"><button type="button" className="secondary" aria-label="减少入座人数" disabled={value <= 2} onClick={() => select(value - 1)}><Minus size={20} /></button><label><input type="number" inputMode="numeric" aria-label="同时入座人数" min={2} max={22} step={1} required value={draft} onChange={(event) => { setDraft(event.target.value); const count = Number(event.target.value); if (Number.isInteger(count) && count >= 2 && count <= 22) onChange(count); }} onBlur={() => select(draft.trim() && Number.isFinite(Number(draft)) ? Number(draft) : value)} /><span>人入座</span></label><button type="button" className="secondary" aria-label="增加入座人数" disabled={value >= 22} onClick={() => select(value + 1)}><Plus size={20} /></button></div>
    <div className="seat-count-presets" aria-label="常用人数">{[2, 4, 6, 8, 10].map((count) => <button type="button" key={count} aria-pressed={value === count} onClick={() => select(count)}>{count} 人</button>)}</div>
    <input className="seat-count-slider" aria-label="拖动选择入座人数" type="range" min={2} max={22} step={1} value={value} onChange={(event) => select(Number(event.target.value))} />
    <small>2–22 人可调，无需坐满即可准备开局；观战不限人数。</small>
  </fieldset>;
}
