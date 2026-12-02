// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Lobby } from '../src/components/Lobby';
import { apiWithTimeout as api } from '../src/lib/api';
import type { AccountAuthView } from '../shared/types';
vi.mock('../src/lib/api', () => ({ apiWithTimeout: vi.fn(), ApiError: class extends Error {}, jsonBody: JSON.stringify }));
beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); }); afterEach(cleanup);
const auth = { token: 'account', account: { id: 'me', username: 'player', displayName: '牌友', avatarUrl: null, createdAt: 0 }, gameSession: null } as AccountAuthView;
const base = { accountAuth: auth, onAuth: vi.fn(), onAccountUpdate: vi.fn(), onSession: vi.fn(), onLogout: vi.fn(), onError: vi.fn(), onSuccess: vi.fn() };
it('guards repeated create submissions synchronously and enters only once', async () => {
  let done!: (value: unknown) => void;
  vi.mocked(api).mockImplementation((path, options) => options?.method === 'POST' ? new Promise((resolve) => { done = resolve; }) as never : Promise.resolve(path === '/api/config' ? { defaultMaxPlayers: 6 } : []) as never);
  render(<Lobby {...base} />);
  const button = screen.getByRole('button', { name: '开一桌' });
  fireEvent.submit(button.closest('form')!); fireEvent.submit(button.closest('form')!);
  expect(vi.mocked(api).mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  expect((screen.getByRole('button', { name: '退出账号' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => done({ roomCode: 'ABCDEF', token: 'room', playerId: 'me', role: 'player' }));
  expect(base.onSession).toHaveBeenCalledOnce();
});
it('explains private-room failure beside the room browser and preserves the entered password', async () => {
  let fail!: (error: Error) => void;
  vi.mocked(api).mockImplementation((path, options) => options?.method === 'POST' ? new Promise((_, reject) => { fail = reject; }) as never : Promise.resolve(path === '/api/config' ? { defaultMaxPlayers: 6 } : [{ code: 'ABCDEF', name: '朋友私房', visibility: 'private', status: 'playing', players: 2, maxPlayers: 6, spectators: 0 }]) as never);
  render(<Lobby {...base} />); fireEvent.click(screen.getByRole('tab', { name: '浏览房间' }));
  const password = await screen.findByLabelText('朋友私房房间密码') as HTMLInputElement;
  fireEvent.change(password, { target: { value: 'wrong123' } }); fireEvent.click(screen.getByRole('button', { name: '观战' }));
  expect(screen.getByRole('button', { name: '正在进入…' })).toBeTruthy();
  await act(async () => fail(new Error('房间密码不正确')));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('朋友私房：房间密码不正确'));
  expect(password.value).toBe('wrong123'); expect(base.onSession).not.toHaveBeenCalled();
});
it('does not replace a newer room list with a cancelled account request', async () => {
  const requests: Array<{ resolve: (value: unknown) => void; signal: AbortSignal }> = [];
  vi.mocked(api).mockImplementation((path, options) => path === '/api/config' ? Promise.resolve({ defaultMaxPlayers: 6 }) as never : new Promise((resolve) => { requests.push({ resolve, signal: options!.signal! }); }) as never);
  const view = render(<Lobby {...base} />); fireEvent.click(screen.getByRole('tab', { name: '浏览房间' }));
  view.rerender(<Lobby {...base} accountAuth={{ ...auth, token: 'replacement' }} />);
  expect(requests[0].signal.aborted).toBe(true);
  const room = { code: 'NEW123', name: '最新牌桌', status: 'waiting', visibility: 'public', players: 1, maxPlayers: 6, spectators: 0 };
  await act(async () => requests[1].resolve([room]));
  await act(async () => requests[0].resolve([{ ...room, name: '旧牌桌' }]));
  expect(screen.getByText('最新牌桌')).toBeTruthy(); expect(screen.queryByText('旧牌桌')).toBeNull();
});
it('reports profile saves as success and preserves errors for actual failures', async () => {
  vi.mocked(api).mockImplementation((path, options) => Promise.resolve(options?.method === 'PATCH' ? { ...auth.account, displayName: '新名字' } : path === '/api/config' ? { defaultMaxPlayers: 6 } : []) as never);
  render(<Lobby {...base} />);
  fireEvent.change(screen.getByRole('textbox', { name: '显示名称' }), { target: { value: '新名字' } });
  fireEvent.click(screen.getByRole('button', { name: '保存显示名称' }));
  await waitFor(() => expect(base.onSuccess).toHaveBeenCalledWith('显示名称已更新'));
  expect(base.onError).not.toHaveBeenCalled();
});
