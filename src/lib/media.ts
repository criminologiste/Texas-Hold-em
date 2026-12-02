export function inferTrackName(filename: string): string {
  const withoutExtension = filename.replace(/\.[^.]+$/, '');
  const normalized = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (normalized || '背景音乐').slice(0, 40);
}

export type MusicPlaybackMode = 'single' | 'sequence' | 'shuffle';

export function nextTrackId(trackIds: string[], currentId: string | null, mode: MusicPlaybackMode, random: () => number = Math.random): string | null {
  if (!trackIds.length) return null;
  const currentIndex = trackIds.indexOf(currentId ?? '');
  if (mode === 'single') return currentId && trackIds.includes(currentId) ? currentId : trackIds[0];
  if (mode === 'sequence' || trackIds.length === 1) return currentIndex < 0 ? trackIds[0] : trackIds[(currentIndex + 1) % trackIds.length];
  const alternatives = trackIds.filter((id) => id !== currentId);
  return alternatives[Math.min(alternatives.length - 1, Math.floor(random() * alternatives.length))];
}
