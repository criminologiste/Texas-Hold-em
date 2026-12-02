// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Soundboard } from '../src/components/Soundboard';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', () => ({ api: vi.fn() }));
beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  vi.mocked(api).mockResolvedValue({ settings: { enabled: true, userCooldownSeconds: 15, roomCooldownSeconds: 5 }, items: [
    { id: 'female', name: '又怎么啦？', category: '女声·张柏芝角色', source: '喜剧之王', url: '/sound-clips/example.wav', duration: 1.8, enabled: true },
    { id: 'male', name: '谁赞成，谁反对？', category: '男声·梁家辉角色', source: '黑金', url: '/sound-clips/other.wav', duration: 2.5, enabled: true },
  ] });
});
afterEach(cleanup);
it('finds the new complete film excerpts from their own tab without sending on selection', async () => {
  vi.mocked(api).mockResolvedValue({ settings: { enabled: true, userCooldownSeconds: 15, roomCooldownSeconds: 5 }, items: [
    { id: 'new', name: '还有谁！', category: '打牌互动·功夫', source: '功夫', url: '/sound-clips/new.wav', duration: 2, enabled: true },
    { id: 'old', name: '我跟', category: '打牌', source: '赌侠', url: '/sound-clips/old.wav', duration: 1, enabled: true },
  ] });
  const send = vi.fn();
  render(<Soundboard cooldown={null} pending={false} muted={false} onClose={() => {}} onSend={send} onPreview={vi.fn()} onError={() => {}} />);
  await screen.findByRole('button', { name: '发送 我跟' });
  fireEvent.click(screen.getByRole('button', { name: '新音效' }));
  expect(screen.getByRole('button', { name: '试听 还有谁！' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '发送 我跟' })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
it('filters female voices and searches film names without losing the private preview control', async () => {
  const send = vi.fn().mockResolvedValue(true), preview = vi.fn().mockResolvedValue(true);
  render(<Soundboard cooldown={null} pending={false} muted={false} onClose={() => {}} onSend={send} onPreview={preview} onError={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '女声' }));
  expect(screen.queryByRole('button', { name: '发送 谁赞成，谁反对？' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '试听 又怎么啦？' }));
  expect(preview).toHaveBeenCalledWith('/sound-clips/example.wav'); expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '全部' }));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索语音台词或人物' }), { target: { value: '黑金' } });
  expect(screen.queryByRole('button', { name: '发送 又怎么啦？' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '发送 谁赞成，谁反对？' }));
  expect(send).toHaveBeenCalledWith('male');
});
it('keeps send disabled while cooling down, while still allowing a private preview', async () => {
  const send = vi.fn();
  render(<Soundboard cooldown={{ serverNow: Date.now(), userUntil: Date.now() + 15000, roomUntil: 0 }} pending={false} muted={false} onClose={() => {}} onSend={send} onPreview={vi.fn()} onError={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '全部' }));
  const button = await screen.findByRole('button', { name: '发送 又怎么啦？' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button); expect(send).not.toHaveBeenCalled();
  expect((screen.getByRole('button', { name: '试听 又怎么啦？' }) as HTMLButtonElement).disabled).toBe(false);
});
it('searches across categories, persists favorites, and closes only after confirmed success', async () => {
  let resolve!: (value: boolean) => void;
  const send = vi.fn(() => new Promise<boolean>((done) => { resolve = done; })), close = vi.fn();
  const props = { cooldown: null, pending: false, muted: false, onClose: close, onSend: send, onPreview: vi.fn(), onError: vi.fn() };
  const view = render(<Soundboard {...props} />);
  await screen.findByText('暂无音效，可请管理员上传原声片段。');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '梁家辉' } });
  fireEvent.click(screen.getByRole('button', { name: '收藏 谁赞成，谁反对？' }));
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  const button = screen.getByRole('button', { name: '发送 谁赞成，谁反对？' });
  fireEvent.click(button); fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(1); expect(close).not.toHaveBeenCalled();
  resolve(false);
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  expect(close).not.toHaveBeenCalled(); expect(JSON.parse(localStorage.getItem('poker-soundboard-v2')!).recent).toEqual([]);
  fireEvent.click(button); resolve(true);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  view.unmount(); render(<Soundboard {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '最近' }));
  expect(await screen.findByRole('button', { name: '发送 谁赞成，谁反对？' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '收藏' }));
  expect(screen.getByRole('button', { name: '取消收藏 谁赞成，谁反对？' })).toBeTruthy();
});
