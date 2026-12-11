export type TableToolMode =
  | 'select'
  | 'pan'
  | 'token'
  | 'pin'
  | 'measure'
  | 'draw'
  | 'eraser'
  | 'fog'
  | 'ping';

export interface PlayerTablePermissions {
  measure: boolean;
  ping: boolean;
  moveOwnTokens: boolean;
  manageTokens: boolean;
  draw: boolean;
  eraseAny: boolean;
  pins: boolean;
  fog: boolean;
  map: boolean;
}

export type GridType = 'square' | 'hex' | 'none';

export type TokenShape = 'circle' | 'square' | 'hex';

export type PinCategory = 'lore' | 'quest' | 'danger' | 'loot' | 'npc' | 'secret';

export type DrawingToolKind = 'brush' | 'line' | 'rect' | 'circle' | 'cone';

export type FogBrushMode = 'reveal' | 'cover';

export interface TableMapConfig {
  id: string;
  name: string;
  /** Data URL or local preset asset URL */
  imageUrl: string;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  gridType: GridType;
  gridSizePx: number;
  feetPerSquare: number;
  gridColor: string;
  gridOpacity: number;
  snapToGrid: boolean;
}

export interface TokenCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TableToken {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Grid squares diameter (e.g. 1 = Medium, 2 = Large, 3 = Huge, 0.5 = Tiny) */
  sizeUnits: number;
  rotation: number;
  shape: TokenShape;
  imageUrl: string;
  crop?: TokenCrop;
  borderColor: string;
  hpCurrent: number;
  hpMax: number;
  ac: number;
  elevationFt: number;
  auraRadiusFt: number;
  auraColor: string;
  conditions: string[];
  locked: boolean;
  hiddenFromPlayers: boolean;
  ownerPeerId?: string;
}

export interface TablePin {
  id: string;
  x: number;
  y: number;
  title: string;
  notes: string;
  category: PinCategory;
  color: string;
  gmOnly: boolean;
  createdBy: string;
  updatedAt: number;
}

export interface TableDrawing {
  id: string;
  kind: DrawingToolKind;
  color: string;
  strokeWidth: number;
  opacity: number;
  points: number[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
  angleDeg?: number;
  authorId: string;
}

export interface TableFogShape {
  id: string;
  mode: FogBrushMode;
  kind: 'brush' | 'rect' | 'circle';
  points?: number[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
  strokeWidth?: number;
}

export interface TablePingEvent {
  id: string;
  x: number;
  y: number;
  color: string;
  senderName: string;
  timestamp: number;
}

export interface TableSharedRoll {
  id: string;
  senderName: string;
  senderColor: string;
  checkLabel: string;
  notation: string;
  total: number;
  rolls: number[];
  dcTarget?: number | null;
  dcPassed?: boolean;
  isCriticalSuccess?: boolean;
  isCriticalFailure?: boolean;
  timestamp: number;
}

export type VoiceChannelId = 'main-hall' | 'whisper-sanctum' | 'tavern-lounge';

export type VoiceCodecPreset = 'speech' | 'studio';

export type WebRtcSignal =
  | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit };

export interface TableParticipant {
  peerId: string;
  name: string;
  color: string;
  role: 'gm' | 'player';
  voiceJoined: boolean;
  micMuted: boolean;
  isSpeaking: boolean;
  voiceChannel?: VoiceChannelId;
  cursor?: { x: number; y: number } | null;
}

export interface PartyMemberSummary {
  peerId: string;
  name: string;
  role: 'gm' | 'player';
  joinedAt: number;
}

export interface PartySummary {
  code: string;
  formattedCode: string;
  roomId: string;
  title: string;
  hostPeerId: string;
  hostName: string;
  locked: boolean;
  maxPlayers: number;
  memberCount: number;
  members: PartyMemberSummary[];
  createdAt: number;
  updatedAt: number;
}

export interface TableRoomState {
  roomId: string;
  version: number;
  updatedAt: number;
  map: TableMapConfig;
  tokens: TableToken[];
  pins: TablePin[];
  drawings: TableDrawing[];
  fogEnabled: boolean;
  fogShapes: TableFogShape[];
  recentRolls: TableSharedRoll[];
  playerPermissions: Record<string, PlayerTablePermissions>;
}

export type TableWsClientMessage =
  | {
      type: 'room:join';
      roomId: string;
      peer: Omit<TableParticipant, 'cursor'>;
      dmToken?: string;
      partyCode?: string;
      initialState?: TableRoomState;
      sinceSeq?: number;
    }
  | {
      type: 'map:update';
      roomId: string;
      patch: Partial<TableMapConfig>;
    }
  | {
      type: 'token:upsert';
      roomId: string;
      token: TableToken;
    }
  | {
      type: 'token:move';
      roomId: string;
      tokenId: string;
      x: number;
      y: number;
    }
  | {
      type: 'token:delete';
      roomId: string;
      tokenId: string;
    }
  | {
      type: 'pin:upsert';
      roomId: string;
      pin: TablePin;
    }
  | {
      type: 'pin:delete';
      roomId: string;
      pinId: string;
    }
  | {
      type: 'drawing:add';
      roomId: string;
      drawing: TableDrawing;
    }
  | {
      type: 'drawing:undo';
      roomId: string;
      authorId?: string;
    }
  | {
      type: 'drawing:erase';
      roomId: string;
      drawingIds: string[];
    }
  | {
      type: 'drawing:clear';
      roomId: string;
    }
  | {
      type: 'permissions:set';
      roomId: string;
      targetPeerId: string;
      permissions: Partial<PlayerTablePermissions>;
    }
  | {
      type: 'fog:toggle';
      roomId: string;
      enabled: boolean;
    }
  | {
      type: 'fog:add';
      roomId: string;
      shape: TableFogShape;
    }
  | {
      type: 'fog:clear';
      roomId: string;
    }
  | {
      type: 'ping:emit';
      roomId: string;
      ping: TablePingEvent;
    }
  | {
      type: 'cursor:move';
      roomId: string;
      x: number;
      y: number;
    }
  | {
      type: 'dice:roll';
      roomId: string;
      roll: TableSharedRoll;
    }
  | {
      type: 'voice:state';
      roomId: string;
      voiceJoined: boolean;
      micMuted: boolean;
      isSpeaking: boolean;
      voiceChannel?: VoiceChannelId;
    }
  | {
      type: 'voice:soundboard';
      roomId: string;
      channel: VoiceChannelId;
      cueId: string;
      senderName: string;
    }
  | {
      type: 'webrtc:signal';
      roomId: string;
      toPeerId: string;
      signal: WebRtcSignal;
    }
  | {
      type: 'ping';
      ts?: number;
    };

export type TableWsServerMessage =
  | {
      type: 'room:state';
      state: TableRoomState;
      participants: TableParticipant[];
      yourPeerId: string;
      yourRole?: 'gm' | 'player';
      party?: PartySummary | null;
      latestSeq?: number;
    }
  | {
      type: 'party:meta';
      party: PartySummary;
      seq?: number;
    }
  | {
      type: 'party:kicked';
      reason: string;
    }
  | {
      type: 'room:join_denied';
      code: 'LOCKED' | 'KICKED' | 'FULL' | 'NOT_FOUND';
      message: string;
    }
  | {
      type: 'peer:joined';
      peer: TableParticipant;
      seq?: number;
    }
  | {
      type: 'peer:updated';
      peer: TableParticipant;
      seq?: number;
    }
  | {
      type: 'peer:left';
      peerId: string;
      seq?: number;
    }
  | {
      type: 'map:updated';
      patch: Partial<TableMapConfig>;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'token:upserted';
      token: TableToken;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'token:moved';
      tokenId: string;
      x: number;
      y: number;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'token:deleted';
      tokenId: string;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'pin:upserted';
      pin: TablePin;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'pin:deleted';
      pinId: string;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'drawing:added';
      drawing: TableDrawing;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'drawing:replaced';
      drawings: TableDrawing[];
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'permissions:updated';
      playerPermissions: Record<string, PlayerTablePermissions>;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'fog:updated';
      fogEnabled: boolean;
      fogShapes: TableFogShape[];
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'ping:emitted';
      ping: TablePingEvent;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'cursor:moved';
      peerId: string;
      x: number;
      y: number;
    }
  | {
      type: 'dice:rolled';
      roll: TableSharedRoll;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'voice:soundboard';
      channel: VoiceChannelId;
      cueId: string;
      senderName: string;
      fromPeerId: string;
      seq?: number;
    }
  | {
      type: 'webrtc:signal';
      fromPeerId: string;
      signal: WebRtcSignal;
      seq?: number;
    }
  | {
      type: 'pong';
      ts: number;
    }
  | {
      type: 'error';
      message: string;
    };

