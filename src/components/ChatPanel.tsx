import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Laugh, MessageSquareText, Mic, Pause, Play, Send, X } from 'lucide-react';
import type { ChatKind, ChatMessage, PlayerSession } from '../../shared/types';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';

const EMOJIS = ['👍', '👏', '😂', '😅', '😎', '🤔', '🔥', '❤️', '🎉', '🍀', '💪', '🙌'];

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  quickMessages: string[];
  session: PlayerSession;
  maxVoiceSeconds: number;
  muted: boolean;
  send: (kind: ChatKind, content: string) => Promise<boolean>;
  connected?: boolean;
  onError: (message: string) => void;
  onOpenSounds?: () => void;
  onPlaySound?: (url: string) => Promise<boolean>;
}

export function ChatPanel({ open, onClose, messages, quickMessages, session, maxVoiceSeconds, muted, connected = true, send, onOpenSounds, onPlaySound, onError }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [quickExpanded, setQuickExpanded] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const sending = useRef(false), composing = useRef(false), draftVersion = useRef(0), alive = useRef(true);
  const [pending, setPending] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const recorder = useVoiceRecorder(session, maxVoiceSeconds, onError);

  useEffect(() => {
    const list = listRef.current;
    if (list && nearBottom.current) list.scrollTop = list.scrollHeight;
  }, [messages, open, quickExpanded, showEmoji]);
  useEffect(() => () => audioRef.current?.pause(), []);
  useEffect(() => { if (audioRef.current) audioRef.current.muted = muted; }, [muted]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || composing.current) return;
    const version = draftVersion.current;
    if (await sendMessage('text', text.trim())) {
      if (alive.current && version === draftVersion.current) setText('');
    }
  }

  async function sendMessage(kind: ChatKind, content: string) {
    if (sending.current || !connected) return false;
    nearBottom.current = true;
    sending.current = true; setPending(true);
    try { const ok = await send(kind, content); if (ok) nearBottom.current = true; return ok; }
    catch { if (alive.current) onError('发送失败，文字已保留'); return false; }
    finally { sending.current = false; if (alive.current) setPending(false); }
  }

  function playVoice(message: ChatMessage) {
    if (muted) return onError('当前已静音，请先开启声音');
    if (message.kind === 'sound' && message.sound && onPlaySound) {
      audioRef.current?.pause(); setPlayingId(null);
      void onPlaySound(message.sound.url).then((played) => { if (!played) onError('音效暂时无法播放'); });
      return;
    }
    if (playingId === message.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(message.kind === 'sound' ? message.sound?.url : message.content);
    audioRef.current = audio;
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => {
      setPlayingId(null);
      onError('语音加载失败');
    };
    setPlayingId(message.id);
    void audio.play().catch(() => { setPlayingId(null); onError('语音暂时无法播放'); });
  }

  return (
    <aside className={`chat-panel ${open ? 'open' : ''}`} aria-label="牌桌聊天">
      <header className="chat-header">
        <div><strong>牌桌消息</strong><span role="status">{!connected ? '连接中 · 草稿保留' : pending ? '正在发送…' : messages.length ? `${messages.length} 条` : '暂无消息'}</span></div>
        <button className="icon-button chat-close" onClick={onClose} aria-label="关闭聊天" title="关闭聊天"><X size={20} /></button>
      </header>

      <div className="message-list" ref={listRef} onScroll={() => { const list = listRef.current; if (list) nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 65; }}>
        {messages.map((message) => message.kind === 'system' ? (
          <div className="system-message" key={message.id}>{message.content}</div>
        ) : (
          <div className={`message-row ${message.playerId === session.playerId ? 'mine' : ''}`} key={message.id}>
            <span className="message-author">{message.playerName}<time>{new Date(message.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time></span>
            {message.kind === 'voice' || message.kind === 'sound' ? (
              <button className="voice-bar" onClick={() => playVoice(message)}>
                {playingId === message.id ? <Pause size={17} /> : <Play size={17} />}
                {message.kind === 'sound' ? <span>{message.content}</span> : <span className="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>}
                <span>{message.duration}″</span>
              </button>
            ) : (
              <div className={`message-bubble ${message.kind === 'emoji' ? 'emoji-message' : ''}`}>{message.content}</div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <section className={`quick-replies ${quickExpanded ? 'expanded' : ''}`} hidden={showEmoji} aria-label="快捷回复">
        <header><span><MessageSquareText size={14} />快捷回复 <small>{quickMessages.length}</small></span>{onOpenSounds && <button className="quick-expand" onClick={onOpenSounds} aria-label="打开语音弹幕"><Play size={13} />语音梗</button>}{quickMessages.length > 4 && <button className="quick-expand" onClick={() => setQuickExpanded((value) => !value)} aria-expanded={quickExpanded} aria-controls="quick-message-list" aria-label={quickExpanded ? '收起快捷文字' : '展开全部快捷文字'} title={quickExpanded ? '收起' : '展开全部'}>{quickExpanded ? '收起' : '全部'}{quickExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}</header>
        <div id="quick-message-list" className="quick-messages" aria-label="快捷消息">
          {(quickExpanded ? quickMessages : quickMessages.slice(0, 4)).map((message) => <button key={message} type="button" disabled={!connected || pending} onClick={() => { void sendMessage('quick', message); }}>{message}</button>)}
        </div>
      </section>

      {showEmoji && (
        <div className="emoji-picker" aria-label="表情选择">
          {EMOJIS.map((emoji) => <button key={emoji} disabled={!connected || pending} onClick={() => { void sendMessage('emoji', emoji).then((ok) => { if (ok && alive.current) setShowEmoji(false); }); }}>{emoji}</button>)}
        </div>
      )}

      <form className="chat-composer" onSubmit={(event) => { void submit(event); }}>
        <button type="button" className="icon-button" onClick={() => setShowEmoji((value) => !value)} aria-label="发送表情" title="发送表情"><Laugh size={20} /></button>
        <input value={text} onChange={(event) => { draftVersion.current++; setText(event.target.value); }} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={(event) => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || composing.current || event.nativeEvent.keyCode === 229)) event.preventDefault(); }} maxLength={100} placeholder="说点什么…" />
        <button type="button" className={`icon-button record-button ${recorder.state === 'recording' ? 'recording' : ''}`} onClick={recorder.state === 'recording' ? recorder.stop : recorder.start} disabled={recorder.state === 'prompting' || recorder.state === 'uploading' || (!connected && recorder.state !== 'recording')} aria-label={recorder.state === 'prompting' ? '正在请求麦克风' : recorder.state === 'recording' ? '结束录音' : '录制语音'} title={recorder.state === 'recording' ? '结束录音' : '录制语音'}>
          {recorder.state === 'recording' ? <span>{recorder.seconds}s</span> : <Mic size={20} />}
        </button>
        <button className="icon-button send-button" disabled={!text.trim() || pending || !connected} aria-label="发送文字" title="发送"><Send size={19} /></button>
      </form>
    </aside>
  );
}
