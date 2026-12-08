import React, { useEffect, useRef } from 'react';
import Konva from 'konva';
import { createUid } from '../table/presets';
import type {
  DrawingToolKind,
  FogBrushMode,
  GridType,
  TableDrawing,
  TableFogShape,
  TableParticipant,
  TablePin,
  TablePingEvent,
  TableRoomState,
  TableToolMode,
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

interface ArcaneTableCanvasProps {
  canvasRef?: React.MutableRefObject<ArcaneTableCanvasHandle | null>;
  isActive?: boolean;
  roomState: TableRoomState;
  toolMode: TableToolMode;
  drawingKind: DrawingToolKind;
  drawingColor: string;
  drawingStrokeWidth: number;
  fogBrushMode: FogBrushMode;
  fogBrushSize: number;
  isGmView: boolean;
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  selectedTokenId: string | null;
  selectedPinId: string | null;
  activePings: TablePingEvent[];
  participants: TableParticipant[];
  remoteCursors: Record<string, { x: number; y: number }>;
  onSelectToken: (tokenId: string | null) => void;
  onSelectPin: (pinId: string | null) => void;
  onPlaceTokenAt: (x: number, y: number) => void;
  onPlacePinAt: (x: number, y: number) => void;
  onMoveToken: (tokenId: string, x: number, y: number, commit: boolean) => void;
  onMovePin: (pin: TablePin) => void;
  onAddDrawing: (drawing: TableDrawing) => void;
  onAddFogShape: (shape: TableFogShape) => void;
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
    const col = Math.max(0, Math.round(relX / horizStep));
    const stagger = col % 2 === 1 ? hexH / 2 : 0;
    const relY = y - offsetY - stagger - hexH / 2;
    const row = Math.max(0, Math.round(relY / hexH));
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

export default function ArcaneTableCanvas({
  canvasRef,
  isActive = true,
  roomState,
  toolMode,
  drawingKind,
  drawingColor,
  drawingStrokeWidth,
  fogBrushMode,
  fogBrushSize,
  isGmView,
  localPeerId,
  localPeerName,
  localPeerColor,
  selectedTokenId,
  selectedPinId,
  activePings,
  participants,
  remoteCursors,
  onSelectToken,
  onSelectPin,
  onPlaceTokenAt,
  onPlacePinAt,
  onMoveToken,
  onMovePin,
  onAddDrawing,
  onAddFogShape,
  onEmitPing,
  onEmitCursor,
  onZoomChange,
  onCursorCoordsChange,
  onBackdropSnapshot,
}: ArcaneTableCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const layersRef = useRef<{
    map: Konva.Layer;
    grid: Konva.Layer;
    drawings: Konva.Layer;
    tokens: Konva.Layer;
    pins: Konva.Layer;
    fog: Konva.Layer;
    overlay: Konva.Layer;
  } | null>(null);

  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const failedImagesRef = useRef<Set<string>>(new Set());
  const spacePressedRef = useRef(false);
  const altPressedRef = useRef(false);
  const pingAnimRef = useRef<Konva.Animation | null>(null);
  const hasFittedVisibleRef = useRef(false);
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchStateRef = useRef<{
    lastDist: number;
    lastCenter: { x: number; y: number };
  } | null>(null);

  const propsRef = useRef({
    roomState,
    toolMode,
    drawingKind,
    drawingColor,
    drawingStrokeWidth,
    fogBrushMode,
    fogBrushSize,
    isGmView,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    selectedPinId,
    onSelectToken,
    onSelectPin,
    onPlaceTokenAt,
    onPlacePinAt,
    onMoveToken,
    onMovePin,
    onAddDrawing,
    onAddFogShape,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
    onBackdropSnapshot,
  });
  propsRef.current = {
    roomState,
    toolMode,
    drawingKind,
    drawingColor,
    drawingStrokeWidth,
    fogBrushMode,
    fogBrushSize,
    isGmView,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    selectedPinId,
    onSelectToken,
    onSelectPin,
    onPlaceTokenAt,
    onPlacePinAt,
    onMoveToken,
    onMovePin,
    onAddDrawing,
    onAddFogShape,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
    onBackdropSnapshot,
  };

  const gestureRef = useRef<{
    active: boolean;
    kind: 'draw' | 'fog' | 'measure' | null;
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
    if (!propsRef.current.onBackdropSnapshot) return;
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

    const mapLayer = new Konva.Layer({ listening: false });
    const gridLayer = new Konva.Layer({ listening: false });
    const drawingsLayer = new Konva.Layer({ listening: false });
    const tokensLayer = new Konva.Layer();
    const pinsLayer = new Konva.Layer();
    const fogLayer = new Konva.Layer({ listening: false });
    const overlayLayer = new Konva.Layer({ listening: false });

    stage.add(mapLayer);
    stage.add(gridLayer);
    stage.add(drawingsLayer);
    stage.add(tokensLayer);
    stage.add(pinsLayer);
    stage.add(fogLayer);
    stage.add(overlayLayer);

    stageRef.current = stage;
    layersRef.current = {
      map: mapLayer,
      grid: gridLayer,
      drawings: drawingsLayer,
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
      const shouldPan = p.toolMode === 'pan' || spacePressedRef.current || isMiddleMouse;

      if (shouldPan) {
        stage.draggable(true);
        stage.startDrag();
        return;
      }

      const scenePt = getScenePointer();
      if (!scenePt) return;

      if (altPressedRef.current || p.toolMode === 'ping') {
        p.onEmitPing({
          id: createUid('ping'),
          x: scenePt.x,
          y: scenePt.y,
          color: p.localPeerColor,
          senderName: p.localPeerName,
          timestamp: Date.now(),
        });
        return;
      }

      const clickedStageBg = e.target === stage;

      if (p.toolMode === 'select') {
        if (clickedStageBg) {
          p.onSelectToken(null);
          p.onSelectPin(null);
        }
        return;
      }

      if (p.toolMode === 'token' && clickedStageBg) {
        const snapped = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          p.roomState.map.snapToGrid && !altPressedRef.current,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        p.onPlaceTokenAt(snapped.x, snapped.y);
        return;
      }

      if (p.toolMode === 'pin' && clickedStageBg) {
        p.onPlacePinAt(scenePt.x, scenePt.y);
        return;
      }

      if (p.toolMode === 'measure') {
        const startSnapped = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          p.roomState.map.snapToGrid && !altPressedRef.current,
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

      if (p.toolMode === 'draw') {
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

      const p = propsRef.current;
      const scenePt = getScenePointer();
      if (!scenePt) return;

      p.onCursorCoordsChange({ x: Math.round(scenePt.x), y: Math.round(scenePt.y) });
      p.onEmitCursor(scenePt.x, scenePt.y);

      const g = gestureRef.current;
      if (!g.active || !g.previewNode) return;

      if (g.kind === 'measure') {
        const endPt = snapCoordToGrid(
          scenePt.x,
          scenePt.y,
          p.roomState.map.gridSizePx,
          p.roomState.map.snapToGrid && !altPressedRef.current,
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

        const dx = Math.abs(endPt.x - g.startX);
        const dy = Math.abs(endPt.y - g.startY);
        const gridPx = Math.max(10, p.roomState.map.gridSizePx);
        const feetPerSq = p.roomState.map.feetPerSquare || 5;
        const squares = Math.max(dx, dy) / gridPx;
        const feet =
          Math.round((squares * feetPerSq) / 5) * 5 ||
          Math.round((Math.hypot(dx, dy) / gridPx) * feetPerSq);
        const invScale = 1 / Math.max(0.15, stage.scaleX());
        if (label && textNode) {
          label.position({ x: endPt.x + 12 * invScale, y: endPt.y - 24 * invScale });
          textNode.text(`${feet} ft (${squares.toFixed(1)} sq)`);
        }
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
      }

      g.active = false;
      g.kind = null;
      g.points = [];
      g.previewNode = null;
    };

    stage.on('mouseup touchend', finishGesture);
    stage.on('mouseleave', () => {
      propsRef.current.onCursorCoordsChange(null);
      if (gestureRef.current.active && gestureRef.current.kind !== 'measure') {
        finishGesture();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') spacePressedRef.current = true;
      if (e.key === 'Alt') altPressedRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePressedRef.current = false;
        if (stage.draggable()) stage.draggable(false);
      }
      if (e.key === 'Alt') altPressedRef.current = false;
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

  // Dynamically toggle token/pin hit-testing so Draw, Measure, Fog & Ping never get blocked by tokens
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const allowTokenClick = toolMode === 'select' || toolMode === 'token';
    const allowPinClick = toolMode === 'select' || toolMode === 'pin';
    layers.tokens.listening(allowTokenClick);
    layers.pins.listening(allowPinClick);
  }, [toolMode]);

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

  // Render Tokens Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;

    const renderTokens = () => {
      layers.tokens.destroyChildren();
      const gridPx = Math.max(24, roomState.map.gridSizePx);
      const feetPerSq = roomState.map.feetPerSquare || 5;

      for (const token of roomState.tokens) {
        if (token.hiddenFromPlayers && !isGmView) continue;

        const diameter = Math.max(28, gridPx * token.sizeUnits * 0.92);
        const radius = diameter / 2;
        const isSelected = token.id === selectedTokenId;

        const group = new Konva.Group({
          x: token.x,
          y: token.y,
          draggable: toolMode === 'select' && !token.locked,
          opacity: token.hiddenFromPlayers ? 0.55 : 1,
        });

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

        // Crisp double-ring etched brass target reticle (zero neon glow slop)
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

        const img = getCachedImage(token.imageUrl, renderTokens);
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

          if (token.crop && token.crop.width > 0 && token.crop.height > 0) {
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

        if (token.hpMax > 0) {
          const ratio = Math.max(0, Math.min(1, token.hpCurrent / token.hpMax));
          const barW = Math.max(38, diameter * 0.9);
          const barH = 5;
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
              cornerRadius: 2,
              listening: false,
            })
          );
          group.add(
            new Konva.Rect({
              x: barX,
              y: barY,
              width: barW * ratio,
              height: barH,
              fill: ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#eab308' : '#ef4444',
              cornerRadius: 2,
              listening: false,
            })
          );
        }

        group.add(
          new Konva.Text({
            x: -72,
            y: radius + (token.hpMax > 0 ? 14 : 6),
            width: 144,
            text: token.name,
            align: 'center',
            fontFamily: 'Plus Jakarta Sans, sans-serif',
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
          const p = propsRef.current;
          if (p.toolMode !== 'select' && p.toolMode !== 'token') return;
          evt.cancelBubble = true;
          p.onSelectToken(token.id);
        });

        group.on('dragmove', () => {
          propsRef.current.onMoveToken(token.id, group.x(), group.y(), false);
        });

        group.on('dragend', () => {
          const p = propsRef.current;
          const snapped = snapCoordToGrid(
            group.x(),
            group.y(),
            p.roomState.map.gridSizePx,
            p.roomState.map.snapToGrid && !altPressedRef.current,
            token.sizeUnits,
            p.roomState.map.gridType,
            p.roomState.map.offsetX,
            p.roomState.map.offsetY
          );
          group.position(snapped);
          p.onMoveToken(token.id, snapped.x, snapped.y, true);
          scheduleBackdropCapture();
        });

        layers.tokens.add(group);
      }

      layers.tokens.batchDraw();
      scheduleBackdropCapture();
    };

    renderTokens();
  }, [
    roomState.tokens,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    isGmView,
    selectedTokenId,
    toolMode,
  ]);

  // Render Map Pins Layer
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.pins.destroyChildren();

    for (const pin of roomState.pins) {
      if (pin.gmOnly && !isGmView) continue;
      const isSelected = pin.id === selectedPinId;
      const pinGroup = new Konva.Group({
        x: pin.x,
        y: pin.y,
        draggable: toolMode === 'select' || toolMode === 'pin',
        opacity: pin.gmOnly ? 0.72 : 1,
      });

      if (isSelected) {
        pinGroup.add(
          new Konva.Circle({
            y: -14,
            radius: 20,
            stroke: '#f7e5b7',
            strokeWidth: 1.75,
            dash: [5, 3],
            listening: false,
          })
        );
      }

      pinGroup.add(
        new Konva.Line({
          points: [0, 0, -11, -18, 0, -30, 11, -18],
          closed: true,
          fill: pin.color || '#dfc088',
          stroke: '#0d0b14',
          strokeWidth: 2,
        })
      );

      pinGroup.add(
        new Konva.Circle({
          y: -17,
          radius: 4,
          fill: '#0d0b14',
          listening: false,
        })
      );

      const label = new Konva.Label({ x: 0, y: 6, listening: false });
      label.add(
        new Konva.Tag({
          fill: 'rgba(11, 10, 18, 0.9)',
          stroke: pin.color || '#dfc088',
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
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          fontSize: 11,
          fontStyle: '600',
          padding: 4,
          fill: '#f4efe6',
        })
      );
      pinGroup.add(label);

      pinGroup.on('mousedown touchstart', (evt) => {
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
  }, [roomState.pins, isGmView, selectedPinId, toolMode]);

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

    layers.fog.add(fogGroup);
    layers.fog.batchDraw();
    scheduleBackdropCapture();
  }, [
    roomState.fogEnabled,
    roomState.fogShapes,
    roomState.map.width,
    roomState.map.height,
    roomState.map.scale,
    roomState.map.offsetX,
    roomState.map.offsetY,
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
      .find((n: Konva.Node) => n.name() === 'ping-node' || n.name() === 'cursor-node')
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
            fontFamily: 'Plus Jakarta Sans, sans-serif',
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

    if (pingNodes.length > 0) {
      const anim = new Konva.Animation(() => {
        const now = Date.now();
        for (const item of pingNodes) {
          const age = Math.min(1, Math.max(0, (now - item.createdAt) / 1500));
          item.ring.innerRadius(8 + age * 62);
          item.ring.outerRadius(14 + age * 70);
          item.ring.opacity(1 - age);
        }
      }, layers.overlay);
      pingAnimRef.current = anim;
      anim.start();
    } else {
      layers.overlay.batchDraw();
    }
  }, [activePings, remoteCursors, participants, localPeerId]);

  const cursorClass =
    toolMode === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : toolMode === 'select'
      ? 'cursor-default'
      : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className={`w-full h-full relative overflow-hidden select-none bg-[#07060d] ${cursorClass}`}
    />
  );
}
