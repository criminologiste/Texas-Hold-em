// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatPanel } from '../src/components/ChatPanel';
vi.mock('../src/hooks/useVoiceRecorder', () => ({ useVoiceRecorder: () => ({ state: 'idle', seconds: 0, start: vi.fn(), stop: vi.fn() }) }));
afterEach(cleanup);
const props = { open: true, onClose: vi.fn(), messages: [], quickMessages: ['打得不错'], session: { token: 'fixture', roomCode: 'ABCDEF', playerId: 'me', playerName: '测试', role: 'player' as const }, maxVoiceSeconds: 20, muted: false, onError: vi.fn() };
it('retains a failed draft and guards repeated submissions until acknowledgement', async () => {
  let done!: (value: boolean) => void;
  const send = vi.fn(() => new Promise<boolean>((resolve) => { done = resolve; }));
  render(<ChatPanel {...props} send={send} />);
  const input = screen.getByPlaceholderText('说点什么…') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '这手让我想一想' } });
  fireEvent.submit(input.closest('form')!); fireEvent.submit(input.closest('form')!);
  expect(send).toHaveBeenCalledTimes(1); expect(input.value).toBe('这手让我想一想');
  await act(async () => done(false));
  expect(input.value).toBe('这手让我想一想');
  expect((screen.getByRole('button', { name: '发送文字' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.submit(input.closest('form')!); await act(async () => done(true));
  expect(input.value).toBe('');
});
it('does not erase text edited while an earlier message is being sent', async () => {
  let done!: (value: boolean) => void;
  render(<ChatPanel {...props} send={() => new Promise<boolean>((resolve) => { done = resolve; })} />);
  const input = screen.getByPlaceholderText('说点什么…') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '第一条' } }); fireEvent.submit(input.closest('form')!);
  fireEvent.change(input, { target: { value: '下一条草稿' } }); await act(async () => done(true));
  expect(input.value).toBe('下一条草稿');
});
it('keeps Chinese composition local and keeps drafts editable during disconnects', async () => {
  const send = vi.fn().mockResolvedValue(true);
  const view = render(<ChatPanel {...props} send={send} />);
  const input = screen.getByPlaceholderText('说点什么…') as HTMLInputElement;
  fireEvent.compositionStart(input); fireEvent.change(input, { target: { value: '你好' } }); fireEvent.submit(input.closest('form')!);
  expect(send).not.toHaveBeenCalled(); fireEvent.compositionEnd(input);
  view.rerender(<ChatPanel {...props} connected={false} send={send} />);
  expect((screen.getByRole('button', { name: '发送文字' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: '打得不错' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: '网络恢复后再发' } }); fireEvent.submit(input.closest('form')!);
  expect(send).not.toHaveBeenCalled(); expect(input.value).toBe('网络恢复后再发');
  view.rerender(<ChatPanel {...props} connected send={send} />); fireEvent.submit(input.closest('form')!);
  await waitFor(() => expect(input.value).toBe(''));
  expect(send).toHaveBeenCalledWith('text', '网络恢复后再发');
});
