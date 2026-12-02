export async function musicPlaybackGain(file: File): Promise<number> {
  const Engine = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Engine) return 1;
  const context = new Engine();
  try {
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    let sum = 0, active = 0;
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const samples = audio.getChannelData(channel);
      // Sample uniformly over the full song; ignore silence at either end.
      for (let i = 0; i < samples.length; i += 8) if (Math.abs(samples[i]) > .008) { sum += samples[i] ** 2; active++; }
    }
    return active ? Math.max(.03, Math.min(1, .1 / Math.sqrt(sum / active))) : 1;
  } catch { return 1; }
  finally { await context.close(); }
}
