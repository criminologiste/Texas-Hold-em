import type { RoomView } from '../../shared/types.js';
import { canonicalEquityInput, type EquityInput } from './holdem-equity.js';

/** Only this viewer's cards are read. Opponents supply a status/count, never cards. */
export function viewerEquityInput(room: RoomView): EquityInput | null {
  if (room.meRole !== 'player' || room.status !== 'playing' || !room.table || !['preflop', 'flop', 'turn', 'river'].includes(room.table.phase)) return null;
  const me = room.players.find((player) => player.id === room.meId);
  if (!me || !['active', 'allin'].includes(me.status)) return null;
  const opponents = room.players.filter((player) => player.id !== room.meId && (player.status === 'active' || player.status === 'allin')).length;
  try {
    const input = { holeCards: [...me.cards], community: [...room.table.community], opponents };
    canonicalEquityInput(input);
    return input;
  }
  catch { return null; }
}

export function equityStrength(equity: number, opponents: number, tie: number): string {
  if (tie >= .9) return '多为平局';
  const relative = equity * (opponents + 1);
  if (relative < .65) return '偏弱';
  if (relative < .95) return '一般';
  if (relative < 1.25) return '可争';
  if (relative < 1.7) return '较强';
  return '强势';
}
