import type { SoundClip } from './types.js';

export const BUILTIN_SOUND_CLIPS: SoundClip[] = [
  { id: 'french-check', name: '我要验牌', category: '法国赌神', duration: 1.190, source: '《赌侠Ⅱ之上海滩赌圣》国语短片段 / MyRingtone' },
  { id: 'french-shoes', name: '给我擦皮鞋', category: '法国赌神', duration: 1.141, source: '《赌侠Ⅱ之上海滩赌圣》国语短片段 / MyRingtone' },
  { id: 'french-fair', name: '牌没有问题', category: '法国赌神', duration: 1.634, source: '《赌侠Ⅱ之上海滩赌圣》国语短片段 / MyRingtone' },
  { id: 'french-no-look', name: '小瘪三，不用看了', category: '法国赌神', duration: 2.705, source: '《赌侠Ⅱ之上海滩赌圣》国语短片段 / MyRingtone' },
  { id: 'chow-laugh', name: '经典大笑', category: '周星驰', duration: 3.400, source: '耳聆网 soundid-43291《周星驰大笑》短片段，原站标注 CC0' },
  { id: 'god-entrance', name: '赌神登场', category: '周润发·赌神', duration: 4.500, source: '《赌神》出场配乐短片段（非台词） / 站长素材 140924267453' },
].map((clip) => ({ ...clip, url: `/sound-clips/${clip.id}.wav`, enabled: true, builtIn: true, createdAt: 0 }));
