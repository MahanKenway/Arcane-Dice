import React, { useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { createUid, isTokenInsideSpellTemplate, PIN_CATEGORY_META } from '../table/presets';
import { computeVisibilityPolygon, distancePointToSegment } from '../table/visionMath';
import {
  ATMOSPHERE_PRESETS,
  CHARACTER_3D_BY_ID,
  MODEL_3D_BY_ID,
} from '../table/models3dCatalog';
import { getOrRequestGlbTopDownSprite } from '../table/glbTopDownCache';
import type {
  DrawingToolKind,
  FogBrushMode,
  GridType,
  PlayerTablePermissions,
  TableCombatFxEvent,
  TableDrawing,
  TableFogShape,
  TableMapProp,
  TableParticipant,
  TablePin,
  TablePingEvent,
  TableRoomState,
  TableSpellTemplate,
  TableToolMode,
  TableWallSegment,
  WallSegmentKind,
} from '../table/types';

export interface ArcaneTableCanvasHandle {
  fitToMap: () => void;
  focusPoint: (x: number, y: number) => void;
  zoomBy: (factor: number) => void;
}

export interface TableBackdropSnapshot {
  canvas: HTMLCanvasElement;
  viewportWidth: number;
  viewportHeight: number;
  originLeft: number;
  originTop: number;
}

export type CanvasSnapOverride = 'room' | 'free' | 'snap';

interface ArcaneTableCanvasProps {
  canvasRef?: React.MutableRefObject<ArcaneTableCanvasHandle | null>;
  isActive?: boolean;
  roomState: TableRoomState;
  toolMode: TableToolMode;
  snapOverride?: CanvasSnapOverride;
  drawingKind: DrawingToolKind;
  drawingColor: string;
  drawingStrokeWidth: number;
  eraserSize?: number;
  fogBrushMode: FogBrushMode;
  fogBrushSize: number;
  isGmView: boolean;
  permissions: PlayerTablePermissions;
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  selectedTokenId: string | null;
  targetTokenId?: string | null;
  selectedPropId?: string | null;
  selectedPinId: string | null;
  selectedTemplateId?: string | null;
  wallKind?: WallSegmentKind;
  activePings: TablePingEvent[];
  activeFx?: TableCombatFxEvent[];
  participants: TableParticipant[];
  remoteCursors: Record<string, { x: number; y: number }>;
  onSelectToken: (tokenId: string | null) => void;
  onSelectProp?: (propId: string | null) => void;
  onSelectPin: (pinId: string | null) => void;
  onSelectTemplate?: (templateId: string | null) => void;
  onPlaceTokenAt: (x: number, y: number) => void;
  onPlacePinAt: (x: number, y: number) => void;
  onPlaceTemplateAt?: (x: number, y: number) => void;
  onUpsertTemplate?: (template: TableSpellTemplate) => void;
  onMoveToken: (tokenId: string, x: number, y: number, commit: boolean) => void;
  onUpsertProp?: (prop: TableMapProp) => void;
  onMovePin: (pin: TablePin) => void;
  onAddDrawing: (drawing: TableDrawing) => void;
  onEraseDrawings: (drawingIds: string[]) => void;
  onAddFogShape: (shape: TableFogShape) => void;
  onUpsertWall?: (wall: TableWallSegment) => void;
  onDeleteWall?: (wallId: string) => void;
  onEmitPing: (ping: TablePingEvent) => void;
  onEmitCursor: (x: number, y: number) => void;
  onZoomChange: (zoomPercent: number) => void;
  onCursorCoordsChange: (coords: { x: number; y: number } | null) => void;
  onBackdropSnapshot?: (snapshot: TableBackdropSnapshot) => void;
}

function snapCoordToGrid(
  x: number,
  y: number,
  gridSize: number,
  snapEnabled: boolean,
  sizeUnits: number = 1,
  gridType: GridType = 'square',
  offsetX: number = 0,
  offsetY: number = 0
): { x: number; y: number } {
  if (!snapEnabled || gridSize <= 4 || gridType === 'none') return { x, y };

  if (gridType === 'hex') {
    const r = gridSize / 1.732;
    const hexH = Math.sqrt(3) * r;
    const horizStep = r * 1.5;
    const relX = x - offsetX - r;
    const col = Math.round(relX / horizStep);
    const parity = ((col % 2) + 2) % 2;
    const stagger = parity === 1 ? hexH / 2 : 0;
    const relY = y - offsetY - stagger - hexH / 2;
    const row = Math.round(relY / hexH);
    return {
      x: offsetX + col * horizStep + r,
      y: offsetY + row * hexH + stagger + hexH / 2,
    };
  }

  // Odd-sized tokens snap to cell center; even-sized (2x2, 4x4) snap to grid intersections
  const halfCellOffset = Math.round(sizeUnits) % 2 === 1 ? gridSize / 2 : 0;
  return {
    x: offsetX + Math.round((x - offsetX - halfCellOffset) / gridSize) * gridSize + halfCellOffset,
    y: offsetY + Math.round((y - offsetY - halfCellOffset) / gridSize) * gridSize + halfCellOffset,
  };
}

function computeMoveDistance(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  gridPx: number,
  feetPerSq: number,
  gridType: GridType,
  snapped: boolean
): { squares: number; feet: number } {
  const safeGridPx = Math.max(10, gridPx);
  const dx = Math.abs(endX - startX);
  const dy = Math.abs(endY - startY);
  const euclidSq = Math.hypot(dx, dy) / safeGridPx;
  const squares =
    snapped && gridType === 'square' ? Math.max(dx, dy) / safeGridPx : euclidSq;
  const rawFeet = squares * feetPerSq;
  const feet =
    snapped && gridType !== 'none'
      ? Math.round(rawFeet / 5) * 5 || Math.round(rawFeet)
      : Math.round(rawFeet);
  return { squares, feet };
}

function drawPolygonClip(ctx: any, sides: number, radius: number) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides - Math.PI / 2;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function doesEraserHitDrawing(
  drw: TableDrawing,
  px: number,
  py: number,
  eraserRadius: number
): boolean {
  const strokePad = Math.max(2, (drw.strokeWidth || 4) / 2);
  const threshold = eraserRadius + strokePad;

  if (drw.kind === 'brush' || drw.kind === 'line') {
    const pts = drw.points || [];
    if (pts.length < 2) return false;
    if (pts.length === 2) {
      return Math.hypot(px - pts[0], py - pts[1]) <= threshold;
    }
    for (let i = 0; i <= pts.length - 4; i += 2) {
      if (distPointToSegment(px, py, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= threshold) {
        return true;
      }
    }
    return false;
  }

  if (drw.kind === 'rect') {
    const rx = drw.x || 0;
    const ry = drw.y || 0;
    const rw = drw.width || 0;
    const rh = drw.height || 0;
    return (
      px >= rx - threshold &&
      px <= rx + rw + threshold &&
      py >= ry - threshold &&
      py <= ry + rh + threshold
    );
  }

  if (drw.kind === 'circle') {
    const cx = drw.x || 0;
    const cy = drw.y || 0;
    const cr = drw.radius || 0;
    return Math.hypot(px - cx, py - cy) <= cr + threshold;
  }

  if (drw.kind === 'cone') {
    const cx = drw.x || 0;
    const cy = drw.y || 0;
    const cr = drw.radius || 0;
    const dist = Math.hypot(px - cx, py - cy);
    if (dist > cr + threshold) return false;
    if (dist <= threshold) return true;
    const pointDeg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI;
    const centerDeg = (drw.angleDeg || 0) + 26.5;
    let diff = ((pointDeg - centerDeg + 180) % 360 + 360) % 360 - 180;
    if (diff < -180) diff += 360;
    const angularTol = 26.5 + (Math.atan2(threshold, dist) * 180) / Math.PI;
    return Math.abs(diff) <= angularTol;
  }

  return false;
}

export default function ArcaneTableCanvas({
  canvasRef,
  isActive = true,
  roomState,
  toolMode,
  snapOverride = 'room',
  drawingKind,
  drawingColor,
  drawingStrokeWidth,
  eraserSize = 26,
  fogBrushMode,
  fogBrushSize,
  isGmView,
  permissions,
  localPeerId,
  localPeerName,
  localPeerColor,
  selectedTokenId,
  targetTokenId = null,
  selectedPropId = null,
  selectedPinId,
  selectedTemplateId = null,
  wallKind = 'wall',
  activePings,
  activeFx = [],
  participants,
  remoteCursors,
  onSelectToken,
  onSelectProp,
  onSelectPin,
  onSelectTemplate,
  onPlaceTokenAt,
  onPlacePinAt,
  onPlaceTemplateAt,
  onUpsertTemplate,
  onMoveToken,
  onUpsertProp,
  onMovePin,
  onAddDrawing,
  onEraseDrawings,
  onAddFogShape,
  onUpsertWall,
  onDeleteWall,
  onEmitPing,
  onEmitCursor,
  onZoomChange,
  onCursorCoordsChange,
  onBackdropSnapshot,
}: ArcaneTableCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const layersRef = useRef<{
    map: Konva.Group & { batchDraw: () => void };
    grid: Konva.Group & { batchDraw: () => void };
    props: Konva.Group & { batchDraw: () => void };
    drawings: Konva.Group & { batchDraw: () => void };
    templates: Konva.Group & { batchDraw: () => void };
    walls: Konva.Group & { batchDraw: () => void };
    tokens: Konva.Group & { batchDraw: () => void };
    pins: Konva.Group & { batchDraw: () => void };
    fog: Konva.Group & { batchDraw: () => void };
    overlay: Konva.Layer;
  } | null>(null);

  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const failedImagesRef = useRef<Set<string>>(new Set());
  const spacePressedRef = useRef(false);
  const altPressedRef = useRef(false);
  const shiftPressedRef = useRef(false);
  const pingAnimRef = useRef<Konva.Animation | null>(null);
  const weatherCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasFittedVisibleRef = useRef(false);
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchStateRef = useRef<{
    lastDist: number;
    lastCenter: { x: number; y: number };
  } | null>(null);

  const eraserCursorRef = useRef<Konva.Circle | null>(null);
  const erasedInStrokeRef = useRef<Set<string>>(new Set());
  const activeDragStateRef = useRef<{
    tokenId: string;
    startX: number;
    startY: number;
    rulerGroup: Konva.Group | null;
  } | null>(null);
  const pendingRenderAfterDragRef = useRef(false);
  const renderTokensFnRef = useRef<() => void>(() => {});
  const rightPanRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startStageX: number;
    startStageY: number;
  } | null>(null);

  const shouldSnapNow = (overrideProp = snapOverride, mapSnap = roomState.map.snapToGrid): boolean => {
    const base = overrideProp === 'free' ? false : overrideProp === 'snap' ? true : mapSnap;
    return shiftPressedRef.current ? !base : base;
  };

  const propsRef = useRef({
    isActive,
    roomState,
    toolMode,
    snapOverride,
    drawingKind,
    drawingColor,
    drawingStrokeWidth,
    eraserSize,
    fogBrushMode,
    fogBrushSize,
    isGmView,
    permissions,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    targetTokenId,
    selectedPropId,
    selectedPinId,
    selectedTemplateId,
    wallKind,
    onSelectToken,
    onSelectProp,
    onSelectPin,
    onSelectTemplate,
    onPlaceTokenAt,
    onPlacePinAt,
    onPlaceTemplateAt,
    onUpsertTemplate,
    onMoveToken,
    onUpsertProp,
    onMovePin,
    onAddDrawing,
    onEraseDrawings,
    onAddFogShape,
    onUpsertWall,
    onDeleteWall,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
    onBackdropSnapshot,
  });
  propsRef.current = {
    isActive,
    roomState,
    toolMode,
    snapOverride,
    drawingKind,
    drawingColor,
    drawingStrokeWidth,
    eraserSize,
    fogBrushMode,
    fogBrushSize,
    isGmView,
    permissions,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    targetTokenId,
    selectedPropId,
    selectedPinId,
    selectedTemplateId,
    wallKind,
    onSelectToken,
    onSelectProp,
    onSelectPin,
    onSelectTemplate,
    onPlaceTokenAt,
    onPlacePinAt,
    onPlaceTemplateAt,
    onUpsertTemplate,
    onMoveToken,
    onUpsertProp,
    onMovePin,
    onAddDrawing,
    onEraseDrawings,
    onAddFogShape,
    onUpsertWall,
    onDeleteWall,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
    onBackdropSnapshot,
  };

  const gestureRef = useRef<{
    active: boolean;
    kind: 'draw' | 'erase' | 'fog' | 'measure' | 'wall' | null;
    startX: number;
    startY: number;
    points: number[];
    previewNode: Konva.Node | null;
  }>({
    active: false,
    kind: null,
    startX: 0,
    startY: 0,
    points: [],
    previewNode: null,
  });

  const scheduleBackdropCapture = () => {
    if (!propsRef.current.isActive || !propsRef.current.onBackdropSnapshot) return;
    if (snapshotTimerRef.current !== null) clearTimeout(snapshotTimerRef.current);
    snapshotTimerRef.current = setTimeout(() => {
      snapshotTimerRef.current = null;
      const stage = stageRef.current;
      const container = containerRef.current;
      if (!stage || !container) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw < 40 || ch < 40) return;

      const rect = container.getBoundingClientRect();
      try {
        const snapshotCanvas = stage.toCanvas({ pixelRatio: 0.35 });
        propsRef.current.onBackdropSnapshot?.({
          canvas: snapshotCanvas,
          viewportWidth: cw,
          viewportHeight: ch,
          originLeft: rect.left,
          originTop: rect.top,
        });
      } catch {
        // Fallback procedural dark tabletop snapshot if cross-origin asset taints 2D canvas
        const fallback = document.createElement('canvas');
        fallback.width = Math.max(64, Math.round(cw * 0.25));
        fallback.height = Math.max(64, Math.round(ch * 0.25));
        const ctx = fallback.getContext('2d');
        if (ctx) {
          const grad = ctx.createRadialGradient(
            fallback.width * 0.5,
            fallback.height * 0.5,
            8,
            fallback.width * 0.5,
            fallback.height * 0.5,
            fallback.width * 0.65
          );
          grad.addColorStop(0, '#181426');
          grad.addColorStop(1, '#07060d');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, fallback.width, fallback.height);
          propsRef.current.onBackdropSnapshot?.({
            canvas: fallback,
            viewportWidth: cw,
            viewportHeight: ch,
            originLeft: rect.left,
            originTop: rect.top,
          });
        }
      }
    }, 110);
  };

  const getCachedImage = (url: string, onLoaded: () => void): HTMLImageElement | null => {
    if (!url || failedImagesRef.current.has(url)) return null;
    const cached = imageCacheRef.current.get(url);
    if (cached) {
      return cached.complete && cached.naturalWidth > 0 ? cached : null;
    }
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      onLoaded();
      scheduleBackdropCapture();
    };
    img.onerror = () => {
      imageCacheRef.current.delete(url);
      failedImagesRef.current.add(url);
    };
    img.src = url;
    imageCacheRef.current.set(url, img);
    return null;
  };

  const fitToMap = () => {
    const stage = stageRef.current;
    const container = containerRef.current;
    if (!stage || !container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw < 40 || ch < 40) return;

    const { map } = propsRef.current.roomState;
    const mapW = Math.max(400, map.width * map.scale);
    const mapH = Math.max(300, map.height * map.scale);
    const scale = Math.min(1.5, Math.max(0.2, Math.min((cw - 96) / mapW, (ch - 96) / mapH)));
    stage.scale({ x: scale, y: scale });
    stage.position({
      x: (cw - mapW * scale) / 2 - map.offsetX * scale,
      y: (ch - mapH * scale) / 2 - map.offsetY * scale,
    });
    stage.batchDraw();
    propsRef.current.onZoomChange(Math.round(scale * 100));
    scheduleBackdropCapture();
  };

  const focusPoint = (x: number, y: number) => {
    const stage = stageRef.current;
    const container = containerRef.current;
    if (!stage || !container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw < 40 || ch < 40) return;
    const scale = Math.max(stage.scaleX(), 0.9);
    stage.to({
      scaleX: scale,
      scaleY: scale,
      x: cw / 2 - x * scale,
      y: ch / 2 - y * scale,
      duration: 0.24,
      easing: Konva.Easings.EaseOut,
      onFinish: () => {
        propsRef.current.onZoomChange(Math.round(scale * 100));
        scheduleBackdropCapture();
      },
    });
  };

  const zoomBy = (factor: number) => {
    const stage = stageRef.current;
    const container = containerRef.current;
    if (!stage || !container) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw < 40 || ch < 40) return;
    const oldScale = stage.scaleX();
    const newScale = Math.min(4.5, Math.max(0.15, oldScale * factor));
    const center = { x: cw / 2, y: ch / 2 };
    const mousePointTo = {
      x: (center.x - stage.x()) / oldScale,
      y: (center.y - stage.y()) / oldScale,
    };
    stage.scale({ x: newScale, y: newScale });
    stage.position({
      x: center.x - mousePointTo.x * newScale,
      y: center.y - mousePointTo.y * newScale,
    });
    stage.batchDraw();
    propsRef.current.onZoomChange(Math.round(newScale * 100));
    scheduleBackdropCapture();
  };

  useEffect(() => {
    if (canvasRef) {
      canvasRef.current = { fitToMap, focusPoint, zoomBy };
    }
  });

  // Fit cleanly when tab switches from hidden -> visible for the first time
  useEffect(() => {
    if (!isActive || hasFittedVisibleRef.current) return;
    const container = containerRef.current;
    if (container && container.clientWidth > 40 && container.clientHeight > 40) {
      hasFittedVisibleRef.current = true;
      requestAnimationFrame(() => fitToMap());
    }
  }, [isActive]);

  // Mount & Unmount Konva.Stage once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialW = container.clientWidth > 40 ? container.clientWidth : 1000;
    const initialH = container.clientHeight > 40 ? container.clientHeight : 700;

    const stage = new Konva.Stage({
      container,
      width: initialW,
      height: initialH,
      draggable: false,
    });

    const makeGroupBucket = (
      parentLayer: Konva.Layer,
      listening = true
    ): Konva.Group & { batchDraw: () => void } => {
      const grp = new Konva.Group({ listening }) as Konva.Group & { batchDraw: () => void };
      grp.batchDraw = () => {
        parentLayer.batchDraw();
      };
      parentLayer.add(grp);
      return grp;
    };

    // Consolidate into 4 real Konva Layers (within Konva's 3-5 layer recommendation)
    const backdropRoot = new Konva.Layer({ listening: false });
    const surfaceRoot = new Konva.Layer();
    const entitiesRoot = new Konva.Layer();
    const overlayLayer = new Konva.Layer({ listening: false });

    const mapLayer = makeGroupBucket(backdropRoot, false);
    const gridLayer = makeGroupBucket(backdropRoot, false);
    const propsLayer = makeGroupBucket(surfaceRoot, true);
    const drawingsLayer = makeGroupBucket(surfaceRoot, false);
    const templatesLayer = makeGroupBucket(surfaceRoot, true);
    const wallsLayer = makeGroupBucket(surfaceRoot, true);
    const tokensLayer = makeGroupBucket(entitiesRoot, true);
    const pinsLayer = makeGroupBucket(entitiesRoot, true);
    const fogLayer = makeGroupBucket(overlayLayer, false);

    stage.add(backdropRoot);
    stage.add(surfaceRoot);
    stage.add(entitiesRoot);
    stage.add(overlayLayer);

    stageRef.current = stage;
    layersRef.current = {
      map: mapLayer,
      grid: gridLayer,
      props: propsLayer,
      drawings: drawingsLayer,
      templates: templatesLayer,
      walls: wallsLayer,
      tokens: tokensLayer,
      pins: pinsLayer,
      fog: fogLayer,
      overlay: overlayLayer,
    };

    const getScenePointer = (): { x: number; y: number } | null => {
      const pointer = stage.getPointerPosition();
      if (!pointer) return null;
      const transform = stage.getAbsoluteTransform().copy().invert();
      return transform.point(pointer);
    };

    stage.on('dragend', () => {
      scheduleBackdropCapture();
    });

    stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const oldScale = stage.scaleX();
      const scaleBy = 1.09;
      const direction = e.evt.deltaY < 0 ? 1 : -1;
      const newScale = Math.min(
        4.5,
        Math.max(0.15, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy)
      );
      const mousePointTo = {
        x: (pointer.x - stage.x()) / oldScale,
        y: (pointer.y - stage.y()) / oldScale,
      };
      stage.scale({ x: newScale, y: newScale });
      stage.position({
        x: pointer.x - mousePointTo.x * newScale,
        y: pointer.y - mousePointTo.y * newScale,
      });
      stage.batchDraw();
      propsRef.current.onZoomChange(Math.round(newScale * 100));
      scheduleBackdropCapture();
    });

    const cancelActiveGesture = () => {
      const g = gestureRef.current;
      if (!g.active) return;
      g.previewNode?.destroy();
      g.active = false;
      g.kind = null;
      g.points = [];
      g.previewNode = null;
      drawingsLayer.batchDraw();
      overlayLayer.batchDraw();
    };

    stage.on('mousedown touchstart', (e) => {
      const touchEvt = e.evt as TouchEvent;
      if (touchEvt && 'touches' in touchEvt && touchEvt.touches.length >= 2) {
        cancelActiveGesture();
        const t1 = touchEvt.touches[0];
        const t2 = touchEvt.touches[1];
        const rect = container.getBoundingClientRect();
        pinchStateRef.current = {
          lastDist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
          lastCenter: {
            x: (t1.clientX + t2.clientX) / 2 - rect.left,
            y: (t1.clientY + t2.clientY) / 2 - rect.top,
          },
        };
        return;
      }

      const p = propsRef.current;
      const evt = e.evt as MouseEvent;
      const isMiddleMouse = evt && typeof evt.button === 'number' && evt.button === 1;
      const isRightMouse = evt && typeof evt.button === 'number' && evt.button === 2;

      if (isRightMouse) {
        rightPanRef.current = {
          active: true,
          startClientX: evt.clientX,
          startClientY: evt.clientY,
          startStageX: stage.x(),
          startStageY: stage.y(),
        };
        return;
      }

      const shouldPan = p.toolMode === 'pan' || spacePressedRef.current || isMiddleMouse;

      if (shouldPan) {
        stage.draggable(true);
        stage.startDrag();
        return;
      }

      const scenePt = getScenePointer();
      if (!scenePt) return;

      const sweepEraseAt = (pt: { x: number; y: number }) => {
        const invScale = 1 / Math.max(0.2, stage.scaleX());
        const eraserRadius = ((p.eraserSize || 26) / 2) * invScale;
        if (p.permissions.draw || p.permissions.eraseAny || p.isGmView) {
          const canEraseAny = p.isGmView || p.permissions.eraseAny;
          const hits: string[] = [];
          for (const drw of p.roomState.drawings) {
            if (erasedInStrokeRef.current.has(drw.id)) continue;
            if (!canEraseAny && drw.authorId !== p.localPeerId) continue;
            if (doesEraserHitDrawing(drw, pt.x, pt.y, eraserRadius)) {
              erasedInStrokeRef.current.add(drw.id);
              hits.push(drw.id);
            }
          }
          if (hits.length > 0) {
            p.onEraseDrawings(hits);
          }
        }
        if (p.isGmView || p.permissions.fog) {
          for (const w of p.roomState.walls) {
            if (erasedInStrokeRef.current.has(w.id)) continue;
            if (distancePointToSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2) <= eraserRadius + 6) {
              erasedInStrokeRef.current.add(w.id);
              p.onDeleteWall?.(w.id);
            }
          }
        }
      };

      if (altPressedRef.current || p.toolMode === 'ping') {
        if (p.permissions.ping) {
          p.onEmitPing({
            id: createUid('ping'),
            x: scenePt.x,
            y: scenePt.y,
            color: p.localPeerColor,
            senderName: p.localPeerName,
            timestamp: Date.now(),
          });
        }
        return;
      }

      const clickedStageBg = e.target === stage;

      if (p.toolMode === 'select') {
        if (clickedStageBg) {
          p.onSelectToken(null);
          p.onSelectProp?.(null);
          p.onSelectPin(null);
          p.onSelectTemplate?.(null);
        }
        return;
      }

      const snapActive = shouldSnapNow(p.snapOverride, p.roomState.map.snapToGrid);

      if (p.toolMode === 'token' && clickedStageBg) {
        if (!p.permissions.manageTokens) return;
        const snapped = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          snapActive,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        p.onPlaceTokenAt(snapped.x, snapped.y);
        return;
      }

      if (p.toolMode === 'pin' && clickedStageBg) {
        if (!p.permissions.pins) return;
        p.onPlacePinAt(scenePt.x, scenePt.y);
        return;
      }

      if (p.toolMode === 'template' && clickedStageBg) {
        if (!p.isGmView && !p.permissions.draw && !p.permissions.manageTokens) return;
        const snapped = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          snapActive,
          2,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        p.onPlaceTemplateAt?.(snapped.x, snapped.y);
        return;
      }

      if (p.toolMode === 'measure') {
        if (!p.permissions.measure) return;
        const startSnapped = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          snapActive,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        const g = gestureRef.current;
        g.active = true;
        g.kind = 'measure';
        g.startX = startSnapped.x;
        g.startY = startSnapped.y;
        const group = new Konva.Group({ name: 'measure-preview' });
        const invScale = 1 / Math.max(0.15, stage.scaleX());
        const line = new Konva.Line({
          points: [startSnapped.x, startSnapped.y, startSnapped.x, startSnapped.y],
          stroke: '#f5d487',
          strokeWidth: 2.5 * invScale,
          dash: [10 * invScale, 6 * invScale],
          lineCap: 'round',
        });
        const label = new Konva.Label({ x: startSnapped.x, y: startSnapped.y - 24 * invScale });
        label.add(
          new Konva.Tag({
            fill: 'rgba(11, 10, 18, 0.94)',
            stroke: '#dfc088',
            strokeWidth: 1 * invScale,
            cornerRadius: 4 * invScale,
          })
        );
        label.add(
          new Konva.Text({
            text: '0 ft',
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 12 * invScale,
            padding: 5 * invScale,
            fill: '#faf6ee',
          })
        );
        group.add(line, label);
        overlayLayer.add(group);
        g.previewNode = group;
        overlayLayer.batchDraw();
        return;
      }

      if (p.toolMode === 'eraser') {
        if (!p.permissions.draw && !p.permissions.eraseAny && !p.isGmView) return;
        erasedInStrokeRef.current.clear();
        const g = gestureRef.current;
        g.active = true;
        g.kind = 'erase';
        g.startX = scenePt.x;
        g.startY = scenePt.y;
        sweepEraseAt(scenePt);
        return;
      }

      if (p.toolMode === 'draw') {
        if (!p.permissions.draw) return;
        const g = gestureRef.current;
        g.active = true;
        g.kind = 'draw';
        g.startX = scenePt.x;
        g.startY = scenePt.y;
        g.points = [scenePt.x, scenePt.y];

        let preview: Konva.Node;
        if (p.drawingKind === 'rect') {
          preview = new Konva.Rect({
            x: scenePt.x,
            y: scenePt.y,
            width: 0,
            height: 0,
            stroke: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            fill: `${p.drawingColor}22`,
          });
        } else if (p.drawingKind === 'circle') {
          preview = new Konva.Circle({
            x: scenePt.x,
            y: scenePt.y,
            radius: 0,
            stroke: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            fill: `${p.drawingColor}22`,
          });
        } else if (p.drawingKind === 'cone') {
          preview = new Konva.Wedge({
            x: scenePt.x,
            y: scenePt.y,
            radius: 0,
            angle: 53,
            rotation: 0,
            stroke: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            fill: `${p.drawingColor}33`,
          });
        } else {
          preview = new Konva.Line({
            points: g.points,
            stroke: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            lineCap: 'round',
            lineJoin: 'round',
          });
        }
        drawingsLayer.add(preview as Konva.Shape);
        g.previewNode = preview;
        drawingsLayer.batchDraw();
        return;
      }

      if (p.toolMode === 'fog') {
        if (!p.permissions.fog) return;
        const g = gestureRef.current;
        g.active = true;
        g.kind = 'fog';
        g.startX = scenePt.x;
        g.startY = scenePt.y;
        g.points = [scenePt.x, scenePt.y];

        const strokePreview = new Konva.Line({
          points: g.points,
          stroke: p.fogBrushMode === 'reveal' ? '#34d399' : '#f43f5e',
          strokeWidth: p.fogBrushSize,
          opacity: 0.42,
          lineCap: 'round',
          lineJoin: 'round',
        });
        overlayLayer.add(strokePreview);
        g.previewNode = strokePreview;
        overlayLayer.batchDraw();
        return;
      }

      if (p.toolMode === 'wall') {
        if (!p.isGmView && !p.permissions.fog) return;
        const step = Math.max(8, (p.roomState.map.gridSizePx || 70) / 2);
        const startX = snapActive
          ? p.roomState.map.offsetX + Math.round((scenePt.x - p.roomState.map.offsetX) / step) * step
          : scenePt.x;
        const startY = snapActive
          ? p.roomState.map.offsetY + Math.round((scenePt.y - p.roomState.map.offsetY) / step) * step
          : scenePt.y;

        const g = gestureRef.current;
        g.active = true;
        g.kind = 'wall';
        g.startX = startX;
        g.startY = startY;
        g.points = [startX, startY, startX, startY];

        const invScale = 1 / Math.max(0.2, stage.scaleX());
        const wallColor =
          p.wallKind === 'door' ? '#f59e0b' : p.wallKind === 'window' ? '#38bdf8' : '#dfc088';
        const previewLine = new Konva.Line({
          points: g.points,
          stroke: wallColor,
          strokeWidth: 4 * invScale,
          dash: [8 * invScale, 4 * invScale],
          lineCap: 'round',
        });
        overlayLayer.add(previewLine);
        g.previewNode = previewLine;
        overlayLayer.batchDraw();
      }
    });

    stage.on('mousemove touchmove', (e) => {
      const touchEvt = e.evt as TouchEvent;
      if (touchEvt && 'touches' in touchEvt && touchEvt.touches.length >= 2 && pinchStateRef.current) {
        e.evt.preventDefault();
        const t1 = touchEvt.touches[0];
        const t2 = touchEvt.touches[1];
        const rect = container.getBoundingClientRect();
        const newCenter = {
          x: (t1.clientX + t2.clientX) / 2 - rect.left,
          y: (t1.clientY + t2.clientY) / 2 - rect.top,
        };
        const newDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const { lastDist, lastCenter } = pinchStateRef.current;
        if (lastDist > 0) {
          const oldScale = stage.scaleX();
          const newScale = Math.min(4.5, Math.max(0.15, oldScale * (newDist / lastDist)));
          const pointTo = {
            x: (newCenter.x - stage.x()) / oldScale,
            y: (newCenter.y - stage.y()) / oldScale,
          };
          stage.scale({ x: newScale, y: newScale });
          stage.position({
            x: newCenter.x - pointTo.x * newScale + (newCenter.x - lastCenter.x),
            y: newCenter.y - pointTo.y * newScale + (newCenter.y - lastCenter.y),
          });
          stage.batchDraw();
          propsRef.current.onZoomChange(Math.round(newScale * 100));
        }
        pinchStateRef.current = { lastDist: newDist, lastCenter: newCenter };
        return;
      }

      const rp = rightPanRef.current;
      if (rp?.active) {
        const me = e.evt as MouseEvent;
        stage.position({
          x: rp.startStageX + (me.clientX - rp.startClientX),
          y: rp.startStageY + (me.clientY - rp.startClientY),
        });
        stage.batchDraw();
        return;
      }

      const p = propsRef.current;
      const scenePt = getScenePointer();
      if (!scenePt) return;

      p.onCursorCoordsChange({ x: Math.round(scenePt.x), y: Math.round(scenePt.y) });
      p.onEmitCursor(scenePt.x, scenePt.y);

      if (p.toolMode === 'eraser') {
        const invScale = 1 / Math.max(0.2, stage.scaleX());
        const eraserRadius = ((p.eraserSize || 26) / 2) * invScale;
        if (!eraserCursorRef.current) {
          eraserCursorRef.current = new Konva.Circle({
            x: scenePt.x,
            y: scenePt.y,
            radius: eraserRadius,
            fill: 'rgba(244, 63, 94, 0.14)',
            stroke: '#fda4af',
            strokeWidth: 1.5 * invScale,
            dash: [4 * invScale, 3 * invScale],
            listening: false,
          });
          overlayLayer.add(eraserCursorRef.current);
        } else {
          eraserCursorRef.current.position({ x: scenePt.x, y: scenePt.y });
          eraserCursorRef.current.radius(eraserRadius);
          eraserCursorRef.current.strokeWidth(1.5 * invScale);
          eraserCursorRef.current.dash([4 * invScale, 3 * invScale]);
          eraserCursorRef.current.visible(true);
        }
        overlayLayer.batchDraw();
      } else if (eraserCursorRef.current && eraserCursorRef.current.visible()) {
        eraserCursorRef.current.visible(false);
        overlayLayer.batchDraw();
      }

      const g = gestureRef.current;
      if (!g.active) return;

      if (g.kind === 'erase') {
        const invScale = 1 / Math.max(0.2, stage.scaleX());
        const eraserRadius = ((p.eraserSize || 26) / 2) * invScale;
        if (p.isGmView || p.permissions.draw || p.permissions.eraseAny) {
          const canEraseAny = p.isGmView || p.permissions.eraseAny;
          const hits: string[] = [];
          for (const drw of p.roomState.drawings) {
            if (erasedInStrokeRef.current.has(drw.id)) continue;
            if (!canEraseAny && drw.authorId !== p.localPeerId) continue;
            if (doesEraserHitDrawing(drw, scenePt.x, scenePt.y, eraserRadius)) {
              erasedInStrokeRef.current.add(drw.id);
              hits.push(drw.id);
            }
          }
          if (hits.length > 0) {
            p.onEraseDrawings(hits);
          }
        }
        if (p.isGmView || p.permissions.fog) {
          for (const w of p.roomState.walls) {
            if (erasedInStrokeRef.current.has(w.id)) continue;
            if (distancePointToSegment(scenePt.x, scenePt.y, w.x1, w.y1, w.x2, w.y2) <= eraserRadius + 6) {
              erasedInStrokeRef.current.add(w.id);
              p.onDeleteWall?.(w.id);
            }
          }
        }
        return;
      }

      if (!g.previewNode) return;

      if (g.kind === 'measure') {
        const snapActive = shouldSnapNow(p.snapOverride, p.roomState.map.snapToGrid);
        const endPt = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          snapActive,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        const group = g.previewNode as Konva.Group;
        const line = group.findOne('Line') as Konva.Line | undefined;
        const label = group.findOne('Label') as Konva.Label | undefined;
        const textNode = label?.getText();
        if (line) line.points([g.startX, g.startY, endPt.x, endPt.y]);

        const { squares, feet } = computeMoveDistance(
          g.startX,
          g.startY,
          endPt.x,
          endPt.y,
          p.roomState.map.gridSizePx,
          p.roomState.map.feetPerSquare || 5,
          p.roomState.map.gridType,
          snapActive
        );
        const invScale = 1 / Math.max(0.15, stage.scaleX());
        if (label && textNode) {
          label.position({ x: endPt.x + 12 * invScale, y: endPt.y - 24 * invScale });
          textNode.text(`${feet} ft (${squares.toFixed(1)} sq)`);
        }
        overlayLayer.batchDraw();
      } else if (g.kind === 'wall') {
        const snapActive = shouldSnapNow(p.snapOverride, p.roomState.map.snapToGrid);
        const step = Math.max(8, (p.roomState.map.gridSizePx || 70) / 2);
        const endX = snapActive
          ? p.roomState.map.offsetX + Math.round((scenePt.x - p.roomState.map.offsetX) / step) * step
          : scenePt.x;
        const endY = snapActive
          ? p.roomState.map.offsetY + Math.round((scenePt.y - p.roomState.map.offsetY) / step) * step
          : scenePt.y;
        g.points = [g.startX, g.startY, endX, endY];
        (g.previewNode as Konva.Line).points(g.points);
        overlayLayer.batchDraw();
      } else if (g.kind === 'draw') {
        if (p.drawingKind === 'brush') {
          g.points = [...g.points, scenePt.x, scenePt.y];
          (g.previewNode as Konva.Line).points(g.points);
        } else if (p.drawingKind === 'line') {
          g.points = [g.startX, g.startY, scenePt.x, scenePt.y];
          (g.previewNode as Konva.Line).points(g.points);
        } else if (p.drawingKind === 'rect') {
          const rect = g.previewNode as Konva.Rect;
          rect.x(Math.min(g.startX, scenePt.x));
          rect.y(Math.min(g.startY, scenePt.y));
          rect.width(Math.abs(scenePt.x - g.startX));
          rect.height(Math.abs(scenePt.y - g.startY));
        } else if (p.drawingKind === 'circle') {
          const radius = Math.hypot(scenePt.x - g.startX, scenePt.y - g.startY);
          (g.previewNode as Konva.Circle).radius(radius);
        } else if (p.drawingKind === 'cone') {
          const radius = Math.hypot(scenePt.x - g.startX, scenePt.y - g.startY);
          const angleDeg =
            (Math.atan2(scenePt.y - g.startY, scenePt.x - g.startX) * 180) / Math.PI - 26.5;
          const wedge = g.previewNode as Konva.Wedge;
          wedge.radius(radius);
          wedge.rotation(angleDeg);
        }
        drawingsLayer.batchDraw();
      } else if (g.kind === 'fog') {
        g.points = [...g.points, scenePt.x, scenePt.y];
        (g.previewNode as Konva.Line).points(g.points);
        overlayLayer.batchDraw();
      }
    });

    const finishGesture = () => {
      if (rightPanRef.current?.active) {
        rightPanRef.current = null;
        scheduleBackdropCapture();
      }
      if (pinchStateRef.current) {
        pinchStateRef.current = null;
        scheduleBackdropCapture();
      }
      if (stage.draggable()) {
        stage.draggable(false);
        scheduleBackdropCapture();
      }

      const p = propsRef.current;
      const g = gestureRef.current;
      if (!g.active) return;

      const scenePt = getScenePointer();

      if (g.kind === 'measure') {
        g.previewNode?.destroy();
        overlayLayer.batchDraw();
      } else if (g.kind === 'draw' && g.previewNode) {
        const node = g.previewNode;
        const endX = scenePt?.x ?? g.startX;
        const endY = scenePt?.y ?? g.startY;
        const dist = Math.hypot(endX - g.startX, endY - g.startY);
        node.destroy();
        drawingsLayer.batchDraw();

        if (p.drawingKind === 'brush' && g.points.length >= 4) {
          p.onAddDrawing({
            id: createUid('drw'),
            kind: 'brush',
            color: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            opacity: 0.9,
            points: g.points,
            authorId: p.localPeerId,
          });
        } else if (p.drawingKind === 'line' && dist > 6) {
          p.onAddDrawing({
            id: createUid('drw'),
            kind: 'line',
            color: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            opacity: 0.9,
            points: [g.startX, g.startY, endX, endY],
            authorId: p.localPeerId,
          });
        } else if (p.drawingKind === 'rect' && dist > 6) {
          p.onAddDrawing({
            id: createUid('drw'),
            kind: 'rect',
            color: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            opacity: 0.85,
            points: [],
            x: Math.min(g.startX, endX),
            y: Math.min(g.startY, endY),
            width: Math.abs(endX - g.startX),
            height: Math.abs(endY - g.startY),
            authorId: p.localPeerId,
          });
        } else if (p.drawingKind === 'circle' && dist > 6) {
          p.onAddDrawing({
            id: createUid('drw'),
            kind: 'circle',
            color: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            opacity: 0.85,
            points: [],
            x: g.startX,
            y: g.startY,
            radius: dist,
            authorId: p.localPeerId,
          });
        } else if (p.drawingKind === 'cone' && dist > 8) {
          const angleDeg =
            (Math.atan2(endY - g.startY, endX - g.startX) * 180) / Math.PI - 26.5;
          p.onAddDrawing({
            id: createUid('drw'),
            kind: 'cone',
            color: p.drawingColor,
            strokeWidth: p.drawingStrokeWidth,
            opacity: 0.85,
            points: [],
            x: g.startX,
            y: g.startY,
            radius: dist,
            angleDeg,
            authorId: p.localPeerId,
          });
        }
      } else if (g.kind === 'wall' && g.previewNode) {
        g.previewNode.destroy();
        overlayLayer.batchDraw();
        const [x1, y1, x2, y2] = g.points;
        if (g.points.length >= 4 && Math.hypot(x2 - x1, y2 - y1) >= 12) {
          p.onUpsertWall?.({
            id: createUid('wall'),
            x1,
            y1,
            x2,
            y2,
            kind: p.wallKind || 'wall',
            open: false,
          });
        }
      } else if (g.kind === 'fog' && g.previewNode) {
        g.previewNode.destroy();
        overlayLayer.batchDraw();
        const points =
          g.points.length >= 4 ? g.points : [g.startX, g.startY, g.startX + 1, g.startY + 1];
        p.onAddFogShape({
          id: createUid('fog'),
          mode: p.fogBrushMode,
          kind: 'brush',
          points,
          strokeWidth: p.fogBrushSize,
        });
      } else if (g.kind === 'erase') {
        erasedInStrokeRef.current.clear();
      }

      g.active = false;
      g.kind = null;
      g.points = [];
      g.previewNode = null;
    };

    stage.on('mouseup touchend', finishGesture);
    stage.on('mouseleave', () => {
      propsRef.current.onCursorCoordsChange(null);
      if (eraserCursorRef.current && eraserCursorRef.current.visible()) {
        eraserCursorRef.current.visible(false);
        overlayLayer.batchDraw();
      }
      if (gestureRef.current.active && gestureRef.current.kind !== 'measure') {
        finishGesture();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') spacePressedRef.current = true;
      if (e.key === 'Alt') altPressedRef.current = true;
      if (e.key === 'Shift') shiftPressedRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        if (stage.draggable()) stage.draggable(false);
      }
      if (e.key === 'Alt') altPressedRef.current = false;
      if (e.key === 'Shift') shiftPressedRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !stageRef.current) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw < 40 || ch < 40) return;

      stageRef.current.size({ width: cw, height: ch });
      stageRef.current.batchDraw();

      if (!hasFittedVisibleRef.current) {
        hasFittedVisibleRef.current = true;
        fitToMap();
      } else {
        scheduleBackdropCapture();
      }
    });
    resizeObserver.observe(container);

    if (container.clientWidth > 40 && container.clientHeight > 40) {
      hasFittedVisibleRef.current = true;
      setTimeout(() => fitToMap(), 30);
    }

    return () => {
      resizeObserver.disconnect();
      if (snapshotTimerRef.current !== null) clearTimeout(snapshotTimerRef.current);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (pingAnimRef.current) {
        pingAnimRef.current.stop();
        pingAnimRef.current = null;
      }
      stage.destroy();
      stageRef.current = null;
      layersRef.current = null;
    };
  }, []);

  // Dynamically toggle token/prop/wall/pin hit-testing and eraser reticle cleanup when tool changes
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const allowTokenClick = toolMode === 'select' || toolMode === 'token';
    const allowPinClick = toolMode === 'select' || toolMode === 'pin';
    const allowPropClick = toolMode === 'select' && (isGmView || permissions.map || permissions.manageTokens);
    const allowWallClick =
      (toolMode === 'select' || toolMode === 'wall') && (isGmView || permissions.fog);
    layers.props.listening(allowPropClick);
    layers.walls.listening(allowWallClick);
    layers.tokens.listening(allowTokenClick);
    layers.pins.listening(allowPinClick);
    if (toolMode !== 'eraser' && eraserCursorRef.current?.visible()) {
      eraserCursorRef.current.visible(false);
      layers.overlay.batchDraw();
    }
  }, [toolMode, isGmView, permissions.map, permissions.manageTokens, permissions.fog]);

  // Render Map + Tactical Grid Layers
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const { map } = roomState;

    const renderMapAndGrid = () => {
      layers.map.destroyChildren();
      const mapW = Math.max(400, map.width * map.scale);
      const mapH = Math.max(300, map.height * map.scale);

      layers.map.add(
        new Konva.Rect({
          x: map.offsetX,
          y: map.offsetY,
          width: mapW,
          height: mapH,
          fill: '#0b0914',
          stroke: 'rgba(223, 192, 136, 0.28)',
          strokeWidth: 2,
          cornerRadius: 4,
        })
      );

      if (map.imageUrl) {
        const img = getCachedImage(map.imageUrl, renderMapAndGrid);
        if (img) {
          layers.map.add(
            new Konva.Image({
              image: img,
              x: map.offsetX,
              y: map.offsetY,
              width: mapW,
              height: mapH,
            })
          );
        }
      }
      layers.map.batchDraw();

      layers.grid.destroyChildren();
      if (map.gridType !== 'none' && map.gridSizePx >= 16) {
        const step = map.gridSizePx;
        if (map.gridType === 'square') {
          const gridGroup = new Konva.Group({ opacity: map.gridOpacity });
          for (let gx = 0; gx <= mapW; gx += step) {
            gridGroup.add(
              new Konva.Line({
                points: [map.offsetX + gx, map.offsetY, map.offsetX + gx, map.offsetY + mapH],
                stroke: map.gridColor,
                strokeWidth: 1,
              })
            );
          }
          for (let gy = 0; gy <= mapH; gy += step) {
            gridGroup.add(
              new Konva.Line({
                points: [map.offsetX, map.offsetY + gy, map.offsetX + mapW, map.offsetY + gy],
                stroke: map.gridColor,
                strokeWidth: 1,
              })
            );
          }
          layers.grid.add(gridGroup);
        } else if (map.gridType === 'hex') {
          const r = step / 1.732;
          const hexH = Math.sqrt(3) * r;
          const horizStep = r * 1.5;
          const cols = Math.ceil(mapW / horizStep) + 1;
          const rows = Math.ceil(mapH / hexH) + 1;
          const hexGroup = new Konva.Group({ opacity: map.gridOpacity });
          for (let col = 0; col < cols; col++) {
            for (let row = 0; row < rows; row++) {
              const cx = map.offsetX + col * horizStep + r;
              const cy = map.offsetY + row * hexH + (col % 2 === 1 ? hexH / 2 : 0) + hexH / 2;
              if (cx > map.offsetX + mapW + r || cy > map.offsetY + mapH + r) continue;
              const pts: number[] = [];
              for (let i = 0; i < 6; i++) {
                const ang = (Math.PI / 3) * i;
                pts.push(cx + r * Math.cos(ang), cy + r * Math.sin(ang));
              }
              hexGroup.add(
                new Konva.Line({
                  points: pts,
                  closed: true,
                  stroke: map.gridColor,
                  strokeWidth: 1,
                })
              );
            }
          }
          layers.grid.add(hexGroup);
        }
      }
      layers.grid.batchDraw();
      scheduleBackdropCapture();
    };

    renderMapAndGrid();
  }, [roomState.map]);

  // Render Drawings Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.drawings.destroyChildren();

    for (const drw of roomState.drawings) {
      if (drw.kind === 'brush' || drw.kind === 'line') {
        layers.drawings.add(
          new Konva.Line({
            points: drw.points,
            stroke: drw.color,
            strokeWidth: drw.strokeWidth,
            opacity: drw.opacity,
            lineCap: 'round',
            lineJoin: 'round',
          })
        );
      } else if (drw.kind === 'rect') {
        layers.drawings.add(
          new Konva.Rect({
            x: drw.x || 0,
            y: drw.y || 0,
            width: drw.width || 0,
            height: drw.height || 0,
            stroke: drw.color,
            strokeWidth: drw.strokeWidth,
            fill: `${drw.color}22`,
            opacity: drw.opacity,
          })
        );
      } else if (drw.kind === 'circle') {
        layers.drawings.add(
          new Konva.Circle({
            x: drw.x || 0,
            y: drw.y || 0,
            radius: drw.radius || 0,
            stroke: drw.color,
            strokeWidth: drw.strokeWidth,
            fill: `${drw.color}22`,
            opacity: drw.opacity,
          })
        );
      } else if (drw.kind === 'cone') {
        layers.drawings.add(
          new Konva.Wedge({
            x: drw.x || 0,
            y: drw.y || 0,
            radius: drw.radius || 0,
            angle: 53,
            rotation: drw.angleDeg || 0,
            stroke: drw.color,
            strokeWidth: drw.strokeWidth,
            fill: `${drw.color}30`,
            opacity: drw.opacity,
          })
        );
      }
    }
    layers.drawings.batchDraw();
    scheduleBackdropCapture();
  }, [roomState.drawings]);

  // Render Dedicated Map Props / Tile Layer (with crisp top-down GLB sprite parity)
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    let cancelled = false;

    const renderProps = () => {
      if (cancelled) return;
      layers.props.destroyChildren();
      const canEditProps = isGmView || permissions.map || permissions.manageTokens;

      for (const prop of roomState.props) {
        if (prop.hiddenFromPlayers && !isGmView) continue;
        const isSelected = prop.id === selectedPropId;
        const group = new Konva.Group({
          x: prop.x,
          y: prop.y,
          rotation: prop.rotation || 0,
          draggable: toolMode === 'select' && !prop.locked && canEditProps,
          opacity: prop.hiddenFromPlayers ? prop.opacity * 0.48 : prop.opacity,
        });

        const catalogItem = prop.model3dId ? MODEL_3D_BY_ID[prop.model3dId] : undefined;
        const modelUrl = prop.model3dUrl || catalogItem?.modelUrl;
        const glbSpriteUrl = modelUrl
          ? getOrRequestGlbTopDownSprite(modelUrl, renderProps)
          : null;

        const img =
          (glbSpriteUrl ? getCachedImage(glbSpriteUrl, renderProps) : null) ||
          getCachedImage(prop.imageUrl, renderProps);

        if (img) {
          group.add(
            new Konva.Image({
              image: img,
              x: -prop.width / 2,
              y: -prop.height / 2,
              width: prop.width,
              height: prop.height,
            })
          );
        } else {
          group.add(
            new Konva.Rect({
              x: -prop.width / 2,
              y: -prop.height / 2,
              width: prop.width,
              height: prop.height,
              fill: 'rgba(20, 18, 30, 0.7)',
              stroke: 'rgba(223, 192, 136, 0.4)',
              strokeWidth: 1,
            })
          );
        }

        if (isSelected) {
          group.add(
            new Konva.Rect({
              x: -prop.width / 2 - 4,
              y: -prop.height / 2 - 4,
              width: prop.width + 8,
              height: prop.height + 8,
              stroke: '#f7e5b7',
              strokeWidth: 1.75,
              dash: [7, 4],
              listening: false,
            })
          );
        }

        group.on('mousedown touchstart', (evt) => {
          const me = evt.evt as MouseEvent;
          if (me && typeof me.button === 'number' && me.button === 2) return;
          const p = propsRef.current;
          if (p.toolMode !== 'select') return;
          evt.cancelBubble = true;
          p.onSelectProp?.(prop.id);
        });

        group.on('dragend', () => {
          propsRef.current.onUpsertProp?.({
            ...prop,
            x: group.x(),
            y: group.y(),
          });
          scheduleBackdropCapture();
        });

        layers.props.add(group);
      }

      layers.props.batchDraw();
    };

    renderProps();
    return () => {
      cancelled = true;
    };
  }, [
    roomState.props,
    isGmView,
    permissions.map,
    permissions.manageTokens,
    selectedPropId,
    toolMode,
  ]);

  // Render Tactical Walls, Doors & Windows Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.walls.destroyChildren();

    const canEditWalls = isGmView || permissions.fog;

    for (const wall of roomState.walls) {
      const group = new Konva.Group();

      if (wall.kind === 'wall') {
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: '#07060d',
            strokeWidth: 8,
            lineCap: 'round',
          })
        );
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: wall.color || '#dfc088',
            strokeWidth: 3.5,
            lineCap: 'round',
          })
        );
        [
          [wall.x1, wall.y1],
          [wall.x2, wall.y2],
        ].forEach(([cx, cy]) => {
          group.add(
            new Konva.Circle({
              x: cx,
              y: cy,
              radius: 4,
              fill: '#dfc088',
              stroke: '#07060d',
              strokeWidth: 1.5,
              listening: false,
            })
          );
        });
      } else if (wall.kind === 'window') {
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: '#0b2538',
            strokeWidth: 6,
            lineCap: 'round',
          })
        );
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: '#38bdf8',
            strokeWidth: 2.5,
            dash: [10, 4],
            lineCap: 'round',
          })
        );
      } else {
        // Door: solid amber bar when closed; green dashed pass-through + knob when open
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: wall.open ? 'rgba(52, 211, 153, 0.35)' : '#1c1208',
            strokeWidth: 10,
            lineCap: 'round',
          })
        );
        group.add(
          new Konva.Line({
            points: [wall.x1, wall.y1, wall.x2, wall.y2],
            stroke: wall.open ? '#34d399' : '#f59e0b',
            strokeWidth: wall.open ? 2.5 : 5,
            dash: wall.open ? [6, 5] : undefined,
            lineCap: 'round',
          })
        );
        const mx = (wall.x1 + wall.x2) / 2;
        const my = (wall.y1 + wall.y2) / 2;
        group.add(
          new Konva.Circle({
            x: mx,
            y: my,
            radius: 5.5,
            fill: wall.open ? '#064e3b' : '#fef3c7',
            stroke: wall.open ? '#34d399' : '#78350f',
            strokeWidth: 1.75,
          })
        );

        group.on('mousedown touchstart', (evt) => {
          const me = evt.evt as MouseEvent;
          if (me && typeof me.button === 'number' && me.button === 2) return;
          const p = propsRef.current;
          if (!p.isGmView && !p.permissions.fog) return;
          if (p.toolMode !== 'select' && p.toolMode !== 'wall') return;
          evt.cancelBubble = true;
          p.onUpsertWall?.({
            ...wall,
            open: !wall.open,
          });
        });
      }

      if (canEditWalls && (wall.kind === 'wall' || wall.kind === 'window')) {
        group.on('dblclick', (evt) => {
          evt.cancelBubble = true;
          propsRef.current.onDeleteWall?.(wall.id);
        });
      }

      layers.walls.add(group);
    }

    layers.walls.batchDraw();
  }, [roomState.walls, isGmView, permissions.fog, toolMode]);

  // Render Tokens Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;

    const renderTokens = () => {
      if (activeDragStateRef.current) {
        pendingRenderAfterDragRef.current = true;
        return;
      }
      pendingRenderAfterDragRef.current = false;
      layers.tokens.destroyChildren();
      const gridPx = Math.max(24, roomState.map.gridSizePx);
      const feetPerSq = roomState.map.feetPerSquare || 5;
      const activeTurnTokenId = roomState.combat.active
        ? roomState.combat.entries[roomState.combat.currentTurnIndex]?.tokenId ?? null
        : null;

      for (const token of roomState.tokens) {
        if (token.hiddenFromPlayers && !isGmView) continue;

        const diameter = Math.max(28, gridPx * token.sizeUnits * 0.92);
        const radius = diameter / 2;
        const isSelected = token.id === selectedTokenId;
        const isActiveTurn = activeTurnTokenId === token.id;

        const canMoveThisToken =
          isGmView ||
          permissions.manageTokens ||
          (permissions.moveOwnTokens && token.ownerPeerId === localPeerId);
        const blockedByTurnLock =
          !isGmView &&
          roomState.combat.active &&
          roomState.combat.lockOutOfTurn &&
          activeTurnTokenId !== token.id;
        const group = new Konva.Group({
          x: token.x,
          y: token.y,
          draggable:
            toolMode === 'select' && !token.locked && canMoveThisToken && !blockedByTurnLock,
          opacity: token.hiddenFromPlayers ? 0.55 : 1,
        });

        if (isActiveTurn) {
          group.add(
            new Konva.Circle({
              radius: radius + 11,
              stroke: '#f59e0b',
              strokeWidth: 2.5,
              dash: [10, 5],
              listening: false,
            })
          );
          group.add(
            new Konva.Circle({
              radius: radius + 6,
              stroke: 'rgba(254, 243, 199, 0.75)',
              strokeWidth: 1.2,
              listening: false,
            })
          );
        }

        if (token.auraRadiusFt > 0) {
          const auraPx = (token.auraRadiusFt / feetPerSq) * gridPx + radius;
          group.add(
            new Konva.Circle({
              radius: auraPx,
              fill: token.auraColor || 'rgba(223, 192, 136, 0.14)',
              stroke: token.borderColor,
              strokeOpacity: 0.45,
              strokeWidth: 1.5,
              dash: [6, 5],
              listening: false,
            })
          );
        }

        // Crisp double-ring etched brass target reticle
        if (isSelected) {
          group.add(
            new Konva.Circle({
              radius: radius + 7,
              stroke: '#f7e5b7',
              strokeWidth: 1.75,
              dash: [6, 4],
              listening: false,
            })
          );
          group.add(
            new Konva.Circle({
              radius: radius + 3.5,
              stroke: 'rgba(223, 192, 136, 0.55)',
              strokeWidth: 1,
              listening: false,
            })
          );
        }

        // Combat Target Crosshair Ring
        if (token.id === targetTokenId) {
          group.add(
            new Konva.Circle({
              radius: radius + 12,
              stroke: '#fb7185',
              strokeWidth: 2,
              dash: [5, 5],
              listening: false,
            })
          );
        }

        if (token.shape === 'square') {
          group.add(
            new Konva.Rect({
              x: -radius,
              y: -radius,
              width: diameter,
              height: diameter,
              cornerRadius: 8,
              fill: '#141122',
            })
          );
        } else {
          group.add(
            new Konva.Circle({
              radius,
              fill: '#141122',
            })
          );
        }

        const catalogChar = token.model3dId ? CHARACTER_3D_BY_ID[token.model3dId] : undefined;
        const charModelUrl = token.model3dUrl || catalogChar?.modelUrl;
        const charSpriteUrl = charModelUrl
          ? getOrRequestGlbTopDownSprite(charModelUrl, () => {
              renderTokensFnRef.current();
            })
          : null;
        const glbSpriteImg = charSpriteUrl
          ? getCachedImage(charSpriteUrl, () => {
              renderTokensFnRef.current();
            })
          : null;
        const portraitImg = getCachedImage(token.imageUrl, () => {
          renderTokensFnRef.current();
        });
        const img = glbSpriteImg || portraitImg;

        if (img) {
          const clipGroup = new Konva.Group({
            clipFunc: (ctx) => {
              if (token.shape === 'square') {
                const r = 8;
                const x = -radius;
                const y = -radius;
                const w = diameter;
                const h = diameter;
                ctx.beginPath();
                ctx.moveTo(x + r, y);
                ctx.lineTo(x + w - r, y);
                ctx.quadraticCurveTo(x + w, y, x + w, y + r);
                ctx.lineTo(x + w, y + h - r);
                ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
                ctx.lineTo(x + r, y + h);
                ctx.quadraticCurveTo(x, y + h, x, y + h - r);
                ctx.lineTo(x, y + r);
                ctx.quadraticCurveTo(x, y, x + r, y);
                ctx.closePath();
              } else if (token.shape === 'hex') {
                drawPolygonClip(ctx, 6, radius);
              } else {
                ctx.beginPath();
                ctx.arc(0, 0, radius, 0, Math.PI * 2);
                ctx.closePath();
              }
            },
          });

          const imgConfig: Konva.ImageConfig = {
            image: img,
            x: 0,
            y: 0,
            offsetX: radius,
            offsetY: radius,
            width: diameter,
            height: diameter,
            rotation: token.rotation || 0,
          };

          if (glbSpriteImg) {
            // 3D miniature overhead PNG is pre-centered transparent 160x160 sprite
            imgConfig.scaleX = 0.96;
            imgConfig.scaleY = 0.96;
          } else if (token.crop && token.crop.width > 0 && token.crop.height > 0) {
            imgConfig.crop = token.crop;
          } else {
            const side = Math.min(img.naturalWidth, img.naturalHeight);
            imgConfig.crop = {
              x: (img.naturalWidth - side) / 2,
              y: (img.naturalHeight - side) / 2,
              width: side,
              height: side,
            };
          }

          clipGroup.add(new Konva.Image(imgConfig));
          group.add(clipGroup);
        }

        if (token.shape === 'square') {
          group.add(
            new Konva.Rect({
              x: -radius,
              y: -radius,
              width: diameter,
              height: diameter,
              cornerRadius: 8,
              stroke: token.borderColor || '#e5c17b',
              strokeWidth: isSelected ? 3 : 2,
              dash: token.hiddenFromPlayers ? [6, 4] : undefined,
              listening: false,
            })
          );
        } else if (token.shape === 'hex') {
          const pts: number[] = [];
          for (let i = 0; i < 6; i++) {
            const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
            pts.push(Math.cos(ang) * radius, Math.sin(ang) * radius);
          }
          group.add(
            new Konva.Line({
              points: pts,
              closed: true,
              stroke: token.borderColor || '#e5c17b',
              strokeWidth: isSelected ? 3 : 2,
              dash: token.hiddenFromPlayers ? [6, 4] : undefined,
              listening: false,
            })
          );
        } else {
          group.add(
            new Konva.Circle({
              radius,
              stroke: token.borderColor || '#e5c17b',
              strokeWidth: isSelected ? 3 : 2,
              dash: token.hiddenFromPlayers ? [6, 4] : undefined,
              listening: false,
            })
          );
        }

        // Tactile brass directional facing chevron when rotated or selected
        if ((token.rotation && token.rotation % 360 !== 0) || isSelected) {
          const facingGroup = new Konva.Group({
            rotation: token.rotation || 0,
            listening: false,
          });
          facingGroup.add(
            new Konva.Line({
              points: [-5, -(radius + 2), 0, -(radius + 9), 5, -(radius + 2)],
              closed: true,
              fill: token.borderColor || '#e5c17b',
              stroke: '#090810',
              strokeWidth: 1,
            })
          );
          group.add(facingGroup);
        }

        if (token.hpMax > 0) {
          const ratio = Math.max(0, Math.min(1, token.hpCurrent / token.hpMax));
          const barW = Math.max(40, diameter * 0.92);
          const barH = isSelected ? 6 : 5;
          const barX = -barW / 2;
          const barY = radius + 6;
          group.add(
            new Konva.Rect({
              x: barX,
              y: barY,
              width: barW,
              height: barH,
              fill: 'rgba(8, 7, 15, 0.92)',
              stroke: 'rgba(255,255,255,0.22)',
              strokeWidth: 0.75,
              cornerRadius: 2.5,
              listening: false,
            })
          );
          group.add(
            new Konva.Rect({
              x: barX,
              y: barY,
              width: barW * ratio,
              height: barH,
              fill:
                token.hpCurrent > token.hpMax
                  ? '#38bdf8'
                  : ratio > 0.5
                  ? '#22c55e'
                  : ratio > 0.25
                  ? '#eab308'
                  : '#ef4444',
              cornerRadius: 2.5,
              listening: false,
            })
          );
          if (isSelected) {
            group.add(
              new Konva.Text({
                x: -44,
                y: barY + barH + 3,
                width: 88,
                text: `${token.hpCurrent}/${token.hpMax} HP`,
                align: 'center',
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 9.5,
                fontStyle: '600',
                fill: '#f5e3be',
                listening: false,
              })
            );
          }
        }

        group.add(
          new Konva.Text({
            x: -72,
            y: radius + (token.hpMax > 0 ? (isSelected ? 25 : 14) : 6),
            width: 144,
            text: token.name,
            align: 'center',
            fontFamily: 'Manrope, Vazirmatn, sans-serif',
            fontSize: 12,
            fontStyle: '600',
            fill: '#f4efe6',
            listening: false,
          })
        );

        if (token.elevationFt !== 0) {
          const badgeGroup = new Konva.Group({
            x: radius - 6,
            y: -radius + 6,
            listening: false,
          });
          badgeGroup.add(
            new Konva.Rect({
              x: -17,
              y: -9,
              width: 34,
              height: 17,
              fill: '#0f172a',
              stroke: '#38bdf8',
              strokeWidth: 1,
              cornerRadius: 3,
            })
          );
          badgeGroup.add(
            new Konva.Text({
              x: -17,
              y: -5,
              width: 34,
              text: `${token.elevationFt}ft`,
              align: 'center',
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 9,
              fill: '#bae6fd',
            })
          );
          group.add(badgeGroup);
        }

        if (token.conditions.length > 0) {
          token.conditions.slice(0, 4).forEach((cond, idx) => {
            const pip = new Konva.Group({
              x: -radius + 8 + idx * 14,
              y: -radius + 2,
              listening: false,
            });
            pip.add(
              new Konva.Rect({
                x: -5.5,
                y: -5.5,
                width: 11,
                height: 11,
                cornerRadius: 2,
                fill: '#1e1b2e',
                stroke: '#c084fc',
                strokeWidth: 1,
              })
            );
            pip.add(
              new Konva.Text({
                x: -5.5,
                y: -4,
                width: 11,
                text: cond.slice(0, 1),
                align: 'center',
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 8,
                fontStyle: '700',
                fill: '#e9d5ff',
              })
            );
            group.add(pip);
          });
        }

        group.on('mousedown touchstart', (evt) => {
          const me = evt.evt as MouseEvent;
          if (me && typeof me.button === 'number' && me.button === 2) return;
          const p = propsRef.current;
          if (p.toolMode !== 'select' && p.toolMode !== 'token') return;
          evt.cancelBubble = true;
          p.onSelectToken(token.id);
        });

        group.on('dragstart', () => {
          const stage = stageRef.current;
          const invScale = stage ? 1 / Math.max(0.15, stage.scaleX()) : 1;
          const rulerGroup = new Konva.Group({ name: 'drag-ruler-node', listening: false });
          rulerGroup.add(
            new Konva.Circle({
              x: token.x,
              y: token.y,
              radius: 4 * invScale,
              fill: '#dfc088',
              opacity: 0.9,
            })
          );
          rulerGroup.add(
            new Konva.Line({
              points: [token.x, token.y, token.x, token.y],
              stroke: '#f5d487',
              strokeWidth: 2 * invScale,
              dash: [8 * invScale, 5 * invScale],
              lineCap: 'round',
            })
          );
          const distLabel = new Konva.Label({ x: token.x, y: token.y - 22 * invScale });
          distLabel.add(
            new Konva.Tag({
              fill: 'rgba(11, 10, 18, 0.94)',
              stroke: '#dfc088',
              strokeWidth: 1 * invScale,
              cornerRadius: 4 * invScale,
            })
          );
          distLabel.add(
            new Konva.Text({
              text: '0 ft',
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11 * invScale,
              padding: 4 * invScale,
              fill: '#faf6ee',
            })
          );
          rulerGroup.add(distLabel);
          layers.overlay.add(rulerGroup);
          layers.overlay.batchDraw();
          activeDragStateRef.current = {
            tokenId: token.id,
            startX: token.x,
            startY: token.y,
            rulerGroup,
          };
        });

        group.on('dragmove', () => {
          const p = propsRef.current;
          const curX = group.x();
          const curY = group.y();
          const dragState = activeDragStateRef.current;
          if (dragState && dragState.tokenId === token.id && dragState.rulerGroup) {
            const stage = stageRef.current;
            const invScale = stage ? 1 / Math.max(0.15, stage.scaleX()) : 1;
            const line = dragState.rulerGroup.findOne('Line') as Konva.Line | undefined;
            const lbl = dragState.rulerGroup.findOne('Label') as Konva.Label | undefined;
            const txt = lbl?.getText();
            if (line) line.points([dragState.startX, dragState.startY, curX, curY]);
            const snapActive = shouldSnapNow(p.snapOverride, p.roomState.map.snapToGrid);
            const { squares, feet } = computeMoveDistance(
              dragState.startX,
              dragState.startY,
              curX,
              curY,
              p.roomState.map.gridSizePx,
              p.roomState.map.feetPerSquare || 5,
              p.roomState.map.gridType,
              snapActive
            );
            if (lbl && txt) {
              lbl.position({ x: curX + 12 * invScale, y: curY - 22 * invScale });
              txt.text(`${feet} ft (${squares.toFixed(1)} sq)`);
            }
            layers.overlay.batchDraw();
          }
          p.onMoveToken(token.id, curX, curY, false);
        });

        group.on('dragend', () => {
          const dragState = activeDragStateRef.current;
          if (dragState?.rulerGroup) {
            dragState.rulerGroup.destroy();
            layers.overlay.batchDraw();
          }
          activeDragStateRef.current = null;
          const p = propsRef.current;
          const snapActive = shouldSnapNow(p.snapOverride, p.roomState.map.snapToGrid);
          const snapped = snapCoordToGrid(
            group.x(),
            group.y(),
            p.roomState.map.gridSizePx,
            snapActive,
            token.sizeUnits,
            p.roomState.map.gridType,
            p.roomState.map.offsetX,
            p.roomState.map.offsetY
          );
          group.position(snapped);
          p.onMoveToken(token.id, snapped.x, snapped.y, true);
          scheduleBackdropCapture();
          if (pendingRenderAfterDragRef.current) {
            requestAnimationFrame(() => renderTokensFnRef.current());
          }
        });

        layers.tokens.add(group);
      }

      layers.tokens.batchDraw();
      scheduleBackdropCapture();
    };

    renderTokensFnRef.current = renderTokens;
    renderTokens();
  }, [
    roomState.tokens,
    roomState.combat,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    isGmView,
    permissions.manageTokens,
    permissions.moveOwnTokens,
    localPeerId,
    selectedTokenId,
    targetTokenId,
    toolMode,
  ]);

  // Render Map Pins Layer (Handcrafted Cartographer Teardrop Pin + Category Emblem)
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.pins.destroyChildren();

    const canEditPins = isGmView || permissions.pins;

    for (const pin of roomState.pins) {
      if (pin.gmOnly && !isGmView) continue;
      const isSelected = pin.id === selectedPinId;
      const catMeta = PIN_CATEGORY_META[pin.category];
      const pinColor = pin.color || catMeta?.color || '#dfc088';
      const pinGroup = new Konva.Group({
        x: pin.x,
        y: pin.y,
        draggable: (toolMode === 'select' || toolMode === 'pin') && canEditPins,
        opacity: pin.gmOnly ? 0.72 : 1,
      });

      if (isSelected) {
        pinGroup.add(
          new Konva.Circle({
            y: -21,
            radius: 19,
            stroke: '#f7e5b7',
            strokeWidth: 1.75,
            dash: [5, 3],
            listening: false,
          })
        );
      }

      // Ground anchor shadow dot
      pinGroup.add(
        new Konva.Ellipse({
          x: 0,
          y: 0,
          radiusX: 7,
          radiusY: 3,
          fill: 'rgba(0, 0, 0, 0.55)',
          listening: false,
        })
      );

      // Organic Teardrop Cartographer Pin Body
      pinGroup.add(
        new Konva.Path({
          data: 'M 0 0 C -3 -8, -13 -14, -13 -23 A 13 13 0 1 1 13 -23 C 13 -14, 3 -8, 0 0 Z',
          fill: pinColor,
          stroke: '#0d0b14',
          strokeWidth: 2,
          lineJoin: 'round',
        })
      );

      // Inner dark wax seal + category glyph
      pinGroup.add(
        new Konva.Circle({
          y: -22,
          radius: 7.5,
          fill: '#0e0c18',
          stroke: 'rgba(255,255,255,0.25)',
          strokeWidth: 0.75,
          listening: false,
        })
      );

      pinGroup.add(
        new Konva.Text({
          x: -7.5,
          y: -27.5,
          width: 15,
          text: catMeta?.shortCode || '•',
          align: 'center',
          fontFamily: 'Cormorant Garamond, Georgia, serif',
          fontSize: 11,
          fontStyle: '700',
          fill: pinColor,
          listening: false,
        })
      );

      const label = new Konva.Label({ x: 0, y: 6, listening: false });
      label.add(
        new Konva.Tag({
          fill: 'rgba(11, 10, 18, 0.9)',
          stroke: pinColor,
          strokeWidth: 0.9,
          cornerRadius: 4,
          pointerDirection: 'up',
          pointerWidth: 6,
          pointerHeight: 4,
        })
      );
      label.add(
        new Konva.Text({
          text: pin.title || 'Map Pin',
          fontFamily: 'Manrope, Vazirmatn, sans-serif',
          fontSize: 11,
          fontStyle: '600',
          padding: 4,
          fill: '#f4efe6',
        })
      );
      pinGroup.add(label);

      pinGroup.on('mousedown touchstart', (evt) => {
        const me = evt.evt as MouseEvent;
        if (me && typeof me.button === 'number' && me.button === 2) return;
        const p = propsRef.current;
        if (p.toolMode !== 'select' && p.toolMode !== 'pin') return;
        evt.cancelBubble = true;
        p.onSelectPin(pin.id);
      });

      pinGroup.on('dragend', () => {
        propsRef.current.onMovePin({
          ...pin,
          x: pinGroup.x(),
          y: pinGroup.y(),
          updatedAt: Date.now(),
        });
        scheduleBackdropCapture();
      });

      layers.pins.add(pinGroup);
    }

    layers.pins.batchDraw();
  }, [roomState.pins, isGmView, permissions.pins, selectedPinId, toolMode]);

  // Render Interactive AoE Spell Templates Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.templates.destroyChildren();

    const gridPx = Math.max(24, roomState.map.gridSizePx || 70);
    const feetPerSq = Math.max(1, roomState.map.feetPerSquare || 5);
    const pxPerFt = gridPx / feetPerSq;

    for (const tpl of roomState.spellTemplates) {
      const canMove =
        isGmView ||
        tpl.ownerPeerId === localPeerId ||
        permissions.draw ||
        permissions.manageTokens;
      const isSelected = tpl.id === selectedTemplateId;
      const tplGroup = new Konva.Group({
        x: tpl.x,
        y: tpl.y,
        draggable: canMove && (toolMode === 'select' || toolMode === 'template'),
      });

      const sizePx = Math.max(20, tpl.sizeFt * pxPerFt);
      const fillOpacity = Math.min(0.45, Math.max(0.1, tpl.opacity || 0.24));
      const color = tpl.color || '#f97316';

      if (tpl.shape === 'circle') {
        tplGroup.add(
          new Konva.Circle({
            radius: sizePx,
            fill: color,
            opacity: fillOpacity,
            listening: true,
          })
        );
        tplGroup.add(
          new Konva.Circle({
            radius: sizePx,
            stroke: color,
            strokeWidth: isSelected ? 3 : 2,
            dash: [10, 6],
            listening: false,
          })
        );
      } else if (tpl.shape === 'cone') {
        tplGroup.add(
          new Konva.Wedge({
            radius: sizePx,
            angle: 53.1,
            rotation: tpl.rotationDeg - 26.55,
            fill: color,
            opacity: fillOpacity,
            listening: true,
          })
        );
        tplGroup.add(
          new Konva.Wedge({
            radius: sizePx,
            angle: 53.1,
            rotation: tpl.rotationDeg - 26.55,
            stroke: color,
            strokeWidth: isSelected ? 3 : 2,
            dash: [10, 6],
            listening: false,
          })
        );
      } else if (tpl.shape === 'line') {
        const widthPx = Math.max(12, (tpl.widthFt || 5) * pxPerFt);
        tplGroup.add(
          new Konva.Rect({
            x: 0,
            y: -widthPx / 2,
            width: sizePx,
            height: widthPx,
            rotation: tpl.rotationDeg,
            fill: color,
            opacity: fillOpacity,
            listening: true,
          })
        );
        tplGroup.add(
          new Konva.Rect({
            x: 0,
            y: -widthPx / 2,
            width: sizePx,
            height: widthPx,
            rotation: tpl.rotationDeg,
            stroke: color,
            strokeWidth: isSelected ? 3 : 2,
            dash: [10, 6],
            listening: false,
          })
        );
      } else {
        // cube centered on origin
        tplGroup.add(
          new Konva.Rect({
            x: -sizePx / 2,
            y: -sizePx / 2,
            width: sizePx,
            height: sizePx,
            rotation: tpl.rotationDeg,
            offsetX: 0,
            offsetY: 0,
            fill: color,
            opacity: fillOpacity,
            listening: true,
          })
        );
        tplGroup.add(
          new Konva.Rect({
            x: -sizePx / 2,
            y: -sizePx / 2,
            width: sizePx,
            height: sizePx,
            rotation: tpl.rotationDeg,
            stroke: color,
            strokeWidth: isSelected ? 3 : 2,
            dash: [10, 6],
            listening: false,
          })
        );
      }

      // Compute hit count for live badge
      const visibleTokens = roomState.tokens.filter((t) => !(t.hiddenFromPlayers && !isGmView));
      const hitCount = visibleTokens.filter((t) =>
        isTokenInsideSpellTemplate(t, tpl, roomState.map)
      ).length;

      const badge = new Konva.Label({ x: 0, y: -12, listening: false });
      badge.add(
        new Konva.Tag({
          fill: 'rgba(9, 8, 16, 0.88)',
          stroke: color,
          strokeWidth: 1,
          cornerRadius: 5,
        })
      );
      badge.add(
        new Konva.Text({
          text: `${tpl.label} · ${tpl.sizeFt}ft${hitCount > 0 ? ` (${hitCount})` : ''}`,
          fontFamily: 'Manrope, Vazirmatn, sans-serif',
          fontSize: 11,
          fontStyle: '600',
          padding: 4,
          fill: '#faf6ee',
        })
      );
      tplGroup.add(badge);

      // Rotation handle for directional shapes
      if (canMove && tpl.shape !== 'circle' && (toolMode === 'select' || toolMode === 'template')) {
        const handleDist = tpl.shape === 'cube' ? sizePx * 0.5 + 18 : sizePx + 14;
        const rad = (tpl.rotationDeg * Math.PI) / 180;
        const handle = new Konva.Circle({
          x: Math.cos(rad) * handleDist,
          y: Math.sin(rad) * handleDist,
          radius: 8,
          fill: '#faf6ee',
          stroke: color,
          strokeWidth: 2.5,
          draggable: true,
        });
        handle.on('mousedown touchstart', (evt) => {
          evt.cancelBubble = true;
        });
        handle.on('dragmove', (evt) => {
          evt.cancelBubble = true;
          const angleDeg = Math.round((Math.atan2(handle.y(), handle.x()) * 180) / Math.PI);
          propsRef.current.onUpsertTemplate?.({
            ...tpl,
            rotationDeg: angleDeg,
          });
        });
        handle.on('dragend', (evt) => {
          evt.cancelBubble = true;
          const angleDeg = Math.round((Math.atan2(handle.y(), handle.x()) * 180) / Math.PI);
          propsRef.current.onUpsertTemplate?.({
            ...tpl,
            rotationDeg: angleDeg,
          });
        });
        tplGroup.add(handle);
      }

      tplGroup.on('mousedown touchstart', (evt) => {
        const me = evt.evt as MouseEvent;
        if (me && typeof me.button === 'number' && me.button === 2) return;
        evt.cancelBubble = true;
        propsRef.current.onSelectTemplate?.(tpl.id);
      });

      tplGroup.on('dragend', () => {
        propsRef.current.onUpsertTemplate?.({
          ...tpl,
          x: tplGroup.x(),
          y: tplGroup.y(),
        });
        scheduleBackdropCapture();
      });

      layers.templates.add(tplGroup);
    }

    layers.templates.batchDraw();
  }, [
    roomState.spellTemplates,
    roomState.tokens,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    isGmView,
    localPeerId,
    permissions.draw,
    permissions.manageTokens,
    selectedTemplateId,
    toolMode,
  ]);

  // Render Fog of War Layer cleanly inside isolated opacity Group (uniform matte fog without double-alpha seams)
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.fog.destroyChildren();

    if (!roomState.fogEnabled) {
      layers.fog.batchDraw();
      scheduleBackdropCapture();
      return;
    }

    const mapW = Math.max(400, roomState.map.width * roomState.map.scale);
    const mapH = Math.max(300, roomState.map.height * roomState.map.scale);

    const fogGroup = new Konva.Group({
      opacity: isGmView ? 0.68 : 0.96,
    });

    fogGroup.add(
      new Konva.Rect({
        x: roomState.map.offsetX,
        y: roomState.map.offsetY,
        width: mapW,
        height: mapH,
        fill: '#05040b',
      })
    );

    for (const shape of roomState.fogShapes) {
      const compositeOp = shape.mode === 'reveal' ? 'destination-out' : 'source-over';
      const strokeFill = '#05040b';

      if (shape.kind === 'brush' && shape.points) {
        fogGroup.add(
          new Konva.Line({
            points: shape.points,
            stroke: strokeFill,
            strokeWidth: shape.strokeWidth || 90,
            lineCap: 'round',
            lineJoin: 'round',
            globalCompositeOperation: compositeOp,
          })
        );
      } else if (shape.kind === 'circle') {
        fogGroup.add(
          new Konva.Circle({
            x: shape.x || 0,
            y: shape.y || 0,
            radius: shape.radius || 90,
            fill: strokeFill,
            globalCompositeOperation: compositeOp,
          })
        );
      } else if (shape.kind === 'rect') {
        fogGroup.add(
          new Konva.Rect({
            x: shape.x || 0,
            y: shape.y || 0,
            width: shape.width || 120,
            height: shape.height || 120,
            fill: strokeFill,
            globalCompositeOperation: compositeOp,
          })
        );
      }
    }

    // Dynamic Raycast Visibility Polygons behind walls & closed doors
    if (roomState.dynamicVision) {
      const gridPx = Math.max(24, roomState.map.gridSizePx || 70);
      const feetPerSq = Math.max(1, roomState.map.feetPerSquare || 5);
      const visibleTokens = roomState.tokens.filter((t) => !t.hiddenFromPlayers && (t.visionRangeFt ?? 60) > 0);
      const myOwnedTokens = visibleTokens.filter((t) => t.ownerPeerId === localPeerId);
      const sightEmitters = isGmView
        ? visibleTokens
        : myOwnedTokens.length > 0
        ? myOwnedTokens
        : visibleTokens;

      for (const tok of sightEmitters) {
        const rangeFt = Math.max(10, tok.visionRangeFt ?? 60);
        const radiusPx = Math.max(gridPx * 1.5, (rangeFt / feetPerSq) * gridPx);
        const poly = computeVisibilityPolygon(tok.x, tok.y, radiusPx, roomState.walls, {
          width: roomState.map.offsetX + mapW,
          height: roomState.map.offsetY + mapH,
        });
        if (poly.length >= 6) {
          fogGroup.add(
            new Konva.Line({
              points: poly,
              closed: true,
              fillRadialGradientStartPoint: { x: tok.x, y: tok.y },
              fillRadialGradientStartRadius: 0,
              fillRadialGradientEndPoint: { x: tok.x, y: tok.y },
              fillRadialGradientEndRadius: radiusPx,
              fillRadialGradientColorStops: [
                0,
                '#05040b',
                0.84,
                '#05040b',
                1,
                'rgba(5, 4, 11, 0)',
              ],
              globalCompositeOperation: 'destination-out',
            })
          );
        }
      }
    }

    layers.fog.add(fogGroup);
    layers.fog.moveToBottom();
    layers.fog.batchDraw();
    scheduleBackdropCapture();
  }, [
    roomState.fogEnabled,
    roomState.dynamicVision,
    roomState.fogShapes,
    roomState.walls,
    roomState.tokens,
    roomState.map.width,
    roomState.map.height,
    roomState.map.scale,
    roomState.map.offsetX,
    roomState.map.offsetY,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    localPeerId,
    isGmView,
  ]);

  // Render Animated Pings & Remote Peer Cursors on Overlay Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;

    if (pingAnimRef.current) {
      pingAnimRef.current.stop();
      pingAnimRef.current = null;
    }

    layers.overlay
      .find((n: Konva.Node) =>
        n.name() === 'ping-node' || n.name() === 'cursor-node' || n.name() === 'fx-node'
      )
      .forEach((n) => n.destroy());

    for (const [peerId, pos] of Object.entries(remoteCursors)) {
      if (peerId === localPeerId) continue;
      const peer = participants.find((p) => p.peerId === peerId);
      const cursorGroup = new Konva.Group({
        x: pos.x,
        y: pos.y,
        name: 'cursor-node',
      });
      cursorGroup.add(
        new Konva.Line({
          points: [0, 0, 14, 10, 7, 11, 5, 18],
          closed: true,
          fill: peer?.color || '#38bdf8',
          stroke: '#090812',
          strokeWidth: 1.5,
        })
      );
      if (peer?.name) {
        cursorGroup.add(
          new Konva.Text({
            x: 16,
            y: 12,
            text: peer.name,
            fontFamily: 'Manrope, Vazirmatn, sans-serif',
            fontSize: 11,
            fill: peer.color || '#bae6fd',
          })
        );
      }
      layers.overlay.add(cursorGroup);
    }

    const pingNodes: { ring: Konva.Ring; createdAt: number }[] = [];
    for (const ping of activePings) {
      const ring = new Konva.Ring({
        x: ping.x,
        y: ping.y,
        innerRadius: 6,
        outerRadius: 12,
        stroke: ping.color || '#f5d487',
        strokeWidth: 3,
        opacity: 1,
        name: 'ping-node',
      });
      layers.overlay.add(ring);
      pingNodes.push({ ring, createdAt: ping.timestamp });
    }

    const fxAnimNodes: {
      group: Konva.Group;
      ring: Konva.Circle;
      beam?: Konva.Line;
      label?: Konva.Text;
      createdAt: number;
      baseScale: number;
    }[] = [];

    for (const fx of activeFx) {
      const tx = fx.targetX ?? fx.x;
      const ty = fx.targetY ?? fx.y;
      const fxGroup = new Konva.Group({ name: 'fx-node', listening: false });

      let beam: Konva.Line | undefined;
      if (tx !== fx.x || ty !== fx.y) {
        beam = new Konva.Line({
          points: [fx.x, fx.y, tx, ty],
          stroke: fx.color || '#f59e0b',
          strokeWidth: fx.kind === 'spell' ? 4 : 2.5,
          dash: fx.kind === 'miss' ? [6, 6] : undefined,
          lineCap: 'round',
          opacity: 0.9,
        });
        fxGroup.add(beam);
      }

      const ring = new Konva.Circle({
        x: tx,
        y: ty,
        radius: 16,
        stroke: fx.color || '#f59e0b',
        strokeWidth: fx.isCrit ? 4 : 3,
        fill: fx.kind === 'heal' ? 'rgba(52, 211, 153, 0.22)' : undefined,
        opacity: 0.95,
      });
      fxGroup.add(ring);

      let label: Konva.Text | undefined;
      if (fx.label) {
        label = new Konva.Text({
          x: tx - 48,
          y: ty - 34,
          width: 96,
          text: fx.label,
          align: 'center',
          fontFamily: 'Manrope, Vazirmatn, sans-serif',
          fontSize: fx.isCrit ? 15 : 13,
          fontStyle: '800',
          fill: fx.color || '#faf0d7',
          shadowColor: '#000000',
          shadowBlur: 6,
          shadowOpacity: 0.9,
        });
        fxGroup.add(label);
      }

      layers.overlay.add(fxGroup);
      fxAnimNodes.push({
        group: fxGroup,
        ring,
        beam,
        label,
        createdAt: fx.timestamp,
        baseScale: fx.isCrit ? 1.35 : 1,
      });
    }

    if (pingNodes.length > 0 || fxAnimNodes.length > 0) {
      const anim = new Konva.Animation(() => {
        const now = Date.now();
        for (const item of pingNodes) {
          const age = Math.min(1, Math.max(0, (now - item.createdAt) / 1500));
          item.ring.innerRadius(8 + age * 62);
          item.ring.outerRadius(14 + age * 70);
          item.ring.opacity(1 - age);
        }
        for (const fxItem of fxAnimNodes) {
          const age = Math.min(1, Math.max(0, (now - fxItem.createdAt) / 900));
          const ease = 1 - Math.pow(1 - age, 3);
          fxItem.ring.radius((14 + ease * 48) * fxItem.baseScale);
          fxItem.ring.opacity(Math.max(0, 1 - age));
          if (fxItem.beam) {
            fxItem.beam.opacity(Math.max(0, 0.9 * (1 - age * 1.15)));
          }
          if (fxItem.label) {
            fxItem.label.y(fxItem.ring.y() - 30 - ease * 26);
            fxItem.label.opacity(Math.max(0, 1 - Math.max(0, age - 0.3) / 0.7));
          }
        }
      }, layers.overlay);
      pingAnimRef.current = anim;
      anim.start();
    } else {
      layers.overlay.batchDraw();
    }
  }, [activePings, activeFx, remoteCursors, participants, localPeerId]);

  // Ambient 2D Weather Particle Loop (syncs Rain, Snow, Ember, Starfield with 3D Diorama)
  const atmospherePresetId = roomState.map.atmospherePreset || 'obsidian';
  const atmosphereSpec = ATMOSPHERE_PRESETS[atmospherePresetId] || ATMOSPHERE_PRESETS.obsidian;
  const weatherKind = atmosphereSpec.weatherKind;

  useEffect(() => {
    const canvas = weatherCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isActive || weatherKind === 'none') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let rafId = 0;
    const count = weatherKind === 'stars' ? 140 : weatherKind === 'rain' ? 110 : 85;
    const particles = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      speed: 0.4 + Math.random() * 0.9,
      size: weatherKind === 'snow' ? 1.5 + Math.random() * 2.5 : 1 + Math.random() * 1.8,
      drift: (Math.random() - 0.5) * 0.15,
      phase: Math.random() * Math.PI * 2,
    }));

    let lastTs = performance.now();
    const renderWeather = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : 800;
      const h = parent ? parent.clientHeight : 600;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        if (weatherKind === 'rain') {
          p.y += dt * 0.95 * p.speed;
          p.x -= dt * 0.12 * p.speed;
          if (p.y > 1.04) {
            p.y = -0.04;
            p.x = Math.random() * 1.15;
          }
          if (p.x < -0.05) p.x += 1.1;
          const px = p.x * canvas.width;
          const py = p.y * canvas.height;
          ctx.strokeStyle = 'rgba(165, 206, 255, 0.36)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - 4, py + 14);
          ctx.stroke();
        } else if (weatherKind === 'snow') {
          p.y += dt * 0.11 * p.speed;
          p.x += Math.sin(now * 0.001 + p.phase) * dt * 0.03 + p.drift * dt * 0.1;
          if (p.y > 1.03) {
            p.y = -0.03;
            p.x = Math.random();
          }
          if (p.x < 0) p.x += 1;
          if (p.x > 1) p.x -= 1;
          ctx.fillStyle = 'rgba(235, 244, 255, 0.58)';
          ctx.beginPath();
          ctx.arc(p.x * canvas.width, p.y * canvas.height, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (weatherKind === 'ember') {
          p.y -= dt * 0.14 * p.speed;
          p.x += Math.sin(now * 0.0015 + p.phase) * dt * 0.04;
          if (p.y < -0.04) {
            p.y = 1.04;
            p.x = Math.random();
          }
          const alpha = 0.4 + 0.35 * Math.sin(now * 0.004 + p.phase);
          ctx.fillStyle = `rgba(255, 130, 62, ${alpha.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x * canvas.width, p.y * canvas.height, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Starfield twinkle outside table
          const twinkle = 0.32 + 0.48 * Math.abs(Math.sin(now * 0.0012 + p.phase));
          ctx.fillStyle = `rgba(224, 234, 255, ${twinkle.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x * canvas.width, p.y * canvas.height, p.size * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(renderWeather);
    };

    rafId = requestAnimationFrame(renderWeather);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isActive, weatherKind]);

  const cursorClass =
    toolMode === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : toolMode === 'select'
      ? 'cursor-default'
      : 'cursor-crosshair';

  const customSkyUrl = roomState.map.customBackdropUrl;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      style={{
        background: customSkyUrl ? '#07060d' : atmosphereSpec.backdropCss,
      }}
      className={`w-full h-full relative overflow-hidden select-none ${cursorClass}`}
    >
      {Boolean(customSkyUrl?.trim()) && (
        <img
          src={customSkyUrl}
          alt="Tabletop Backdrop"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none opacity-85"
        />
      )}
      {weatherKind === 'stars' && (
        <canvas
          ref={weatherCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none z-0"
        />
      )}
      <div ref={containerRef} className="relative z-10 w-full h-full" />
      {weatherKind !== 'none' && weatherKind !== 'stars' && (
        <canvas
          ref={weatherCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
        />
      )}
    </div>
  );
}

