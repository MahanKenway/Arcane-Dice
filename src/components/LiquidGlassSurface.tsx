import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  LiquidGlassSurfaceEngine,
  type LiquidGlassOptions,
  type LiquidGlassShape,
} from '../lib/liquidGlassEngine';
import { cn } from '../utils';

interface BackdropSnapshotState {
  canvas: HTMLCanvasElement | null;
  viewportWidth: number;
  viewportHeight: number;
  originLeft: number;
  originTop: number;
  version: number;
  disableWebgl?: boolean;
}

const LiquidGlassBackdropContext = createContext<BackdropSnapshotState>({
  canvas: null,
  viewportWidth: 1200,
  viewportHeight: 800,
  originLeft: 0,
  originTop: 0,
  version: 0,
  disableWebgl: false,
});

export function LiquidGlassBackdropProvider({
  snapshot,
  disableWebgl = false,
  children,
}: {
  snapshot: BackdropSnapshotState;
  disableWebgl?: boolean;
  children: React.ReactNode;
}) {
  return (
    <LiquidGlassBackdropContext.Provider value={{ ...snapshot, disableWebgl }}>
      {children}
    </LiquidGlassBackdropContext.Provider>
  );
}

interface LiquidGlassSurfaceProps {
  shape?: LiquidGlassShape;
  borderRadius?: number;
  tintOpacity?: number;
  blurRadius?: number;
  warp?: boolean;
  rippleEffect?: number;
  as?: 'div' | 'aside' | 'nav' | 'section';
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  role?: string;
  'aria-label'?: string;
  children: React.ReactNode;
}

/**
 * Optical refractive container backed by dashersw/liquid-glass-js WebGL SDF shader.
 * Falls back gracefully to an opaque smoked slate tabletop panel when WebGL is unavailable
 * or when prefers-reduced-motion is active.
 */
export default function LiquidGlassSurface({
  shape = 'rounded',
  borderRadius = 8,
  tintOpacity = 0.38,
  blurRadius = 7.5,
  warp = false,
  rippleEffect = 0.05,
  as = 'div',
  className,
  style,
  id,
  role,
  'aria-label': ariaLabel,
  children,
}: LiquidGlassSurfaceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<LiquidGlassSurfaceEngine | null>(null);
  const [webglActive, setWebglActive] = useState(false);

  const backdrop = useContext(LiquidGlassBackdropContext);
  const backdropRef = useRef(backdrop);
  backdropRef.current = backdrop;

  const optsRef = useRef<LiquidGlassOptions>({
    shape,
    borderRadius,
    tintOpacity,
    blurRadius,
    warp,
    rippleEffect,
  });
  optsRef.current = {
    shape,
    borderRadius,
    tintOpacity,
    blurRadius,
    warp,
    rippleEffect,
  };

  useEffect(() => {
    if (backdrop.disableWebgl) {
      setWebglActive(false);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new LiquidGlassSurfaceEngine(canvas);
    engineRef.current = engine;
    setWebglActive(engine.isReady);

    const drawCurrentFrame = () => {
      const host = hostRef.current;
      const eng = engineRef.current;
      if (!host || !eng || !eng.isReady) return;
      const rect = host.getBoundingClientRect();
      const width = Math.ceil(rect.width);
      const height = Math.ceil(rect.height);
      if (width < 4 || height < 4) return;

      const snap = backdropRef.current;
      const centerX = rect.left - snap.originLeft + rect.width * 0.5;
      const centerY = rect.top - snap.originTop + rect.height * 0.5;

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      eng.render({
        width,
        height,
        centerX,
        centerY,
        backdropWidth: snap.viewportWidth || window.innerWidth,
        backdropHeight: snap.viewportHeight || window.innerHeight,
        textureWidth: snap.canvas?.width || snap.viewportWidth || window.innerWidth,
        textureHeight: snap.canvas?.height || snap.viewportHeight || window.innerHeight,
        options: {
          ...optsRef.current,
          rippleEffect: reduceMotion ? 0 : optsRef.current.rippleEffect,
        },
      });
    };

    const ro = new ResizeObserver(() => {
      requestAnimationFrame(drawCurrentFrame);
    });
    if (hostRef.current) ro.observe(hostRef.current);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglActive(false);
    };
    const onContextRestored = () => {
      const ok = engine.reinitialize();
      setWebglActive(ok);
      if (ok) {
        if (backdropRef.current.canvas) {
          engine.uploadBackdrop(backdropRef.current.canvas);
        }
        requestAnimationFrame(drawCurrentFrame);
      }
    };

    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const onWindowResize = () => requestAnimationFrame(drawCurrentFrame);
    window.addEventListener('resize', onWindowResize, { passive: true });
    requestAnimationFrame(drawCurrentFrame);

    return () => {
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', onWindowResize);
      engine.dispose();
      engineRef.current = null;
    };
  }, [backdrop.disableWebgl]);

  useEffect(() => {
    const host = hostRef.current;
    const eng = engineRef.current;
    if (!host || !eng || !eng.isReady) return;

    if (backdrop.canvas) {
      eng.uploadBackdrop(backdrop.canvas);
    }

    const rafId = requestAnimationFrame(() => {
      const rect = host.getBoundingClientRect();
      const width = Math.ceil(rect.width);
      const height = Math.ceil(rect.height);
      if (width < 4 || height < 4) return;

      const centerX = rect.left - backdrop.originLeft + rect.width * 0.5;
      const centerY = rect.top - backdrop.originTop + rect.height * 0.5;

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      eng.render({
        width,
        height,
        centerX,
        centerY,
        backdropWidth: backdrop.viewportWidth || window.innerWidth,
        backdropHeight: backdrop.viewportHeight || window.innerHeight,
        textureWidth: backdrop.canvas?.width || backdrop.viewportWidth || window.innerWidth,
        textureHeight: backdrop.canvas?.height || backdrop.viewportHeight || window.innerHeight,
        options: {
          shape,
          borderRadius,
          tintOpacity,
          blurRadius,
          warp,
          rippleEffect: reduceMotion ? 0 : rippleEffect,
        },
      });
    });

    return () => cancelAnimationFrame(rafId);
  }, [backdrop.version, backdrop.canvas, backdrop.viewportWidth, backdrop.viewportHeight, backdrop.originLeft, backdrop.originTop, shape, borderRadius, tintOpacity, blurRadius, warp, rippleEffect]);

  const Component = as;
  const computedRadius =
    shape === 'circle' ? '9999px' : shape === 'pill' ? '9999px' : `${borderRadius}px`;

  return (
    <Component
      ref={hostRef as React.RefObject<any>}
      className={cn(
        'relative border border-white/15 shadow-[0_14px_38px_-12px_rgba(0,0,0,0.85)]',
        !webglActive && 'bg-[#0b0a12]/94',
        className
      )}
      style={{
        isolation: 'isolate',
        borderRadius: computedRadius,
        ...style,
      }}
      id={id}
      role={role}
      aria-label={ariaLabel}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full -z-10"
        style={{ borderRadius: computedRadius }}
      />
      {children}
    </Component>
  );
}
