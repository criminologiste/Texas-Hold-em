import { afterEach, expect, it, vi } from 'vitest';
import { receiveSoundCooldown, soundCooldownSeconds } from '../src/lib/sound-cooldown.js';
afterEach(() => vi.restoreAllMocks());
it('counts server deadlines from receipt, not when the panel is reopened', () => {
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  const snapshot = receiveSoundCooldown({ serverNow: 500000, roomUntil: 505000, userUntil: 515000 });
  expect(soundCooldownSeconds(snapshot, 1000)).toEqual({ room: 5, user: 15 });
  expect(soundCooldownSeconds(snapshot, 7000)).toEqual({ room: 0, user: 9 });
  vi.spyOn(Date, 'now').mockReturnValue(-100000000);
  expect(soundCooldownSeconds(snapshot, 17000)).toEqual({ room: 0, user: 0 });
});
it('shows the same room deadline to different recipients despite different personal cooldowns', () => {
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  const sender = receiveSoundCooldown({ serverNow: 100000, roomUntil: 110000, userUntil: 115000 });
  const recipient = receiveSoundCooldown({ serverNow: 100000, roomUntil: 110000, userUntil: 0 });
  expect(soundCooldownSeconds(sender, 3000)).toEqual({ room: 8, user: 13 });
  expect(soundCooldownSeconds(recipient, 3000)).toEqual({ room: 8, user: 0 });
});
