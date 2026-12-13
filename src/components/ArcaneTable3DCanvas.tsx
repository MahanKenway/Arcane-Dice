import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowsOutSimple,
  Compass,
  Cube,
  Eye,
  EyeSlash,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Ruler,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import { PIN_CATEGORY_META } from '../table/presets';
import {
  ATMOSPHERE_PRESETS,
  CHARACTER_3D_BY_ID,
  MODEL_3D_ARCHITECTURAL,
  MODEL_3D_BY_ID,
  parseTableRollMiniDice,
  type MiniDieType,
  type WeatherParticleKind,
} from '../table/models3dCatalog';
import {
  cloneGlbWithMaterials,
  createCroppedPortraitTexture,
  createFogOverlayTexture,
  createGridOverlayTexture,
  createProceduralSlateBoardTexture,
  createTokenHudSpriteTexture,
  disposeObject3D,
  loadHtmlImageCached,
  loadNormalizedGlb,
  snapMapCoords,
} from '../table/map3dHelpers';
import { createUid } from '../table/presets';
import type {
  PlayerTablePermissions,
  TableMapProp,
  TableParticipant,
  TablePin,
  TablePingEvent,
  TableRoomState,
  TableToken,
  TableToolMode,
  TableWallSegment,
} from '../table/types';
import type { ArcaneTableCanvasHandle, CanvasSnapOverride } from './ArcaneTableCanvas';

export type CameraPreset3D = 'isometric' | 'tactical' | 'heroic';

interface ArcaneTable3DCanvasProps {
  canvasRef?: React.MutableRefObject<ArcaneTableCanvasHandle | null>;
  isActive?: boolean;
  roomState: TableRoomState;
  toolMode: TableToolMode;
  snapOverride?: CanvasSnapOverride;
  isGmView: boolean;
  permissions: PlayerTablePermissions;
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  selectedTokenId: string | null;
  selectedPropId?: string | null;
  selectedPinId: string | null;
  activePings: TablePingEvent[];
  participants: TableParticipant[];
  remoteCursors: Record<string, { x: number; y: number }>;
  drawerOpen?: boolean;
  voiceJoined?: boolean;
  onSelectToken: (tokenId: string | null) => void;
  onSelectProp?: (propId: string | null) => void;
  onSelectPin: (pinId: string | null) => void;
  onPlaceTokenAt: (x: number, y: number) => void;
  onPlacePinAt: (x: number, y: number) => void;
  onMoveToken: (tokenId: string, x: number, y: number, commit: boolean) => void;
  onUpsertProp?: (prop: TableMapProp) => void;
  onMovePin: (pin: TablePin) => void;
  onUpsertWall?: (wall: TableWallSegment) => void;
  onEmitPing: (ping: TablePingEvent) => void;
  onEmitCursor: (x: number, y: number) => void;
  onZoomChange: (zoomPercent: number) => void;
  onCursorCoordsChange: (coords: { x: number; y: number } | null) => void;
}

interface DragState3D {
  kind: 'token' | 'prop' | 'pin';
  id: string;
  startMapX: number;
  startMapY: number;
  currentMapX: number;
  currentMapY: number;
  offsetWorldX: number;
  offsetWorldZ: number;
  moved: boolean;
}

interface CameraAnimState {
  active: boolean;
  targetPos: THREE.Vector3;
  targetLook: THREE.Vector3;
}

function shouldSnap3D(snapOverride: CanvasSnapOverride | undefined, roomSnap: boolean): boolean {
  if (snapOverride === 'snap') return true;
  if (snapOverride === 'free') return false;
  return roomSnap;
}

function mapToWorld(
  mapX: number,
  mapY: number,
  mapWidth: number,
  mapHeight: number,
  gridPx: number
): { x: number; z: number } {
  const safeGrid = Math.max(16, gridPx);
  return {
    x: (mapX - mapWidth / 2) / safeGrid,
    z: (mapY - mapHeight / 2) / safeGrid,
  };
}

function worldToMap(
  worldX: number,
  worldZ: number,
  mapWidth: number,
  mapHeight: number,
  gridPx: number
): { x: number; y: number } {
  const safeGrid = Math.max(16, gridPx);
  return {
    x: worldX * safeGrid + mapWidth / 2,
    y: worldZ * safeGrid + mapHeight / 2,
  };
}

function buildPedestalLatheGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.47, 0.035),
    new THREE.Vector2(0.43, 0.07),
    new THREE.Vector2(0.41, 0.115),
    new THREE.Vector2(0.37, 0.145),
    new THREE.Vector2(0.0, 0.145),
  ];
  return new THREE.LatheGeometry(pts, 28);
}

function buildMiniDieGeometry(dieType: MiniDieType): THREE.BufferGeometry {
  switch (dieType) {
    case 'd4':
      return new THREE.TetrahedronGeometry(0.22);
    case 'd6':
      return new THREE.BoxGeometry(0.3, 0.3, 0.3);
    case 'd8':
      return new THREE.OctahedronGeometry(0.21);
    case 'd10':
    case 'd100': {
      const geo = new THREE.OctahedronGeometry(0.21);
      geo.scale(1.0, 0.72, 1.0);
      return geo;
    }
    case 'd12':
      return new THREE.DodecahedronGeometry(0.21);
    case 'd20':
    default:
      return new THREE.IcosahedronGeometry(0.22);
  }
}

function createMiniDieLabelTexture(
  valueText: string,
  accentColor: string,
  isCritSuccess: boolean,
  isCritFailure: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = isCritSuccess
      ? 'rgba(16, 48, 30, 0.92)'
      : isCritFailure
      ? 'rgba(58, 16, 24, 0.92)'
      : 'rgba(12, 11, 20, 0.9)';
    ctx.strokeStyle = isCritSuccess
      ? '#4ade80'
      : isCritFailure
      ? '#fb7185'
      : accentColor || '#dfc088';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(14, 10, 100, 52, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isCritSuccess ? '#bbf7d0' : isCritFailure ? '#fecdd3' : '#faf6ee';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(valueText, 64, 37);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function ArcaneTable3DCanvas({
  canvasRef,
  isActive = true,
  roomState,
  toolMode,
  snapOverride = 'room',
  isGmView,
  permissions,
  localPeerId,
  localPeerName,
  localPeerColor,
  selectedTokenId,
  selectedPropId = null,
  selectedPinId,
  activePings,
  participants,
  remoteCursors,
  drawerOpen = false,
  voiceJoined = false,
  onSelectToken,
  onSelectProp,
  onSelectPin,
  onPlaceTokenAt,
  onPlacePinAt,
  onMoveToken,
  onUpsertProp,
  onMovePin,
  onUpsertWall,
  onEmitPing,
  onEmitCursor,
  onZoomChange,
  onCursorCoordsChange,
}: ArcaneTable3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset3D>('isometric');
  const [hudVisible, setHudVisible] = useState(true);
  const [rulerReadout, setRulerReadout] = useState<{
    feet: number;
    squares: number;
    label: string;
  } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string | null>(null);

  const propsRef = useRef({
    isActive,
    roomState,
    toolMode,
    snapOverride,
    isGmView,
    permissions,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    selectedPropId,
    selectedPinId,
    activePings,
    participants,
    remoteCursors,
    onSelectToken,
    onSelectProp,
    onSelectPin,
    onPlaceTokenAt,
    onPlacePinAt,
    onMoveToken,
    onUpsertProp,
    onMovePin,
    onUpsertWall,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
  });
  propsRef.current = {
    isActive,
    roomState,
    toolMode,
    snapOverride,
    isGmView,
    permissions,
    localPeerId,
    localPeerName,
    localPeerColor,
    selectedTokenId,
    selectedPropId,
    selectedPinId,
    activePings,
    participants,
    remoteCursors,
    onSelectToken,
    onSelectProp,
    onSelectPin,
    onPlaceTokenAt,
    onPlacePinAt,
    onMoveToken,
    onUpsertProp,
    onMovePin,
    onUpsertWall,
    onEmitPing,
    onEmitCursor,
    onZoomChange,
    onCursorCoordsChange,
  };

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    skyBackdropTex: THREE.Texture | null;
    weatherPoints: THREE.Points | null;
    weatherKind: WeatherParticleKind;
    boardGroup: THREE.Group;
    gridGroup: THREE.Group;
    fogGroup: THREE.Group;
    wallsGroup: THREE.Group;
    propsGroup: THREE.Group;
    tokensGroup: THREE.Group;
    drawingsGroup: THREE.Group;
    pinsGroup: THREE.Group;
    pingsGroup: THREE.Group;
    cursorsGroup: THREE.Group;
    rulerGroup: THREE.Group;
    weatherGroup: THREE.Group;
    miniDiceGroup: THREE.Group;
    tokenMeshes: Map<string, THREE.Group>;
    propMeshes: Map<string, THREE.Group>;
    pinMeshes: Map<string, THREE.Group>;
    tokenMixers: THREE.AnimationMixer[];
    wallOccludeMeshes: Array<{
      mesh: THREE.Mesh;
      midX: number;
      midZ: number;
      baseOpacity: number;
    }>;
    doorPivots: Array<{
      pivot: THREE.Group;
      targetAngle: number;
    }>;
    flickerLights: Array<{
      light: THREE.PointLight;
      baseIntensity: number;
      phase: number;
    }>;
    miniDiceAnim: {
      rollId: string;
      startedAtMs: number;
      expiresAtMs: number;
      items: Array<{
        dieGroup: THREE.Group;
        startPos: THREE.Vector3;
        targetPos: THREE.Vector3;
        startRot: THREE.Euler;
        targetRot: THREE.Euler;
      }>;
    } | null;
    turnHaloMesh: THREE.Mesh | null;
    camAnim: CameraAnimState;
    requestRender: (frames?: number) => void;
  } | null>(null);

  const dragRef = useRef<DragState3D | null>(null);
  const measureAnchorRef = useRef<{ x: number; y: number } | null>(null);

  const computePresetCameraPose = useCallback(
    (preset: CameraPreset3D, focusWorld?: { x: number; z: number }) => {
      const { map } = propsRef.current.roomState;
      const gridPx = Math.max(16, map.gridSizePx);
      const boardW = map.width / gridPx;
      const boardD = map.height / gridPx;
      const span = Math.max(12, Math.min(44, Math.max(boardW, boardD) * 0.72));

      const lx = focusWorld?.x ?? 0;
      const lz = focusWorld?.z ?? 0;

      if (preset === 'tactical') {
        return {
          look: new THREE.Vector3(lx, 0, lz),
          pos: new THREE.Vector3(lx, span * 1.18, lz + span * 0.24),
        };
      }
      if (preset === 'heroic') {
        return {
          look: new THREE.Vector3(lx, 0.5, lz),
          pos: new THREE.Vector3(lx + span * 0.34, span * 0.32, lz + span * 0.52),
        };
      }
      return {
        look: new THREE.Vector3(lx, 0, lz),
        pos: new THREE.Vector3(lx + span * 0.48, span * 0.72, lz + span * 0.66),
      };
    },
    []
  );

  const applyCameraPreset = useCallback(
    (preset: CameraPreset3D, focusWorld?: { x: number; z: number }) => {
      setCameraPreset(preset);
      const refs = sceneRefs.current;
      if (!refs) return;
      const pose = computePresetCameraPose(preset, focusWorld);
      refs.camAnim.targetPos.copy(pose.pos);
      refs.camAnim.targetLook.copy(pose.look);
      refs.camAnim.active = true;
      refs.requestRender(90);
    },
    [computePresetCameraPose]
  );

  useImperativeHandle(
    canvasRef,
    () => ({
      fitToMap: () => {
        applyCameraPreset(cameraPreset);
      },
      focusPoint: (mapX: number, mapY: number) => {
        const refs = sceneRefs.current;
        if (!refs) return;
        const { map } = propsRef.current.roomState;
        const w = mapToWorld(mapX, mapY, map.width, map.height, map.gridSizePx);
        const offset = refs.camera.position.clone().sub(refs.controls.target);
        refs.camAnim.targetLook.set(w.x, 0, w.z);
        refs.camAnim.targetPos.set(w.x + offset.x, Math.max(3, offset.y), w.z + offset.z);
        refs.camAnim.active = true;
        refs.requestRender(80);
      },
      zoomBy: (factor: number) => {
        const refs = sceneRefs.current;
        if (!refs) return;
        const offset = refs.camera.position.clone().sub(refs.controls.target);
        const nextLen = THREE.MathUtils.clamp(offset.length() / Math.max(0.25, factor), 3.5, 90);
        offset.setLength(nextLen);
        refs.camAnim.targetLook.copy(refs.controls.target);
        refs.camAnim.targetPos.copy(refs.controls.target).add(offset);
        refs.camAnim.active = true;
        refs.requestRender(45);
      },
    }),
    [applyCameraPreset, cameraPreset]
  );

  // 1. Initialize Three.js WebGL Engine & Studio Environment
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererString = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererString);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#07060d');
    scene.fog = new THREE.FogExp2(0x07060d, 0.0085);

    const aspect = (container.clientWidth || 800) / Math.max(1, container.clientHeight || 600);
    const camera = new THREE.PerspectiveCamera(42, aspect, 0.25, 220);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.62;
    roomEnv.dispose();
    pmrem.dispose();

    // Three-point tabletop diorama lighting
    const hemiLight = new THREE.HemisphereLight(0xa3bce8, 0x1a1524, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe7c4, 1.85);
    keyLight.position.set(14, 24, 16);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 90;
    const d = 28;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.024;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7c9cf5, 0.48);
    rimLight.position.set(-16, 12, -18);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minPolarAngle = 0.12;
    controls.minDistance = 3.5;
    controls.maxDistance = 90;
    controls.screenSpacePanning = false;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };

    const initialPose = computePresetCameraPose('isometric');
    camera.position.copy(initialPose.pos);
    controls.target.copy(initialPose.look);
    controls.update();

    const boardGroup = new THREE.Group();
    const gridGroup = new THREE.Group();
    const fogGroup = new THREE.Group();
    const wallsGroup = new THREE.Group();
    const propsGroup = new THREE.Group();
    const tokensGroup = new THREE.Group();
    const drawingsGroup = new THREE.Group();
    const pinsGroup = new THREE.Group();
    const pingsGroup = new THREE.Group();
    const cursorsGroup = new THREE.Group();
    const rulerGroup = new THREE.Group();
    const weatherGroup = new THREE.Group();
    const miniDiceGroup = new THREE.Group();

    scene.add(
      boardGroup,
      gridGroup,
      drawingsGroup,
      fogGroup,
      wallsGroup,
      propsGroup,
      tokensGroup,
      pinsGroup,
      pingsGroup,
      cursorsGroup,
      rulerGroup,
      weatherGroup,
      miniDiceGroup
    );

    const camAnim: CameraAnimState = {
      active: false,
      targetPos: initialPose.pos.clone(),
      targetLook: initialPose.look.clone(),
    };

    let renderFramesRemaining = 60;
    let rafId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const requestRender = (frames = 40) => {
      renderFramesRemaining = Math.max(renderFramesRemaining, frames);
      if (!rafId && !disposed) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const tick = () => {
      rafId = 0;
      if (disposed) return;

      const delta = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const refs = sceneRefs.current;
      let needsAnotherFrame = renderFramesRemaining > 0;
      if (renderFramesRemaining > 0) renderFramesRemaining--;

      if (camAnim.active) {
        const lerpAlpha = 1 - Math.exp(-8 * delta);
        camera.position.lerp(camAnim.targetPos, lerpAlpha);
        controls.target.lerp(camAnim.targetLook, lerpAlpha);
        if (
          camera.position.distanceToSquared(camAnim.targetPos) < 0.002 &&
          controls.target.distanceToSquared(camAnim.targetLook) < 0.002
        ) {
          camera.position.copy(camAnim.targetPos);
          controls.target.copy(camAnim.targetLook);
          camAnim.active = false;
        }
        needsAnotherFrame = true;
      }

      if (controls.update()) {
        needsAnotherFrame = true;
      }

      // Report zoom percentage nicely based on reference isometric span
      const dist = camera.position.distanceTo(controls.target);
      const { map } = propsRef.current.roomState;
      const span = Math.max(
        12,
        Math.min(44, Math.max(map.width, map.height) / Math.max(16, map.gridSizePx) * 0.72)
      );
      const refDist = span * 1.1;
      propsRef.current.onZoomChange(Math.round((refDist / Math.max(2, dist)) * 100));

      if (refs) {
        // Animate swinging doors smoothly
        for (const dPivot of refs.doorPivots) {
          const diff = dPivot.targetAngle - dPivot.pivot.rotation.y;
          if (Math.abs(diff) > 0.004) {
            dPivot.pivot.rotation.y += diff * Math.min(1, delta * 10);
            needsAnotherFrame = true;
          } else {
            dPivot.pivot.rotation.y = dPivot.targetAngle;
          }
        }

        // Camera-angle wall occlusion fade so tall walls never hide minis
        if (refs.wallOccludeMeshes.length > 0) {
          const camDirX = controls.target.x - camera.position.x;
          const camDirZ = controls.target.z - camera.position.z;
          const camLenSq = camDirX * camDirX + camDirZ * camDirZ || 1;
          for (const wItem of refs.wallOccludeMeshes) {
            const toWallX = wItem.midX - camera.position.x;
            const toWallZ = wItem.midZ - camera.position.z;
            const proj = (toWallX * camDirX + toWallZ * camDirZ) / camLenSq;
            const mat = wItem.mesh.material as THREE.MeshStandardMaterial;
            const inFrontOfTarget = proj > 0.08 && proj < 0.94;
            const distToTargetSq =
              (wItem.midX - controls.target.x) ** 2 + (wItem.midZ - controls.target.z) ** 2;
            const desiredOpacity =
              inFrontOfTarget && distToTargetSq < 36 ? 0.3 : wItem.baseOpacity;
            if (Math.abs(mat.opacity - desiredOpacity) > 0.01) {
              mat.transparent = desiredOpacity < 0.99;
              mat.opacity += (desiredOpacity - mat.opacity) * Math.min(1, delta * 10);
              mat.depthWrite = mat.opacity > 0.9;
              needsAnotherFrame = true;
            }
          }
        }

        // Subtle animated turn halo, rigged char animations, weather & mini dice
        if (propsRef.current.isActive) {
          if (refs.turnHaloMesh) {
            refs.turnHaloMesh.rotation.z = elapsed * 0.7;
            needsAnotherFrame = true;
          }
          if (refs.tokenMixers.length > 0) {
            for (const mixer of refs.tokenMixers) {
              mixer.update(delta);
            }
            needsAnotherFrame = true;
          }
          if (refs.flickerLights.length > 0) {
            for (const fl of refs.flickerLights) {
              fl.light.intensity =
                fl.baseIntensity *
                (0.92 +
                  Math.sin(elapsed * 7.3 + fl.phase) * 0.06 +
                  Math.cos(elapsed * 13.1 + fl.phase * 1.7) * 0.04);
            }
            needsAnotherFrame = true;
          }
          if (refs.weatherPoints && refs.weatherKind !== 'none') {
            const posAttr = refs.weatherPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
            if (posAttr) {
              const arr = posAttr.array as Float32Array;
              if (refs.weatherKind === 'rain') {
                for (let i = 0; i < arr.length; i += 3) {
                  arr[i + 1] -= delta * 15;
                  arr[i] += delta * 1.2;
                  if (arr[i + 1] < 0) {
                    arr[i + 1] = 18;
                    arr[i] = ((i * 19) % 48) - 24;
                  }
                }
                posAttr.needsUpdate = true;
              } else if (refs.weatherKind === 'snow') {
                for (let i = 0; i < arr.length; i += 3) {
                  arr[i + 1] -= delta * 2.1;
                  arr[i] += Math.sin(elapsed * 1.3 + i) * delta * 0.6;
                  if (arr[i + 1] < 0) arr[i + 1] = 16;
                }
                posAttr.needsUpdate = true;
              } else if (refs.weatherKind === 'ember') {
                for (let i = 0; i < arr.length; i += 3) {
                  arr[i + 1] += delta * 1.85;
                  arr[i] += Math.cos(elapsed * 2 + i) * delta * 0.55;
                  if (arr[i + 1] > 14) arr[i + 1] = 0.1;
                }
                posAttr.needsUpdate = true;
              } else if (refs.weatherKind === 'stars') {
                refs.weatherGroup.rotation.y = elapsed * 0.015;
              }
              needsAnotherFrame = true;
            }
          }
          if (refs.miniDiceAnim) {
            const nowMs = Date.now();
            const anim = refs.miniDiceAnim;
            if (nowMs >= anim.expiresAtMs) {
              disposeObject3D(refs.miniDiceGroup);
              refs.miniDiceGroup.clear();
              refs.miniDiceAnim = null;
            } else {
              const t = Math.min(1, (nowMs - anim.startedAtMs) / 720);
              const ease = 1 - Math.pow(1 - t, 3);
              const bounce = t < 1 ? Math.abs(Math.sin(t * Math.PI * 2.5)) * (1 - t) * 0.85 : 0;
              for (const item of anim.items) {
                item.dieGroup.position.lerpVectors(item.startPos, item.targetPos, ease);
                item.dieGroup.position.y += bounce;
                const mesh = item.dieGroup.children[0];
                if (mesh) {
                  mesh.rotation.set(
                    THREE.MathUtils.lerp(item.startRot.x, item.targetRot.x, ease),
                    THREE.MathUtils.lerp(item.startRot.y, item.targetRot.y, ease),
                    THREE.MathUtils.lerp(item.startRot.z, item.targetRot.z, ease)
                  );
                }
              }
              needsAnotherFrame = true;
            }
          }
          if (propsRef.current.activePings.length > 0) {
            for (const child of refs.pingsGroup.children) {
              const createdAt = Number(child.userData.timestamp || 0);
              const age = (Date.now() - createdAt) / 1000;
              const pulse = (age * 1.35) % 1;
              child.scale.setScalar(0.5 + pulse * 2.1);
              child.traverse((obj) => {
                const m = (obj as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
                if (m && 'opacity' in m) {
                  m.opacity = Math.max(0.05, 0.88 * (1 - pulse));
                }
              });
            }
            needsAnotherFrame = true;
          }
        }
      }

      if (propsRef.current.isActive) {
        renderer.render(scene, camera);
      }

      if (needsAnotherFrame && !disposed) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onControlChange = () => {
      requestRender(25);
    };
    const onControlStart = () => {
      camAnim.active = false;
      requestRender(30);
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    sceneRefs.current = {
      renderer,
      scene,
      camera,
      controls,
      hemiLight,
      keyLight,
      rimLight,
      skyBackdropTex: null,
      weatherPoints: null,
      weatherKind: 'none',
      boardGroup,
      gridGroup,
      fogGroup,
      wallsGroup,
      propsGroup,
      tokensGroup,
      drawingsGroup,
      pinsGroup,
      pingsGroup,
      cursorsGroup,
      rulerGroup,
      weatherGroup,
      miniDiceGroup,
      tokenMeshes: new Map(),
      propMeshes: new Map(),
      pinMeshes: new Map(),
      tokenMixers: [],
      wallOccludeMeshes: [],
      doorPivots: [],
      flickerLights: [],
      miniDiceAnim: null,
      turnHaloMesh: null,
      camAnim,
      requestRender,
    };

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender(15);
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender(30);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Raycasted 3D Pointer Interaction (Select, Drag Tokens/Props/Pins, Toggle Doors, Ping, Measure)
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const planeHit = new THREE.Vector3();
    let pointerDownClient = { x: 0, y: 0 };
    let lastMoveEmit = 0;

    const getNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const intersectFloor = (clientX: number, clientY: number): THREE.Vector3 | null => {
      getNdc(clientX, clientY);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.ray.intersectPlane(groundPlane, planeHit);
      return hit ? hit.clone() : null;
    };

    const findInteractiveMeta = (
      obj: THREE.Object3D | null
    ): {
      kind: 'token' | 'prop' | 'pin' | 'door';
      id: string;
      root: THREE.Object3D;
    } | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        const ud = cur.userData;
        if (ud && ud.vttKind && ud.vttId) {
          return { kind: ud.vttKind, id: ud.vttId, root: cur };
        }
        cur = cur.parent;
      }
      return null;
    };

    const updateRulerVisual = (
      startMapX: number,
      startMapY: number,
      endMapX: number,
      endMapY: number,
      labelPrefix: string
    ) => {
      const refs = sceneRefs.current;
      if (!refs) return;
      disposeObject3D(refs.rulerGroup);
      refs.rulerGroup.clear();

      const { map } = propsRef.current.roomState;
      const p1 = mapToWorld(startMapX, startMapY, map.width, map.height, map.gridSizePx);
      const p2 = mapToWorld(endMapX, endMapY, map.width, map.height, map.gridSizePx);
      const dxSq = (endMapX - startMapX) / Math.max(16, map.gridSizePx);
      const dySq = (endMapY - startMapY) / Math.max(16, map.gridSizePx);
      const squares = Math.round(Math.hypot(dxSq, dySq) * 10) / 10;
      const feet = Math.round(squares * map.feetPerSquare);

      if (squares < 0.08) {
        setRulerReadout(null);
        refs.requestRender(5);
        return;
      }

      const pts = [new THREE.Vector3(p1.x, 0.04, p1.z), new THREE.Vector3(p2.x, 0.04, p2.z)];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({ color: 0xf4ce7a });
      refs.rulerGroup.add(new THREE.Line(lineGeo, lineMat));

      const ringGeo = new THREE.RingGeometry(0.16, 0.24, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf4ce7a,
        side: THREE.DoubleSide,
      });
      const endRing = new THREE.Mesh(ringGeo, ringMat);
      endRing.position.set(p2.x, 0.035, p2.z);
      refs.rulerGroup.add(endRing);

      setRulerReadout({
        feet,
        squares,
        label: `${labelPrefix} ${feet} ft (${squares} sq)`,
      });
      refs.requestRender(10);
    };

    const clearRulerVisual = () => {
      const refs = sceneRefs.current;
      if (!refs) return;
      disposeObject3D(refs.rulerGroup);
      refs.rulerGroup.clear();
      setRulerReadout(null);
      refs.requestRender(5);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = propsRef.current;
      pointerDownClient = { x: e.clientX, y: e.clientY };

      const floorHit = intersectFloor(e.clientX, e.clientY);
      const mapCoords = floorHit
        ? worldToMap(
            floorHit.x,
            floorHit.z,
            p.roomState.map.width,
            p.roomState.map.height,
            p.roomState.map.gridSizePx
          )
        : null;

      // Alt+Click or Ping tool -> emit synced ping
      if ((e.altKey || p.toolMode === 'ping') && mapCoords && p.permissions.ping) {
        p.onEmitPing({
          id: createUid('ping'),
          x: mapCoords.x,
          y: mapCoords.y,
          color: p.localPeerColor,
          senderName: p.localPeerName,
          timestamp: Date.now(),
        });
        return;
      }

      if (p.toolMode === 'token' && mapCoords) {
        const snapOn = shouldSnap3D(p.snapOverride, p.roomState.map.snapToGrid);
        const snapped = snapMapCoords(
          mapCoords.x,
          mapCoords.y,
          p.roomState.map.gridSizePx,
          snapOn,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        p.onPlaceTokenAt(snapped.x, snapped.y);
        return;
      }

      if (p.toolMode === 'pin' && mapCoords) {
        p.onPlacePinAt(mapCoords.x, mapCoords.y);
        return;
      }

      if (p.toolMode === 'measure' && mapCoords) {
        const snapOn = shouldSnap3D(p.snapOverride, p.roomState.map.snapToGrid);
        const snapped = snapMapCoords(
          mapCoords.x,
          mapCoords.y,
          p.roomState.map.gridSizePx,
          snapOn,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        measureAnchorRef.current = snapped;
        controls.enabled = false;
        updateRulerVisual(snapped.x, snapped.y, snapped.x, snapped.y, 'Measure');
        return;
      }

      if (p.toolMode !== 'select') return;

      getNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(ndc, camera);
      const targets = [
        ...tokensGroup.children,
        ...propsGroup.children,
        ...pinsGroup.children,
        ...wallsGroup.children,
      ];
      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length === 0) return;

      const meta = findInteractiveMeta(hits[0].object);
      if (!meta) return;

      if (meta.kind === 'door') {
        const wall = p.roomState.walls.find((w) => w.id === meta.id);
        if (wall && (p.isGmView || p.permissions.fog) && p.onUpsertWall) {
          p.onUpsertWall({ ...wall, open: !wall.open });
        }
        return;
      }

      if (meta.kind === 'token') {
        const tok = p.roomState.tokens.find((t) => t.id === meta.id);
        if (!tok) return;
        p.onSelectToken(tok.id);
        p.onSelectProp?.(null);
        p.onSelectPin(null);

        const activeTurnEntry =
          p.roomState.combat.active && p.roomState.combat.entries.length > 0
            ? p.roomState.combat.entries[
                Math.min(
                  p.roomState.combat.currentTurnIndex,
                  p.roomState.combat.entries.length - 1
                )
              ]
            : null;
        const canMoveThisToken =
          p.isGmView ||
          p.permissions.manageTokens ||
          (p.permissions.moveOwnTokens && tok.ownerPeerId === p.localPeerId);
        const blockedByTurnLock =
          !p.isGmView &&
          p.roomState.combat.active &&
          p.roomState.combat.lockOutOfTurn &&
          activeTurnEntry?.tokenId !== tok.id;

        if (!tok.locked && canMoveThisToken && !blockedByTurnLock && floorHit) {
          const wPos = mapToWorld(
            tok.x,
            tok.y,
            p.roomState.map.width,
            p.roomState.map.height,
            p.roomState.map.gridSizePx
          );
          dragRef.current = {
            kind: 'token',
            id: tok.id,
            startMapX: tok.x,
            startMapY: tok.y,
            currentMapX: tok.x,
            currentMapY: tok.y,
            offsetWorldX: wPos.x - floorHit.x,
            offsetWorldZ: wPos.z - floorHit.z,
            moved: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
        }
        return;
      }

      if (meta.kind === 'prop') {
        const prop = p.roomState.props.find((pr) => pr.id === meta.id);
        if (!prop) return;
        p.onSelectProp?.(prop.id);
        p.onSelectToken(null);
        p.onSelectPin(null);

        const canEditProp =
          !prop.locked &&
          (p.isGmView || p.permissions.manageTokens || p.permissions.map);
        if (canEditProp && floorHit) {
          const wPos = mapToWorld(
            prop.x,
            prop.y,
            p.roomState.map.width,
            p.roomState.map.height,
            p.roomState.map.gridSizePx
          );
          dragRef.current = {
            kind: 'prop',
            id: prop.id,
            startMapX: prop.x,
            startMapY: prop.y,
            currentMapX: prop.x,
            currentMapY: prop.y,
            offsetWorldX: wPos.x - floorHit.x,
            offsetWorldZ: wPos.z - floorHit.z,
            moved: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
        }
        return;
      }

      if (meta.kind === 'pin') {
        const pin = p.roomState.pins.find((pn) => pn.id === meta.id);
        if (!pin) return;
        p.onSelectPin(pin.id);
        p.onSelectToken(null);
        p.onSelectProp?.(null);

        const canEditPin = p.isGmView || (p.permissions.pins && !pin.gmOnly);
        if (canEditPin && floorHit) {
          const wPos = mapToWorld(
            pin.x,
            pin.y,
            p.roomState.map.width,
            p.roomState.map.height,
            p.roomState.map.gridSizePx
          );
          dragRef.current = {
            kind: 'pin',
            id: pin.id,
            startMapX: pin.x,
            startMapY: pin.y,
            currentMapX: pin.x,
            currentMapY: pin.y,
            offsetWorldX: wPos.x - floorHit.x,
            offsetWorldZ: wPos.z - floorHit.z,
            moved: false,
          };
          controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const p = propsRef.current;
      const floorHit = intersectFloor(e.clientX, e.clientY);

      if (floorHit) {
        const mc = worldToMap(
          floorHit.x,
          floorHit.z,
          p.roomState.map.width,
          p.roomState.map.height,
          p.roomState.map.gridSizePx
        );
        p.onCursorCoordsChange({ x: Math.round(mc.x), y: Math.round(mc.y) });
        const now = Date.now();
        if (now - lastMoveEmit > 60) {
          lastMoveEmit = now;
          p.onEmitCursor(mc.x, mc.y);
        }
      }

      if (measureAnchorRef.current && floorHit) {
        const mc = worldToMap(
          floorHit.x,
          floorHit.z,
          p.roomState.map.width,
          p.roomState.map.height,
          p.roomState.map.gridSizePx
        );
        const snapOn = shouldSnap3D(p.snapOverride, p.roomState.map.snapToGrid);
        const snapped = snapMapCoords(
          mc.x,
          mc.y,
          p.roomState.map.gridSizePx,
          snapOn,
          1,
          p.roomState.map.gridType,
          p.roomState.map.offsetX,
          p.roomState.map.offsetY
        );
        updateRulerVisual(
          measureAnchorRef.current.x,
          measureAnchorRef.current.y,
          snapped.x,
          snapped.y,
          'Measure'
        );
        return;
      }

      const drag = dragRef.current;
      if (drag && floorHit) {
        const targetWorldX = floorHit.x + drag.offsetWorldX;
        const targetWorldZ = floorHit.z + drag.offsetWorldZ;
        const rawMap = worldToMap(
          targetWorldX,
          targetWorldZ,
          p.roomState.map.width,
          p.roomState.map.height,
          p.roomState.map.gridSizePx
        );

        const snapOn = shouldSnap3D(p.snapOverride, p.roomState.map.snapToGrid);
        const token =
          drag.kind === 'token'
            ? p.roomState.tokens.find((t) => t.id === drag.id)
            : undefined;
        const nextMap =
          drag.kind === 'token'
            ? snapMapCoords(
                rawMap.x,
                rawMap.y,
                p.roomState.map.gridSizePx,
                snapOn,
                token?.sizeUnits || 1,
                p.roomState.map.gridType,
                p.roomState.map.offsetX,
                p.roomState.map.offsetY
              )
            : drag.kind === 'prop' && snapOn
            ? snapMapCoords(
                rawMap.x,
                rawMap.y,
                p.roomState.map.gridSizePx,
                true,
                1,
                p.roomState.map.gridType,
                p.roomState.map.offsetX,
                p.roomState.map.offsetY
              )
            : rawMap;

        drag.currentMapX = nextMap.x;
        drag.currentMapY = nextMap.y;
        drag.moved = true;

        const wPos = mapToWorld(
          nextMap.x,
          nextMap.y,
          p.roomState.map.width,
          p.roomState.map.height,
          p.roomState.map.gridSizePx
        );
        const refs = sceneRefs.current;
        if (refs) {
          if (drag.kind === 'token') {
            const grp = refs.tokenMeshes.get(drag.id);
            if (grp) {
              grp.position.x = wPos.x;
              grp.position.z = wPos.z;
            }
            updateRulerVisual(drag.startMapX, drag.startMapY, nextMap.x, nextMap.y, 'Move');
          } else if (drag.kind === 'prop') {
            const grp = refs.propMeshes.get(drag.id);
            if (grp) {
              grp.position.x = wPos.x;
              grp.position.z = wPos.z;
            }
          } else if (drag.kind === 'pin') {
            const grp = refs.pinMeshes.get(drag.id);
            if (grp) {
              grp.position.x = wPos.x;
              grp.position.z = wPos.z;
            }
          }
          refs.requestRender(10);
        }
        return;
      }

      // Subtle hover hint when hovering interactive pieces
      if (p.toolMode === 'select') {
        getNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(
          [...tokensGroup.children, ...propsGroup.children, ...wallsGroup.children, ...pinsGroup.children],
          true
        );
        const meta = hits.length > 0 ? findInteractiveMeta(hits[0].object) : null;
        if (meta) {
          renderer.domElement.style.cursor = 'pointer';
          if (meta.kind === 'door') {
            setHoverInfo('Click door to open / close');
          } else if (meta.kind === 'token') {
            const tok = p.roomState.tokens.find((t) => t.id === meta.id);
            setHoverInfo(tok ? `${tok.name} · HP ${tok.hpCurrent}/${tok.hpMax}` : null);
          } else if (meta.kind === 'prop') {
            const pr = p.roomState.props.find((x) => x.id === meta.id);
            setHoverInfo(pr ? `${pr.name} (3D Prop)` : null);
          } else {
            const pn = p.roomState.pins.find((x) => x.id === meta.id);
            setHoverInfo(pn ? pn.title : null);
          }
        } else {
          renderer.domElement.style.cursor = 'grab';
          setHoverInfo(null);
        }
      } else {
        renderer.domElement.style.cursor = p.toolMode === 'pan' ? 'grab' : 'crosshair';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const p = propsRef.current;

      if (measureAnchorRef.current) {
        measureAnchorRef.current = null;
        controls.enabled = true;
        setTimeout(() => clearRulerVisual(), 2400);
        return;
      }

      const drag = dragRef.current;
      if (drag) {
        dragRef.current = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'grab';

        if (drag.moved) {
          if (drag.kind === 'token') {
            p.onMoveToken(drag.id, drag.currentMapX, drag.currentMapY, true);
            clearRulerVisual();
          } else if (drag.kind === 'prop') {
            const existing = p.roomState.props.find((x) => x.id === drag.id);
            if (existing) {
              p.onUpsertProp?.({ ...existing, x: drag.currentMapX, y: drag.currentMapY });
            }
          } else if (drag.kind === 'pin') {
            const existing = p.roomState.pins.find((x) => x.id === drag.id);
            if (existing) {
              p.onMovePin({ ...existing, x: drag.currentMapX, y: drag.currentMapY });
            }
          }
        }
        return;
      }

      // Click on empty floor deselects in select mode
      if (
        p.toolMode === 'select' &&
        e.button === 0 &&
        Math.hypot(e.clientX - pointerDownClient.x, e.clientY - pointerDownClient.y) < 5
      ) {
        getNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(
          [...tokensGroup.children, ...propsGroup.children, ...pinsGroup.children, ...wallsGroup.children],
          true
        );
        if (hits.length === 0) {
          p.onSelectToken(null);
          p.onSelectProp?.(null);
          p.onSelectPin(null);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    requestRender(60);

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      if (sceneRefs.current?.skyBackdropTex) {
        sceneRefs.current.skyBackdropTex.dispose();
      }
      disposeObject3D(scene);
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, [computePresetCameraPose]);

  // Trigger render when becoming active again
  useEffect(() => {
    if (isActive) {
      sceneRefs.current?.requestRender(30);
    }
  }, [isActive]);

  // 2. Sync Battlemap Board & Plinth Frame
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cancelled = false;

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    const boardW = map.width / gridPx;
    const boardD = map.height / gridPx;

    // Fit directional shadow frustum tightly to map dimensions
    const shadowSpan = Math.max(18, Math.max(boardW, boardD) * 0.65);
    refs.keyLight.shadow.camera.left = -shadowSpan;
    refs.keyLight.shadow.camera.right = shadowSpan;
    refs.keyLight.shadow.camera.top = shadowSpan;
    refs.keyLight.shadow.camera.bottom = -shadowSpan;
    refs.keyLight.shadow.camera.updateProjectionMatrix();

    disposeObject3D(refs.boardGroup);
    refs.boardGroup.clear();

    // Luxury carved obsidian + brass bevel tabletop plinth
    const frameThick = 0.55;
    const plinthGeo = new THREE.BoxGeometry(
      boardW + frameThick * 2,
      0.52,
      boardD + frameThick * 2
    );
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x0f0d18,
      roughness: 0.72,
      metalness: 0.25,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.27;
    plinth.receiveShadow = true;
    refs.boardGroup.add(plinth);

    const brassTrimGeo = new THREE.BoxGeometry(
      boardW + frameThick * 0.65,
      0.08,
      boardD + frameThick * 0.65
    );
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xb89656,
      roughness: 0.34,
      metalness: 0.82,
    });
    const brassTrim = new THREE.Mesh(brassTrimGeo, brassTrimMat);
    brassTrim.position.y = -0.045;
    brassTrim.receiveShadow = true;
    refs.boardGroup.add(brassTrim);

    const floorGeo = new THREE.PlaneGeometry(boardW, boardD);
    floorGeo.rotateX(-Math.PI / 2);

    const fallbackTex = createProceduralSlateBoardTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      roughness: 0.86,
      metalness: 0.06,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    refs.boardGroup.add(floorMesh);

    if (map.imageUrl) {
      loadHtmlImageCached(map.imageUrl).then((img) => {
        if (cancelled || !img || img.naturalWidth === 0) return;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = refs.renderer.capabilities.getMaxAnisotropy();
        tex.needsUpdate = true;
        if (floorMat.map && floorMat.map !== fallbackTex) {
          floorMat.map.dispose();
        }
        floorMat.map = tex;
        floorMat.needsUpdate = true;
        refs.requestRender(15);
      });
    }

    refs.requestRender(20);
    return () => {
      cancelled = true;
    };
  }, [roomState.map.id, roomState.map.imageUrl, roomState.map.width, roomState.map.height, roomState.map.gridSizePx]);

  // 3. Sync Tactical Grid Overlay
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.gridGroup);
    refs.gridGroup.clear();

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    const boardW = map.width / gridPx;
    const boardD = map.height / gridPx;

    if (map.gridType !== 'none' && map.gridOpacity > 0.01) {
      const gridTex = createGridOverlayTexture(map);
      const gridGeo = new THREE.PlaneGeometry(boardW, boardD);
      gridGeo.rotateX(-Math.PI / 2);
      const gridMat = new THREE.MeshBasicMaterial({
        map: gridTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const gridMesh = new THREE.Mesh(gridGeo, gridMat);
      gridMesh.position.y = 0.004;
      refs.gridGroup.add(gridMesh);
    }

    refs.requestRender(10);
  }, [
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridType,
    roomState.map.gridSizePx,
    roomState.map.gridColor,
    roomState.map.gridOpacity,
    roomState.map.offsetX,
    roomState.map.offsetY,
  ]);

  // 4. Sync Fog of War Layer
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.fogGroup);
    refs.fogGroup.clear();

    if (roomState.fogEnabled) {
      const { map } = roomState;
      const gridPx = Math.max(16, map.gridSizePx);
      const boardW = map.width / gridPx;
      const boardD = map.height / gridPx;
      const fogTex = createFogOverlayTexture(
        map.width,
        map.height,
        roomState.fogShapes,
        isGmView
      );
      const fogGeo = new THREE.PlaneGeometry(boardW, boardD);
      fogGeo.rotateX(-Math.PI / 2);
      const fogMat = new THREE.MeshBasicMaterial({
        map: fogTex,
        transparent: true,
        depthWrite: false,
      });
      const fogMesh = new THREE.Mesh(fogGeo, fogMat);
      fogMesh.position.y = 0.028;
      refs.fogGroup.add(fogMesh);
    }

    refs.requestRender(10);
  }, [
    roomState.fogEnabled,
    roomState.fogShapes,
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridSizePx,
    isGmView,
  ]);

  // 5. Sync 3D Drawings
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.drawingsGroup);
    refs.drawingsGroup.clear();

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);

    for (const d of roomState.drawings) {
      const color = new THREE.Color(d.color || '#e5c17b');
      if (d.kind === 'rect' && d.width && d.height) {
        const w = Math.abs(d.width) / gridPx;
        const h = Math.abs(d.height) / gridPx;
        const cx = ((d.x || 0) + d.width / 2 - map.width / 2) / gridPx;
        const cz = ((d.y || 0) + d.height / 2 - map.height / 2) / gridPx;
        const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, h));
        const mat = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: d.opacity,
        });
        const seg = new THREE.LineSegments(geo, mat);
        seg.position.set(cx, 0.015, cz);
        refs.drawingsGroup.add(seg);
      } else if (d.kind === 'circle' && d.radius) {
        const r = Math.max(0.1, d.radius / gridPx);
        const wp = mapToWorld(d.x || 0, d.y || 0, map.width, map.height, gridPx);
        const geo = new THREE.RingGeometry(Math.max(0.05, r - 0.06), r, 36);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: d.opacity * 0.75,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(wp.x, 0.014, wp.z);
        refs.drawingsGroup.add(mesh);
      } else if (d.points && d.points.length >= 4) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < d.points.length - 1; i += 2) {
          const wp = mapToWorld(d.points[i], d.points[i + 1], map.width, map.height, gridPx);
          pts.push(new THREE.Vector3(wp.x, 0.018, wp.z));
        }
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: d.opacity,
        });
        refs.drawingsGroup.add(new THREE.Line(geo, mat));
      }
    }

    refs.requestRender(10);
  }, [roomState.drawings, roomState.map.width, roomState.map.height, roomState.map.gridSizePx]);

  // 6. Sync Extruded Walls, Windows & Real CC0 Hinged GLB Doors
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cancelled = false;

    disposeObject3D(refs.wallsGroup);
    refs.wallsGroup.clear();
    refs.wallOccludeMeshes = [];
    refs.doorPivots = [];

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    const wallHeight = 1.55;
    const wallThick = 0.22;

    for (const wall of roomState.walls) {
      const p1 = mapToWorld(wall.x1, wall.y1, map.width, map.height, gridPx);
      const p2 = mapToWorld(wall.x2, wall.y2, map.width, map.height, gridPx);
      const dx = p2.x - p1.x;
      const dz = p2.z - p1.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;

      const angle = Math.atan2(dz, dx);
      const midX = (p1.x + p2.x) / 2;
      const midZ = (p1.z + p2.z) / 2;

      const wallGrp = new THREE.Group();
      wallGrp.position.set(midX, 0, midZ);
      wallGrp.rotation.y = -angle;

      if (wall.kind === 'door') {
        wallGrp.userData = { vttKind: 'door', vttId: wall.id };
        const doorSpan = Math.min(len, 1.35);
        const sideSpan = Math.max(0, (len - doorSpan) / 2);

        if (sideSpan > 0.06) {
          const jambMat = new THREE.MeshStandardMaterial({
            color: 0x3b354a,
            roughness: 0.85,
            metalness: 0.08,
          });
          const leftJamb = new THREE.Mesh(
            new THREE.BoxGeometry(sideSpan, wallHeight, wallThick),
            jambMat
          );
          leftJamb.position.set(-(doorSpan / 2 + sideSpan / 2), wallHeight / 2, 0);
          leftJamb.castShadow = true;
          leftJamb.receiveShadow = true;
          const rightJamb = new THREE.Mesh(
            new THREE.BoxGeometry(sideSpan, wallHeight, wallThick),
            jambMat.clone()
          );
          rightJamb.position.set(doorSpan / 2 + sideSpan / 2, wallHeight / 2, 0);
          rightJamb.castShadow = true;
          rightJamb.receiveShadow = true;
          wallGrp.add(leftJamb, rightJamb);
        }

        // Hinged door pivot at left side of doorway
        const hingePivot = new THREE.Group();
        hingePivot.position.set(-doorSpan / 2, 0, 0);
        hingePivot.rotation.y = wall.open ? Math.PI * 0.48 : 0;
        hingePivot.userData = { vttKind: 'door', vttId: wall.id };
        refs.doorPivots.push({
          pivot: hingePivot,
          targetAngle: wall.open ? Math.PI * 0.48 : 0,
        });

        // Subtle hitbox & fallback slab while CC0 door_wood.glb loads
        const hitBox = new THREE.Mesh(
          new THREE.BoxGeometry(doorSpan, wallHeight * 0.92, wallThick * 0.7),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitBox.position.set(doorSpan / 2, (wallHeight * 0.92) / 2, 0);
        hingePivot.add(hitBox);

        loadNormalizedGlb(MODEL_3D_ARCHITECTURAL.doorWood)
          .then((proto) => {
            if (cancelled) return;
            const doorModel = cloneGlbWithMaterials(proto.scene, 1);
            const sx = doorSpan / Math.max(0.2, proto.size.x);
            const sy = (wallHeight * 0.92) / Math.max(0.2, proto.size.y);
            doorModel.scale.set(sx, sy, 0.95);
            doorModel.position.set(doorSpan / 2, 0, 0);
            hingePivot.add(doorModel);
            refs.requestRender(15);
          })
          .catch(() => {
            if (cancelled) return;
            const slab = new THREE.Mesh(
              new THREE.BoxGeometry(doorSpan, wallHeight * 0.9, 0.1),
              new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.78 })
            );
            slab.position.set(doorSpan / 2, (wallHeight * 0.9) / 2, 0);
            slab.castShadow = true;
            hingePivot.add(slab);
          });

        wallGrp.add(hingePivot);
      } else if (wall.kind === 'window') {
        const sillMat = new THREE.MeshStandardMaterial({
          color: 0x332e42,
          roughness: 0.85,
          metalness: 0.1,
        });
        const sill = new THREE.Mesh(
          new THREE.BoxGeometry(len, wallHeight * 0.42, wallThick),
          sillMat
        );
        sill.position.y = (wallHeight * 0.42) / 2;
        sill.castShadow = true;
        sill.receiveShadow = true;

        const glassMat = new THREE.MeshPhysicalMaterial({
          color: 0x7dd3fc,
          roughness: 0.12,
          metalness: 0.05,
          transparent: true,
          opacity: 0.42,
        });
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(len, wallHeight * 0.54, wallThick * 0.38),
          glassMat
        );
        glass.position.y = wallHeight * 0.42 + (wallHeight * 0.54) / 2;

        wallGrp.add(sill, glass);
        refs.wallOccludeMeshes.push({ mesh: sill, midX, midZ, baseOpacity: 1 });
      } else {
        // Stone masonry wall with sculpted top stone coping
        const baseColor = wall.color ? new THREE.Color(wall.color) : new THREE.Color(0x3a3449);
        const wallMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          roughness: 0.86,
          metalness: 0.08,
        });
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(len, wallHeight, wallThick),
          wallMat
        );
        body.position.y = wallHeight / 2;
        body.castShadow = true;
        body.receiveShadow = true;

        const capMat = new THREE.MeshStandardMaterial({
          color: 0x524b64,
          roughness: 0.72,
          metalness: 0.14,
        });
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(len + 0.04, 0.11, wallThick + 0.06),
          capMat
        );
        cap.position.y = wallHeight + 0.05;
        cap.castShadow = true;
        cap.receiveShadow = true;

        wallGrp.add(body, cap);
        refs.wallOccludeMeshes.push({ mesh: body, midX, midZ, baseOpacity: 1 });
        refs.wallOccludeMeshes.push({ mesh: cap, midX, midZ, baseOpacity: 1 });
      }

      refs.wallsGroup.add(wallGrp);
    }

    refs.requestRender(20);
    return () => {
      cancelled = true;
    };
  }, [roomState.walls, roomState.map.width, roomState.map.height, roomState.map.gridSizePx]);

  // 7. Sync Real CC0 GLB 3D Props & Image Decals
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cancelled = false;

    disposeObject3D(refs.propsGroup);
    refs.propsGroup.clear();
    refs.propMeshes.clear();
    refs.flickerLights = [];

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    let activeLightBudget = 6;

    for (const prop of roomState.props) {
      if (prop.hiddenFromPlayers && !isGmView) continue;
      const wp = mapToWorld(prop.x, prop.y, map.width, map.height, gridPx);
      const elevY = ((prop.elevationFt || 0) / Math.max(1, map.feetPerSquare)) * 1.0;
      const wSq = Math.max(0.25, prop.width / gridPx);
      const hSq = Math.max(0.25, prop.height / gridPx);
      const isSelected = prop.id === selectedPropId;
      const effectiveOpacity = prop.hiddenFromPlayers ? prop.opacity * 0.45 : prop.opacity;

      const propGroup = new THREE.Group();
      propGroup.position.set(wp.x, elevY, wp.z);
      propGroup.rotation.y = -THREE.MathUtils.degToRad(prop.rotation || 0);
      propGroup.userData = { vttKind: 'prop', vttId: prop.id };

      if (isSelected) {
        const ringGeo = new THREE.RingGeometry(
          Math.max(wSq, hSq) * 0.48,
          Math.max(wSq, hSq) * 0.56,
          32
        );
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xf4ce7a,
          side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = 0.02;
        propGroup.add(ring);
      }

      const catalogItem = prop.model3dId ? MODEL_3D_BY_ID[prop.model3dId] : undefined;
      const modelUrl = prop.model3dUrl || catalogItem?.modelUrl;

      if (modelUrl) {
        // Invisible cylinder hitbox so clicking thin models is effortless
        const hitRadius = Math.max(0.38, Math.max(wSq, hSq) * 0.42);
        const hitMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(hitRadius, hitRadius, 1.1, 12),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.position.y = 0.55;
        propGroup.add(hitMesh);

        loadNormalizedGlb(modelUrl)
          .then((proto) => {
            if (cancelled) return;
            const instance = cloneGlbWithMaterials(proto.scene, effectiveOpacity);
            const fit = catalogItem?.fitFactor ?? 0.9;
            const avgSq = (wSq + hSq) / 2;
            instance.scale.set(wSq * fit, avgSq * fit, hSq * fit);
            if (catalogItem?.yawOffsetRad) {
              instance.rotation.y += catalogItem.yawOffsetRad;
            }
            propGroup.add(instance);

            if (catalogItem?.emitsLight && activeLightBudget > 0) {
              activeLightBudget--;
              const pLight = new THREE.PointLight(
                new THREE.Color(catalogItem.emitsLight.color),
                catalogItem.emitsLight.intensity,
                catalogItem.emitsLight.distanceSquares,
                1.6
              );
              pLight.position.set(0, Math.max(0.75, proto.size.y * avgSq * 0.75), 0);
              propGroup.add(pLight);
              if (catalogItem.emitsLight.flicker) {
                refs.flickerLights.push({
                  light: pLight,
                  baseIntensity: catalogItem.emitsLight.intensity,
                  phase: wp.x * 1.7 + wp.z * 2.3,
                });
              }
            }

            refs.requestRender(15);
          })
          .catch(() => {
            // Leave fallback selection ring cleanly if GLB fails to load
          });
      } else {
        // 2D uploaded map prop decal rendered cleanly onto tabletop plane
        const planeGeo = new THREE.PlaneGeometry(wSq, hSq);
        planeGeo.rotateX(-Math.PI / 2);
        const decalMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.85,
          transparent: true,
          opacity: effectiveOpacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        });
        const decalMesh = new THREE.Mesh(planeGeo, decalMat);
        decalMesh.position.y = 0.012;
        decalMesh.receiveShadow = true;
        propGroup.add(decalMesh);

        loadHtmlImageCached(prop.imageUrl).then((img) => {
          if (cancelled || !img || img.naturalWidth === 0) return;
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          decalMat.map = tex;
          decalMat.needsUpdate = true;
          refs.requestRender(10);
        });
      }

      refs.propsGroup.add(propGroup);
      refs.propMeshes.set(prop.id, propGroup);
    }

    refs.requestRender(20);
    return () => {
      cancelled = true;
    };
  }, [
    roomState.props,
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    selectedPropId,
    isGmView,
  ]);

  // 8. Sync Hero & Monster Miniatures (CC0 3D Model OR Portrait Standee)
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cancelled = false;

    disposeObject3D(refs.tokensGroup);
    refs.tokensGroup.clear();
    refs.tokenMeshes.clear();
    refs.tokenMixers = [];
    refs.turnHaloMesh = null;

    const { map, combat } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    const activeTurnTokenId =
      combat.active && combat.entries.length > 0
        ? combat.entries[Math.min(combat.currentTurnIndex, combat.entries.length - 1)]?.tokenId
        : null;

    const baseGeo = buildPedestalLatheGeometry();

    for (const token of roomState.tokens) {
      if (token.hiddenFromPlayers && !isGmView) continue;
      const wp = mapToWorld(token.x, token.y, map.width, map.height, gridPx);
      const elevY = ((token.elevationFt || 0) / Math.max(1, map.feetPerSquare)) * 1.0;
      const sizeScale = Math.max(0.45, token.sizeUnits || 1);
      const isSelected = token.id === selectedTokenId;
      const isActiveTurn = activeTurnTokenId === token.id;
      const isGhost = token.hiddenFromPlayers && isGmView;

      const root = new THREE.Group();
      root.position.set(wp.x, 0, wp.z);
      root.userData = { vttKind: 'token', vttId: token.id };

      // Ground contact shadow & flying altitude drop line when elevated
      if (Math.abs(elevY) > 0.05) {
        const shadowDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.42 * sizeScale, 24),
          new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
          })
        );
        shadowDisc.rotation.x = -Math.PI / 2;
        shadowDisc.position.y = 0.012;
        root.add(shadowDisc);

        const tetherGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0.02, 0),
          new THREE.Vector3(0, elevY, 0),
        ]);
        const tether = new THREE.Line(
          tetherGeo,
          new THREE.LineDashedMaterial({
            color: 0x38bdf8,
            dashSize: 0.14,
            gapSize: 0.1,
            transparent: true,
            opacity: 0.72,
          })
        );
        tether.computeLineDistances();
        root.add(tether);
      }

      // Active turn golden rune halo on the floor
      if (isActiveTurn) {
        const haloGeo = new THREE.RingGeometry(0.5 * sizeScale, 0.63 * sizeScale, 6);
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xf4ce7a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        });
        const haloMesh = new THREE.Mesh(haloGeo, haloMat);
        haloMesh.rotation.x = -Math.PI / 2;
        haloMesh.position.y = 0.022;
        root.add(haloMesh);
        refs.turnHaloMesh = haloMesh;
      }

      if (isSelected) {
        const selGeo = new THREE.RingGeometry(0.46 * sizeScale, 0.54 * sizeScale, 32);
        selGeo.rotateX(-Math.PI / 2);
        const selMesh = new THREE.Mesh(
          selGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
          })
        );
        selMesh.position.y = 0.025;
        root.add(selMesh);
      }

      // Sculpted Miniature Assembly (pedestal + collar + 3D GLB model OR portrait standee)
      const mini = new THREE.Group();
      mini.position.y = elevY;
      mini.rotation.y = -THREE.MathUtils.degToRad(token.rotation || 0);

      const accent = new THREE.Color(token.borderColor || '#dfc088');
      const pedestalMat = new THREE.MeshStandardMaterial({
        color: 0x161422,
        roughness: 0.42,
        metalness: 0.65,
        transparent: isGhost,
        opacity: isGhost ? 0.55 : 1,
      });
      const pedestal = new THREE.Mesh(baseGeo.clone(), pedestalMat);
      pedestal.scale.set(sizeScale, Math.min(1.5, sizeScale), sizeScale);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      mini.add(pedestal);

      const collarMat = new THREE.MeshStandardMaterial({
        color: accent,
        roughness: 0.28,
        metalness: 0.85,
        transparent: isGhost,
        opacity: isGhost ? 0.55 : 1,
      });
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.39 * sizeScale, 0.028 * Math.min(1.5, sizeScale), 10, 32),
        collarMat
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.125 * Math.min(1.5, sizeScale);
      mini.add(collar);

      const baseTopY = 0.145 * Math.min(1.5, sizeScale);
      const charSpec = token.model3dId ? CHARACTER_3D_BY_ID[token.model3dId] : undefined;
      const charModelUrl = token.model3dUrl || charSpec?.modelUrl;

      // Floating HP & Name Plaque Sprite
      const hudTex = createTokenHudSpriteTexture(token, isSelected, isActiveTurn);
      const hudMat = new THREE.SpriteMaterial({
        map: hudTex,
        transparent: true,
        depthTest: false,
      });
      const hudSprite = new THREE.Sprite(hudMat);
      hudSprite.position.set(0, baseTopY + 1.15 * sizeScale, 0);
      hudSprite.scale.set(1.25 * Math.min(1.6, sizeScale), 0.33 * Math.min(1.6, sizeScale), 1);
      hudSprite.renderOrder = 10;
      mini.add(hudSprite);

      if (charModelUrl) {
        // Invisible cylinder hitbox so selecting/dragging characters feels crisp
        const hitMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.42 * sizeScale, 0.42 * sizeScale, 1.35 * sizeScale, 12),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.position.y = baseTopY + 0.67 * sizeScale;
        mini.add(hitMesh);

        loadNormalizedGlb(charModelUrl)
          .then((proto) => {
            if (cancelled) return;
            const figure = cloneGlbWithMaterials(proto.scene, isGhost ? 0.58 : 1);
            const fit = charSpec?.fitFactor ?? 0.9;
            const scaleVal = sizeScale * fit;
            figure.scale.setScalar(scaleVal);
            figure.position.y = baseTopY;
            if (charSpec?.yawOffsetRad) {
              figure.rotation.y += charSpec.yawOffsetRad;
            }
            mini.add(figure);

            const actualH = Math.max(0.75, proto.size.y * scaleVal);
            hudSprite.position.y = baseTopY + actualH + 0.28 * Math.min(1.5, sizeScale);

            if (proto.animations && proto.animations.length > 0) {
              const idleClip =
                proto.animations.find((c) => /idle|stand|breath/i.test(c.name)) ||
                proto.animations[0];
              if (idleClip) {
                const mixer = new THREE.AnimationMixer(figure);
                const action = mixer.clipAction(idleClip);
                action.timeScale = 0.72;
                action.play();
                refs.tokenMixers.push(mixer);
              }
            }

            refs.requestRender(20);
          })
          .catch(() => {
            // Leave sculpted pedestal cleanly if GLB fails
          });
      } else {
        // Standee framed portrait medallion
        const cardW = 0.72 * sizeScale;
        const cardH = 0.82 * sizeScale;
        hudSprite.position.y = baseTopY + cardH + 0.34 * Math.min(1.6, sizeScale);

        const frameMat = new THREE.MeshStandardMaterial({
          color: accent,
          roughness: 0.34,
          metalness: 0.78,
          transparent: isGhost,
          opacity: isGhost ? 0.55 : 1,
        });
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(cardW + 0.07 * sizeScale, cardH + 0.07 * sizeScale, 0.06 * sizeScale),
          frameMat
        );
        frame.position.y = baseTopY + cardH / 2;
        frame.castShadow = true;
        mini.add(frame);

        const initialTex = createCroppedPortraitTexture(null, token.name, token.borderColor, token.crop);
        const portraitMat = new THREE.MeshStandardMaterial({
          map: initialTex,
          roughness: 0.45,
          metalness: 0.08,
          transparent: isGhost,
          opacity: isGhost ? 0.62 : 1,
        });
        const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(cardW, cardH), portraitMat);
        frontFace.position.set(0, baseTopY + cardH / 2, 0.032 * sizeScale);
        const backFace = new THREE.Mesh(new THREE.PlaneGeometry(cardW, cardH), portraitMat);
        backFace.position.set(0, baseTopY + cardH / 2, -0.032 * sizeScale);
        backFace.rotation.y = Math.PI;
        mini.add(frontFace, backFace);

        if (token.imageUrl) {
          loadHtmlImageCached(token.imageUrl).then((img) => {
            if (cancelled || !img || img.naturalWidth === 0) return;
            const loadedTex = createCroppedPortraitTexture(
              img,
              token.name,
              token.borderColor,
              token.crop
            );
            if (portraitMat.map) portraitMat.map.dispose();
            portraitMat.map = loadedTex;
            portraitMat.needsUpdate = true;
            refs.requestRender(10);
          });
        }
      }

      root.add(mini);
      refs.tokensGroup.add(root);
      refs.tokenMeshes.set(token.id, root);
    }

    baseGeo.dispose();
    refs.requestRender(20);

    return () => {
      cancelled = true;
    };
  }, [
    roomState.tokens,
    roomState.combat,
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridSizePx,
    roomState.map.feetPerSquare,
    selectedTokenId,
    isGmView,
  ]);

  // 9. Sync Map Pins as 3D Beacons
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.pinsGroup);
    refs.pinsGroup.clear();
    refs.pinMeshes.clear();

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);

    for (const pin of roomState.pins) {
      if (pin.gmOnly && !isGmView) continue;
      const wp = mapToWorld(pin.x, pin.y, map.width, map.height, gridPx);
      const meta = PIN_CATEGORY_META[pin.category];
      const color = new THREE.Color(pin.color || meta?.color || '#dfc088');
      const isSelected = pin.id === selectedPinId;

      const pinGrp = new THREE.Group();
      pinGrp.position.set(wp.x, 0, wp.z);
      pinGrp.userData = { vttKind: 'pin', vttId: pin.id };

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7, roughness: 0.3 })
      );
      stem.position.y = 0.31;
      pinGrp.add(stem);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(isSelected ? 0.22 : 0.17, 0),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: isSelected ? 0.6 : 0.28,
          roughness: 0.2,
          metalness: 0.35,
        })
      );
      gem.position.y = 0.72;
      gem.castShadow = true;
      pinGrp.add(gem);

      refs.pinsGroup.add(pinGrp);
      refs.pinMeshes.set(pin.id, pinGrp);
    }

    refs.requestRender(10);
  }, [
    roomState.pins,
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridSizePx,
    selectedPinId,
    isGmView,
  ]);

  // 10. Sync Active Pings & Remote Party Cursors
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.pingsGroup);
    refs.pingsGroup.clear();

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);

    for (const ping of activePings) {
      const wp = mapToWorld(ping.x, ping.y, map.width, map.height, gridPx);
      const grp = new THREE.Group();
      grp.position.set(wp.x, 0.03, wp.z);
      grp.userData.timestamp = ping.timestamp;

      const ringGeo = new THREE.RingGeometry(0.28, 0.42, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(ping.color || '#dfc088'),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      });
      grp.add(new THREE.Mesh(ringGeo, ringMat));
      refs.pingsGroup.add(grp);
    }

    refs.requestRender(activePings.length > 0 ? 180 : 10);
  }, [activePings, roomState.map.width, roomState.map.height, roomState.map.gridSizePx]);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    disposeObject3D(refs.cursorsGroup);
    refs.cursorsGroup.clear();

    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);

    for (const [peerId, pt] of Object.entries(remoteCursors)) {
      if (peerId === localPeerId) continue;
      const peer = participants.find((p) => p.peerId === peerId);
      const wp = mapToWorld(pt.x, pt.y, map.width, map.height, gridPx);
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.28, 12),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(peer?.color || '#38bdf8'),
          transparent: true,
          opacity: 0.8,
        })
      );
      marker.rotation.x = Math.PI;
      marker.position.set(wp.x, 0.24, wp.z);
      refs.cursorsGroup.add(marker);
    }
    refs.requestRender(5);
  }, [
    remoteCursors,
    participants,
    localPeerId,
    roomState.map.width,
    roomState.map.height,
    roomState.map.gridSizePx,
  ]);

  // 11. Synced Atmosphere, Day/Night Weather & Custom Sky Backdrop
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    let cancelled = false;

    const preset =
      ATMOSPHERE_PRESETS[roomState.map.atmospherePreset || 'obsidian'] ||
      ATMOSPHERE_PRESETS.obsidian;

    refs.hemiLight.color.set(preset.hemiSkyHex);
    refs.hemiLight.groundColor.set(preset.hemiGroundHex);
    refs.hemiLight.intensity = preset.hemiIntensity;
    refs.keyLight.color.set(preset.keyColorHex);
    refs.keyLight.intensity = preset.keyIntensity;
    refs.rimLight.color.set(preset.rimColorHex);
    refs.rimLight.intensity = preset.rimIntensity;

    refs.scene.fog = new THREE.FogExp2(preset.fogColorHex, preset.fogDensity);

    if (roomState.map.customBackdropUrl) {
      loadHtmlImageCached(roomState.map.customBackdropUrl).then((img) => {
        if (cancelled || !sceneRefs.current) return;
        if (img && img.naturalWidth > 0) {
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          if (refs.skyBackdropTex) refs.skyBackdropTex.dispose();
          refs.skyBackdropTex = tex;
          refs.scene.background = tex;
          refs.requestRender(15);
        } else {
          refs.scene.background = new THREE.Color(preset.skyColorHex);
        }
      });
    } else {
      if (refs.skyBackdropTex) {
        refs.skyBackdropTex.dispose();
        refs.skyBackdropTex = null;
      }
      refs.scene.background = new THREE.Color(preset.skyColorHex);
    }

    // Build weather particle layer
    disposeObject3D(refs.weatherGroup);
    refs.weatherGroup.clear();
    refs.weatherGroup.rotation.set(0, 0, 0);
    refs.weatherPoints = null;
    refs.weatherKind = preset.weatherKind;

    if (preset.weatherKind !== 'none') {
      const count =
        preset.weatherKind === 'rain'
          ? 260
          : preset.weatherKind === 'stars'
          ? 240
          : 180;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        if (preset.weatherKind === 'stars') {
          const theta = ((i * 137.5) % 360) * (Math.PI / 180);
          const phi = 0.08 + ((i * 29) % 100) * 0.008;
          const r = 64 + (i % 12);
          positions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
          positions[i * 3 + 1] = Math.sin(phi) * r + 4;
          positions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
        } else {
          positions[i * 3] = ((i * 73) % 48) - 24;
          positions[i * 3 + 1] = ((i * 37) % 180) / 10;
          positions[i * 3 + 2] = ((i * 131) % 48) - 24;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pColor =
        preset.weatherKind === 'rain'
          ? 0x7dd3fc
          : preset.weatherKind === 'snow'
          ? 0xf8fafc
          : preset.weatherKind === 'ember'
          ? 0xfb923c
          : 0xfef3c7;
      const pSize =
        preset.weatherKind === 'stars' ? 0.55 : preset.weatherKind === 'snow' ? 0.22 : 0.16;
      const mat = new THREE.PointsMaterial({
        color: pColor,
        size: pSize,
        transparent: true,
        opacity: preset.weatherKind === 'stars' ? 0.85 : 0.72,
        depthWrite: false,
      });
      const pts = new THREE.Points(geo, mat);
      refs.weatherGroup.add(pts);
      refs.weatherPoints = pts;
    }

    refs.requestRender(30);
    return () => {
      cancelled = true;
    };
  }, [roomState.map.atmospherePreset, roomState.map.customBackdropUrl]);

  // 12. Miniature 3D Table Dice (Synced with Arcane Dice & Party Rolls)
  const latestRoll = roomState.recentRolls[0] || null;
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    if (!latestRoll || Date.now() - latestRoll.timestamp > 12000) {
      disposeObject3D(refs.miniDiceGroup);
      refs.miniDiceGroup.clear();
      refs.miniDiceAnim = null;
      return;
    }

    if (refs.miniDiceAnim?.rollId === latestRoll.id) return;

    disposeObject3D(refs.miniDiceGroup);
    refs.miniDiceGroup.clear();

    const specs = parseTableRollMiniDice(latestRoll);
    const { map } = roomState;
    const gridPx = Math.max(16, map.gridSizePx);
    const halfW = (map.width / gridPx) * 0.42;
    const halfD = (map.height / gridPx) * 0.42;

    const anchorX = THREE.MathUtils.clamp(refs.controls.target.x, -halfW, halfW);
    const anchorZ = THREE.MathUtils.clamp(refs.controls.target.z, -halfD, halfD);

    const animItems: NonNullable<typeof refs.miniDiceAnim>['items'] = [];
    const cols = Math.min(4, Math.max(1, specs.length));
    const spacing = 0.54;

    specs.forEach((spec, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = anchorX + (col - (cols - 1) / 2) * spacing;
      const tz = anchorZ + (row - Math.floor((specs.length - 1) / cols) / 2) * spacing;
      const ty = 0.2;

      const dieGroup = new THREE.Group();
      const startPos = new THREE.Vector3(tx + (idx % 2 === 0 ? -0.7 : 0.7), 2.4 + idx * 0.15, tz - 0.8);
      const targetPos = new THREE.Vector3(tx, ty, tz);
      dieGroup.position.copy(startPos);

      const baseColor = spec.isCriticalSuccess
        ? 0x166534
        : spec.isCriticalFailure
        ? 0x7f1d1d
        : 0x1a152a;
      const edgeColor = spec.isCriticalSuccess
        ? 0x4ade80
        : spec.isCriticalFailure
        ? 0xfb7185
        : new THREE.Color(latestRoll.senderColor || '#dfc088').getHex();

      const geo = buildMiniDieGeometry(spec.dieType);
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.28,
        metalness: 0.72,
        emissive: spec.isCriticalSuccess ? 0x14532d : spec.isCriticalFailure ? 0x450a0a : 0x0d0a16,
        emissiveIntensity: 0.45,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;

      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.88 })
      );
      mesh.add(wire);
      dieGroup.add(mesh);

      const labelTex = createMiniDieLabelTexture(
        String(spec.value),
        latestRoll.senderColor || '#dfc088',
        spec.isCriticalSuccess,
        spec.isCriticalFailure
      );
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: labelTex,
          transparent: true,
          depthTest: false,
        })
      );
      sprite.position.set(0, 0.36, 0);
      sprite.scale.set(0.46, 0.26, 1);
      sprite.renderOrder = 15;
      dieGroup.add(sprite);

      refs.miniDiceGroup.add(dieGroup);

      animItems.push({
        dieGroup,
        startPos,
        targetPos,
        startRot: new THREE.Euler(idx * 1.4, idx * 2.1, idx * 0.9),
        targetRot: new THREE.Euler(0.2 * idx, 0.5 * idx, 0.1 * idx),
      });
    });

    const nowMs = Date.now();
    refs.miniDiceAnim = {
      rollId: latestRoll.id,
      startedAtMs: nowMs,
      expiresAtMs: latestRoll.timestamp + 11500,
      items: animItems,
    };

    refs.requestRender(90);
  }, [latestRoll?.id, roomState.map.width, roomState.map.height, roomState.map.gridSizePx]);

  if (webglUnavailable) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#07060d] text-slate-300 px-6 text-center gap-3">
        <Cube weight="duotone" className="w-10 h-10 text-[#dfc088]" />
        <h3 className="font-serif text-lg text-[#f4efe6]">3D Diorama Mode Unavailable</h3>
        <p className="text-xs text-slate-400 max-w-sm">
          Hardware WebGL acceleration could not be initialized in this browser context. Switch back
          to 2D Tactical mode to continue seamlessly.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-[#07060d] overflow-hidden">
      {/* Isolated Three.js Mount Container (never contains React children) */}
      <div ref={mountRef} className="w-full h-full relative" />

      {/* WebGL Context Lost Banner */}
      {contextLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07060d]/92 text-slate-200 gap-2">
          <Cube weight="duotone" className="w-8 h-8 text-[#dfc088]" />
          <span className="text-sm font-serif">Restoring 3D Diorama Context...</span>
        </div>
      )}

      {/* Compact Ruler / Hover Readout */}
      {(rulerReadout || hoverInfo) && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded bg-[#0c0b13]/92 border border-[#dfc088]/45 text-xs font-mono text-[#faf0d7] flex items-center gap-2 shadow-lg whitespace-nowrap tabular-nums">
          {rulerReadout ? (
            <>
              <Ruler weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{rulerReadout.label}</span>
            </>
          ) : (
            <span>{hoverInfo}</span>
          )}
        </div>
      )}

      {/* Collapsible 3D Camera & Control Dock (No backdrop-filter over WebGL) */}
      <div
        className={cn(
          'hidden sm:flex absolute z-20 flex-col items-end gap-1.5 pointer-events-auto transition-all',
          voiceJoined ? 'bottom-24' : 'bottom-3',
          drawerOpen ? 'end-[372px]' : 'end-4'
        )}
      >
        {hudVisible && (
          <div className="bg-[#0c0b13]/94 border border-white/15 rounded-lg px-2 py-1.5 flex items-center gap-1 shadow-[0_14px_40px_rgba(0,0,0,0.85)]">
            {(['isometric', 'tactical', 'heroic'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyCameraPreset(preset)}
                className={cn(
                  'px-2 py-1 rounded text-[11px] font-medium capitalize cursor-pointer whitespace-nowrap transition-colors',
                  cameraPreset === preset
                    ? 'bg-[#dfc088]/22 border border-[#dfc088]/65 text-[#faf0d7]'
                    : 'text-slate-300 hover:bg-white/[0.08] border border-transparent'
                )}
              >
                {preset === 'tactical' ? 'Top' : preset === 'heroic' ? 'Low' : 'Iso'}
              </button>
            ))}

            <span aria-hidden="true" className="w-px h-4 bg-white/15 mx-0.5" />

            <button
              type="button"
              onClick={() => canvasRef?.current?.zoomBy(1.22)}
              title="Zoom In"
              aria-label="Zoom in 3D camera"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <MagnifyingGlassPlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => canvasRef?.current?.zoomBy(0.82)}
              title="Zoom Out"
              aria-label="Zoom out 3D camera"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <MagnifyingGlassMinus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyCameraPreset(cameraPreset)}
              title="Reset & Fit Board"
              aria-label="Reset 3D camera"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <ArrowsOutSimple className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setHudVisible((v) => !v)}
          className="px-2.5 py-0.5 rounded bg-[#0c0b13]/92 border border-white/12 text-[10px] font-mono text-slate-400 hover:text-[#dfc088] flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {hudVisible ? <EyeSlash className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          <span>{hudVisible ? 'Hide Camera' : '3D Camera'}</span>
        </button>
      </div>
    </div>
  );
}
