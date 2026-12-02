import { expect, test } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import { approveUiApplicant, registerApproved } from './approved-fixtures.js';

test('creates a room and renders the responsive Live2D table', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const projectCode = testInfo.project.name.split('-').map((part) => part[0]).join('');
  const suffix = `${projectCode}${Date.now().toString(36).slice(-7)}`;
  await page.addInitScript(() => {
    const audioAudit = window as typeof window & { voiceStarts: number[]; voiceStops: number; audioContexts: AudioContext[] };
    audioAudit.voiceStarts = []; audioAudit.voiceStops = 0;
    audioAudit.audioContexts = [];
    if (typeof AudioContext !== 'undefined') {
      const OriginalAudioContext = AudioContext;
      window.AudioContext = class extends OriginalAudioContext { constructor(options?: AudioContextOptions) { super(options); audioAudit.audioContexts.push(this); } };
      const originalStart = AudioBufferSourceNode.prototype.start, originalStop = AudioBufferSourceNode.prototype.stop;
      AudioBufferSourceNode.prototype.start = function (...args) { audioAudit.voiceStarts.push(this.buffer?.duration ?? 0); originalStart.apply(this, args); };
      AudioBufferSourceNode.prototype.stop = function (...args) { audioAudit.voiceStops++; originalStop.apply(this, args); };
    } else {
      // This Windows WebKit test build has no Web Audio/media decoder. Exercise the
      // HTMLAudio fallback with real WAV responses; Chromium above decodes them for real.
      HTMLMediaElement.prototype.play = async function () {
        const bytes = await (await fetch(this.src)).arrayBuffer();
        if (!this.src.endsWith('.wav')) return;
        const view = new DataView(bytes);
        audioAudit.voiceStarts.push((bytes.byteLength - 44) / view.getUint32(28, true));
      };
      HTMLMediaElement.prototype.pause = function () { audioAudit.voiceStops++; };
    }
    const audit = window as typeof window & { equityJobs: Array<{ key: string; input: { holeCards: string[]; community: string[]; opponents: number } }>; failEquity: boolean };
    audit.equityJobs = []; audit.failEquity = false;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (audit.failEquity && String(url).includes('equity.worker')) throw new Error('Simulated unavailable worker');
        super(url, options);
      }
      postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
        if (message && typeof message === 'object' && 'input' in message) audit.equityJobs.push(structuredClone(message) as typeof audit.equityJobs[number]);
        if (Array.isArray(transfer)) super.postMessage(message, transfer);
        else super.postMessage(message, transfer);
      }
    };
  });
  await page.goto('/');
  await page.getByRole('tab', { name: '注册' }).click();
  await page.getByRole('textbox', { name: '用户名' }).fill(`e2e_${suffix}`);
  await page.getByRole('textbox', { name: '显示名称' }).fill(`验收${suffix.slice(-3)}`);
  await page.getByRole('textbox', { name: '密码' }).fill('e2e-testing-password');
  await page.getByRole('button', { name: '提交注册申请' }).click();
  await expect(page.getByText('申请已提交，等待管理员同意', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '开一桌' })).toHaveCount(0);
  await page.getByRole('textbox', { name: '密码', exact: true }).fill('e2e-testing-password');
  await page.getByRole('button', { name: '登录并继续', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('等待管理员审核');
  await page.screenshot({ path: testInfo.outputPath('pending-registration.png'), scale: 'css' });
  await approveUiApplicant(page, request, `e2e_${suffix}`, 'e2e-testing-password');
  await expect(page.getByRole('button', { name: '开一桌' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '德州夜局', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('lobby.png'), scale: 'css' });
  await page.getByRole('button', { name: '6 人', exact: true }).click();
  await page.getByRole('button', { name: '增加入座人数' }).click();
  await expect(page.getByRole('spinbutton', { name: '同时入座人数' })).toHaveValue('7');
  await page.getByRole('spinbutton', { name: '同时入座人数' }).fill('');
  await page.getByRole('spinbutton', { name: '同时入座人数' }).pressSequentially('10');
  await expect(page.getByRole('spinbutton', { name: '同时入座人数' })).toHaveValue('10');
  await page.getByRole('button', { name: '减少入座人数' }).click();
  await expect(page.getByRole('spinbutton', { name: '同时入座人数' })).toHaveValue('9');
  await page.getByRole('slider', { name: '拖动选择入座人数' }).fill('8');
  await expect(page.getByRole('button', { name: '8 人', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('seat-count-picker.png'), scale: 'css' });
  await page.getByRole('button', { name: '开一桌' }).click();

  await expect(page.getByRole('region', { name: '德州牌桌' })).toBeVisible();
  await expect(page.locator('.live2d-dealer.ready')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '退出牌桌', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '离开这张牌桌？', exact: true })).toContainText('再次游玩需要重新加入');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByRole('region', { name: '德州牌桌', exact: true })).toBeVisible();
  const avatar = page.locator('.personal-seat .player-avatar');
  expect((await avatar.boundingBox())!.width).toBeGreaterThanOrEqual(testInfo.project.name.startsWith('mobile') ? 33 : 46);
  await avatar.click();
  await expect(page.getByRole('dialog', { name: `验收${suffix.slice(-3)}的头像`, exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('avatar-preview.png'), scale: 'css' });
  await page.getByRole('button', { name: '关闭头像大图' }).click();

  await page.getByRole('button', { name: '更换牌桌外观' }).click();
  await expect(page.getByRole('group', { name: '背景', exact: true })).toContainText('暂无背景，请联系管理员上传。');
  await expect(page.getByRole('button', { name: /鎏金大堂|云顶夜宴|霓虹赌场|私享暗室|静夜光影/ })).toHaveCount(0);
  const topbarEdge = (await page.locator('.game-topbar').boundingBox())!;
  const scrimEdge = (await page.locator('.appearance-scrim').boundingBox())!;
  expect(scrimEdge.y).toBeCloseTo(topbarEdge.y + topbarEdge.height, 1);
  expect(await page.evaluate(({ x, y }) => document.elementsFromPoint(x, y).some((element) => element.classList.contains('appearance-scrim')), { x: 1, y: topbarEdge.y + topbarEdge.height + 1 })).toBe(true);
  await page.getByRole('button', { name: '赤陶麂绒' }).click();
  await page.getByRole('tab', { name: '荷官', exact: true }).click();
  await page.getByRole('button', { name: '妮普' }).click();
  await expect(page.locator('.live2d-dealer.ready')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: '桌面', exact: true }).click();
  await page.getByRole('slider', { name: '背景左右' }).fill('64');
  await page.getByRole('slider', { name: '牌桌左右' }).fill('6');
  await page.getByRole('textbox', { name: '自定义桌布颜色' }).fill('#34584f');
  await page.getByRole('tab', { name: '声音', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '动作语音类型' }).locator('option')).toHaveCount(8);
  await page.getByRole('combobox', { name: '动作语音类型' }).selectOption('stephen');
  await page.getByRole('button', { name: '试听语音', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(1);
  await page.getByRole('combobox', { name: '动作语音类型' }).selectOption('cinema');
  await page.getByRole('button', { name: '试听语音', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(2);
  const speechDurations = await page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts);
  expect(speechDurations.every((duration) => duration > .5 && duration < 8)).toBe(true);
  expect(speechDurations[0]).not.toBe(speechDurations[1]);
  if (testInfo.project.name === 'desktop') {
    for (const style of ['andy', 'paul', 'pal', 'french', 'heroines', 'comedy']) {
      await page.getByRole('combobox', { name: '动作语音类型' }).selectOption(style);
      const count = await page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length);
      await page.getByRole('button', { name: '试听语音', exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(count + 1);
    }
  }
  for (const name of ['试听过牌原声', '试听加注原声']) {
    const count = await page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length);
    await page.getByRole('button', { name, exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(count + 1);
    expect(await page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.at(-1))).toBeGreaterThan(.3);
  }
  await page.getByRole('button', { name: '静音', exact: true }).click();
  await expect(page.getByRole('button', { name: '试听语音', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { voiceStops: number }).voiceStops)).toBeGreaterThan(0);
  await page.getByRole('button', { name: '开启声音', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('action-voice-settings.png'), scale: 'css' });
  await page.getByRole('button', { name: '随机', exact: true }).click();
  await expect(page.getByRole('button', { name: '随机', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.game-shell')).not.toHaveClass(/scene-theme-/);
  await expect(page.locator('.game-shell')).toHaveClass(/table-theme-burgundy/);
  await expect(page.getByLabel('妮普 Live2D 荷官')).toBeVisible();
  await expect(page.locator('.live2d-dealer.ready')).toBeVisible({ timeout: 15_000 });

  const firstFrame = await inspectCanvas(page);
  await page.waitForTimeout(500);
  const secondFrame = await inspectCanvas(page);
  expect(firstFrame.visiblePixels).toBeGreaterThan(1_000);
  expect(secondFrame.checksum).not.toBe(firstFrame.checksum);

  const dealerBox = await page.locator('.dealer-portrait').boundingBox();
  const centerBox = await page.locator('.table-center').boundingBox();
  expect(dealerBox).not.toBeNull();
  expect(centerBox).not.toBeNull();
  expect(dealerBox!.y + dealerBox!.height).toBeLessThanOrEqual(centerBox!.y + 2);
  const computedLayout = await page.locator('.poker-table').evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    transform: getComputedStyle(element).transform,
  }));
  expect(computedLayout.background).toBe('rgb(52, 88, 79)');
  expect(computedLayout.transform).not.toBe('none');

  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const roomCode = await page.locator('.room-code').getAttribute('data-room-code');
  const chatToggle = page.getByRole('button', { name: '打开聊天', exact: true });
  if (await chatToggle.isVisible()) await chatToggle.click();
  const chatDraft = page.getByPlaceholder('说点什么…');
  await chatDraft.fill('中文选字确认后再发送');
  await chatDraft.dispatchEvent('compositionstart');
  await chatDraft.press('Enter');
  await expect(chatDraft).toHaveValue('中文选字确认后再发送');
  await expect(page.locator('.message-bubble').filter({ hasText: '中文选字确认后再发送' })).toHaveCount(0);
  await chatDraft.dispatchEvent('compositionend');
  await page.getByRole('button', { name: '发送文字', exact: true }).click();
  await expect(chatDraft).toHaveValue('');
  await expect(page.locator('.message-bubble').filter({ hasText: '中文选字确认后再发送' })).toHaveCount(1);
  await page.locator('.soundboard-entry').click();
  const soundboard = page.getByRole('dialog', { name: '语音弹幕', exact: true });
  await expect(soundboard).toBeVisible();
  await expect(soundboard).toContainText('每人间隔 15 秒');
  const voiceCount = await page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length);
  await page.getByRole('button', { name: '试听 我要验牌', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(voiceCount + 1);
  await page.getByRole('button', { name: '发送 我要验牌', exact: true }).click();
  await expect(soundboard).not.toBeVisible();
  await page.locator('.soundboard-entry').click();
  await expect(soundboard.locator('.soundboard-status')).toContainText('冷却');
  await expect(page.getByRole('button', { name: '发送 我要验牌', exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => (window as unknown as { voiceStarts: number[] }).voiceStarts.length)).toBe(voiceCount + 2);
  await page.screenshot({ path: testInfo.outputPath('soundboard-cooldown.png'), scale: 'css' });
  await page.getByRole('button', { name: '关闭语音弹幕', exact: true }).click();
  await expect(page.locator('.sound-danmaku')).toContainText('我要验牌');
  await expect(page.locator('.message-list .voice-bar')).toContainText('我要验牌');
  if (await page.getByRole('button', { name: '关闭聊天', exact: true }).isVisible()) await page.getByRole('button', { name: '关闭聊天', exact: true }).click();
  const guestAuth = await registerApproved(request, { username: `guest_${suffix}`, password: 'e2e-testing-password', displayName: `对手${suffix.slice(-2)}` });
  const guestSession = await postJson(page, '/api/rooms/join', { code: roomCode }, guestAuth.token);
  const guestSocket = await connectSocket(guestSession.token);
  try {
    await ready(guestSocket);
    await page.getByRole('button', { name: '准备' }).click();
    await expect(page.locator('.hand-hint')).toBeVisible();
    await expect(page.locator('.equity-hint.ready')).toBeVisible();
    await expect(page.locator('.equity-hint')).toHaveAttribute('data-opponents', '1');
    const knownInput = await page.evaluate(() => (window as unknown as { equityJobs: Array<{ input: { community: string[] } }> }).equityJobs[0].input);
    expect(Object.keys(knownInput).sort()).toEqual(['community', 'holeCards', 'opponents']);
    expect(knownInput.community).toEqual([]);
    const hintBox = await page.locator('.hand-hint').boundingBox();
    const holeCardsBox = await page.locator('.personal-cards').boundingBox();
    expect(hintBox).not.toBeNull();
    expect(holeCardsBox).not.toBeNull();
    expect(intersects(hintBox!, holeCardsBox!)).toBe(false);
    const equityBox = await page.locator('.equity-hint').boundingBox();
    expect(intersects(equityBox!, holeCardsBox!)).toBe(false);
    expect(intersects(equityBox!, hintBox!)).toBe(false);
    for (const button of await page.locator('.betting-actions > button').all()) expect(intersects(equityBox!, (await button.boundingBox())!)).toBe(false);
    if (testInfo.project.name === 'desktop') {
      await page.getByRole('button', { name: '查看参考胜率' }).click();
      await expect(page.getByRole('dialog', { name: '参考胜率', exact: true })).toContainText('完全不使用对手的真实底牌');
      await page.screenshot({ path: testInfo.outputPath('equity-details.png'), scale: 'css' });
      await page.getByRole('button', { name: '关闭胜率说明' }).click();
      await page.getByRole('button', { name: '更换牌桌外观' }).click();
      await page.getByRole('tab', { name: '桌面', exact: true }).click();
      await page.getByRole('checkbox', { name: '参考胜率提示' }).uncheck();
      await expect(page.locator('.equity-hint')).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole('region', { name: '德州牌桌' })).toBeVisible();
      await expect(page.locator('.equity-hint')).toHaveCount(0);
      await page.getByRole('button', { name: '更换牌桌外观' }).click();
      await expect(page.getByRole('checkbox', { name: '参考胜率提示' })).not.toBeChecked();
      await page.evaluate(() => { (window as unknown as { failEquity: boolean }).failEquity = true; });
      await page.getByRole('checkbox', { name: '参考胜率提示' }).check();
      await page.getByRole('button', { name: '关闭', exact: true }).click();
      await page.getByRole('button', { name: '查看参考胜率' }).click();
      await expect(page.getByRole('dialog', { name: '参考胜率', exact: true })).toContainText('暂时无法估算');
      await page.evaluate(() => { (window as unknown as { failEquity: boolean }).failEquity = false; });
      await page.getByRole('button', { name: '重新估算' }).click();
      await expect(page.locator('.equity-hint.ready')).toBeVisible();
      await page.getByRole('button', { name: '关闭胜率说明' }).click();
    }
    const arena = await page.locator('.table-arena').boundingBox();
    expect(Math.abs(holeCardsBox!.x + holeCardsBox!.width / 2 - arena!.x - arena!.width / 2)).toBeLessThan(2);
    const opponentCards = await page.locator('.table-arena .hole-cards').boundingBox();
    expect(opponentCards!.y).toBeGreaterThanOrEqual(arena!.y);
    expect(opponentCards!.y + opponentCards!.height).toBeLessThanOrEqual(arena!.y + arena!.height);
    await page.getByRole('button', { name: /^全下/ }).click();
    await expect(page.getByRole('dialog', { name: '确认全下？' })).toBeVisible();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.locator('.player-seat.is-me.action-allin')).toHaveCount(0);

    await page.waitForTimeout(700);
    await page.screenshot({ path: testInfo.outputPath('gameplay.png'), scale: 'css' });

    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: '开启横屏布局' }).click();
      await expect(page.locator('main.game-shell')).toHaveClass(/manual-landscape/);
      const nativeFullscreen = await page.evaluate(() => Boolean(document.fullscreenElement));
      if (nativeFullscreen) await page.keyboard.press('Escape');
      else await page.getByRole('button', { name: '退出横屏布局' }).click({ force: true });
      await expect(page.locator('main.game-shell')).not.toHaveClass(/manual-landscape/, { timeout: 3_000 });
    }

    {
      await page.getByRole('button', { name: '加注', exact: true }).click();
      const raiseDialog = page.getByRole('dialog', { name: '选择加注金额' });
      await expect(raiseDialog).toBeVisible();
      await page.getByRole('textbox', { name: '加注金额' }).fill('1');
      await expect(page.getByRole('button', { name: /^确认加注/ })).toBeDisabled();
      await page.getByRole('button', { name: '3 BB', exact: true }).click();
      await expect(page.getByRole('textbox', { name: '加注金额' })).toHaveValue('60');
      await page.getByRole('button', { name: '增加一大盲' }).click();
      await expect(page.getByRole('textbox', { name: '加注金额' })).toHaveValue('80');
      await page.getByRole('button', { name: '减少一大盲' }).click();
      await expect(page.getByRole('textbox', { name: '加注金额' })).toHaveValue('60');
      await expect(raiseDialog.locator('.raise-cost')).toContainText('本次再投入 50');
      await page.screenshot({ path: testInfo.outputPath('raise-dialog.png'), scale: 'css' });
      const submitBox = await page.getByRole('button', { name: /^确认加注/ }).boundingBox();
      expect(submitBox!.y + submitBox!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
      await page.getByRole('button', { name: /^确认加注/ }).click();
      await expect(page.locator('.player-seat.is-me.action-raise')).toBeVisible();
      await expect(page.getByLabel(/验收.*加注/)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('raise-emphasis.png') });
      const emphasisBox = await page.locator('.player-seat.is-me .player-action-emphasis').boundingBox();
      const nameBox = await page.locator('.player-seat.is-me .player-info').boundingBox();
      expect(intersects(emphasisBox!, nameBox!)).toBe(false);
      const consoleBox = await page.locator('.player-console').boundingBox();
      expect(emphasisBox!.y + emphasisBox!.height).toBeLessThanOrEqual(consoleBox!.y + consoleBox!.height);
      await act(guestSocket, 'call');
      await expect(page.locator('.community-cards .playing-card:not(.card-slot)')).toHaveCount(3);
      await expect.poll(() => page.evaluate(() => (window as unknown as { equityJobs: Array<{ input: { community: string[] } }> }).equityJobs.at(-1)?.input.community.length)).toBe(3);
      await expect(page.locator('.equity-hint.ready')).toBeVisible();
      await act(guestSocket, 'check');
      await page.getByRole('button', { name: '加注', exact: true }).click();
      await page.getByRole('button', { name: '半池', exact: true }).click();
      await expect(page.getByRole('textbox', { name: '加注金额' })).toHaveValue('60');
      await expect(page.locator('.raise-cost')).toContainText('本次再投入 60');
      await page.getByRole('button', { name: '关闭加注面板' }).click();
      await page.screenshot({ path: testInfo.outputPath('flop-layout.png'), scale: 'css' });
    }

    const openChat = page.getByRole('button', { name: '打开聊天' });
    if (await openChat.isVisible()) await openChat.click();
    await page.getByRole('textbox', { name: '说点什么…' }).fill('端到端聊天可见');
    await page.getByRole('button', { name: '发送文字' }).click();
    await expect(page.getByRole('complementary', { name: '牌桌聊天' }).getByText('端到端聊天可见')).toBeVisible();

    const viewport = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      const rootRect = main.getBoundingClientRect();
      return {
      rootWidth: rootRect.width,
      scrollWidth: main.scrollWidth,
      offenders: [...document.querySelectorAll<HTMLElement>('button, input, textarea, select, a')]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden' && (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1);
        })
        .slice(0, 8)
        .map((element) => ({ tag: element.tagName, className: element.className, text: element.innerText.slice(0, 24), rect: element.getBoundingClientRect().toJSON() })),
    }});
    expect(viewport.scrollWidth, JSON.stringify(viewport.offenders)).toBeLessThanOrEqual(viewport.rootWidth + 1);
    expect(viewport.offenders).toEqual([]);
    if (await page.getByRole('button', { name: '关闭聊天' }).isVisible()) await page.getByRole('button', { name: '关闭聊天' }).click();
    await page.getByRole('button', { name: '退出牌桌' }).click();
    await expect(page.getByRole('dialog', { name: '离开这张牌桌？' })).toBeVisible();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.getByRole('region', { name: '德州牌桌' })).toBeVisible();
    if (testInfo.project.name === 'mobile') {
      await page.setViewportSize({ width: 320, height: 568 });
      const smallHand = await page.locator('.personal-cards').boundingBox();
      const smallHint = await page.locator('.hand-hint').boundingBox();
      expect(intersects(smallHand!, smallHint!)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath('small-phone.png'), scale: 'css' });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    for (const boardLength of [4, 5]) {
      await page.getByRole('button', { name: '过牌', exact: true }).click();
      await expect(page.locator('.community-cards .playing-card:not(.card-slot)')).toHaveCount(boardLength);
      await expect.poll(() => page.evaluate(() => (window as unknown as { equityJobs: Array<{ input: { community: string[] } }> }).equityJobs.at(-1)?.input.community.length)).toBe(boardLength);
      await expect(page.locator('.equity-hint.ready')).toBeVisible();
      await act(guestSocket, 'check');
    }
    await expect(page.locator('.equity-hint')).toHaveAttribute('data-method', 'exact');
    await page.screenshot({ path: testInfo.outputPath('river-equity.png'), scale: 'css' });
    await page.getByRole('button', { name: /^全下/ }).click();
    await page.getByRole('button', { name: '确认全下', exact: true }).click();
    await expect(page.locator('.player-seat.is-me.action-allin')).toBeVisible();
    await act(guestSocket, 'call');
    const showdown = page.getByRole('region', { name: '比牌结果', exact: true });
    await expect(showdown).toBeVisible();
    await expect(page.locator('.equity-hint')).toHaveCount(0);
    await expect(showdown.locator('.comparison-player')).toHaveCount(2);
    await expect(showdown).toHaveClass(/resolved/, { timeout: 8000 });
    await expect(showdown.locator('.showdown-verdict')).toContainText(/胜出|平分/);
    await expect(showdown.locator('.best-five-cards .playing-card')).toHaveCount(5);
    const footer = await showdown.locator('.showdown-footer').boundingBox();
    const verdict = await showdown.locator('.showdown-verdict').boundingBox();
    expect(verdict!.y + verdict!.height).toBeLessThanOrEqual(footer!.y + 1);
    await page.screenshot({ path: testInfo.outputPath('showdown.png'), scale: 'css' });
    await page.getByRole('button', { name: '重播', exact: true }).click();
    await expect(page.getByRole('region', { name: '回看比牌', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '返回牌桌', exact: true }).click();
    await page.getByRole('button', { name: '牌局记录', exact: true }).click();
    const history = page.getByRole('dialog', { name: '牌局记录', exact: true });
    await expect(history.locator('.history-player')).toHaveCount(2);
    await expect(history.locator('.history-hole .card-back')).toHaveCount(0);
    await expect(history.locator('.history-pot')).toContainText(/胜出|平分/);
    await page.screenshot({ path: testInfo.outputPath('hand-history.png'), scale: 'css' });
    await page.getByRole('button', { name: '重播比牌', exact: true }).click();
    await expect(page.getByRole('region', { name: '回看比牌', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '关闭比牌展示', exact: true }).click();
  } finally {
    guestSocket.disconnect();
  }
});

test('browses private rooms and joins with the room password', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const suffix = Date.now().toString(36).slice(-7);
  const password = 'private-room-905';
  const ownerAuth = await registerApproved(request, { username: `owner_${suffix}`, password: 'e2e-testing-password', displayName: '私人房主' });
  const roomName = `私人目录${suffix.slice(-3)}`;
  const created = await request.post('/api/rooms', {
    headers: { Authorization: `Bearer ${ownerAuth.token}` },
    data: { name: roomName, maxPlayers: 10, visibility: 'private', password },
  });
  expect(created.ok()).toBe(true);

  await page.goto('/');
  await page.getByRole('tab', { name: '注册' }).click();
  await page.getByRole('textbox', { name: '用户名' }).fill(`guestp_${suffix}`);
  await page.getByRole('textbox', { name: '显示名称' }).fill('私人访客');
  await page.getByRole('textbox', { name: '密码' }).fill('e2e-testing-password');
  await page.getByRole('button', { name: '提交注册申请' }).click();
  await approveUiApplicant(page, request, `guestp_${suffix}`, 'e2e-testing-password');
  await page.getByRole('tab', { name: '浏览房间' }).click();
  const row = page.locator('.room-list-row').filter({ hasText: roomName });
  await expect(row).toBeVisible();
  await page.getByRole('textbox', { name: '搜索房间' }).fill('不存在的牌桌');
  await expect(page.getByText('没有符合条件的牌桌')).toBeVisible();
  await page.getByRole('textbox', { name: '搜索房间' }).fill(roomName);
  await expect(page.locator('.room-list-row')).toHaveCount(1);
  await page.getByRole('button', { name: '等待入座', exact: true }).click();
  await expect(row).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('room-directory.png'), scale: 'css' });
  await row.getByRole('textbox').fill(password);
  await row.getByRole('button', { name: '加入' }).click();
  await expect(page.getByRole('region', { name: '德州牌桌' })).toBeVisible();
  await page.getByRole('button', { name: '退出牌桌', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '离开这张牌桌？', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: '德州牌桌' })).toBeVisible();
  await page.getByRole('button', { name: '退出牌桌', exact: true }).click();
  await page.getByRole('button', { name: '确认离桌', exact: true }).click();
  await expect(page.getByRole('button', { name: '开一桌', exact: true })).toBeVisible();
});

test('keeps an eight-player table clear around the dealer', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  test.setTimeout(90_000);
  const suffix = Date.now().toString(36).slice(-6);
  await page.goto('/');
  await page.getByRole('tab', { name: '注册' }).click();
  await page.getByRole('textbox', { name: '用户名' }).fill(`crowd_${suffix}`);
  await page.getByRole('textbox', { name: '显示名称' }).fill('八人房主');
  await page.getByRole('textbox', { name: '密码' }).fill('e2e-testing-password');
  await page.getByRole('button', { name: '提交注册申请' }).click();
  await approveUiApplicant(page, request, `crowd_${suffix}`, 'e2e-testing-password');
  await page.getByRole('spinbutton', { name: '同时入座人数' }).fill('22');
  await page.getByRole('button', { name: '开一桌' }).click();
  const roomCode = await page.locator('.room-code').getAttribute('data-room-code');
  const fixtureTokens: string[] = [];

  for (let index = 1; index < 8; index += 1) {
    const account = await registerApproved(request, { username: `c${index}_${suffix}`, password: 'e2e-testing-password', displayName: `座位${index}` });
    const joined = await request.post('/api/rooms/join', { headers: { Authorization: `Bearer ${account.token}` }, data: { code: roomCode } });
    expect(joined.ok()).toBe(true);
    fixtureTokens.push((await joined.json()).token);
  }

  await expect(page.locator('.player-seat')).toHaveCount(8);
  const seats = await page.locator('.player-seat').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  for (let left = 0; left < seats.length; left += 1) {
    for (let right = left + 1; right < seats.length; right += 1) expect(intersects(seats[left], seats[right])).toBe(false);
  }
  const dealer = await page.locator('.dealer-portrait').boundingBox();
  expect(dealer).not.toBeNull();
  expect(seats.some((seat) => intersects(seat, dealer!))).toBe(false);
  await page.screenshot({ path: testInfo.outputPath('eight-player-table.png') });

  for (const token of fixtureTokens.slice(-2)) {
    const client = await connectSocket(token);
    try {
      await new Promise<void>((resolve, reject) => client.timeout(5000).emit('room:leave', {}, (error: Error | null, result: { ok: boolean }) => error || !result.ok ? reject(error ?? new Error('leave failed')) : resolve()));
    } finally { client.disconnect(); }
  }
  fixtureTokens.splice(-2);
  await expect(page.locator('.player-seat')).toHaveCount(6);
  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    const boxes = await page.locator('.player-seat').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
    for (let left = 0; left < boxes.length; left += 1) {
      for (let right = left + 1; right < boxes.length; right += 1) expect(intersects(boxes[left], boxes[right])).toBe(false);
    }
    await page.screenshot({ path: testInfo.outputPath(`six-players-${size.width}.png`), scale: 'css' });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  for (let index = 8; index < 12; index += 1) {
    const account = await registerApproved(request, { username: `c${index}_${suffix}`, password: 'e2e-testing-password', displayName: `座位${index}` });
    const joined = await request.post('/api/rooms/join', { headers: { Authorization: `Bearer ${account.token}` }, data: { code: roomCode } });
    expect(joined.ok()).toBe(true);
    fixtureTokens.push((await joined.json()).token);
  }
  await expect(page.locator('.seat-gallery .player-seat')).toHaveCount(9);
  await expect(page.getByLabel('在座玩家')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('crowded-table.png'), scale: 'css' });
  for (const token of fixtureTokens.splice(-4)) {
    const socket = await connectSocket(token);
    await new Promise<void>((resolve) => socket.emit('room:leave', {}, () => resolve())); socket.disconnect();
  }
  const sixClients: Socket[] = [];
  try {
    for (const token of fixtureTokens) { const socket = await connectSocket(token); sixClients.push(socket); await ready(socket); }
    await page.getByRole('button', { name: '准备', exact: true }).click();
    await expect(page.locator('.personal-cards .playing-card:not(.card-slot)')).toHaveCount(2);
    for (const client of sixClients.slice(2)) await act(client, 'call');
    await expect(page.getByRole('button', { name: '加注', exact: true })).toBeVisible();
    for (const size of [{ width: 667, height: 375 }, { width: 844, height: 390 }, { width: 932, height: 430 }]) {
      await page.setViewportSize(size);
      await expect(page.locator('.game-shell')).toHaveClass(/compact-landscape/);
      const arena = await page.locator('.table-arena').boundingBox();
      const own = await page.locator('.personal-cards').boundingBox();
      expect(Math.abs(own!.x + own!.width / 2 - size.width / 2)).toBeLessThan(2);
      const bounds = await page.locator('.table-arena .player-seat, .table-arena .hole-cards, .table-arena .player-action-emphasis, .table-arena .last-action, .table-arena .seat-bet').evaluateAll((elements) => elements.filter((element) => getComputedStyle(element).display !== 'none').map((element) => element.getBoundingClientRect().toJSON()));
      for (const rect of bounds) {
        expect(rect.x).toBeGreaterThanOrEqual(arena!.x - 1); expect(rect.x + rect.width).toBeLessThanOrEqual(arena!.x + arena!.width + 1);
        expect(rect.y).toBeGreaterThanOrEqual(arena!.y - 1); expect(rect.y + rect.height).toBeLessThanOrEqual(arena!.y + arena!.height + 1);
      }
      const hint = await page.locator('.hand-hint').boundingBox();
      expect(intersects(own!, hint!)).toBe(false);
      await expect(page.locator('.equity-hint.ready')).toHaveAttribute('data-opponents', '5');
      const equity = await page.locator('.equity-hint').boundingBox();
      expect(intersects(own!, equity!)).toBe(false); expect(intersects(hint!, equity!)).toBe(false);
      const buttons = await page.locator('.betting-actions > button').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
      for (const button of buttons) { expect(button.height).toBeGreaterThanOrEqual(44); expect(intersects(button, own!)).toBe(false); }
      await page.screenshot({ path: testInfo.outputPath(`six-playing-${size.width}.png`), scale: 'css' });
      await page.getByRole('button', { name: '房间成员与管理' }).click();
      await expect(page.getByRole('dialog', { name: '房间成员', exact: true })).toBeVisible();
      await page.getByRole('button', { name: '关闭成员面板' }).click();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    // Force the CSS fallback, as used by browsers without fullscreen/orientation locking.
    await page.evaluate(() => { Object.defineProperty(document.documentElement, 'requestFullscreen', { value: undefined, configurable: true }); Object.defineProperty(screen.orientation, 'lock', { value: undefined, configurable: true }); });
    await page.getByRole('button', { name: '开启横屏布局' }).click();
    await expect(page.locator('.game-shell')).toHaveClass(/manual-landscape.*compact-landscape/);
    const shell = await page.locator('.game-shell').boundingBox();
    expect(shell!.width).toBeCloseTo(390, 0); expect(shell!.height).toBeCloseTo(844, 0);
    await page.getByRole('button', { name: '更换牌桌外观' }).click();
    const rotatedTopbar = (await page.locator('.game-topbar').boundingBox())!;
    const rotatedScrim = (await page.locator('.appearance-scrim').boundingBox())!;
    expect(rotatedScrim.x + rotatedScrim.width).toBeCloseTo(rotatedTopbar.x, 1);
    expect(rotatedScrim.y).toBeCloseTo(rotatedTopbar.y, 1);
    await page.screenshot({ path: testInfo.outputPath('manual-background-mask.png'), scale: 'css' });
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath('six-manual-landscape.png'), scale: 'css' });
    await page.locator('.personal-seat .player-avatar').click();
    const avatarDialog = page.getByRole('dialog', { name: '八人房主的头像', exact: true });
    const avatarBox = (await avatarDialog.boundingBox())!;
    expect(avatarBox.x).toBeGreaterThanOrEqual(0); expect(avatarBox.y).toBeGreaterThanOrEqual(0);
    expect(avatarBox.x + avatarBox.width).toBeLessThanOrEqual(390); expect(avatarBox.y + avatarBox.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath('manual-avatar.png'), scale: 'css' });
    await page.getByRole('button', { name: '关闭头像大图' }).click();
    await page.getByRole('button', { name: '查看参考胜率' }).click();
    await expect(page.getByRole('dialog', { name: '参考胜率', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('manual-equity.png'), scale: 'css' });
    await page.getByRole('button', { name: '关闭胜率说明' }).click();
    await page.getByRole('button', { name: '加注', exact: true }).click();
    const rotatedDialog = await page.getByRole('dialog', { name: '选择加注金额' }).boundingBox();
    expect(rotatedDialog!.x).toBeGreaterThanOrEqual(0); expect(rotatedDialog!.x + rotatedDialog!.width).toBeLessThanOrEqual(390);
    expect(rotatedDialog!.y).toBeGreaterThanOrEqual(0); expect(rotatedDialog!.y + rotatedDialog!.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath('manual-raise.png'), scale: 'css' });
    await page.getByRole('button', { name: '关闭加注面板' }).click();
    await page.getByRole('button', { name: '退出横屏布局' }).click();
    await expect(page.locator('.game-shell')).not.toHaveClass(/manual-landscape/);
    await page.getByRole('button', { name: /^全下/ }).click();
    await page.getByRole('button', { name: '确认全下', exact: true }).click();
    await expect(page.locator('.player-seat.is-me.action-allin')).toBeVisible();
    for (const socket of sixClients) await act(socket, 'call');
    await expect(page.locator('.showdown-presentation.resolved')).toBeVisible({ timeout: 8000 });
    for (const size of [{ width: 390, height: 844 }, { width: 667, height: 375 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      await expect(page.locator('.comparison-player')).toHaveCount(6);
      await expect.poll(async () => { const currentVerdict = (await page.locator('.showdown-verdict').boundingBox())!; const currentFooter = (await page.locator('.showdown-footer').boundingBox())!; return currentVerdict.y + currentVerdict.height - currentFooter.y; }).toBeLessThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath(`six-showdown-${size.width}.png`), scale: 'css' });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '开启横屏布局' }).click();
    const manualResult = await page.locator('.showdown-presentation').boundingBox();
    expect(manualResult!.x).toBeGreaterThanOrEqual(0);
    expect(manualResult!.x + manualResult!.width).toBeLessThanOrEqual(390);
    expect(manualResult!.y + manualResult!.height).toBeLessThanOrEqual(844);
    await page.screenshot({ path: testInfo.outputPath('manual-showdown.png'), scale: 'css' });
  } finally { sixClients.forEach((client) => client.disconnect()); }
});

test('recognizes names and uploads multiple music files as a throttled queue', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  const suffix = Date.now().toString(36).slice(-5);
  const firstName = `late night mix ${suffix}`;
  const secondName = `牌桌音乐 ${suffix}`;
  const wav = Buffer.alloc(512, 0);
  wav.write('RIFF', 0, 'ascii');
  wav.write('WAVE', 8, 'ascii');

  await page.goto('/admin');
  await page.getByRole('textbox', { name: '用户名' }).fill('admin');
  await page.getByRole('textbox', { name: '密码' }).fill('e2e-admin-password');
  await page.getByRole('button', { name: '登录' }).click();
  await page.locator('.music-upload input[type="file"]').setInputFiles([
    { name: `late-night_mix-${suffix}.wav`, mimeType: 'audio/wav', buffer: wav },
    { name: `牌桌音乐_${suffix}.wav`, mimeType: 'audio/wav', buffer: wav },
  ]);
  await expect(page.getByRole('textbox', { name: `${`late-night_mix-${suffix}.wav`}曲目名称` })).toHaveValue(firstName);
  await expect(page.getByRole('textbox', { name: `${`牌桌音乐_${suffix}.wav`}曲目名称` })).toHaveValue(secondName);
  await page.getByRole('button', { name: '上传 2 首' }).click();
  await expect(page.getByText(firstName, { exact: true })).toBeVisible();
  await expect(page.getByText(secondName, { exact: true })).toBeVisible();

  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: `删除音乐 ${firstName}` }).click();
  await page.getByRole('button', { name: `删除音乐 ${secondName}` }).click();
});

function intersects(left: { x: number; y: number; width: number; height: number }, right: { x: number; y: number; width: number; height: number }) {
  return left.x < right.x + right.width && left.x + left.width > right.x && left.y < right.y + right.height && left.y + left.height > right.y;
}

async function postJson(page: import('@playwright/test').Page, path: string, body: unknown, token?: string) {
  return page.evaluate(async ({ path, body, token }) => {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  }, { path, body, token });
}

async function connectSocket(token: string): Promise<Socket> {
  const socket = io('http://127.0.0.1:3301', { auth: { token }, transports: ['websocket'], forceNew: true });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  return socket;
}

function ready(socket: Socket) {
  return new Promise<void>((resolve, reject) => {
    socket.timeout(5_000).emit('room:ready', { ready: true }, (error: Error | null, result: { ok: boolean; error?: string }) => {
      if (error || !result?.ok) reject(error ?? new Error(result?.error ?? 'ready failed'));
      else resolve();
    });
  });
}

function act(socket: Socket, type: 'call' | 'check') {
  return new Promise<void>((resolve, reject) => {
    socket.timeout(5_000).emit('game:action', { type }, (error: Error | null, result: { ok: boolean; error?: string }) => {
      if (error || !result?.ok) reject(error ?? new Error(result?.error ?? 'action failed'));
      else resolve();
    });
  });
}

async function inspectCanvas(page: import('@playwright/test').Page) {
  return page.locator('#live2d').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2');
    if (!gl) return { visiblePixels: 0, checksum: 0 };
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let visiblePixels = 0;
    let checksum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 8) visiblePixels += 1;
      checksum = (checksum + pixels[index] + pixels[index + 1] * 3 + pixels[index + 2] * 7 + pixels[index + 3] * 11) >>> 0;
    }
    return { visiblePixels, checksum };
  });
}
