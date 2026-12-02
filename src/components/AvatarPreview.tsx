import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function AvatarPreview({ name, url, onClose }: { name: string; url: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="avatar-preview-dialog" aria-label={`${name}的头像`} onCancel={onClose} onClick={(event) => { if (event.target === ref.current) onClose(); }}><div className="avatar-preview-content"><button className="icon-button" aria-label="关闭头像大图" onClick={onClose}><X size={22} /></button>{url ? <img src={url} alt={`${name}头像大图`} /> : <div className="avatar-placeholder">{name.slice(0, 1)}</div>}<strong>{name}</strong></div></dialog>;
}
