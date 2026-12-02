import type { SoundCooldown } from '../../shared/types.js';
export type ReceivedSoundCooldown = SoundCooldown & { receivedAt: number };
export function receiveSoundCooldown(value: SoundCooldown): ReceivedSoundCooldown {
  return { ...value, receivedAt: performance.now() };
}
export function soundCooldownSeconds(value: SoundCooldown | null, now = performance.now()) {
  if (!value) return { room: 0, user: 0 };
  const receivedAt = (value as Partial<ReceivedSoundCooldown>).receivedAt;
  const serverNow = receivedAt === undefined ? Date.now() : value.serverNow + Math.max(0, now - receivedAt);
  return { room: Math.max(0, Math.ceil((value.roomUntil - serverNow) / 1000)), user: Math.max(0, Math.ceil((value.userUntil - serverNow) / 1000)) };
}
