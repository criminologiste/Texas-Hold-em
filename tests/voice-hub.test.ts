import { describe, expect, it } from 'vitest';
import { VoiceHub } from '../server/services/voice-hub.js';

describe('VoiceHub', () => {
  it('only permits signaling between joined sockets in the same room', () => {
    const hub = new VoiceHub();
    expect(hub.join('socket-a', 'ROOM01')).toEqual([]);
    expect(hub.join('socket-b', 'ROOM01')).toEqual(['socket-a']);
    expect(hub.join('socket-c', 'ROOM02')).toEqual([]);
    expect(hub.canSignal('socket-a', 'socket-b')).toBe(true);
    expect(hub.canSignal('socket-a', 'socket-c')).toBe(false);
    expect(hub.peers('socket-b')).toEqual(['socket-a']);
  });

  it('removes stale membership when a socket leaves or joins another room', () => {
    const hub = new VoiceHub();
    hub.join('socket-a', 'ROOM01');
    hub.join('socket-b', 'ROOM01');
    hub.join('socket-a', 'ROOM02');
    expect(hub.canSignal('socket-a', 'socket-b')).toBe(false);
    expect(hub.leave('socket-b')).toEqual({ roomCode: 'ROOM01', peers: [] });
    expect(hub.leave('missing')).toBeNull();
  });
});
