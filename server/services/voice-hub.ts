export class VoiceHub {
  private readonly socketRooms = new Map<string, string>();
  private readonly roomSockets = new Map<string, Set<string>>();

  join(socketId: string, roomCode: string): string[] {
    this.leave(socketId);
    const members = this.roomSockets.get(roomCode) ?? new Set<string>();
    const peers = [...members];
    members.add(socketId);
    this.roomSockets.set(roomCode, members);
    this.socketRooms.set(socketId, roomCode);
    return peers;
  }

  leave(socketId: string): { roomCode: string; peers: string[] } | null {
    const roomCode = this.socketRooms.get(socketId);
    if (!roomCode) return null;
    this.socketRooms.delete(socketId);
    const members = this.roomSockets.get(roomCode);
    members?.delete(socketId);
    const peers = members ? [...members] : [];
    if (!members?.size) this.roomSockets.delete(roomCode);
    return { roomCode, peers };
  }

  canSignal(fromSocketId: string, targetSocketId: string): boolean {
    const roomCode = this.socketRooms.get(fromSocketId);
    return Boolean(roomCode && this.socketRooms.get(targetSocketId) === roomCode);
  }

  peers(socketId: string): string[] {
    const roomCode = this.socketRooms.get(socketId);
    if (!roomCode) return [];
    return [...(this.roomSockets.get(roomCode) ?? [])].filter((candidate) => candidate !== socketId);
  }
}
