import React, { useEffect, useRef, useImperativeHandle, forwardRef, useState } from 'react';
import DiceBox from '@3d-dice/dice-box';

export type DiceNotationInput =
  | string
  | { sides: string | number; qty?: number }
  | Array<string | { sides: string | number; qty?: number }>;

export interface PhysicsDiceRef {
  roll: (notation: DiceNotationInput, themeColor?: string, theme?: string) => Promise<any>;
  clear: () => void;
  updateConfig: (themeColor?: string, theme?: string) => Promise<void>;
  isReady: boolean;
}

interface PhysicsDiceProps {
  onReady?: () => void;
  initialTheme?: string;
  initialThemeColor?: string;
}

function resolveAssetConfig() {
  let basePath = '/';
  try {
    const hostname = window.location.hostname || '';
    if (hostname.includes('github.io')) {
      const repoPath = window.location.pathname;
      const parts = repoPath.split('/').filter(Boolean);
      const repoName = parts[0] || 'Arcane-Dice';
      basePath = `/${repoName}/`;
    } else if (import.meta.env.BASE_URL && import.meta.env.BASE_URL !== './') {
      basePath = import.meta.env.BASE_URL;
    }
  } catch {
    basePath = '/';
  }

  if (!basePath.endsWith('/')) {
    basePath += '/';
  }

  const assetPath = `${basePath}assets/`;

  let resolvedOrigin = '';
  try {
    if (window.location.origin && window.location.origin !== 'null') {
      resolvedOrigin = window.location.origin;
    } else if (document.baseURI) {
      const parsed = new URL(document.baseURI);
      if (parsed.origin && parsed.origin !== 'null') {
        resolvedOrigin = parsed.origin;
      }
    } else if (window.location.href) {
      const parsed = new URL(window.location.href);
      if (parsed.origin && parsed.origin !== 'null') {
        resolvedOrigin = parsed.origin;
      }
    }
  } catch {
    resolvedOrigin = '';
  }

  return { assetPath, resolvedOrigin };
}

function resolveDiceBoxOptions(theme?: string, themeColor?: string) {
  // 'smooth-pip' only ships a 'pip' die mesh, so use 'smooth' for standard d4..d100 rolls
  const targetTheme = !theme || theme === 'smooth-pip' ? 'smooth' : theme;
  const options: Record<string, any> = {
    theme: targetTheme,
  };

  const colorThemes = ['default', 'rock', 'rust', 'gemstone', 'smooth'];
  if (colorThemes.includes(targetTheme) && themeColor) {
    options.themeColor = themeColor;
  }

  return options;
}

type DiceNotationItem = string | { sides: string | number; qty?: number };

// @3d-dice/dice-box@1.0.8 parses string "1d100" into sides:"100", which fails its
// diceAvailable.includes("d100") check and falls back to invisible non-3D dice.
// Converting string "Nd100" into object notation keeps sides:"d100" + companion "d10".
function normalizeNotation(notation: DiceNotationInput): DiceNotationInput {
  const expandItem = (item: DiceNotationItem): DiceNotationItem[] => {
    if (typeof item === 'string') {
      const match = item.trim().match(/^(\d+)d100$/i);
      if (match) {
        const qty = parseInt(match[1], 10) || 1;
        return [
          { sides: 'd100', qty, data: 'single' } as any,
          { sides: 'd10', qty },
        ];
      }
      return [item];
    }
    if (item && (item.sides === 100 || item.sides === '100' || item.sides === 'd100')) {
      const qty = item.qty || 1;
      return [
        { sides: 'd100', qty, data: 'single' } as any,
        { sides: 'd10', qty },
      ];
    }
    return [item];
  };

  if (Array.isArray(notation)) {
    const flattened: DiceNotationItem[] = [];
    for (const item of notation) {
      flattened.push(...expandItem(item));
    }
    return flattened;
  }
  const expanded = expandItem(notation);
  return expanded.length === 1 ? expanded[0] : expanded;
}

const waitAnimationFrames = (count = 2) =>
  new Promise<void>((resolve) => {
    const step = (remaining: number) => {
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(() => step(remaining - 1));
      }
    };
    step(count);
  });

const THEME_MATERIAL_ENHANCEMENTS: Record<string, Record<string, any>> = {
  default: { bumpLevel: 0.85, specularPower: 1 },
  diceOfRolling: { bumpTexture: 'normal.png', bumpLevel: 0.8, specularPower: 1 },
  blueGreenMetal: { bumpLevel: 0.85, specularPower: 1 },
  gemstone: { bumpLevel: 0.8 },
  gemstoneMarble: { bumpLevel: 0.85 },
  rock: { bumpLevel: 1.05, specularPower: 0.5 },
  rust: { bumpLevel: 1.05, specularPower: 1 },
  smooth: { bumpLevel: 0.9 },
  wooden: { bumpLevel: 0.8 },
};

function enhanceCanvasWebGLQuality(container: HTMLElement) {
  const canvas = container.querySelector('canvas');
  if (!canvas || (canvas as any).__arcaneWebglEnhanced) return;
  (canvas as any).__arcaneWebglEnhanced = true;

  const originalGetContext = canvas.getContext.bind(canvas);
  (canvas as any).getContext = function (contextId: string, options?: any) {
    const mergedOptions =
      contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl'
        ? {
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            ...(options || {}),
          }
        : options;

    const gl = originalGetContext(contextId, mergedOptions);
    if (
      gl &&
      (contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl') &&
      !(gl as any).__arcaneAnisoHooked
    ) {
      (gl as any).__arcaneAnisoHooked = true;
      const webgl = gl as WebGLRenderingContext;
      const anisoExt =
        webgl.getExtension('EXT_texture_filter_anisotropic') ||
        webgl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
        webgl.getExtension('MOZ_EXT_texture_filter_anisotropic');

      if (anisoExt) {
        // 8x anisotropy provides sharp oblique dice faces while keeping fillrate overhead low
        const maxAniso = Math.min(
          8,
          Number(webgl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 4
        );
        const origTexParameteri = webgl.texParameteri.bind(webgl);
        webgl.texParameteri = function (target: number, pname: number, param: number) {
          let nextParam = param;
          if (
            target === webgl.TEXTURE_2D &&
            pname === webgl.TEXTURE_MIN_FILTER &&
            param === webgl.LINEAR_MIPMAP_NEAREST
          ) {
            nextParam = webgl.LINEAR_MIPMAP_LINEAR;
          }
          origTexParameteri(target, pname, nextParam);
          if (
            target === webgl.TEXTURE_2D &&
            (pname === webgl.TEXTURE_MIN_FILTER || pname === webgl.TEXTURE_MAG_FILTER)
          ) {
            try {
              webgl.texParameterf(target, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
            } catch {
              // Ignore driver-specific anisotropy clamp failures
            }
          }
        };
      }
    }
    return gl;
  };
}

export const PhysicsDice = forwardRef<PhysicsDiceRef, PhysicsDiceProps>((props, ref) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const diceBoxRef = useRef<any>(null);
  const initPromiseRef = useRef<Promise<any> | null>(null);
  const initializedContainerRef = useRef<HTMLDivElement | null>(null);
  const onReadyRef = useRef(props.onReady);
  onReadyRef.current = props.onReady;
  const [isReady, setIsReady] = useState(false);

  // Track themes whose meshes + textures have actually settled in world.onscreen.js
  const settledThemesRef = useRef<Set<string>>(new Set());
  const prefetchedThemesRef = useRef<Set<string>>(new Set());
  const themeResolversRef = useRef<Map<string, Array<() => void>>>(new Map());
  const opQueueRef = useRef<Promise<any>>(Promise.resolve());
  const lastSyncedSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const enqueueOp = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = opQueueRef.current.then(fn, fn);
    opQueueRef.current = next.catch(() => undefined);
    return next;
  };

  const waitForThemeSettle = async (box: any, targetTheme: string, themeColor?: string) => {
    if (settledThemesRef.current.has(targetTheme)) {
      return;
    }

    let resolveThemeWaiter: (() => void) | undefined;
    const themePromise = new Promise<void>((resolve) => {
      resolveThemeWaiter = resolve;
      const list = themeResolversRef.current.get(targetTheme) || [];
      list.push(resolve);
      themeResolversRef.current.set(targetTheme, list);
    });

    let settleTimeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const opts = resolveDiceBoxOptions(targetTheme, themeColor);
      await box.updateConfig(opts);

      // In @3d-dice/dice-box@1.1.4, loadTheme awaits Dice.loadModels before firing onThemeLoaded
      await Promise.race([
        themePromise,
        new Promise<void>((resolve) => {
          settleTimeoutId = setTimeout(resolve, 2500);
        }),
      ]);

      await waitAnimationFrames(1);
      settledThemesRef.current.add(targetTheme);
    } finally {
      if (settleTimeoutId !== undefined) {
        clearTimeout(settleTimeoutId);
      }
      if (resolveThemeWaiter) {
        const list = themeResolversRef.current.get(targetTheme);
        if (list) {
          const remaining = list.filter((fn) => fn !== resolveThemeWaiter);
          if (remaining.length > 0) {
            themeResolversRef.current.set(targetTheme, remaining);
          } else {
            themeResolversRef.current.delete(targetTheme);
          }
        }
      }
    }
  };

  const syncCanvasSize = (forceDispatch = false) => {
    const container = containerRef.current;
    if (!container) return;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const canvas = container.querySelector('canvas');
    if (!canvas) return;

    canvas.style.pointerEvents = 'none';
    if (width <= 0 || height <= 0) return;

    const needsInitialSize = canvas.width === 0 || canvas.height === 0;
    const sizeChanged =
      lastSyncedSizeRef.current.width !== width || lastSyncedSizeRef.current.height !== height;

    if (needsInitialSize) {
      canvas.width = width;
      canvas.height = height;
    }

    if (forceDispatch || needsInitialSize || sizeChanged) {
      lastSyncedSizeRef.current = { width, height };
      if (forceDispatch || needsInitialSize) {
        window.dispatchEvent(new Event('resize'));
      }
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let active = true;
    container.id = 'physics-dice-box';

    // If StrictMode re-ran effect on the exact same container, reuse the existing DiceBox instance
    if (initializedContainerRef.current === container && initPromiseRef.current) {
      const handleResize = () => {
        syncCanvasSize(false);
      };
      window.addEventListener('resize', handleResize);
      initPromiseRef.current.then((box) => {
        if (!active || !box) return;
        diceBoxRef.current = box;
        syncCanvasSize(false);
        setIsReady(true);
        onReadyRef.current?.();
      });
      return () => {
        active = false;
        window.removeEventListener('resize', handleResize);
      };
    }

    initializedContainerRef.current = container;
    settledThemesRef.current.clear();
    prefetchedThemesRef.current.clear();
    themeResolversRef.current.clear();
    lastSyncedSizeRef.current = { width: 0, height: 0 };
    container.innerHTML = '';

    const { assetPath, resolvedOrigin } = resolveAssetConfig();
    const initialOptions = resolveDiceBoxOptions(
      props.initialTheme || 'diceOfRolling',
      props.initialThemeColor
    );
    const uniqueCanvasId = `dice-canvas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const box = new DiceBox({
      container: '#physics-dice-box',
      id: uniqueCanvasId,
      assetPath,
      origin: resolvedOrigin,
      theme: initialOptions.theme,
      ...(initialOptions.themeColor ? { themeColor: initialOptions.themeColor } : {}),
      offscreen: false,
      scale: 14,
      spinForce: 6,
      throwForce: 5,
      gravity: 1,
      mass: 1,
      friction: 0.8,
      restitution: 0,
      linearDamping: 0.5,
      angularDamping: 0.4,
      startingHeight: 8,
      settleTimeout: 5000,
      delay: 10,
      enableShadows: true,
      shadowTransparency: 0.45,
      lightIntensity: 1,
      onThemeConfigLoaded: (themeData: any) => {
        const themeKey = themeData?.theme || themeData?.systemName;
        const tuning = themeKey ? THEME_MATERIAL_ENHANCEMENTS[themeKey] : undefined;
        if (tuning && themeData?.material) {
          Object.assign(themeData.material, tuning);
        }
      },
      onThemeLoaded: (themeData: any) => {
        const themeKey = themeData?.theme || themeData?.id;
        if (!themeKey) return;
        prefetchedThemesRef.current.add(themeKey);
        const waiters = themeResolversRef.current.get(themeKey);
        if (waiters) {
          themeResolversRef.current.delete(themeKey);
          waiters.forEach((resolve) => resolve());
        }
      },
    });

    // Upgrade WebGL texture sampling (8x anisotropic + trilinear) before initScene creates the Engine
    enhanceCanvasWebGLQuality(container);
    // Ensure the created canvas has valid non-zero dimensions before/after init
    syncCanvasSize(false);

    const initPromise = box.init()
      .then(async () => {
        // world.onscreen.js initializes canvas.width/height to undefined (0) and aspect to NaN.
        // Dispatch resize and wait 2 animation frames so DiceBox's rAF-debounced resizeWorld executes.
        syncCanvasSize(true);
        await waitAnimationFrames(2);
        syncCanvasSize(false);
        await waitAnimationFrames(2);

        // Allow ImportMeshAsync for the initial theme to finish registering cloned meshes & themeData
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
        settledThemesRef.current.add(initialOptions.theme);
        prefetchedThemesRef.current.add(initialOptions.theme);

        if (!active) {
          return box;
        }
        diceBoxRef.current = box;
        setIsReady(true);
        onReadyRef.current?.();
        return box;
      })
      .catch((err: any) => {
        console.error('Failed to initialize DiceBox:', err);
        initPromiseRef.current = null;
        initializedContainerRef.current = null;
        return null;
      });

    initPromiseRef.current = initPromise;

    const handleResize = () => {
      syncCanvasSize(false);
    };
    window.addEventListener('resize', handleResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(container);

    return () => {
      active = false;
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!isReady) return;
    if ((navigator as any).connection?.saveData) return;

    // Warm-cache only the compact shared 'default' 2K Blender master pack (used by 13 color materials)
    // and defer heavy specialty themes until actually requested by the user.
    const themesToPreload = ['default'];
    const { assetPath } = resolveAssetConfig();
    let cancelled = false;

    const prefetchThemes = async () => {
      for (const theme of themesToPreload) {
        if (cancelled || prefetchedThemesRef.current.has(theme)) continue;
        prefetchedThemesRef.current.add(theme);
        try {
          const configUrl = `${assetPath}themes/${theme}/theme.config.json`;
          const res = await fetch(configUrl);
          if (res.ok) {
            const config = await res.json();
            const assets: string[] = [];
            const addAsset = (val: any) => {
              if (typeof val === 'string' && val.length > 0) {
                if (!val.startsWith('data:') && val.includes('.')) {
                  assets.push(val);
                }
              } else if (typeof val === 'object' && val !== null) {
                Object.values(val).forEach(addAsset);
              }
            };

            addAsset(config.meshFile);
            addAsset(config.texture);
            addAsset(config.material);
            addAsset(config.bump);
            addAsset(config.colorMap);
            addAsset(config.normalMap);
            addAsset(config.roughnessMap);
            addAsset(config.metalnessMap);

            for (const asset of assets) {
              if (cancelled) break;
              const assetUrl = `${assetPath}themes/${theme}/${asset}`;
              fetch(assetUrl).catch(() => {});
            }
          }
        } catch {
          // Silent fail for prefetch
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    };

    let idleHandle: number | undefined;
    let timerHandle: ReturnType<typeof setTimeout> | undefined;
    if ('requestIdleCallback' in window) {
      idleHandle = (window as any).requestIdleCallback(() => prefetchThemes());
    } else {
      timerHandle = setTimeout(prefetchThemes, 1500);
    }

    return () => {
      cancelled = true;
      if (idleHandle !== undefined && 'cancelIdleCallback' in window) {
        (window as any).cancelIdleCallback(idleHandle);
      }
      if (timerHandle !== undefined) {
        clearTimeout(timerHandle);
      }
    };
  }, [isReady]);

  useImperativeHandle(ref, () => ({
    roll: (notation: DiceNotationInput, themeColor?: string, theme?: string) =>
      enqueueOp(async () => {
        let box = diceBoxRef.current;
        if (!box && initPromiseRef.current) {
          box = await Promise.race([
            initPromiseRef.current,
            new Promise((r) => setTimeout(() => r(null), 6000)),
          ]);
        }
        if (!box) return null;

        syncCanvasSize(false);

        const options = resolveDiceBoxOptions(theme || props.initialTheme || 'diceOfRolling', themeColor);
        await waitForThemeSettle(box, options.theme, options.themeColor);

        const preparedNotation = normalizeNotation(notation);

        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          const rollPromise = box.roll(preparedNotation, options);
          const result = await Promise.race([
            rollPromise,
            new Promise<null>((resolve) => {
              timeoutId = setTimeout(() => {
                console.warn('DiceBox roll timed out after 9500ms, resetting board.');
                try {
                  box.clear();
                } catch {
                  // ignore cleanup errors
                }
                resolve(null);
              }, 9500);
            }),
          ]);
          return result;
        } finally {
          if (timeoutId !== undefined) {
            clearTimeout(timeoutId);
          }
        }
      }),
    clear: () => {
      if (diceBoxRef.current) {
        try {
          diceBoxRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
      }
    },
    updateConfig: (themeColor?: string, theme?: string) =>
      enqueueOp(async () => {
        const box = diceBoxRef.current;
        if (!box) return;
        const options = resolveDiceBoxOptions(theme || props.initialTheme || 'diceOfRolling', themeColor);
        if (settledThemesRef.current.has(options.theme)) {
          await box.updateConfig(options);
          return;
        }
        await waitForThemeSettle(box, options.theme, options.themeColor);
      }),
    isReady,
  }));

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 w-screen h-screen z-40 pointer-events-none mix-blend-normal overflow-hidden"
      style={{ width: '100vw', height: '100vh' }}
    />
  );
});

