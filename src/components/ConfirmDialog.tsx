import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onClose }: {
  title: string; message: string; confirmLabel: string; onConfirm: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="confirm-dialog" ref={ref} aria-labelledby="confirm-title" onCancel={onClose}>
    <button className="icon-button dialog-close" aria-label="关闭确认" onClick={onClose}><X size={19} /></button>
    <h2 id="confirm-title">{title}</h2><p>{message}</p>
    <div className="confirm-actions"><button className="secondary" autoFocus onClick={onClose}>取消</button><button className="primary" onClick={onConfirm}>{confirmLabel}</button></div>
  </dialog>;
}
