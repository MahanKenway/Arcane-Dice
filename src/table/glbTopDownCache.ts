import * as THREE from 'three';
import { cloneGlbWithMaterials, loadNormalizedGlb } from './map3dHelpers';

const SPRITE_SIZE = 160;
const spriteDataUrlCache = new Map<string, string>();
const inFlightUrls = new Set<string>();
const subscribers = new Map<string, Set<() => void>>();

interface RenderJob {
  modelUrl: string;
}

const renderQueue: RenderJob[] = [];
let queueRunning = false;
let idleDisposeTimer: number | null = null;

// Single reusable offscreen renderer + scene + top-down camera (prevents multiple WebGL contexts)
let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedScene: THREE.Scene | null = null;
let sharedCamera: THREE.OrthographicCamera | null = null;

function ensureOffscreenPipeline(): {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
} | null {
  if (typeof document === 'undefined') return null;

  if (!sharedRenderer) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = SPRITE_SIZE;
      canvas.height = SPRITE_SIZE;
      sharedRenderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      sharedRenderer.setSize(SPRITE_SIZE, SPRITE_SIZE, false);
      sharedRenderer.setPixelRatio(1);
      sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
      sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      sharedRenderer.toneMappingExposure = 1.25;
      sharedRenderer.setClearColor(0x000000, 0);
    } catch {
      return null;
    }
  }

  if (!sharedScene) {
    sharedScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#fffaf0', '#2b2540', 1.6);
    sharedScene.add(hemi);

    const key = new THREE.DirectionalLight('#fff2da', 2.0);
    key.position.set(1.2, 4.5, 1.5);
    sharedScene.add(key);

    const rim = new THREE.DirectionalLight('#93c5fd', 0.8);
    rim.position.set(-1.5, 2.5, -1.2);
    sharedScene.add(rim);
  }

  if (!sharedCamera) {
    // Orthographic camera looking straight down (-Y) so 2D matches 3D footprint cleanly
    const half = 0.62;
    sharedCamera = new THREE.OrthographicCamera(-half, half, half, -half, 0.05, 30);
    sharedCamera.position.set(0, 8, 0.001);
    sharedCamera.up.set(0, 0, -1);
    sharedCamera.lookAt(0, 0, 0);
  }

  return { renderer: sharedRenderer, scene: sharedScene, camera: sharedCamera };
}

function scheduleIdleRendererCleanup() {
  if (typeof window === 'undefined') return;
  if (idleDisposeTimer !== null) {
    window.clearTimeout(idleDisposeTimer);
  }
  idleDisposeTimer = window.setTimeout(() => {
    idleDisposeTimer = null;
    if (queueRunning || renderQueue.length > 0) return;
    if (sharedRenderer) {
      try {
        sharedRenderer.dispose();
        sharedRenderer.forceContextLoss();
      } catch {
        // Ignore cleanup failure
      }
      sharedRenderer = null;
      sharedScene = null;
      sharedCamera = null;
    }
  }, 900);
}

function notifySubscribers(modelUrl: string) {
  const cbs = subscribers.get(modelUrl);
  if (!cbs) return;
  subscribers.delete(modelUrl);
  for (const cb of cbs) {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  }
}

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;

  if (idleDisposeTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(idleDisposeTimer);
    idleDisposeTimer = null;
  }

  while (renderQueue.length > 0) {
    const job = renderQueue.shift()!;
    const { modelUrl } = job;
    if (spriteDataUrlCache.has(modelUrl)) {
      inFlightUrls.delete(modelUrl);
      notifySubscribers(modelUrl);
      continue;
    }

    try {
      const proto = await loadNormalizedGlb(modelUrl);
      const pipeline = ensureOffscreenPipeline();
      if (!pipeline) {
        inFlightUrls.delete(modelUrl);
        continue;
      }

      const { renderer, scene, camera } = pipeline;
      const clone = cloneGlbWithMaterials(proto.scene, 1);

      // Fit camera bounds slightly outside actual normalized horizontal extents
      const span = Math.max(0.4, proto.size.x, proto.size.z);
      const half = span * 0.56;
      camera.left = -half;
      camera.right = half;
      camera.top = half;
      camera.bottom = -half;
      camera.updateProjectionMatrix();

      // Subtle tilt (barely angled top-down) helps tall spires, chairs, horses, and knights read instantly
      clone.rotation.x = 0.14;
      scene.add(clone);
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');
      scene.remove(clone);

      // Dispose cloned geometries/materials cleanly
      clone.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m.dispose());
        }
      });

      spriteDataUrlCache.set(modelUrl, dataUrl);
      inFlightUrls.delete(modelUrl);
      notifySubscribers(modelUrl);
    } catch {
      inFlightUrls.delete(modelUrl);
    }
  }

  queueRunning = false;
  scheduleIdleRendererCleanup();
}

/**
 * Returns a cached crisp top-down transparent PNG data URL for any CC0 or custom .glb model.
 * If not yet rendered, queues a lightweight offscreen overhead render and invokes `onReady`.
 */
export function getOrRequestGlbTopDownSprite(
  modelUrl: string | undefined,
  onReady?: () => void
): string | null {
  if (!modelUrl) return null;
  const cached = spriteDataUrlCache.get(modelUrl);
  if (cached) return cached;

  if (onReady) {
    let set = subscribers.get(modelUrl);
    if (!set) {
      set = new Set();
      subscribers.set(modelUrl, set);
    }
    set.add(onReady);
  }

  if (!inFlightUrls.has(modelUrl)) {
    inFlightUrls.add(modelUrl);
    renderQueue.push({ modelUrl });
    void processQueue();
  }

  return null;
}
