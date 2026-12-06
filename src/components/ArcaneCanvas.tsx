import { useEffect, useRef, useState } from 'react';
import { Headphones, MessageCircle, Mic, MicOff, Users, X } from 'lucide-react';

type Room = { roomId: string; title: string; participants: number; updatedAt: string };
type Chat = { id: string; text: string; at: string };

function socketUrl(roomId: string) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/canvas/rooms/${encodeURIComponent(roomId)}`;
}

export default function ArcaneCanvas({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [roomId, setRoomId] = useState(() => localStorage.getItem('arcane_canvas_room') || 'tavern');
  const [room, setRoom] = useState<Room | null>(null);
  const [connected, setConnected] = useState(false);
  const [chat, setChat] = useState<Chat[]>([]);
  const [message, setMessage] = useState('');
  const [micEnabled, setMicEnabled] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, RTCPeerConnection>>({});

  useEffect(() => {
    if (!isOpen) return;
    const socket = new WebSocket(socketUrl(roomId));
    socketRef.current = socket;
    socket.onopen = () => setConnected(true);
    socket.onclose = () => setConnected(false);
    socket.onmessage = async (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'room-state') {
          setRoom(data.room);
          if (data.clientId) clientIdRef.current = data.clientId;
        }
        if (data.type === 'chat') setChat((items) => [...items.slice(-39), data]);
        if (data.type === 'peer-joined' && data.peerId) await createOffer(data.peerId);
        if (data.type === 'signal') await handleSignal(data);
      } catch { /* Ignore malformed room messages. */ }
    };
    return () => {
      socket.close();
      (Object.values(peersRef.current) as RTCPeerConnection[]).forEach((peer) => peer.close());
      peersRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, roomId]);

  async function handleSignal(data: any) {
    if (!data.sender || data.sender === 'self') return;
    let peer = peersRef.current[data.sender];
    if (!peer) {
      peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      peersRef.current[data.sender] = peer;
      streamRef.current?.getTracks().forEach((track) => peer!.addTrack(track, streamRef.current!));
      peer.onicecandidate = (event) => event.candidate && send({ type: 'signal', target: data.sender, signal: { candidate: event.candidate } });
    }
    if (data.signal?.offer) {
      await peer.setRemoteDescription(data.signal.offer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      send({ type: 'signal', target: data.sender, signal: { answer } });
    } else if (data.signal?.answer) await peer.setRemoteDescription(data.signal.answer);
    else if (data.signal?.candidate) await peer.addIceCandidate(data.signal.candidate);
  }

  async function createOffer(peerId: string) {
    const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    peersRef.current[peerId] = peer;
    streamRef.current?.getTracks().forEach((track) => peer.addTrack(track, streamRef.current!));
    peer.onicecandidate = (event) => event.candidate && send({ type: 'signal', target: peerId, signal: { candidate: event.candidate } });
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    send({ type: 'signal', target: peerId, signal: { offer } });
  }

  function send(payload: unknown) { if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(JSON.stringify(payload)); }

  async function toggleMic() {
    if (micEnabled) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setMicEnabled(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      streamRef.current = stream;
      setMicEnabled(true);
      // New peers can use this stream when they exchange offers. The room server never receives audio.
    } catch { setMicEnabled(false); }
  }

  function joinRoom() {
    const next = roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 40) || 'tavern';
    localStorage.setItem('arcane_canvas_room', next);
    setRoomId(next);
  }

  function sendChat() {
    const text = message.trim();
    if (!text) return;
    send({ type: 'chat', text });
    setMessage('');
  }

  if (!isOpen) return null;
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md" onClick={onClose}>
    <section className="w-full max-w-3xl overflow-hidden rounded-3xl border border-[#dfc088]/30 bg-[#151313]/95 shadow-2xl" onClick={(event) => event.stopPropagation()}>
      <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div><p className="font-serif text-xl text-[#f5e3be]">Arcane Canvas</p><p className="text-xs text-slate-400">Shared tabletop, presence, chat and peer-to-peer voice</p></div>
        <button onClick={onClose} aria-label="Close Canvas" className="rounded-full p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X size={18} /></button>
      </header>
      <div className="grid gap-4 p-5 md:grid-cols-[1.1fr_.9fr]">
        <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
          <div className="mb-5 flex items-center gap-2"><Users size={17} className="text-[#dfc088]" /><span className="text-sm text-slate-200">Room</span><span className={`ml-auto text-xs ${connected ? 'text-emerald-300' : 'text-amber-300'}`}>{connected ? 'Connected' : 'Connecting…'}</span></div>
          <div className="flex gap-2"><input value={roomId} onChange={(e) => setRoomId(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && joinRoom()} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-[#dfc088]/60" placeholder="room-name" /><button onClick={joinRoom} className="rounded-xl bg-[#c9a461]/25 px-4 text-sm text-[#f5e3be] hover:bg-[#c9a461]/40">Join</button></div>
          <div className="mt-5 flex items-center justify-between rounded-xl bg-white/5 p-3"><div><p className="text-sm text-slate-200">{room?.title || 'Arcane Canvas Room'}</p><p className="text-xs text-slate-500">{room?.participants || 0} participant{room?.participants === 1 ? '' : 's'}</p></div><button onClick={toggleMic} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${micEnabled ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-slate-300'}`}>{micEnabled ? <Mic size={15} /> : <MicOff size={15} />}{micEnabled ? 'Mic on' : 'Enable mic'}</button></div>
          <div className="mt-5 flex min-h-40 items-center justify-center rounded-2xl border border-dashed border-[#dfc088]/20 bg-[radial-gradient(circle_at_center,rgba(201,164,97,.13),transparent_60%)] text-center"><div><Headphones className="mx-auto mb-2 text-[#dfc088]/70" size={28} /><p className="text-sm text-slate-300">Canvas voice space</p><p className="mt-1 max-w-xs text-xs text-slate-500">Voice stays peer-to-peer. The room only exchanges presence and WebRTC signaling.</p></div></div>
        </div>
        <div className="flex min-h-80 flex-col rounded-2xl border border-white/10 bg-black/20 p-4"><div className="mb-3 flex items-center gap-2 text-sm text-slate-200"><MessageCircle size={16} className="text-[#dfc088]" /> Table chat</div><div className="flex-1 space-y-2 overflow-y-auto">{chat.length === 0 && <p className="text-xs text-slate-500">No messages yet. Invite your party with the room name.</p>}{chat.map((item) => <div key={item.id} className="rounded-xl bg-white/5 px-3 py-2 text-sm text-slate-300">{item.text}</div>)}</div><div className="mt-3 flex gap-2"><input value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendChat()} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none" placeholder="Message the table…" /><button onClick={sendChat} className="rounded-xl bg-[#dfc088] px-3 text-sm font-semibold text-[#201912]">Send</button></div></div>
      </div>
    </section>
  </div>;
}
