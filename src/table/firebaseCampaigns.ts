import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from './firebaseVoice';
import type { TableRoomState } from './types';
import { normalizeRoomState, sanitizeRoomId } from './validation';

const MAX_INLINE_DATA_URL_CHARS = 24000;

export interface CloudCampaignSnapshot {
  roomId: string;
  version: number;
  updatedAt: number;
  map: TableRoomState['map'];
  tokens: TableRoomState['tokens'];
  props: TableRoomState['props'];
  pins: TableRoomState['pins'];
  spellTemplates: TableRoomState['spellTemplates'];
  drawings: TableRoomState['drawings'];
  walls: TableRoomState['walls'];
  fogEnabled: boolean;
  dynamicVision: boolean;
  fogShapes: TableRoomState['fogShapes'];
  combat: TableRoomState['combat'];
  soundscape: TableRoomState['soundscape'];
  handouts: TableRoomState['handouts'];
  playerPermissions: TableRoomState['playerPermissions'];
}

export interface CloudCampaignSummary {
  id: string;
  ownerUid: string;
  title: string;
  roomId: string;
  mapName: string;
  tokenCount: number;
  pinCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudCampaignRecord extends CloudCampaignSummary {
  snapshot: TableRoomState;
}

function sanitizeCampaignId(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  if (cleaned) return cleaned;
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `cmp_${Date.now().toString(36)}_${rnd}`;
}

function sanitizeCampaignTitle(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return cleaned || String(fallback || 'Arcane Campaign').slice(0, 80);
}

function timestampToMs(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

function stripOversizedInlineDataUrl(
  url: string | undefined,
  onStripped: () => void
): string {
  if (!url) return '';
  if (
    (url.startsWith('data:image/') || url.startsWith('data:model/')) &&
    url.length > MAX_INLINE_DATA_URL_CHARS
  ) {
    onStripped();
    return '';
  }
  return url;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

export function serializeRoomForCloud(
  roomState: TableRoomState,
  title: string,
  campaignId: string,
  uid: string
): {
  id: string;
  ownerUid: string;
  title: string;
  roomId: string;
  mapName: string;
  tokenCount: number;
  pinCount: number;
  snapshot: CloudCampaignSnapshot;
  strippedInlineAssetCount: number;
} {
  let strippedInlineAssetCount = 0;
  const noteStripped = () => {
    strippedInlineAssetCount += 1;
  };

  const normalized = normalizeRoomState(roomState, roomState.roomId);

  const sanitizedMap: TableRoomState['map'] = {
    ...normalized.map,
    imageUrl: stripOversizedInlineDataUrl(normalized.map.imageUrl, noteStripped),
    customBackdropUrl: normalized.map.customBackdropUrl
      ? stripOversizedInlineDataUrl(normalized.map.customBackdropUrl, noteStripped) || undefined
      : undefined,
  };

  const sanitizedTokens = normalized.tokens.slice(0, 200).map((t) => ({
    ...t,
    imageUrl: stripOversizedInlineDataUrl(t.imageUrl, noteStripped),
    model3dUrl: t.model3dUrl
      ? stripOversizedInlineDataUrl(t.model3dUrl, noteStripped) || undefined
      : undefined,
  }));

  const sanitizedProps = normalized.props.slice(0, 200).map((p) => ({
    ...p,
    imageUrl: stripOversizedInlineDataUrl(p.imageUrl, noteStripped),
    model3dUrl: p.model3dUrl
      ? stripOversizedInlineDataUrl(p.model3dUrl, noteStripped) || undefined
      : undefined,
  }));

  const sanitizedHandouts = normalized.handouts.slice(0, 60).map((h) => ({
    ...h,
    imageUrl: h.imageUrl
      ? stripOversizedInlineDataUrl(h.imageUrl, noteStripped) || undefined
      : undefined,
  }));

  const cleanPins = normalized.pins.slice(0, 200);

  const snapshot = stripUndefinedDeep<CloudCampaignSnapshot>({
    roomId: sanitizeRoomId(normalized.roomId),
    version: normalized.version,
    updatedAt: Date.now(),
    map: sanitizedMap,
    tokens: sanitizedTokens,
    props: sanitizedProps,
    pins: cleanPins,
    spellTemplates: normalized.spellTemplates.slice(0, 40),
    drawings: normalized.drawings.slice(0, 400),
    walls: normalized.walls.slice(0, 400),
    fogEnabled: Boolean(normalized.fogEnabled),
    dynamicVision: Boolean(normalized.dynamicVision),
    fogShapes: normalized.fogShapes.slice(0, 400),
    combat: normalized.combat,
    soundscape: normalized.soundscape,
    handouts: sanitizedHandouts,
    playerPermissions: normalized.playerPermissions,
  });

  const cleanTitle = sanitizeCampaignTitle(title, normalized.map.name || normalized.roomId);

  return {
    id: sanitizeCampaignId(campaignId),
    ownerUid: uid,
    title: cleanTitle,
    roomId: snapshot.roomId,
    mapName: String(sanitizedMap.name || snapshot.roomId).slice(0, 80),
    tokenCount: sanitizedTokens.length,
    pinCount: cleanPins.length,
    snapshot,
    strippedInlineAssetCount,
  };
}

export async function saveCloudCampaign(params: {
  uid: string;
  title: string;
  roomState: TableRoomState;
  campaignId?: string;
}): Promise<{ id: string; strippedInlineAssetCount: number }> {
  const cleanId = sanitizeCampaignId(params.campaignId);
  const path = `users/${params.uid}/campaigns/${cleanId}`;
  const ref = doc(db, 'users', params.uid, 'campaigns', cleanId);

  const prepared = serializeRoomForCloud(
    params.roomState,
    params.title,
    cleanId,
    params.uid
  );

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: prepared.title,
        roomId: prepared.roomId,
        mapName: prepared.mapName,
        tokenCount: prepared.tokenCount,
        pinCount: prepared.pinCount,
        snapshot: prepared.snapshot,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: prepared.id,
        ownerUid: prepared.ownerUid,
        title: prepared.title,
        roomId: prepared.roomId,
        mapName: prepared.mapName,
        tokenCount: prepared.tokenCount,
        pinCount: prepared.pinCount,
        snapshot: prepared.snapshot,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: prepared.id,
      strippedInlineAssetCount: prepared.strippedInlineAssetCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listCloudCampaigns(uid: string): Promise<CloudCampaignSummary[]> {
  const path = `users/${uid}/campaigns`;
  try {
    const q = query(
      collection(db, 'users', uid, 'campaigns'),
      orderBy('updatedAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        ownerUid: String(data.ownerUid || uid),
        title: String(data.title || 'Untitled Campaign'),
        roomId: sanitizeRoomId(data.roomId || 'arcane-hall'),
        mapName: String(data.mapName || 'Arcane Table'),
        tokenCount: Number(data.tokenCount ?? 0),
        pinCount: Number(data.pinCount ?? 0),
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadCloudCampaign(
  uid: string,
  campaignId: string
): Promise<CloudCampaignRecord | null> {
  const cleanId = sanitizeCampaignId(campaignId);
  const path = `users/${uid}/campaigns/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'campaigns', cleanId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const roomId = sanitizeRoomId(data.roomId || 'arcane-hall');
    const normalized = normalizeRoomState(data.snapshot, roomId);
    return {
      id: String(data.id || snap.id),
      ownerUid: String(data.ownerUid || uid),
      title: String(data.title || 'Untitled Campaign'),
      roomId,
      mapName: String(data.mapName || normalized.map.name || 'Arcane Table'),
      tokenCount: Number(data.tokenCount ?? normalized.tokens.length),
      pinCount: Number(data.pinCount ?? normalized.pins.length),
      createdAtMs: timestampToMs(data.createdAt),
      updatedAtMs: timestampToMs(data.updatedAt),
      snapshot: normalized,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function deleteCloudCampaign(
  uid: string,
  campaignId: string
): Promise<void> {
  const cleanId = sanitizeCampaignId(campaignId);
  const path = `users/${uid}/campaigns/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'campaigns', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
