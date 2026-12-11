import type { TableWallSegment } from './types';

export interface VisionPoint {
  x: number;
  y: number;
}

interface Seg2D {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/**
 * Computes a deterministic 2D raycast visibility polygon around `(originX, originY)`
 * clipped against opaque walls / closed doors and capped at `radiusPx`.
 */
export function computeVisibilityPolygon(
  originX: number,
  originY: number,
  radiusPx: number,
  walls: TableWallSegment[],
  bounds?: { width: number; height: number }
): number[] {
  if (!Number.isFinite(originX) || !Number.isFinite(originY) || radiusPx <= 4) {
    return [];
  }

  // Filter walls that actually block line-of-sight:
  // - 'wall' always blocks
  // - 'door' blocks ONLY when !wall.open
  // - 'window' allows sight through!
  const blockers: Seg2D[] = [];
  const maxCheckDistSq = (radiusPx + 40) * (radiusPx + 40);

  for (const w of walls) {
    if (w.kind === 'window') continue;
    if (w.kind === 'door' && w.open) continue;

    // Quick bounding box cull against circle radius
    const minX = Math.min(w.x1, w.x2) - originX;
    const maxX = Math.max(w.x1, w.x2) - originX;
    const minY = Math.min(w.y1, w.y2) - originY;
    const maxY = Math.max(w.y1, w.y2) - originY;
    const cx = Math.max(minX, Math.min(0, maxX));
    const cy = Math.max(minY, Math.min(0, maxY));
    if (cx * cx + cy * cy > maxCheckDistSq) continue;

    blockers.push({ ax: w.x1, ay: w.y1, bx: w.x2, by: w.y2 });
  }

  // Fast path: if no nearby opaque walls/closed doors, return smooth 36-point circle
  if (blockers.length === 0) {
    const pts: number[] = [];
    const steps = 36;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      let px = originX + Math.cos(a) * radiusPx;
      let py = originY + Math.sin(a) * radiusPx;
      if (bounds) {
        px = Math.max(-200, Math.min(bounds.width + 200, px));
        py = Math.max(-200, Math.min(bounds.height + 200, py));
      }
      pts.push(px, py);
    }
    return pts;
  }

  // Collect candidate ray angles: uniform perimeter sweep + exact wall endpoints (± epsilon)
  const angles: number[] = [];
  const baseSteps = 48;
  for (let i = 0; i < baseSteps; i++) {
    angles.push((i / baseSteps) * Math.PI * 2 - Math.PI);
  }

  const EPS = 0.0006;
  for (const seg of blockers) {
    const a1 = Math.atan2(seg.ay - originY, seg.ax - originX);
    const a2 = Math.atan2(seg.by - originY, seg.bx - originX);
    angles.push(a1 - EPS, a1, a1 + EPS);
    angles.push(a2 - EPS, a2, a2 + EPS);
  }

  // Normalize & sort angles ascending in [-PI, PI]
  const normalized = angles
    .map((a) => {
      let ang = a;
      while (ang <= -Math.PI) ang += Math.PI * 2;
      while (ang > Math.PI) ang -= Math.PI * 2;
      return ang;
    })
    .sort((a, b) => a - b);

  // Deduplicate near-identical angles
  const uniqueAngles: number[] = [];
  for (const a of normalized) {
    if (uniqueAngles.length === 0 || a - uniqueAngles[uniqueAngles.length - 1] > 0.00015) {
      uniqueAngles.push(a);
    }
  }

  const polygonPoints: number[] = [];
  for (const angle of uniqueAngles) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let closestT = radiusPx;

    for (const seg of blockers) {
      const sx = seg.bx - seg.ax;
      const sy = seg.by - seg.ay;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-8) continue; // parallel

      const qpx = seg.ax - originX;
      const qpy = seg.ay - originY;
      const t = (qpx * sy - qpy * sx) / denom;
      if (t < 0 || t >= closestT) continue;

      const u = (qpx * dy - qpy * dx) / denom;
      if (u >= -1e-4 && u <= 1 + 1e-4) {
        closestT = t;
      }
    }

    let px = originX + dx * closestT;
    let py = originY + dy * closestT;
    if (bounds) {
      px = Math.max(-400, Math.min(bounds.width + 400, px));
      py = Math.max(-400, Math.min(bounds.height + 400, py));
    }
    polygonPoints.push(px, py);
  }

  return polygonPoints;
}

/**
 * Helper to find closest point on segment (for eraser / door click detection).
 */
export function distancePointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  const projX = x1 + t * vx;
  const projY = y1 + t * vy;
  return Math.hypot(px - projX, py - projY);
}
