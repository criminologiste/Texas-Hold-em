import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { VoiceSignal } from '../../shared/types.js';

export interface RealtimeVoiceControls {
  active: boolean;
  joining: boolean;
  micMuted: boolean;
  peerCount: number;
  remoteStreams: Array<{ socketId: string; stream: MediaStream }>;
  join: () => Promise<void>;
  leave: () => void;
  toggleMic: () => void;
}

const fallbackIceServers: RTCIceServer[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

export function useRealtimeVoice(socket: Socket | null, accountToken: string | undefined, muted: boolean, onError: (message: string) => void): RealtimeVoiceControls {
  const [active, setActive] = useState(false);
  const [joining, setJoining] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [peerCount, setPeerCount] = useState(0);
  const [remoteStreams, setRemoteStreams] = useState<Array<{ socketId: string; stream: MediaStream }>>([]);
  const activeRef = useRef(false);
  const micMutedRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef(new Map<string, RTCPeerConnection>());
  const knownPeersRef = useRef(new Set<string>());
  const connectedPeersRef = useRef(new Set<string>());
  const candidatesRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const iceServersRef = useRef<RTCIceServer[]>(fallbackIceServers);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const playbackAtRef = useRef(new Map<string, number>());

  const removePeer = useCallback((socketId: string) => {
    peersRef.current.get(socketId)?.close();
    peersRef.current.delete(socketId);
    connectedPeersRef.current.delete(socketId);
    candidatesRef.current.delete(socketId);
    setRemoteStreams((current) => current.filter((entry) => entry.socketId !== socketId));
  }, []);

  const sendSignal = useCallback((targetSocketId: string, signal: VoiceSignal) => {
    socket?.emit('voice:signal', { targetSocketId, signal });
  }, [socket]);

  const createPeer = useCallback(async (socketId: string, initiator: boolean) => {
    const existing = peersRef.current.get(socketId);
    if (existing) return existing;
    const peer = new RTCPeerConnection({ iceServers: iceServersRef.current });
    peersRef.current.set(socketId, peer);
    streamRef.current?.getTracks().forEach((track) => peer.addTrack(track, streamRef.current!));
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        const candidate = event.candidate.toJSON();
        sendSignal(socketId, { type: 'candidate', candidate: candidate.candidate ?? '', sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex, usernameFragment: candidate.usernameFragment });
      }
    };
    peer.ontrack = (event) => {
      const stream = event.streams[0];
      if (!stream) return;
      setRemoteStreams((current) => [...current.filter((entry) => entry.socketId !== socketId), { socketId, stream }]);
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') connectedPeersRef.current.add(socketId);
      if (peer.connectionState === 'disconnected') connectedPeersRef.current.delete(socketId);
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed') removePeer(socketId);
    };
    if (initiator) {
      await peer.setLocalDescription(await peer.createOffer());
      sendSignal(socketId, { type: 'offer', sdp: peer.localDescription!.sdp! });
    }
    return peer;
  }, [removePeer, sendSignal]);

  const joinSignaling = useCallback(() => {
    if (!socket?.connected || !activeRef.current) return;
    socket.emit('voice:join', async (result: { ok: boolean; peers?: string[]; error?: string }) => {
      if (!result?.ok) return onError(result?.error || '加入实时语音失败');
      knownPeersRef.current = new Set(result.peers ?? []);
      setPeerCount(knownPeersRef.current.size);
      for (const socketId of result.peers ?? []) {
        try {
          await createPeer(socketId, true);
        } catch {
          removePeer(socketId);
        }
      }
    });
  }, [createPeer, onError, removePeer, socket]);

  const startAudioPipeline = useCallback(async () => {
    if (!streamRef.current || audioContextRef.current) return;
    const AudioContextConstructor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioContextConstructor({ latencyHint: 'interactive' });
    await context.resume();
    const source = context.createMediaStreamSource(streamRef.current);
    const processor = context.createScriptProcessor(2048, 1, 1);
    const silentGain = context.createGain();
    const outputGain = context.createGain();
    silentGain.gain.value = 0;
    outputGain.gain.value = muted ? 0 : 1;
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(context.destination);
    outputGain.connect(context.destination);
    processor.onaudioprocess = (event) => {
      if (!activeRef.current || micMutedRef.current || !socket?.connected || knownPeersRef.current.size === 0) return;
      const samples = downsample(event.inputBuffer.getChannelData(0), context.sampleRate, 16_000);
      const encoded = encodePcm16(samples);
      socket.emit('voice:audio', { samples: encoded.buffer, sampleRate: 16_000, excludeSocketIds: [...connectedPeersRef.current] });
    };
    audioContextRef.current = context;
    audioSourceRef.current = source;
    processorRef.current = processor;
    silentGainRef.current = silentGain;
    outputGainRef.current = outputGain;
  }, [muted, socket]);

  const playFallbackAudio = useCallback((fromSocketId: string, payload: ArrayBuffer | Uint8Array, sampleRate: number) => {
    const context = audioContextRef.current;
    const output = outputGainRef.current;
    if (!context || !output || connectedPeersRef.current.has(fromSocketId) || sampleRate !== 16_000) return;
    const bytes = payload instanceof ArrayBuffer ? new Uint8Array(payload) : payload;
    if (!bytes.byteLength || bytes.byteLength % 2 !== 0) return;
    const aligned = bytes.byteOffset % 2 === 0 ? bytes : new Uint8Array(bytes);
    const encoded = new Int16Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 2);
    const buffer = context.createBuffer(1, encoded.length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < encoded.length; index += 1) channel[index] = encoded[index] / 0x8000;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(output);
    const previous = playbackAtRef.current.get(fromSocketId) ?? 0;
    const startAt = previous > context.currentTime + 0.6 ? context.currentTime + 0.04 : Math.max(context.currentTime + 0.04, previous);
    source.start(startAt);
    playbackAtRef.current.set(fromSocketId, startAt + buffer.duration);
  }, []);

  const leave = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    setJoining(false);
    setMicMuted(false);
    setPeerCount(0);
    micMutedRef.current = false;
    socket?.emit('voice:leave');
    for (const socketId of [...peersRef.current.keys()]) removePeer(socketId);
    knownPeersRef.current.clear();
    connectedPeersRef.current.clear();
    playbackAtRef.current.clear();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    processorRef.current?.disconnect();
    audioSourceRef.current?.disconnect();
    silentGainRef.current?.disconnect();
    outputGainRef.current?.disconnect();
    processorRef.current = null;
    audioSourceRef.current = null;
    silentGainRef.current = null;
    outputGainRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
  }, [removePeer, socket]);

  const join = useCallback(async () => {
    if (activeRef.current || joining) return;
    if (!socket?.connected) return onError('正在重新连接服务器');
    if (!navigator.mediaDevices?.getUserMedia) return onError('当前浏览器不支持实时语音');
    setJoining(true);
    try {
      if (accountToken) {
        const response = await fetch('/api/voice/ice', { headers: { Authorization: `Bearer ${accountToken}` } });
        if (response.ok) iceServersRef.current = await response.json() as RTCIceServer[];
      }
      streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      await startAudioPipeline();
      activeRef.current = true;
      setActive(true);
      setMicMuted(false);
      joinSignaling();
    } catch (error) {
      onError((error as DOMException).name === 'NotAllowedError' ? '麦克风权限未开启' : '无法启动实时语音');
    } finally {
      setJoining(false);
    }
  }, [accountToken, joinSignaling, joining, onError, socket, startAudioPipeline]);

  const toggleMic = useCallback(() => {
    const nextMuted = !micMuted;
    streamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !nextMuted; });
    micMutedRef.current = nextMuted;
    setMicMuted(nextMuted);
  }, [micMuted]);

  useEffect(() => {
    if (outputGainRef.current) outputGainRef.current.gain.value = muted ? 0 : 1;
  }, [muted]);

  useEffect(() => {
    if (!socket) return;
    const onConnect = () => joinSignaling();
    const onDisconnect = () => {
      for (const socketId of [...peersRef.current.keys()]) removePeer(socketId);
      knownPeersRef.current.clear();
      setPeerCount(0);
    };
    const onPeerJoined = ({ socketId }: { socketId: string }) => {
      knownPeersRef.current.add(socketId);
      setPeerCount(knownPeersRef.current.size);
    };
    const onPeerLeft = ({ socketId }: { socketId: string }) => {
      knownPeersRef.current.delete(socketId);
      setPeerCount(knownPeersRef.current.size);
      removePeer(socketId);
    };
    const onSignal = async ({ fromSocketId, signal }: { fromSocketId: string; signal: VoiceSignal }) => {
      try {
        const peer = await createPeer(fromSocketId, false);
        if (signal.type === 'offer' || signal.type === 'answer') {
          await peer.setRemoteDescription({ type: signal.type, sdp: signal.sdp });
          for (const candidate of candidatesRef.current.get(fromSocketId) ?? []) await peer.addIceCandidate(candidate);
          candidatesRef.current.delete(fromSocketId);
          if (signal.type === 'offer') {
            await peer.setLocalDescription(await peer.createAnswer());
            sendSignal(fromSocketId, { type: 'answer', sdp: peer.localDescription!.sdp! });
          }
        } else if (peer.remoteDescription) {
          await peer.addIceCandidate(signal);
        } else {
          candidatesRef.current.set(fromSocketId, [...(candidatesRef.current.get(fromSocketId) ?? []), signal]);
        }
      } catch {
        removePeer(fromSocketId);
      }
    };
    const onAudio = ({ fromSocketId, samples, sampleRate }: { fromSocketId: string; samples: ArrayBuffer | Uint8Array; sampleRate: number }) => playFallbackAudio(fromSocketId, samples, sampleRate);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('voice:peer-joined', onPeerJoined);
    socket.on('voice:peer-left', onPeerLeft);
    socket.on('voice:signal', onSignal);
    socket.on('voice:audio', onAudio);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('voice:peer-joined', onPeerJoined);
      socket.off('voice:peer-left', onPeerLeft);
      socket.off('voice:signal', onSignal);
      socket.off('voice:audio', onAudio);
      leave();
    };
  }, [createPeer, joinSignaling, leave, playFallbackAudio, removePeer, sendSignal, socket]);

  return { active, joining, micMuted, peerCount, remoteStreams, join, leave, toggleMic };
}

export function downsample(input: Float32Array, inputRate: number, outputRate: number): Float32Array {
  if (inputRate <= outputRate) return new Float32Array(input);
  const ratio = inputRate / outputRate;
  const output = new Float32Array(Math.floor(input.length / ratio));
  for (let outputIndex = 0; outputIndex < output.length; outputIndex += 1) {
    const start = Math.floor(outputIndex * ratio);
    const end = Math.min(input.length, Math.floor((outputIndex + 1) * ratio));
    let sum = 0;
    for (let inputIndex = start; inputIndex < end; inputIndex += 1) sum += input[inputIndex];
    output[outputIndex] = sum / Math.max(1, end - start);
  }
  return output;
}

export function encodePcm16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, input[index]));
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}
