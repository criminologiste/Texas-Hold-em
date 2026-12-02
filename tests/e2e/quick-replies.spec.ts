import { expect, test } from '@playwright/test';
import { registerApproved } from './approved-fixtures.js';

const phrases = [
  '马上回来', '这手让我再想一想', '刚刚卡了一下网络，请稍等我一会儿', '这手牌很有意思，看看最后谁能赢',
  '漂亮的一手牌', '今天大家状态都不错', '我已经准备好了', '这把先看看公共牌',
  '轮到你行动了', '我先去倒杯水', '再来一局吧', '下一局继续，祝大家都能拿到好牌',
];

test('keeps all long quick replies reachable without squeezing the chat composer', async ({ page, request }, testInfo) => {
  const login = await request.post('/api/admin/login', { data: { username: 'admin', password: 'e2e-admin-password' } });
  expect(login.ok()).toBe(true);
  const auth = await login.json();
  const headers = { Authorization: `Bearer ${auth.token}` };
  const original = await (await request.get('/api/admin/settings', { headers })).json();
  const saved = await request.put('/api/admin/settings', { headers, data: { ...original, quickMessages: phrases } });
  expect(saved.ok()).toBe(true);
  let roomCode: string | null = null;
  try {
    const username = `qr_${testInfo.project.name.split('-').map((part) => part[0]).join('')}_${Date.now().toString(36).slice(-7)}`;
    await registerApproved(request, { username, password: 'quick-reply-testing', displayName: '快捷回复验收' });
    await page.goto('/');
    await page.getByRole('textbox', { name: '用户名', exact: true }).fill(username);
    await page.getByRole('textbox', { name: '密码', exact: true }).fill('quick-reply-testing');
    await page.getByRole('button', { name: '登录并继续' }).click();
    await page.getByRole('button', { name: '开一桌' }).click();
    roomCode = await page.locator('.room-code').getAttribute('data-room-code');
    const openChat = page.getByRole('button', { name: '打开聊天' });
    if (await openChat.isVisible()) await openChat.click();
    const messages = page.getByLabel('快捷消息', { exact: true });
    await expect(messages.getByRole('button')).toHaveCount(4);
    await page.getByRole('button', { name: '展开全部快捷文字' }).click();
    await expect(messages.getByRole('button')).toHaveCount(12);
    const last = messages.getByRole('button', { name: phrases[11], exact: true });
    await last.scrollIntoViewIfNeeded();
    const sizing = await last.evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth, height: element.clientHeight, scrollHeight: element.scrollHeight }));
    expect(sizing.scrollWidth).toBeLessThanOrEqual(sizing.width + 1);
    expect(sizing.scrollHeight).toBeLessThanOrEqual(sizing.height + 1);
    await page.screenshot({ path: testInfo.outputPath('quick-replies.png'), scale: 'css' });
    await last.click();
    await expect(page.getByRole('complementary', { name: '牌桌聊天' }).locator('.message-bubble').filter({ hasText: phrases[11] })).toBeVisible();
    const composer = await page.locator('.chat-composer').boundingBox();
    const replyBox = await page.locator('.quick-replies').boundingBox();
    expect(replyBox!.y + replyBox!.height).toBeLessThanOrEqual(composer!.y + 1);
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    await page.getByRole('button', { name: '收起快捷文字' }).click();
    await expect(messages.getByRole('button')).toHaveCount(4);
    await page.getByRole('button', { name: '发送表情' }).click();
    await expect(page.getByLabel('表情选择')).toBeVisible();
    await expect(page.getByLabel('快捷回复', { exact: true })).toBeHidden();
  } finally {
    if (roomCode) await request.delete(`/api/admin/rooms/${roomCode}`, { headers });
    await request.put('/api/admin/settings', { headers, data: original });
  }
});
