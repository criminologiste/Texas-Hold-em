import type { GameActionNotice } from '../../shared/types.js';
export type VoiceAction = GameActionNotice['action'];
export const ACTION_LABELS: Record<VoiceAction, string> = { fold: '弃牌', check: '过牌', call: '跟注', raise: '加注', allin: '全下' };
export const ACTION_CLIPS = {
  'saint-fold': { caption: '我不跟了', speaker: '秦沛角色' },
  'saint-shove': { caption: '全梭！', speaker: '周星驰角色' },
  'saint-again': { caption: '再梭一次', speaker: '周星驰角色' },
  'saint-calm': { caption: '请冷静一点', speaker: '《赌圣》裁判' },
  'knight-call': { caption: '我跟', speaker: '单立文角色' },
  'knight-shove': { caption: '我梭哈', speaker: '刘德华角色' },
  'knight-start': { caption: '我们开始吧', speaker: '刘德华角色' },
  'knight-fear': { caption: '你怕了吗？', speaker: '刘德华角色' },
  'knight-confidence': { caption: '这么有把握？', speaker: '单立文角色' },
  'french-shove': { caption: '跟你梭哈', speaker: '法国赌神' },
  'french-check': { caption: '我要验牌', speaker: '法国赌神' },
  'french-fair': { caption: '牌没有问题', speaker: '法国赌神' },
  'tony-finish': { caption: '我话讲完', speaker: '梁家辉角色' },
  'tony-vote': { caption: '谁赞成，谁反对？', speaker: '梁家辉角色' },
  'blackgold-no': { caption: '我反对！', speaker: '《黑金》角色' },
  'jackie-refuse': { caption: '其实我是拒绝的', speaker: '成龙广告原声' },
  'jackie-effects': { caption: '就不要再加特技上去', speaker: '成龙广告原声' },
  'chow-support': { caption: '我养你啊！', speaker: '周星驰角色' },
  'empress-cannot': { caption: '可是臣妾做不到啊', speaker: '蔡少芬角色' },
  'cec-again': { caption: '又怎么啦？', speaker: '张柏芝角色' },
  'cec-yes': { caption: '是啊', speaker: '张柏芝角色' },
  'cec-support': { caption: '不上班你养我吗？', speaker: '张柏芝角色' },
  'zixia-fairy': { caption: '神仙也好，妖怪也好', speaker: '朱茵角色' },
} as const;
type ClipId = keyof typeof ACTION_CLIPS;
type VoicePack = { id: string; name: string; description: string; preview: ClipId; clips: Record<VoiceAction, ClipId> };
export const ACTION_VOICES: readonly VoicePack[] = [
  { id: 'cinema', name: '港片群星', description: '经典对白 · 五动作齐全', preview: 'knight-shove', clips: { fold: 'saint-fold', check: 'tony-finish', call: 'knight-call', raise: 'tony-vote', allin: 'knight-shove' } },
  { id: 'stephen', name: '周星驰领衔', description: '喜剧联动 · 五动作齐全', preview: 'saint-shove', clips: { fold: 'jackie-refuse', check: 'saint-calm', call: 'chow-support', raise: 'saint-again', allin: 'saint-shove' } },
  { id: 'andy', name: '刘德华领衔', description: '赌侠联动 · 五动作齐全', preview: 'knight-shove', clips: { fold: 'saint-fold', check: 'knight-start', call: 'knight-call', raise: 'knight-fear', allin: 'knight-shove' } },
  { id: 'paul', name: '秦沛领衔', description: '沉稳交锋 · 五动作齐全', preview: 'saint-fold', clips: { fold: 'saint-fold', check: 'tony-finish', call: 'knight-call', raise: 'knight-confidence', allin: 'french-shove' } },
  { id: 'pal', name: '单立文领衔', description: '挑衅交锋 · 五动作齐全', preview: 'knight-call', clips: { fold: 'blackgold-no', check: 'knight-confidence', call: 'knight-call', raise: 'tony-vote', allin: 'knight-shove' } },
  { id: 'french', name: '法国赌神领衔', description: '验牌名场面 · 五动作齐全', preview: 'french-shove', clips: { fold: 'jackie-refuse', check: 'french-fair', call: 'knight-call', raise: 'french-check', allin: 'french-shove' } },
  { id: 'heroines', name: '女声剧场', description: '俏皮调侃 · 五动作齐全', preview: 'cec-support', clips: { fold: 'empress-cannot', check: 'cec-again', call: 'cec-yes', raise: 'zixia-fairy', allin: 'cec-support' } },
  { id: 'comedy', name: '港片喜剧', description: '轻松斗嘴 · 五动作齐全', preview: 'jackie-refuse', clips: { fold: 'jackie-refuse', check: 'jackie-effects', call: 'chow-support', raise: 'blackgold-no', allin: 'saint-again' } },
];
export type ActionVoiceStyle = string;
export function actionVoiceStyle(value: unknown): ActionVoiceStyle {
  return ACTION_VOICES.find((voice) => voice.id === value)?.id ?? 'cinema';
}
export function actionVoicePack(value: unknown) {
  return ACTION_VOICES.find((voice) => voice.id === actionVoiceStyle(value))!;
}
