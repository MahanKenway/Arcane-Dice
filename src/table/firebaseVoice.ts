import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  PartySummary,
  TableParticipant,
  VoiceChannelId,
  VoiceCodecPreset,
  WebRtcSignal,
} from './types';
import {
  formatPartyCode,
  generateUnambiguousPartyCode,
  normalizePartyCode,
  sanitizePartyTitle,
  sanitizePeerId,
  sanitizeRoomId,
  sanitizeVoiceChannel,
} from './validation';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore appears offline. Verify Firebase configuration.');
      return false;
    }
    return true;
  }
}

export interface CloudVoicePreferences {
  micGainPercent: number;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
  spatialAudioEnabled: boolean;
  codecPreset: VoiceCodecPreset;
  pttEnabled: boolean;
  pttKey: string;
}

export function subscribeFirebaseAuth(
  cb: (state: { authReady: boolean; user: User | null }) => void
): Unsubscribe {
  testFirestoreConnection();
  return onAuthStateChanged(auth, (user) => {
    cb({ authReady: true, user });
  });
}

export async function signInWithGooglePopup(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function loadCloudVoicePreferences(
  uid: string
): Promise<CloudVoicePreferences | null> {
  const path = `users/${uid}/voicePreferences/studio`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'voicePreferences', 'studio'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      micGainPercent: Math.min(200, Math.max(0, Number(data.micGainPercent ?? 100))),
      noiseGateEnabled: Boolean(data.noiseGateEnabled ?? true),
      noiseGateThresholdDb: Math.min(-12, Math.max(-75, Number(data.noiseGateThresholdDb ?? -48))),
      spatialAudioEnabled: Boolean(data.spatialAudioEnabled ?? false),
      codecPreset: data.codecPreset === 'studio' ? 'studio' : 'speech',
      pttEnabled: Boolean(data.pttEnabled ?? false),
      pttKey: String(data.pttKey || 'v').slice(0, 16),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudVoicePreferences(
  uid: string,
  prefs: CloudVoicePreferences
): Promise<void> {
  const path = `users/${uid}/voicePreferences/studio`;
  try {
    await setDoc(doc(db, 'users', uid, 'voicePreferences', 'studio'), {
      ownerUid: uid,
      micGainPercent: Math.min(200, Math.max(0, Math.round(prefs.micGainPercent))),
      noiseGateEnabled: Boolean(prefs.noiseGateEnabled),
      noiseGateThresholdDb: Math.min(-12, Math.max(-75, Math.round(prefs.noiseGateThresholdDb))),
      spatialAudioEnabled: Boolean(prefs.spatialAudioEnabled),
      codecPreset: prefs.codecPreset === 'studio' ? 'studio' : 'speech',
      pttEnabled: Boolean(prefs.pttEnabled),
      pttKey: String(prefs.pttKey || 'v').slice(0, 16),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface FirestoreVoicePeer extends TableParticipant {
  ownerUid: string;
}

export async function upsertFirestoreVoicePeer(params: {
  roomId: string;
  peerId: string;
  uid: string;
  name: string;
  color: string;
  role: 'gm' | 'player';
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
  voiceChannel: VoiceChannelId;
}): Promise<void> {
  const cleanRoom = sanitizeRoomId(params.roomId);
  const cleanPeer = params.peerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanPeer) return;

  const roomPath = `voiceRooms/${cleanRoom}`;
  const roomRef = doc(db, 'voiceRooms', cleanRoom);
  try {
    const roomSnap = await getDoc(roomRef);
    if (!roomSnap.exists()) {
      await setDoc(roomRef, {
        roomId: cleanRoom,
        createdByUid: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, roomPath);
  }

  const peerPath = `voiceRooms/${cleanRoom}/peers/${cleanPeer}`;
  try {
    await setDoc(doc(db, 'voiceRooms', cleanRoom, 'peers', cleanPeer), {
      roomId: cleanRoom,
      peerId: cleanPeer,
      ownerUid: params.uid,
      name: String(params.name || 'Adventurer').slice(0, 40),
      color: String(params.color || '#dfc088').slice(0, 24),
      role: params.role === 'gm' ? 'gm' : 'player',
      voiceJoined: Boolean(params.voiceJoined),
      micMuted: Boolean(params.micMuted),
      isSpeaking: Boolean(params.isSpeaking),
      voiceChannel: sanitizeVoiceChannel(params.voiceChannel),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, peerPath);
  }
}

export async function removeFirestoreVoicePeer(
  roomId: string,
  peerId: string
): Promise<void> {
  const cleanRoom = sanitizeRoomId(roomId);
  const cleanPeer = peerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanPeer) return;
  const peerPath = `voiceRooms/${cleanRoom}/peers/${cleanPeer}`;
  try {
    await deleteDoc(doc(db, 'voiceRooms', cleanRoom, 'peers', cleanPeer));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, peerPath);
  }
}

export async function sendFirestoreRtcSignal(params: {
  roomId: string;
  fromPeerId: string;
  toPeerId: string;
  fromUid: string;
  toUid: string;
  signal: WebRtcSignal;
}): Promise<void> {
  const cleanRoom = sanitizeRoomId(params.roomId);
  const signalsPath = `voiceRooms/${cleanRoom}/signals`;
  try {
    const safePayload: Record<string, unknown> =
      params.signal.kind === 'ice'
        ? {
            candidate: String(params.signal.candidate.candidate || '').slice(0, 1024),
            sdpMid: String(params.signal.candidate.sdpMid || ''),
            sdpMLineIndex: Number(params.signal.candidate.sdpMLineIndex ?? 0),
          }
        : {
            type: String(params.signal.sdp.type || params.signal.kind),
            sdp: String(params.signal.sdp.sdp || '').slice(0, 12000),
          };

    await addDoc(collection(db, 'voiceRooms', cleanRoom, 'signals'), {
      roomId: cleanRoom,
      fromPeerId: params.fromPeerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      toPeerId: params.toPeerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      fromUid: params.fromUid,
      toUid: params.toUid,
      kind: params.signal.kind,
      payload: safePayload,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, signalsPath);
  }
}

export function subscribeFirestoreVoiceRoom(params: {
  roomId: string;
  uid: string;
  onPeers: (peers: FirestoreVoicePeer[]) => void;
  onSignal: (fromPeerId: string, signal: WebRtcSignal) => void;
}): Unsubscribe {
  const cleanRoom = sanitizeRoomId(params.roomId);
  const peersPath = `voiceRooms/${cleanRoom}/peers`;
  const signalsPath = `voiceRooms/${cleanRoom}/signals`;

  const peersQuery = query(
    collection(db, 'voiceRooms', cleanRoom, 'peers'),
    where('roomId', '==', cleanRoom),
    limit(40)
  );

  const unsubPeers = onSnapshot(
    peersQuery,
    (snap) => {
      const list: FirestoreVoicePeer[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          peerId: String(data.peerId || d.id),
          ownerUid: String(data.ownerUid || ''),
          name: String(data.name || 'Adventurer'),
          color: String(data.color || '#dfc088'),
          role: data.role === 'gm' ? 'gm' : 'player',
          voiceJoined: Boolean(data.voiceJoined),
          micMuted: Boolean(data.micMuted),
          isSpeaking: Boolean(data.isSpeaking),
          voiceChannel: sanitizeVoiceChannel(data.voiceChannel),
          cursor: null,
        });
      });
      params.onPeers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, peersPath);
    }
  );

  const signalsQuery = query(
    collection(db, 'voiceRooms', cleanRoom, 'signals'),
    where('toUid', '==', params.uid),
    limit(60)
  );

  const seenSignalIds = new Set<string>();
  const unsubSignals = onSnapshot(
    signalsQuery,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const docSnap = change.doc;
        if (seenSignalIds.has(docSnap.id)) return;
        seenSignalIds.add(docSnap.id);

        const data = docSnap.data();
        const fromPeerId = String(data.fromPeerId || '');
        const kind = data.kind;
        const payload = (data.payload || {}) as Record<string, unknown>;

        if (fromPeerId) {
          if (kind === 'offer' || kind === 'answer') {
            params.onSignal(fromPeerId, {
              kind,
              sdp: {
                type: kind,
                sdp: String(payload.sdp || ''),
              },
            });
          } else if (kind === 'ice') {
            params.onSignal(fromPeerId, {
              kind: 'ice',
              candidate: {
                candidate: String(payload.candidate || ''),
                sdpMid: String(payload.sdpMid || '0'),
                sdpMLineIndex: Number(payload.sdpMLineIndex ?? 0),
              },
            });
          }
        }

        deleteDoc(docSnap.ref).catch(() => {
          // Best-effort cleanup of consumed signaling envelope
        });
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, signalsPath);
    }
  );

  return () => {
    unsubPeers();
    unsubSignals();
  };
}

export async function createFirestoreParty(params: {
  uid: string;
  hostPeerId: string;
  hostName: string;
  title?: string;
  maxPlayers?: number;
}): Promise<PartySummary> {
  const code = generateUnambiguousPartyCode(6);
  const roomId = sanitizeRoomId(`party-${code.toLowerCase()}`);
  const hostPeerId = sanitizePeerId(params.hostPeerId) || `dm_${Date.now()}`;
  const hostName = String(params.hostName || 'Dungeon Master').trim().slice(0, 40) || 'Dungeon Master';
  const title = sanitizePartyTitle(params.title);
  const maxPlayers = Math.min(40, Math.max(2, Number(params.maxPlayers || 12)));
  const now = Date.now();

  const partyPath = `parties/${code}`;
  try {
    await setDoc(doc(db, 'parties', code), {
      code,
      roomId,
      title,
      hostUid: params.uid,
      hostPeerId,
      hostName,
      locked: false,
      maxPlayers,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'parties', code, 'members', hostPeerId), {
      code,
      peerId: hostPeerId,
      ownerUid: params.uid,
      name: hostName,
      role: 'gm',
      kicked: false,
      joinedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, partyPath);
  }

  return {
    code,
    formattedCode: formatPartyCode(code),
    roomId,
    title,
    hostPeerId,
    hostName,
    locked: false,
    maxPlayers,
    memberCount: 1,
    members: [{ peerId: hostPeerId, name: hostName, role: 'gm', joinedAt: now }],
    createdAt: now,
    updatedAt: now,
  };
}

export async function joinFirestoreParty(params: {
  code: string;
  uid: string;
  peerId: string;
  name: string;
}): Promise<{ party: PartySummary; role: 'gm' | 'player' }> {
  const code = normalizePartyCode(params.code);
  const peerId = sanitizePeerId(params.peerId);
  const name = String(params.name || 'Adventurer').trim().slice(0, 40) || 'Adventurer';
  if (!code || !peerId) {
    throw new Error('Invalid DM party code or peer identifier.');
  }

  const partyPath = `parties/${code}`;
  try {
    const snap = await getDoc(doc(db, 'parties', code));
    if (!snap.exists()) {
      throw new Error('Party code not found or has expired.');
    }
    const data = snap.data();
    const isDm = data.hostUid === params.uid;
    const role: 'gm' | 'player' = isDm ? 'gm' : 'player';

    const memberRef = doc(db, 'parties', code, 'members', peerId);
    const memberSnap = await getDoc(memberRef);
    if (memberSnap.exists()) {
      const mData = memberSnap.data();
      if (!isDm && mData.kicked === true) {
        throw new Error('You were removed from this party by the DM.');
      }
    } else {
      if (!isDm && data.locked === true) {
        throw new Error('This party is currently locked by the DM.');
      }
      await setDoc(memberRef, {
        code,
        peerId,
        ownerUid: params.uid,
        name,
        role,
        kicked: false,
        joinedAt: serverTimestamp(),
      });
    }

    const now = Date.now();
    return {
      role,
      party: {
        code,
        formattedCode: formatPartyCode(code),
        roomId: sanitizeRoomId(data.roomId),
        title: sanitizePartyTitle(data.title),
        hostPeerId: String(data.hostPeerId || ''),
        hostName: String(data.hostName || 'Dungeon Master'),
        locked: Boolean(data.locked),
        maxPlayers: Number(data.maxPlayers || 12),
        memberCount: 1,
        members: [],
        createdAt: now,
        updatedAt: now,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, partyPath);
  }
}

export async function setFirestorePartyLocked(code: string, locked: boolean): Promise<void> {
  const clean = normalizePartyCode(code);
  if (!clean) return;
  try {
    await updateDoc(doc(db, 'parties', clean), {
      locked,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parties/${clean}`);
  }
}

export async function kickFirestorePartyMember(code: string, targetPeerId: string): Promise<void> {
  const clean = normalizePartyCode(code);
  const cleanPeer = sanitizePeerId(targetPeerId);
  if (!clean || !cleanPeer) return;
  try {
    await updateDoc(doc(db, 'parties', clean, 'members', cleanPeer), {
      kicked: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `parties/${clean}/members/${cleanPeer}`);
  }
}
