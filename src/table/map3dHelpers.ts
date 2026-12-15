import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GridType, TableFogShape, TableMapConfig, TableToken, TokenCrop } from './types';

export interface NormalizedGlbPrototype {
  scene: THREE.Group;
  /** Original aspect ratios after bottom-center normalization (width=X, height=Y, depth=Z) */
  size: THREE.Vector3;
  /** Embedded GLB animation clips if rigged/animated */
  animations: THREE.AnimationClip[];
}

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, Promise<NormalizedGlbPrototype>>();
const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * Loads and caches a CC0 GLB model, normalizes its pivot to bottom-center (y=0, x=0, z=0),
 * and scales uniformly so max(footprintX, footprintZ) = 1.0 world unit.
 */
export function loadNormalizedGlb(url: string): Promise<NormalizedGlbPrototype> {
  const existing = glbCache.get(url);
  if (existing) return existing;

  const promise = new Promise<NormalizedGlbPrototype>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        const root = new THREE.Group();
        const raw = gltf.scene;

        raw.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            if (mesh.geometry) {
              mesh.geometry.userData = { ...(mesh.geometry.userData || {}), sharedResource: true };
            }
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((mat) => {
              if (!mat) return;
              mat.userData = { ...(mat.userData || {}), sharedResource: true };
              if ('envMapIntensity' in mat) {
                (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.85;
              }
              const std = mat as THREE.MeshStandardMaterial;
              [std.map, std.alphaMap, std.emissiveMap, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap].forEach((tex) => {
                if (tex) {
                  tex.userData = { ...(tex.userData || {}), sharedResource: true };
                }
              });
            });
          }
        });

        // Compute true world bounds before normalization
        raw.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(raw);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());

        const horizSpan = Math.max(0.0001, size.x, size.z);
        const normScale = 1 / horizSpan;

        raw.position.set(
          -center.x * normScale,
          -box.min.y * normScale,
          -center.z * normScale
        );
        raw.scale.multiplyScalar(normScale);
        root.add(raw);
        root.updateMatrixWorld(true);

        const normBox = new THREE.Box3().setFromObject(root);
        const normSize = normBox.getSize(new THREE.Vector3());
        resolve({
          scene: root,
          size: normSize,
          animations: Array.isArray(gltf.animations) ? gltf.animations : [],
        });
      },
      undefined,
      (err) => {
        glbCache.delete(url);
        reject(err);
      }
    );
  });

  glbCache.set(url, promise);
  return promise;
}

export function cloneGlbWithMaterials(proto: THREE.Group, opacity: number): THREE.Group {
  const clone = SkeletonUtils.clone(proto) as THREE.Group;
  if (opacity < 0.99) {
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => {
            const cm = m.clone();
            cm.userData = { ...(cm.userData || {}), sharedResource: false };
            cm.transparent = true;
            cm.opacity = opacity;
            return cm;
          });
        } else {
          const cm = mesh.material.clone();
          cm.userData = { ...(cm.userData || {}), sharedResource: false };
          cm.transparent = true;
          cm.opacity = opacity;
          mesh.material = cm;
        }
      }
    });
  }
  return clone;
}

export function loadHtmlImageCached(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const existing = imageCache.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (!url.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });

  imageCache.set(url, promise);
  return promise;
}

export function createProceduralSlateBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 360);
    grad.addColorStop(0, '#191726');
    grad.addColorStop(0.65, '#12101c');
    grad.addColorStop(1, '#0b0a12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle stone slate mottling
    for (let i = 0; i < 650; i++) {
      const x = (i * 73) % 512;
      const y = (i * 139 + (i % 7) * 19) % 512;
      const r = 1 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(223,192,136,0.025)' : 'rgba(255,255,255,0.018)';
      ctx.fillRect(x, y, r, r);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

export function createGridOverlayTexture(map: TableMapConfig): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const maxTex = 2048;
  const scale = Math.min(1, maxTex / Math.max(map.width, map.height));
  canvas.width = Math.max(128, Math.round(map.width * scale));
  canvas.height = Math.max(128, Math.round(map.height * scale));
  const ctx = canvas.getContext('2d');

  if (ctx && map.gridType !== 'none' && map.gridOpacity > 0.01) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const grid = Math.max(10, map.gridSizePx * scale);
    const ox = ((map.offsetX * scale) % grid + grid) % grid;
    const oy = ((map.offsetY * scale) % grid + grid) % grid;

    ctx.strokeStyle = map.gridColor || '#d9b878';
    ctx.globalAlpha = Math.max(0, Math.min(1, map.gridOpacity));
    ctx.lineWidth = Math.max(1, 1.2 * scale);

    if (map.gridType === 'square') {
      ctx.beginPath();
      for (let x = ox; x <= canvas.width; x += grid) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
      }
      for (let y = oy; y <= canvas.height; y += grid) {
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
      }
      ctx.stroke();
    } else if (map.gridType === 'hex') {
      const r = grid / 1.732;
      const hexH = Math.sqrt(3) * r;
      const horizStep = r * 1.5;
      ctx.beginPath();
      for (let col = -1; col * horizStep <= canvas.width + r * 2; col++) {
        const cx = ox + col * horizStep + r;
        const stagger = (((col % 2) + 2) % 2) === 1 ? hexH / 2 : 0;
        for (let row = -1; row * hexH <= canvas.height + hexH; row++) {
          const cy = oy + row * hexH + stagger + hexH / 2;
          for (let i = 0; i < 6; i++) {
            const a = (Math.PI / 3) * i;
            const px = cx + r * Math.cos(a);
            const py = cy + r * Math.sin(a);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createFogOverlayTexture(
  mapWidth: number,
  mapHeight: number,
  fogShapes: TableFogShape[],
  isGmView: boolean
): THREE.CanvasTexture {
  const maxTex = 1024;
  const scale = Math.min(1, maxTex / Math.max(mapWidth, mapHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(mapWidth * scale));
  canvas.height = Math.max(64, Math.round(mapHeight * scale));
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = isGmView ? 'rgba(6, 5, 11, 0.45)' : 'rgba(5, 4, 10, 0.94)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const s of fogShapes) {
      ctx.save();
      if (s.mode === 'reveal') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = isGmView ? 'rgba(6, 5, 11, 0.45)' : 'rgba(5, 4, 10, 0.94)';
        ctx.strokeStyle = isGmView ? 'rgba(6, 5, 11, 0.45)' : 'rgba(5, 4, 10, 0.94)';
      }

      if (s.kind === 'rect') {
        ctx.fillRect(
          (s.x || 0) * scale,
          (s.y || 0) * scale,
          (s.width || 0) * scale,
          (s.height || 0) * scale
        );
      } else if (s.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(
          (s.x || 0) * scale,
          (s.y || 0) * scale,
          Math.max(4, (s.radius || 40) * scale),
          0,
          Math.PI * 2
        );
        ctx.fill();
      } else if (s.points && s.points.length >= 4) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(8, (s.strokeWidth || 90) * scale);
        ctx.beginPath();
        ctx.moveTo(s.points[0] * scale, s.points[1] * scale);
        for (let i = 2; i < s.points.length; i += 2) {
          ctx.lineTo(s.points[i] * scale, s.points[i + 1] * scale);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCroppedPortraitTexture(
  img: HTMLImageElement | null,
  fallbackName: string,
  borderColor: string,
  crop?: TokenCrop
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#12101c';
    ctx.fillRect(0, 0, size, size);

    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      if (crop && crop.width > 0 && crop.height > 0) {
        ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, size, size);
      } else {
        const minSide = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - minSide) / 2;
        const sy = (img.naturalHeight - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      }
    } else {
      ctx.fillStyle = borderColor || '#dfc088';
      ctx.font = 'bold 96px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((fallbackName || 'H').slice(0, 1).toUpperCase(), size / 2, size / 2);
    }

    // Crisp border ring inside portrait frame
    ctx.strokeStyle = borderColor || '#dfc088';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, size - 10, size - 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createTokenHudSpriteTexture(
  token: TableToken,
  isSelected: boolean,
  isActiveTurn: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Subtle dark pill plaque
    ctx.fillStyle = isActiveTurn
      ? 'rgba(26, 20, 11, 0.9)'
      : isSelected
      ? 'rgba(15, 13, 24, 0.92)'
      : 'rgba(11, 10, 18, 0.8)';
    ctx.strokeStyle = isActiveTurn
      ? '#f4ce7a'
      : isSelected
      ? '#dfc088'
      : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = isActiveTurn || isSelected ? 3 : 2;

    const x = 12;
    const y = 10;
    const w = 296;
    const h = 64;
    const r = 12;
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
    ctx.fill();
    ctx.stroke();

    // Name
    ctx.fillStyle = '#f8f4eb';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cleanName = token.name.length > 16 ? `${token.name.slice(0, 15)}…` : token.name;
    ctx.fillText(cleanName, 160, 31);

    // HP Bar
    const hpRatio = Math.max(0, Math.min(1, token.hpCurrent / Math.max(1, token.hpMax)));
    const barX = 32;
    const barY = 50;
    const barW = 256;
    const barH = 11;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(barX, barY, Math.max(0, barW * hpRatio), barH);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function snapMapCoords(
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

  const halfCellOffset = Math.round(sizeUnits) % 2 === 1 ? gridSize / 2 : 0;
  return {
    x: offsetX + Math.round((x - offsetX - halfCellOffset) / gridSize) * gridSize + halfCellOffset,
    y: offsetY + Math.round((y - offsetY - halfCellOffset) / gridSize) * gridSize + halfCellOffset,
  };
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.sharedResource) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mat) {
      if (Array.isArray(mat)) {
        mat.forEach((m) => {
          if (m && !m.userData?.sharedResource) {
            disposeMaterialTextures(m);
            m.dispose();
          }
        });
      } else if (!mat.userData?.sharedResource) {
        disposeMaterialTextures(mat);
        mat.dispose();
      }
    }
  });
}

function disposeMaterialTextures(mat: THREE.Material): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (std.map && !std.map.userData?.sharedResource) std.map.dispose();
  if (std.alphaMap && !std.alphaMap.userData?.sharedResource) std.alphaMap.dispose();
  if (std.emissiveMap && !std.emissiveMap.userData?.sharedResource) std.emissiveMap.dispose();
}
