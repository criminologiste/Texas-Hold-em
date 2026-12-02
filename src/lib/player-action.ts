import type { PlayerStatus } from '../../shared/types.js';

export type PlayerActionEmphasis = 'fold' | 'allin' | 'raise' | 'call' | 'check' | null;

export function playerActionEmphasis(status: PlayerStatus, lastAction: string | null, leaving = false): PlayerActionEmphasis {
  if (leaving || status === 'folded' || lastAction?.includes('弃牌')) return 'fold';
  if (status === 'allin' || lastAction?.includes('全下')) return 'allin';
  if (lastAction?.includes('加注')) return 'raise';
  if (lastAction?.includes('跟注')) return 'call';
  if (lastAction?.includes('过牌')) return 'check';
  return null;
}

export function playerActionLabel(action: PlayerActionEmphasis): string {
  return action === 'allin' ? 'ALL IN' : action === 'raise' ? '加注' : action === 'fold' ? '弃牌' : action === 'call' ? '跟注' : action === 'check' ? '过牌' : '';
}
