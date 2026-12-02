export type SoundboardPreferences = { favorites: string[]; recent: string[] };
const key = 'poker-soundboard-v2';
export function readSoundboardPreferences(): SoundboardPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    const ids = (items: unknown) => Array.isArray(items) ? [...new Set(items.filter((id): id is string => typeof id === 'string' && id.length <= 100))].slice(0, 100) : [];
    return { favorites: ids(value.favorites), recent: ids(value.recent).slice(0, 12) };
  } catch { return { favorites: [], recent: [] }; }
}
export function saveSoundboardPreferences(value: SoundboardPreferences) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Session state still works when storage is unavailable. */ }
}
export function isPokerClip(item: { name: string; category: string }) {
  return /牌|梭哈|跟注|加注|全下|赌神|赌侠|赌圣|不跟/.test(`${item.name} ${item.category}`);
}
