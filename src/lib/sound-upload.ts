import { MAX_SOUND_SECONDS } from '../../shared/audio-limits';
export async function decodeSoundFile(file: File): Promise<AudioBuffer> {
  if (file.size > 10 * 1024 * 1024) throw new Error('原始音频请控制在 10MB 内');
  const Engine = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Engine) throw new Error('当前浏览器不支持音频裁剪，请使用 Chrome 或新版 Safari');
  const context = new Engine();
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    if (!Number.isFinite(buffer.duration) || buffer.duration > 120) throw new Error('请选择两分钟以内的素材，再裁剪成短音效');
    return buffer;
  } finally { await context.close(); }
}

export function encodeSoundWav(samples: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2), view = new DataView(buffer);
  const text = (offset: number, value: string) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 24000, true); view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767)), true));
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function prepareSoundUpload(buffer: AudioBuffer, start: number, end: number): Promise<Blob> {
  const duration = end - start;
  if (![start, end].every(Number.isFinite) || start < 0 || end > buffer.duration + .001 || duration < .3 || duration > MAX_SOUND_SECONDS) throw new Error('请选取 0.3–20 秒，保留完整语句与自然收尾');
  const context = new OfflineAudioContext(1, Math.round(duration * 24000), 24000);
  const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); source.start(0, start, duration);
  const rendered = await context.startRendering();
  const samples = rendered.getChannelData(0);
  // Level quiet uploads without hard clipping. Short boundary ramps remove clicks.
  let energy = 0, count = 0, peak = 0;
  for (const sample of samples) { peak = Math.max(peak, Math.abs(sample)); if (Math.abs(sample) > .01) { energy += sample * sample; count++; } }
  const gain = count ? Math.min(4, .13 / Math.sqrt(energy / count), .89 / Math.max(peak, .001)) : 1;
  const ramp = Math.min(240, Math.floor(samples.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] *= gain * Math.min(1, i / ramp, (samples.length - 1 - i) / ramp);
  return encodeSoundWav(samples);
}
