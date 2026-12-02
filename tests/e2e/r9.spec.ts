import { expect, test } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import { writeFile } from 'node:fs/promises';
import { registerApproved } from './approved-fixtures.js';

test('uploads custom scenery, renders all dealers, and manages members with kick votes', async ({ page, context, request, browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const suffix = Date.now().toString(36).slice(-6);
  const auth = await registerApproved(request, { username: `r9own_${suffix}`, displayName: '治理房主', password: 'e2e-password' });
  await page.goto('/');
  await page.evaluate((account) => { localStorage.setItem('friend-poker-account', JSON.stringify(account)); localStorage.setItem('friend-poker-appearance', JSON.stringify({ scene: 'grand', backgroundId: null, tableX: 6, musicMode: 'shuffle' })); }, auth);
  await page.reload();
  await page.getByRole('spinbutton', { name: '同时入座人数' }).fill('3');
  await page.getByRole('button', { name: '开一桌' }).click();
  const code = await page.locator('.room-code').getAttribute('data-room-code');
  const memberClients: Socket[] = [];
  const sessions: Array<{ playerId: string; token: string }> = [];
  let uploadedId: string | undefined;
  let secondBackgroundId: string | undefined;
  let soundId: string | undefined;
  const admin = await context.newPage();
  try {
    await admin.goto('/admin');
    await admin.getByRole('textbox', { name: '用户名' }).fill('admin');
    await admin.getByRole('textbox', { name: '密码' }).fill('e2e-admin-password');
    await admin.getByRole('button', { name: '登录', exact: true }).click();
    await admin.getByRole('spinbutton', { name: '摊牌展示（秒）', exact: true }).fill('24');
    await admin.getByRole('button', { name: '保存设置', exact: true }).click();
    await expect(admin.getByText('设置已保存，摊牌时长从下一次摊牌生效', { exact: true })).toBeVisible();
    const adminToken = await admin.evaluate(() => sessionStorage.getItem('poker-admin-token'));
    await admin.getByLabel('选择原声音效').setInputFiles('public/sound-clips/french-check.wav');
    await admin.getByRole('textbox', { name: '音效台词名称', exact: true }).fill('浏览器原声验收');
    await admin.getByRole('combobox', { name: '音效分类', exact: true }).fill('朋友录音');
    await admin.getByRole('spinbutton', { name: '音效结束秒数', exact: true }).fill('0.9');
    await admin.getByRole('button', { name: '试听裁剪', exact: true }).click();
    await admin.getByRole('button', { name: '上传原声音效', exact: true }).click();
    await expect(admin.locator('.sound-admin-list')).toContainText('浏览器原声验收');
    const soundLibrary = await (await request.get('/api/sound-clips')).json();
    const sound = soundLibrary.items.find((item: { name: string }) => item.name === '浏览器原声验收'); soundId = sound.id;
    expect(sound.duration).toBeCloseTo(.9, 2);
    await admin.getByRole('button', { name: '停用音效 浏览器原声验收', exact: true }).click();
    await expect(admin.locator('.sound-admin-list article').filter({ hasText: '浏览器原声验收' })).toContainText('已停用');
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.locator('.admin-sound-clips').screenshot({ path: testInfo.outputPath('admin-sound-clips-phone.png') });
    await admin.setViewportSize({ width: 1280, height: 720 });
    admin.once('dialog', (dialog) => dialog.accept());
    await admin.getByRole('button', { name: '删除音效 浏览器原声验收', exact: true }).click();
    await expect(admin.locator('.sound-admin-list')).not.toContainText('浏览器原声验收'); soundId = undefined;
    const savedSettings = await (await request.get('/api/admin/settings', { headers: { Authorization: `Bearer ${adminToken}` } })).json();
    expect(savedSettings.showdownSeconds).toBe(24);
    const invalid = await request.put('/api/admin/settings', { headers: { Authorization: `Bearer ${adminToken}` }, data: { ...savedSettings, showdownSeconds: 2 } });
    expect(invalid.status()).toBe(400);
    await admin.getByRole('spinbutton', { name: '摊牌展示（秒）', exact: true }).fill('18');
    await admin.getByRole('button', { name: '保存设置', exact: true }).click();
    await admin.getByLabel('选择背景图片（可多选）').setInputFiles(['src/assets/scenes/scene-rooftop.jpg', 'src/assets/scenes/scene-grand.jpg']);
    await admin.getByRole('button', { name: '上传 2 张背景' }).click();
    await expect(admin.locator('.background-library article')).toHaveCount(2);
    const list = await (await request.get('/api/backgrounds')).json();
    const rooftop = list.find((item: { name: string }) => item.name === 'scene-rooftop');
    const grand = list.find((item: { name: string }) => item.name === 'scene-grand');
    uploadedId = rooftop.id; secondBackgroundId = grand.id;
    expect(rooftop.width).toBeLessThanOrEqual(1920);
    expect(rooftop.url).toMatch(/\.webp$/);
    await admin.screenshot({ path: testInfo.outputPath('admin-background.png'), fullPage: true });
    await page.bringToFront();
    await page.getByRole('button', { name: '更换牌桌外观' }).click();
    await expect(page.getByRole('group', { name: '背景', exact: true }).locator('.scene-options')).toHaveCount(1);
    await expect(page.getByRole('group', { name: '背景', exact: true }).getByRole('button')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /鎏金大堂|云顶夜宴|霓虹赌场|私享暗室|静夜光影/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'scene-grand', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('friend-poker-appearance')!))).toMatchObject({ tableX: 6, musicMode: 'shuffle' });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('friend-poker-appearance')!))).not.toHaveProperty('scene');
    await page.getByRole('button', { name: 'scene-rooftop', exact: true }).click();
    await expect(page.locator('.game-shell')).toHaveClass(/custom-scene/);
    for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      await expect.poll(async () => { const bar = (await page.locator('.game-topbar').boundingBox())!; const scrim = (await page.locator('.appearance-scrim').boundingBox())!; return Math.abs(scrim.y - bar.y - bar.height); }).toBeLessThan(.1);
      await page.screenshot({ path: testInfo.outputPath(`background-library-${size.width}.png`), scale: 'css' });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.route('**/api/backgrounds', (route) => route.fulfill({ status: 503, body: '{}' }));
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '更换牌桌外观' }).click();
    await expect(page.getByRole('button', { name: '重新加载背景', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'scene-rooftop', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.unroute('**/api/backgrounds');
    await page.getByRole('button', { name: '重新加载背景', exact: true }).click();
    await expect(page.getByRole('button', { name: '重新加载背景', exact: true })).toHaveCount(0);
    await page.route(`**${rooftop.url}`, (route) => route.fulfill({ status: 404, body: '' }));
    await page.getByRole('button', { name: 'scene-grand', exact: true }).click();
    await page.getByRole('button', { name: 'scene-rooftop', exact: true }).click();
    await expect(page.getByRole('button', { name: 'scene-grand', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.unroute(`**${rooftop.url}`);
    await page.getByRole('button', { name: 'scene-rooftop', exact: true }).click();
    await expect(page.getByRole('button', { name: 'scene-rooftop', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: '荷官', exact: true }).click();
    const newDealers = ['维尔 · 夏日', '爱宕 · 盛夏', '贝尔法斯特 · 华服', '圣路易斯 · 旗袍', '敦刻尔克', '黎塞留', '让·巴尔'];
    const delayedMoc = '**/aidang_2/aidang_2.moc3';
    await page.route(delayedMoc, async (route) => { await new Promise((resolve) => setTimeout(resolve, 700)); await route.continue().catch(() => undefined); });
    const pendingMoc = page.waitForRequest((req) => req.url().includes('aidang_2.moc3'));
    await page.getByRole('button', { name: '爱宕 · 盛夏', exact: true }).click();
    await pendingMoc;
    await page.getByRole('button', { name: '维尔', exact: true }).click();
    await expect(page.locator('.live2d-dealer.ready')).toBeVisible();
    await page.unroute(delayedMoc);
    const brokenTexture = '**/beierfasite_2/textures/texture_00.png';
    await page.route(brokenTexture, (route) => route.fulfill({ status: 404, body: '' }));
    await page.getByRole('button', { name: '贝尔法斯特 · 华服', exact: true }).click();
    await expect(page.getByRole('button', { name: '重新邀请' })).toBeVisible();
    await page.unroute(brokenTexture);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '重新邀请' }).click();
    await expect(page.locator('.live2d-dealer.ready')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '更换牌桌外观' }).click();
    for (const name of [...newDealers, '维尔', '诺瓦', '妮普', '布兰', '伊丝特瓦尔', '涅普姬雅', '涅普缇努', '维尔 · 典雅', '诺瓦 · 冬日']) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('.live2d-dealer.ready')).toBeVisible({ timeout: 15_000 });
      const first = await canvasPixels(page); await page.waitForTimeout(250); const second = await canvasPixels(page);
      expect(second.visible, name).toBeGreaterThan(1000); expect(second.hash, name).not.toBe(first.hash);
      await page.locator('.dealer-portrait').screenshot({ path: testInfo.outputPath(`dealer-${name.replace(/\s|·/g, '')}.png`) });
      if (newDealers.includes(name)) {
        const png = await page.locator('#live2d').evaluate((element) => (element as HTMLCanvasElement).toDataURL('image/png'));
        await writeFile(testInfo.outputPath(`portrait-${newDealers.indexOf(name)}.png`), Buffer.from(png.split(',')[1], 'base64'));
        for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
          await page.setViewportSize(size);
          const dealer = await page.locator('.dealer-portrait').boundingBox();
          const hand = await page.locator('.personal-cards').boundingBox();
          expect(dealer!.y + dealer!.height).toBeLessThan(hand!.y);
          await page.screenshot({ path: testInfo.outputPath(`new-${newDealers.indexOf(name)}-${size.width}.png`), scale: 'css' });
        }
        await page.setViewportSize({ width: 1280, height: 720 });
      }
    }
    // Exercise cancelled downloads and renderer transitions in both directions.
    for (const name of ['爱宕 · 盛夏', '维尔', '圣路易斯 · 旗袍', '诺瓦 · 冬日']) await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('.live2d-dealer.ready')).toBeVisible();
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.reload();
    await expect(page.locator('.game-shell')).toHaveClass(/custom-scene/);
    await expect(page.getByLabel('诺瓦 · 冬日 Live2D 荷官')).toBeVisible();
    await admin.bringToFront();
    admin.once('dialog', (dialog) => dialog.accept());
    await admin.getByRole('button', { name: '删除背景 scene-rooftop' }).click();
    await expect(admin.locator('.background-library article')).toHaveCount(1); uploadedId = undefined;
    await page.bringToFront();
    await page.getByRole('button', { name: '更换牌桌外观' }).click();
    await expect(page.getByRole('button', { name: 'scene-grand', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('friend-poker-appearance')!).backgroundId)).toBe(secondBackgroundId);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await admin.bringToFront(); admin.once('dialog', (dialog) => dialog.accept());
    await admin.getByRole('button', { name: '删除背景 scene-grand' }).click();
    await expect(admin.locator('.background-library article')).toHaveCount(0); secondBackgroundId = undefined;
    await page.bringToFront(); await page.getByRole('button', { name: '更换牌桌外观' }).click();
    await expect(page.locator('.game-shell')).not.toHaveClass(/custom-scene/);
    await expect(page.getByRole('group', { name: '背景', exact: true })).toContainText('暂无背景，请联系管理员上传。');
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    for (let index = 0; index < 3; index++) {
      const input = { username: `r9m${index}_${suffix}`, displayName: `成员${index}`, password: 'e2e-password' };
      let memberAuth;
      if (index < 2) memberAuth = await registerApproved(request, input);
      else {
        const receipt = await request.post('/api/account/register', { headers: { 'X-Registration-Flow': 'approval' }, data: input });
        expect(receipt.status()).toBe(202);
        await admin.bringToFront();
        await admin.getByRole('textbox', { name: '搜索注册账号' }).fill(input.username);
        await admin.getByRole('button', { name: '刷新申请', exact: true }).click();
        await admin.getByRole('button', { name: `拒绝 ${input.username}`, exact: true }).click();
        await admin.getByRole('textbox', { name: '拒绝原因（选填）' }).fill('请先联系房主确认');
        await admin.getByRole('button', { name: '确认拒绝', exact: true }).click();
        await expect(admin.getByRole('dialog', { name: `拒绝 ${input.username} 的申请？` })).toHaveCount(0);
        const rejected = await request.post('/api/account/login', { data: { username: input.username, password: input.password } });
        expect(rejected.status()).toBe(403); expect((await rejected.json()).error).toContain('请先联系房主确认');
        await admin.getByRole('tab', { name: /^已拒绝/ }).click();
        await expect(admin.locator('.account-review-row')).toHaveCount(1);
        await admin.setViewportSize({ width: 390, height: 844 });
        await admin.locator('.account-review-section').screenshot({ path: testInfo.outputPath('registration-review-phone.png') });
        await admin.getByRole('button', { name: `同意 ${input.username}`, exact: true }).click();
        await admin.getByRole('button', { name: '确认同意', exact: true }).click();
        await expect(admin.getByRole('dialog', { name: `同意 ${input.username} 注册？` })).toHaveCount(0);
        const approved = await request.post('/api/account/login', { data: { username: input.username, password: input.password } });
        expect(approved.ok()).toBe(true); memberAuth = await approved.json();
        await admin.getByRole('tab', { name: /^已同意/ }).click();
        await expect(admin.locator('.account-review-row')).toContainText('账号已启用');
        await admin.setViewportSize({ width: 1280, height: 720 });
        await admin.locator('.account-review-section').screenshot({ path: testInfo.outputPath('registration-review-desktop.png') });
        const memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
        try {
          const memberPage = await memberContext.newPage(); await memberPage.goto('/');
          await memberPage.evaluate((value) => localStorage.setItem('friend-poker-account', JSON.stringify(value)), memberAuth); await memberPage.reload();
          await expect(memberPage.getByRole('button', { name: '开一桌', exact: true })).toBeVisible();
          await admin.getByRole('button', { name: `禁用 ${input.username}`, exact: true }).click();
          await admin.getByRole('textbox', { name: '禁用原因（选填）' }).fill('账号停用验收');
          await admin.getByRole('button', { name: '确认禁用', exact: true }).click();
          await expect(memberPage.getByRole('region', { name: '账号登录' })).toBeVisible({ timeout: 15_000 });
          await expect(memberPage.locator('.room-notice')).toContainText('账号停用验收');
          await memberPage.screenshot({ path: testInfo.outputPath('disabled-lobby-phone.png') });
          await admin.getByRole('tab', { name: /^已禁用/ }).click();
          await admin.setViewportSize({ width: 390, height: 844 });
          await expect(admin.locator('.account-review-row')).toContainText('账号停用验收');
          await admin.locator('.account-review-section').screenshot({ path: testInfo.outputPath('disabled-admin-phone.png') });
          await admin.getByRole('button', { name: `重置 ${input.username} 的密码`, exact: true }).click();
          await admin.getByRole('textbox', { name: '新密码', exact: true }).fill('reset-e2e-password');
          await admin.getByRole('textbox', { name: '再次输入新密码', exact: true }).fill('wrong-confirmation');
          await expect(admin.getByRole('button', { name: '确认重置密码', exact: true })).toBeDisabled();
          await admin.getByRole('textbox', { name: '再次输入新密码', exact: true }).fill('reset-e2e-password');
          await admin.getByRole('button', { name: '确认重置密码', exact: true }).click();
          await expect(admin.getByRole('textbox', { name: '本次新密码', exact: true })).toHaveValue('reset-e2e-password');
          await admin.screenshot({ path: testInfo.outputPath('password-reset-phone.png'), scale: 'css' });
          await admin.getByRole('button', { name: '完成', exact: true }).click();
          await expect(admin.locator('.account-review-row')).toContainText('已禁用');
          const oldPassword = await request.post('/api/account/login', { data: { username: input.username, password: input.password } }); expect(oldPassword.status()).toBe(401);
          input.password = 'reset-e2e-password';
          await admin.getByRole('button', { name: `恢复 ${input.username}`, exact: true }).click();
          await admin.getByRole('button', { name: '确认恢复', exact: true }).click();
          await expect(admin.getByRole('dialog', { name: `恢复 ${input.username} 的账号？` })).toHaveCount(0);
          expect((await request.get('/api/account/me', { headers: { Authorization: `Bearer ${memberAuth.token}` } })).status()).toBe(401);
          const fresh = await request.post('/api/account/login', { data: { username: input.username, password: input.password } });
          expect(fresh.status()).toBe(200); memberAuth = await fresh.json();
        } finally { await memberContext.close(); await admin.setViewportSize({ width: 1280, height: 720 }); }
        await page.bringToFront();
      }
      const joined = await request.post('/api/rooms/join', { headers: { Authorization: `Bearer ${memberAuth.token}` }, data: { code } });
      expect(joined.ok()).toBe(true); const session = await joined.json(); sessions.push(session);
      const socket = io('http://127.0.0.1:3301', { auth: { token: session.token }, transports: ['websocket'], forceNew: true });
      await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
      memberClients.push(socket);
    }
    await page.getByRole('button', { name: '房间成员与管理' }).click();
    await page.getByRole('button', { name: '移出 成员2', exact: true }).click();
    await page.getByRole('button', { name: '确认移出', exact: true }).click();
    await expect(page.locator('.member-row')).toHaveCount(3);
    await page.getByRole('button', { name: '投票移出 成员1', exact: true }).click();
    await page.getByRole('button', { name: '发起投票', exact: true }).click();
    await expect(page.getByLabel('踢人投票')).toContainText('需要 2/2 票同意');
    await expect(page.getByRole('button', { name: '移出 成员0', exact: true })).toBeDisabled();
    for (const size of [{ width: 667, height: 375 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      const box = await page.getByRole('dialog', { name: '房间成员', exact: true }).boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0); expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
      await page.screenshot({ path: testInfo.outputPath(`members-vote-${size.width}.png`), scale: 'css' });
    }
    await page.getByRole('button', { name: '关闭成员面板' }).click();
    await expect(page.locator('.governance-banner')).toBeVisible();
    const statePromise = new Promise<any>((resolve) => memberClients[0].once('room:state', resolve));
    await socketAck(memberClients[0], 'room:ready', { ready: true });
    const state = await statePromise;
    await socketAck(memberClients[0], 'room:cast-kick-vote', { voteId: state.governance.vote.id, choice: 'yes' });
    await expect(page.locator('.governance-banner')).toHaveCount(0);
    await page.getByRole('button', { name: '房间成员与管理' }).click();
    await expect(page.locator('.member-row')).toHaveCount(2);
    await expect(page.locator('.governance-result')).toHaveText('投票通过，成员1 已被移出房间');
    await page.getByRole('button', { name: '关闭成员面板' }).click();
    await admin.getByRole('tab', { name: /^已同意/ }).click();
    await admin.getByRole('textbox', { name: '搜索注册账号' }).fill(auth.account.username);
    await admin.getByRole('button', { name: `禁用 ${auth.account.username}`, exact: true }).click();
    await admin.getByRole('textbox', { name: '禁用原因（选填）' }).fill('牌桌禁用验收');
    await admin.getByRole('button', { name: '确认禁用', exact: true }).click();
    await expect(page.getByRole('region', { name: '账号登录' })).toBeVisible();
    await expect(page.locator('.room-notice')).toContainText('牌桌禁用验收');
    expect(await page.evaluate(() => localStorage.getItem('friend-poker-account'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('friend-poker-session'))).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    memberClients.forEach((socket) => socket.disconnect());
    const token = await admin.evaluate(() => sessionStorage.getItem('poker-admin-token'));
    if (uploadedId) await request.delete(`/api/admin/backgrounds/${uploadedId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (secondBackgroundId) await request.delete(`/api/admin/backgrounds/${secondBackgroundId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (soundId) await request.delete(`/api/admin/sound-clips/${soundId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (code) await request.delete(`/api/admin/rooms/${code}`, { headers: { Authorization: `Bearer ${token}` } });
    await admin.close();
  }
});
async function socketAck(client: Socket, event: string, value: unknown) {
  return new Promise<void>((resolve, reject) => client.timeout(5000).emit(event, value, (error: Error | null, result: { ok: boolean; error?: string }) => error || !result.ok ? reject(error ?? new Error(result.error)) : resolve()));
}
async function canvasPixels(page: import('@playwright/test').Page) {
  return page.locator('#live2d').evaluate((element) => {
    const canvas = element as HTMLCanvasElement; const gl = canvas.getContext('webgl2')!;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4); gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let visible = 0, hash = 0;
    for (let i = 0; i < pixels.length; i += 4) { if (pixels[i + 3] > 8) visible++; hash = (hash + pixels[i] + pixels[i + 1] * 3 + pixels[i + 2] * 7 + pixels[i + 3] * 11) >>> 0; }
    return { visible, hash };
  });
}
