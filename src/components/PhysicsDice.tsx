import React, { useEffect, useRef, useImperativeHandle, forwardRef, useState } from 'react';
import DiceBox from '@3d-dice/dice-box';

export type DiceNotationInput =
  | string
  | { sides: string | number; qty?: number }
  | Array<string | { sides: string | number; qty?: number }>;

export type DicePhysicsPreset = 'dice' | 'table';

const PHYSICS_PRESETS: Record<
  DicePhysicsPreset,
  { scale: number; spinForce: number; throwForce: number; startingHeight: number }
> = {
  dice: {
    scale: 14,
    spinForce: 6,
    throwForce: 5,
    startingHeight: 8,
  },
  table: {
    scale: 6.2,
    spinForce: 5.5,
    throwForce: 3.8,
    startingHeight: 6.5,
  },
};

export interface PhysicsDiceRef {
  roll: (
    notation: DiceNotationInput,
    themeColor?: string,
    theme?: string,
    preset?: DicePhysicsPreset
  ) => Promise<any>;
  clear: () => void;
  updateConfig: (themeColor?: string, theme?: string, preset?: DicePhysicsPreset) => Promise<void>;
  isReady: boolean;
}

interface PhysicsDiceProps {
  onReady?: () => void;
  initialTheme?: string;
  initialThemeColor?: string;
  isVisible?: boolean;
  physicsPreset?: DicePhysicsPreset;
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

function configureCanvasWebGLContext(
  container: HTMLElement,
  onContextLost: () => void,
  onContextRestored: () => void
) {
  const canvas = container.querySelector('canvas');
  if (!canvas || (canvas as any).__arcaneWebglConfigured) return;
  (canvas as any).__arcaneWebglConfigured = true;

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

    return originalGetContext(contextId, mergedOptions);
  };

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    onContextLost();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    onContextRestored();
  });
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
  // and the last applied theme + themeColor + physics preset so switches always re-apply cleanly.
  const settledThemesRef = useRef<Set<string>>(new Set());
  const appliedConfigRef = useRef<{
    theme: string;
    themeColor?: string;
    preset: DicePhysicsPreset;
  } | null>(null);
  const prefetchedThemesRef = useRef<Set<string>>(new Set());
  const themeResolversRef = useRef<Map<string, Array<() => void>>>(new Map());
  const opQueueRef = useRef<Promise<any>>(Promise.resolve());
  const activeRollRef = useRef(false);
  const rollEpochRef = useRef(0);
  const lastSyncedSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const contextLostRef = useRef(false);

  const enqueueOp = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = opQueueRef.current.then(fn, fn);
    opQueueRef.current = next.catch(() => undefined);
    return next;
  };

  const waitForThemeSettle = async (
    box: any,
    targetTheme: string,
    themeColor?: string,
    targetPreset: DicePhysicsPreset = 'dice'
  ) => {
    const opts: Record<string, any> = {
      ...resolveDiceBoxOptions(targetTheme, themeColor),
      ...PHYSICS_PRESETS[targetPreset],
    };
    const normalizedTheme = opts.theme as string;
    const normalizedColor = opts.themeColor as string | undefined;

    const alreadySettled = settledThemesRef.current.has(normalizedTheme);
    const sameConfig =
      appliedConfigRef.current?.theme === normalizedTheme &&
      appliedConfigRef.current?.themeColor === normalizedColor &&
      appliedConfigRef.current?.preset === targetPreset;

    if (alreadySettled && sameConfig) {
      return;
    }

    if (alreadySettled) {
      await box.updateConfig(opts);
      await waitAnimationFrames(1);
      appliedConfigRef.current = {
        theme: normalizedTheme,
        themeColor: normalizedColor,
        preset: targetPreset,
      };
      return;
    }

    let resolveThemeWaiter: (() => void) | undefined;
    const themePromise = new Promise<void>((resolve) => {
      resolveThemeWaiter = resolve;
      const list = themeResolversRef.current.get(normalizedTheme) || [];
      list.push(resolve);
      themeResolversRef.current.set(normalizedTheme, list);
    });

    let settleTimeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      await box.updateConfig(opts);

      // In @3d-dice/dice-box@1.1.4, loadTheme awaits Dice.loadModels before firing onThemeLoaded
      await Promise.race([
        themePromise,
        new Promise<void>((resolve) => {
          settleTimeoutId = setTimeout(resolve, 2500);
        }),
      ]);

      await waitAnimationFrames(1);
      settledThemesRef.current.add(normalizedTheme);
      appliedConfigRef.current = {
        theme: normalizedTheme,
        themeColor: normalizedColor,
        preset: targetPreset,
      };
    } finally {
      if (settleTimeoutId !== undefined) {
        clearTimeout(settleTimeoutId);
      }
      if (resolveThemeWaiter) {
        const list = themeResolversRef.current.get(normalizedTheme);
        if (list) {
          const remaining = list.filter((fn) => fn !== resolveThemeWaiter);
          if (remaining.length > 0) {
            themeResolversRef.current.set(normalizedTheme, remaining);
          } else {
            themeResolversRef.current.delete(normalizedTheme);
          }
        }
      }
    }
  };

  const syncCanvasSize = (dispatchResizeIfChanged = false) => {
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

    if (needsInitialSize || sizeChanged) {
      lastSyncedSizeRef.current = { width, height };
      if (dispatchResizeIfChanged || needsInitialSize) {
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
        syncCanvasSize(true);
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
    appliedConfigRef.current = null;
    prefetchedThemesRef.current.clear();
    themeResolversRef.current.clear();
    lastSyncedSizeRef.current = { width: 0, height: 0 };
    contextLostRef.current = false;
    container.innerHTML = '';

    const { assetPath, resolvedOrigin } = resolveAssetConfig();
    const initialOptions = resolveDiceBoxOptions(
      props.initialTheme || 'diceOfRolling',
      props.initialThemeColor
    );
    const uniqueCanvasId = `dice-canvas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const initialPreset: DicePhysicsPreset = props.physicsPreset || 'dice';
    const initialPresetConfig = PHYSICS_PRESETS[initialPreset];

    const box = new DiceBox({
      container: '#physics-dice-box',
      id: uniqueCanvasId,
      assetPath,
      origin: resolvedOrigin,
      theme: initialOptions.theme,
      ...(initialOptions.themeColor ? { themeColor: initialOptions.themeColor } : {}),
      offscreen: false,
      scale: initialPresetConfig.scale,
      spinForce: initialPresetConfig.spinForce,
      throwForce: initialPresetConfig.throwForce,
      gravity: 1,
      mass: 1,
      friction: 0.8,
      restitution: 0,
      linearDamping: 0.5,
      angularDamping: 0.4,
      startingHeight: initialPresetConfig.startingHeight,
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

    configureCanvasWebGLContext(
      container,
      () => {
        contextLostRef.current = true;
        settledThemesRef.current.clear();
        appliedConfigRef.current = null;
      },
      () => {
        contextLostRef.current = false;
        settledThemesRef.current.clear();
        appliedConfigRef.current = null;
        lastSyncedSizeRef.current = { width: 0, height: 0 };
        syncCanvasSize(true);
      }
    );
    // Ensure the created canvas has valid non-zero dimensions before/after init
    syncCanvasSize(false);

    const initPromise = box.init()
      .then(async () => {
        // world.onscreen.js initializes canvas.width/height to undefined (0) and aspect to NaN.
        // Force a clean resizeWorld + 2 frames so Babylon engine matches the viewport.
        lastSyncedSizeRef.current = { width: 0, height: 0 };
        syncCanvasSize(true);
        await waitAnimationFrames(2);
        syncCanvasSize(false);
        await waitAnimationFrames(2);

        // Allow ImportMeshAsync for the initial theme to finish registering cloned meshes & themeData
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
        settledThemesRef.current.add(initialOptions.theme);
        appliedConfigRef.current = {
          theme: initialOptions.theme,
          themeColor: initialOptions.themeColor,
          preset: initialPreset,
        };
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

    const handleWindowResize = () => {
      syncCanvasSize(false);
    };
    const handleObserverResize = () => {
      syncCanvasSize(true);
    };
    window.addEventListener('resize', handleWindowResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleObserverResize) : null;
    resizeObserver?.observe(container);

    return () => {
      active = false;
      window.removeEventListener('resize', handleWindowResize);
      resizeObserver?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!isReady || props.isVisible === false) return;
    syncCanvasSize(true);
  }, [isReady, props.isVisible]);

  useEffect(() => {
    if (!isReady) return;
    const targetPreset: DicePhysicsPreset = props.physicsPreset || 'dice';
    enqueueOp(async () => {
      if (contextLostRef.current || activeRollRef.current) return;
      const box = diceBoxRef.current;
      if (!box) return;
      const currentTheme = appliedConfigRef.current?.theme || props.initialTheme || 'diceOfRolling';
      const currentColor = appliedConfigRef.current?.themeColor ?? props.initialThemeColor;
      await waitForThemeSettle(box, currentTheme, currentColor, targetPreset);
    });
  }, [isReady, props.physicsPreset, props.initialTheme, props.initialThemeColor]);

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
    roll: (
      notation: DiceNotationInput,
      themeColor?: string,
      theme?: string,
      preset?: DicePhysicsPreset
    ) => {
      if (activeRollRef.current || contextLostRef.current) {
        return Promise.resolve(null);
      }
      activeRollRef.current = true;
      const myEpoch = rollEpochRef.current;

      return enqueueOp(async () => {
        try {
          if (contextLostRef.current || rollEpochRef.current !== myEpoch) return null;

          let box = diceBoxRef.current;
          if (!box && initPromiseRef.current) {
            box = await Promise.race([
              initPromiseRef.current,
              new Promise((r) => setTimeout(() => r(null), 6000)),
            ]);
          }
          if (!box || rollEpochRef.current !== myEpoch) return null;

          syncCanvasSize(true);

          const targetPreset: DicePhysicsPreset = preset || props.physicsPreset || 'dice';
          const options = resolveDiceBoxOptions(theme || props.initialTheme || 'diceOfRolling', themeColor);
          await waitForThemeSettle(box, options.theme, options.themeColor, targetPreset);
          if (rollEpochRef.current !== myEpoch) return null;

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
            return rollEpochRef.current === myEpoch ? result : null;
          } finally {
            if (timeoutId !== undefined) {
              clearTimeout(timeoutId);
            }
          }
        } finally {
          if (rollEpochRef.current === myEpoch) {
            activeRollRef.current = false;
          }
        }
      });
    },
    clear: () => {
      rollEpochRef.current += 1;
      activeRollRef.current = false;
      if (diceBoxRef.current) {
        try {
          diceBoxRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
      }
    },
    updateConfig: (themeColor?: string, theme?: string, preset?: DicePhysicsPreset) =>
      enqueueOp(async () => {
        if (contextLostRef.current || activeRollRef.current) return;
        const box = diceBoxRef.current;
        if (!box) return;
        const targetPreset: DicePhysicsPreset = preset || props.physicsPreset || 'dice';
        const options = resolveDiceBoxOptions(theme || props.initialTheme || 'diceOfRolling', themeColor);
        await waitForThemeSettle(box, options.theme, options.themeColor, targetPreset);
      }),
    isReady,
  }));

  const activePreset: DicePhysicsPreset = props.physicsPreset || 'dice';

  return (
    <div
      ref={containerRef}
      data-preset={activePreset}
      className={
        activePreset === 'table'
          ? 'fixed inset-0 w-screen h-screen z-[25] pointer-events-none mix-blend-normal overflow-hidden'
          : 'fixed inset-0 w-screen h-screen z-40 pointer-events-none mix-blend-normal overflow-hidden'
      }
      style={{ width: '100vw', height: '100vh' }}
    />
  );
});

