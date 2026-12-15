import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  History,
  Dices,
  RotateCcw,
  Plus,
  Minus,
  SlidersHorizontal,
  X,
  Palette,
  Image as ImageIcon,
  Upload,
  Trash2,
  Volume2,
  VolumeX,
  Terminal,
  Binary,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  LayoutGrid,
  Feather,
  ChevronRight,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './utils';
import { soundFx } from './utils/soundFx';
import { RollResult, DiceType } from './gameLogic';
import { DiceIcon, DiceMaterial } from './components/DiceIcons';
import { getNarrativeForRoll } from './narrations';
import {
  PhysicsDice,
  type DiceNotationInput,
  type PhysicsDiceRef,
} from './components/PhysicsDice';
import BardicSoundscapes, { useBardicAudio } from './components/BardicSoundscapes';
import ArcaneVault from './components/ArcaneVault';
import A2ABridgeModal from './components/A2ABridgeModal';
import ArcaneTableStudio from './components/ArcaneTableStudio';
import LanguageTogglePill from './components/LanguageTogglePill';
import PWAInstallButton from './components/PWAInstallButton';
import OfflineIndicator from './components/OfflineIndicator';
import {
  L,
  translateBackgroundName,
  translateCheckLabel,
  translateMaterialName,
  translateRollNotation,
  translateTintName,
  useAppLanguage,
} from './i18n';
import type { TableSharedRoll } from './table/types';
import {
  ArcaneTableInternalAgent,
  computeRollAttestation,
  loadCampaignState,
  saveCampaignState,
} from './a2a/internalAgent';
import {
  buildArcaneDiceAgentCard,
  deriveOutcomeTier,
  mergeCampaignState,
  resolveDndSkill,
  type DndCampaignSharedState,
  type DndTableSnapshot,
  type IkolCanvasContextSummary,
  type IkolMapHookSuggestion,
  type InternalAgentAction,
  type PausedEquolTask,
  type UpdateScenePayload,
} from './a2a/dndSchema';
import {
  BG3CartoucheShell,
  BG3KnotworkDivider,
  BG3FateDiamond,
  SigilModifier,
  SigilFate,
  SigilGuidance,
  SigilPool,
} from './components/BG3Frames';

import pixelTavernBg from './assets/images/pixel_tavern_1782917884945.jpg';
import pixelVoidBg from './assets/images/pixel_void_1782917906511.jpg';
import fantasyDragonLairBg from './assets/images/fantasy_dragon_lair_1782917922387.jpg';
import fantasyRuinsBg from './assets/images/fantasy_ruins_1782917939309.jpg';
import pixelDungeonBg from './assets/images/pixel_dungeon_1782917956406.jpg';
import cyberNeonBg from './assets/images/cyber_neon_1782917969801.jpg';
import darkForestBg from './assets/images/dark_forest_1782917984275.jpg';
import underdarkBg from './assets/images/underdark_1782918008872.jpg';
import pixelCrystalCaveBg from './assets/images/pixel_crystal_cave_1782919292811.jpg';
import pixelFloatingIslandBg from './assets/images/pixel_floating_island_1782919307912.jpg';
import pixelCyberStreetBg from './assets/images/pixel_cyber_street_1782919324741.jpg';
import pixelCozyLibraryBg from './assets/images/pixel_cozy_library_1782919338788.jpg';
import pixelWaterfallTempleBg from './assets/images/pixel_waterfall_temple_1782919617924.jpg';
import pixelVolcanoForgeBg from './assets/images/pixel_volcano_forge_1782919639447.jpg';
import pixelSnowyPeakBg from './assets/images/pixel_snowy_peak_1782919863361.jpg';
import pixelCursedSwampBg from './assets/images/pixel_cursed_swamp_1782919880602.jpg';
import pixelDesertOasisBg from './assets/images/pixel_desert_oasis_1782919880602_1782920361362.jpg';
import pixelHauntedMansionBg from './assets/images/pixel_haunted_mansion_1782919880602_1782920377130.jpg';
import pixelUnderwaterRuinsBg from './assets/images/pixel_underwater_ruins_1782921053773.jpg';
import pixelAbyssalDepthsBg from './assets/images/pixel_abyssal_depths_1783176460827.jpg';
import pixelDesertScorchingBg from './assets/images/pixel_desert_scorching_1783176472880.jpg';
import pixelFrozenKeepBg from './assets/images/pixel_frozen_keep_1783176483703.jpg';
import pixelFloatingCitadelBg from './assets/images/pixel_floating_citadel_1783176494927.jpg';
import pixelStarlightAirshipBg from './assets/images/pixel_starlight_airship_1783176509301.jpg';
import pixelSunkenTempleBg from './assets/images/pixel_sunken_temple_1783176519790.jpg';
import pixelChronoTowerBg from './assets/images/pixel_chrono_tower_1783180407728.jpg';
import pixelAlchemyLabBg from './assets/images/pixel_alchemy_lab_1783180420013.jpg';
import pixelFeyCanopyBg from './assets/images/pixel_fey_canopy_1783180429708.jpg';
import pixelMagmaCathedralBg from './assets/images/pixel_magma_cathedral_1783180439493.jpg';
import pixelSkyTempleBg from './assets/images/pixel_sky_temple_1783180601864.jpg';
import pixelCyberArcadeBg from './assets/images/pixel_cyber_arcade_1783180615252.jpg';
import pixelCoralReefBg from './assets/images/pixel_coral_reef_1783180626749.jpg';
import pixelNecroCryptBg from './assets/images/pixel_necro_crypt_1783180641646.jpg';
import discoHarborTavernBg from './assets/images/disco_harbor_tavern_1783183913826.jpg';
import discoRainyStreetBg from './assets/images/disco_rainy_street_1783183924346.jpg';
import discoCoastalRuinsBg from './assets/images/disco_coastal_ruins_1783183935157.jpg';
import discoDetectiveStudyBg from './assets/images/disco_detective_study_1783183945667.jpg';

const BACKGROUNDS = [
  { id: 'disco_harbor', name: 'Disco Harbor Tavern', url: discoHarborTavernBg },
  { id: 'disco_street', name: 'Disco Rainy Street', url: discoRainyStreetBg },
  { id: 'disco_ruins', name: 'Disco Coastal Ruins', url: discoCoastalRuinsBg },
  { id: 'disco_study', name: 'Disco Detective Study', url: discoDetectiveStudyBg },
  { id: 'sky_temple', name: 'Pixel Sky Temple', url: pixelSkyTempleBg },
  { id: 'cyber_arcade', name: 'Pixel Cyberpunk Arcade', url: pixelCyberArcadeBg },
  { id: 'coral_reef', name: 'Pixel Coral Sanctuary', url: pixelCoralReefBg },
  { id: 'necro_crypt', name: 'Pixel Necro Crypt', url: pixelNecroCryptBg },
  { id: 'chrono_tower', name: 'Pixel Chrono Tower', url: pixelChronoTowerBg },
  { id: 'alchemy_lab', name: 'Pixel Alchemy Lab', url: pixelAlchemyLabBg },
  { id: 'fey_canopy', name: 'Pixel Feywood Canopy', url: pixelFeyCanopyBg },
  { id: 'magma_cathedral', name: 'Pixel Magma Cathedral', url: pixelMagmaCathedralBg },
  { id: 'underwater_ruins', name: 'Pixel Underwater Ruins', url: pixelUnderwaterRuinsBg },
  { id: 'desert_oasis', name: 'Pixel Desert Oasis', url: pixelDesertOasisBg },
  { id: 'haunted_mansion', name: 'Pixel Haunted Mansion', url: pixelHauntedMansionBg },
  { id: 'snowy_peak', name: 'Pixel Snowy Peak', url: pixelSnowyPeakBg },
  { id: 'cursed_swamp', name: 'Pixel Cursed Swamp', url: pixelCursedSwampBg },
  { id: 'temple_falls', name: 'Pixel Waterfall Temple', url: pixelWaterfallTempleBg },
  { id: 'forge', name: 'Pixel Dwarven Forge', url: pixelVolcanoForgeBg },
  { id: 'crystal', name: 'Pixel Crystal Cave', url: pixelCrystalCaveBg },
  { id: 'floating', name: 'Pixel Floating Island', url: pixelFloatingIslandBg },
  { id: 'cyber', name: 'Pixel Cyber Street', url: pixelCyberStreetBg },
  { id: 'library', name: 'Pixel Cozy Library', url: pixelCozyLibraryBg },
  { id: 'tavern', name: 'Pixel Tavern Hearth', url: pixelTavernBg },
  { id: 'dungeon', name: 'Pixel Dungeon Corridor', url: pixelDungeonBg },
  { id: 'void', name: 'Astral Void Nebula', url: pixelVoidBg },
  { id: 'dragon', name: "Dragon's Lair", url: fantasyDragonLairBg },
  { id: 'ruins', name: 'Overgrown Fantasy Ruins', url: fantasyRuinsBg },
  { id: 'neon', name: 'Cyberpunk Neon Sanctum', url: cyberNeonBg },
  { id: 'forest', name: 'Elven Dark Forest', url: darkForestBg },
  { id: 'underdark', name: 'Glowing Underdark Caverns', url: underdarkBg },
  { id: 'abyss', name: 'Pixel Abyssal Depths', url: pixelAbyssalDepthsBg },
  { id: 'desert', name: 'Pixel Scorching Sands', url: pixelDesertScorchingBg },
  { id: 'frozen', name: 'Pixel Frozen Keep', url: pixelFrozenKeepBg },
  { id: 'citadel', name: 'Pixel Floating Citadel', url: pixelFloatingCitadelBg },
  { id: 'ship', name: 'Pixel Starlight Airship', url: pixelStarlightAirshipBg },
  { id: 'temple', name: 'Pixel Sunken Temple', url: pixelSunkenTempleBg },
];

const BACKGROUND_TINTS = [
  { id: 'slate', name: 'Obsidian Slate', class: 'from-slate-950/90 via-slate-950/50 to-slate-950/15', bgClass: 'bg-slate-950' },
  { id: 'indigo', name: 'Astral Indigo', class: 'from-indigo-950/90 via-indigo-950/50 to-indigo-950/15', bgClass: 'bg-indigo-950' },
  { id: 'rose', name: 'Crimson Velvet', class: 'from-rose-950/90 via-rose-950/50 to-rose-950/15', bgClass: 'bg-rose-950' },
  { id: 'emerald', name: 'Sylvan Emerald', class: 'from-emerald-950/90 via-emerald-950/50 to-emerald-950/15', bgClass: 'bg-emerald-950' },
  { id: 'purple', name: 'Shadowweave', class: 'from-[#140e24]/90 via-[#140e24]/50 to-[#140e24]/15', bgClass: 'bg-[#120d20]' },
  { id: 'none', name: 'Natural Glass', class: 'from-black/65 via-black/25 to-transparent', bgClass: 'bg-black' },
];

const MATERIALS: { id: DiceMaterial; name: string; color: string; hex: string; theme: string }[] = [
  { id: 'prismatic', name: 'Prismatic Rainbow', color: 'bg-gradient-to-r from-red-500 via-green-500 to-blue-500', hex: '#ffffff', theme: 'default' },
  { id: 'slate', name: 'Iron Slate', color: 'bg-slate-500', hex: '#475569', theme: 'default' },
  { id: 'gold', name: 'Divine Gold', color: 'bg-yellow-500', hex: '#dfb15b', theme: 'default' },
  { id: 'ruby', name: 'Blood Ruby', color: 'bg-red-600', hex: '#b22222', theme: 'default' },
  { id: 'emerald', name: 'Fey Emerald', color: 'bg-emerald-500', hex: '#1b4d3e', theme: 'default' },
  { id: 'amethyst', name: 'Void Amethyst', color: 'bg-purple-600', hex: '#5d3fd3', theme: 'default' },
  { id: 'rock', name: 'Ancient Granite', color: 'bg-zinc-500', hex: '#708090', theme: 'rock' },
  { id: 'sapphire', name: 'Celestial Sapphire', color: 'bg-blue-600', hex: '#0f52ba', theme: 'default' },
  { id: 'bronze', name: 'Weathered Bronze', color: 'bg-amber-600', hex: '#ca8a04', theme: 'default' },
  { id: 'silver', name: 'Astral Silver', color: 'bg-slate-300', hex: '#cbd5e1', theme: 'default' },
  { id: 'obsidian', name: 'Void Obsidian', color: 'bg-stone-900', hex: '#111827', theme: 'default' },
  { id: 'rust', name: 'Rusted Iron', color: 'bg-amber-700', hex: '#b5511b', theme: 'rust' },
  { id: 'wooden', name: 'Ancient Wood', color: 'bg-amber-900', hex: '#8b5a2b', theme: 'wooden' },
  { id: 'gemstone', name: 'Teal Gemstone', color: 'bg-teal-600', hex: '#0d9488', theme: 'gemstone' },
  { id: 'marble', name: 'Marble Amethyst', color: 'bg-fuchsia-700', hex: '#9333ea', theme: 'gemstoneMarble' },
  { id: 'metal_bg', name: 'Lagoon Metal', color: 'bg-cyan-700', hex: '#0e7490', theme: 'blueGreenMetal' },
  { id: 'smooth', name: 'Rose Smooth', color: 'bg-rose-500', hex: '#f43f5e', theme: 'smooth' },
  { id: 'smooth_pip', name: 'Emerald Smooth Pip', color: 'bg-emerald-500', hex: '#10b981', theme: 'smooth-pip' },
  { id: 'rolling', name: 'Gold-Flecked Rolling', color: 'bg-yellow-600', hex: '#eab308', theme: 'diceOfRolling' },
  { id: 'holyc', name: 'HolyC Divine', color: 'bg-amber-300', hex: '#f59e0b', theme: 'default' },
  { id: 'zig', name: 'Zig Safe Metal', color: 'bg-orange-500', hex: '#ea580c', theme: 'default' },
  { id: 'cobol', name: 'COBOL Punchcard', color: 'bg-emerald-600', hex: '#22c55e', theme: 'default' },
];

const CHECK_PRESETS = [
  'Charisma',
  'Arcana',
  'Persuasion',
  'Perception',
  'Stealth',
  'Investigation',
  'Saving Throw',
];

const DICE_TYPES: DiceType[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

function createRollId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `roll_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const { lang, isFa } = useAppLanguage();
  const bardicPlayer = useBardicAudio();
  const [workspaceMode, setWorkspaceMode] = useState<'dice' | 'table'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mode') === 'table' || params.has('code') || params.has('room')) {
        return 'table';
      }
    }
    return 'dice';
  });
  const [history, setHistory] = useState<RollResult[]>([]);
  const [isRolling, setIsRolling] = useState(false);
  const [currentRoll, setCurrentRoll] = useState<RollResult | null>(null);
  const [activeDice, setActiveDice] = useState<DiceType>('d20');
  const [narration, setNarration] = useState('');
  const [modifier, setModifier] = useState(0);
  const [advantageMode, setAdvantageMode] = useState<'advantage' | 'disadvantage' | 'none'>('none');
  const [isGuidanceActive, setIsGuidanceActive] = useState(false);
  const [dcEnabled, setDcEnabled] = useState(true);
  const [dcValue, setDcValue] = useState(15);
  const [checkIndex, setCheckIndex] = useState(0);
  const [customCheckLabel, setCustomCheckLabel] = useState<string | null>(null);
  const [isCheckMenuOpen, setIsCheckMenuOpen] = useState(false);
  const [isMultiMode, setIsMultiMode] = useState(false);
  const [selectedPool, setSelectedPool] = useState<Record<DiceType, number>>({});
  const [lastRollWasPool, setLastRollWasPool] = useState(false);
  const [isDockHighlighted, setIsDockHighlighted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('arcane_dice_sound_fx');
    return saved === null ? true : saved === 'true';
  });

  interface CustomBg {
    id: string;
    name: string;
    url: string;
  }

  const [bgImage, setBgImage] = useState(() => {
    const saved = localStorage.getItem('arcane_dice_bg_image');
    if (saved) return saved;
    return BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)].url;
  });

  const [customBgs, setCustomBgs] = useState<CustomBg[]>(() => {
    try {
      const saved = localStorage.getItem('arcane_dice_custom_bgs');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed)
        ? parsed.filter((bg): bg is CustomBg => Boolean(bg && typeof bg.id === 'string' && typeof bg.url === 'string'))
        : [];
    } catch {
      return [];
    }
  });

  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const handleBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadNotice(L(lang, 'Please choose a valid image or GIF file.', 'یه فایل عکس یا GIF معتبر انتخاب کن.'));
      return;
    }
    setUploadNotice(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      if (typeof dataUrl !== 'string') {
        setUploadNotice(L(lang, 'Could not read the selected image.', 'متأسفانه نتونستیم این عکس رو بخونیم.'));
        return;
      }
      const newBg: CustomBg = {
        id: `custom_${Date.now()}`,
        name: file.name.substring(0, file.name.lastIndexOf('.')) || file.name,
        url: dataUrl,
      };
      setCustomBgs((prev) => {
        const updated = [newBg, ...prev];
        try {
          localStorage.setItem('arcane_dice_custom_bgs', JSON.stringify(updated));
        } catch {
          setUploadNotice(L(lang, 'Saved for this session (browser storage quota exceeded).', 'فقط برای همین نشست ذخیره شد (حافظه مرورگر پر شده).'));
        }
        return updated;
      });
      setBgImage(newBg.url);
      try {
        localStorage.setItem('arcane_dice_bg_image', newBg.url);
      } catch {
        // Ignore storage quota error on active bg URL
      }
    };
    reader.onerror = () => {
      setUploadNotice(L(lang, 'Failed to load the selected image file.', 'بارگذاری این عکس انجام نشد، یه بار دیگه امتحان کن.'));
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteCustomBg = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    soundFx.click(soundEnabled);
    const updated = customBgs.filter((bg) => bg.id !== id);
    setCustomBgs(updated);

    const deletedBg = customBgs.find((bg) => bg.id === id);
    if (deletedBg && bgImage === deletedBg.url) {
      const randomDefault = BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)].url;
      setBgImage(randomDefault);
      try {
        localStorage.setItem('arcane_dice_bg_image', randomDefault);
      } catch {
        // Ignore storage error
      }
    }

    try {
      localStorage.setItem('arcane_dice_custom_bgs', JSON.stringify(updated));
    } catch (err) {
      console.error('Failed to update custom backgrounds in localStorage', err);
    }
  };

  const [material, setMaterial] = useState<DiceMaterial>(() => {
    try {
      const saved = localStorage.getItem('arcane_dice_material') as DiceMaterial | null;
      if (saved && MATERIALS.some((m) => m.id === saved)) {
        return saved;
      }
    } catch {
      // Ignore storage error
    }
    return 'rolling';
  });
  const [bgOpacity, setBgOpacity] = useState<number>(() => {
    const saved = localStorage.getItem('arcane_dice_bg_opacity');
    const parsed = saved ? parseFloat(saved) : NaN;
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.58;
  });
  const [bgTint, setBgTint] = useState(() => {
    const saved = localStorage.getItem('arcane_dice_bg_tint');
    return saved && BACKGROUND_TINTS.some((t) => t.id === saved) ? saved : 'purple';
  });

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [isA2ABridgeOpen, setIsA2ABridgeOpen] = useState(false);
  const [isPhysicsReady, setIsPhysicsReady] = useState(false);
  const [campaignState, setCampaignState] = useState<DndCampaignSharedState>(() =>
    loadCampaignState()
  );
  const [pausedEquolTask, setPausedEquolTask] = useState<PausedEquolTask | null>(null);
  const [canvasContext, setCanvasContext] = useState<IkolCanvasContextSummary | undefined>(
    undefined
  );
  const [pendingIkolPin, setPendingIkolPin] = useState<IkolMapHookSuggestion | null>(null);
  const [pendingIkolPrompt, setPendingIkolPrompt] = useState<{
    id: string;
    query: string;
    mode: 'story_continue' | 'party_decision' | 'npc_voice' | 'table_ruling';
  } | null>(null);

  const handleConsumePendingIkolPin = useCallback(() => {
    setPendingIkolPin(null);
  }, []);

  const handleConsumePendingIkolPrompt = useCallback(() => {
    setPendingIkolPrompt(null);
  }, []);

  const handleAskIkolFromTable = useCallback(
    (payload: {
      query: string;
      mode: 'story_continue' | 'party_decision' | 'npc_voice' | 'table_ruling';
    }) => {
      setPendingIkolPrompt({
        id: `ikol_turn_${Date.now()}`,
        query: payload.query,
        mode: payload.mode,
      });
      setIsA2ABridgeOpen(true);
    },
    []
  );

  useEffect(() => {
    saveCampaignState(campaignState);
  }, [campaignState]);

  const [shouldShake, setShouldShake] = useState(false);
  const [particles, setParticles] = useState<
    {
      id: number;
      color: string;
      size: number;
      duration: number;
      delay: number;
      angle: number;
      speed: number;
    }[]
  >([]);

  const resultTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const particleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearEffectTimers = useCallback(() => {
    if (shakeTimerRef.current !== null) {
      clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    if (particleTimerRef.current !== null) {
      clearTimeout(particleTimerRef.current);
      particleTimerRef.current = null;
    }
  }, []);

  const triggerDockHighlight = useCallback(() => {
    setIsDockHighlighted(true);
    if (dockPulseTimerRef.current !== null) {
      clearTimeout(dockPulseTimerRef.current);
    }
    dockPulseTimerRef.current = setTimeout(() => {
      setIsDockHighlighted(false);
      dockPulseTimerRef.current = null;
    }, 650);
  }, []);

  useEffect(() => {
    return () => {
      if (resultTimerRef.current !== null) clearTimeout(resultTimerRef.current);
      if (dockPulseTimerRef.current !== null) clearTimeout(dockPulseTimerRef.current);
      clearEffectTimers();
    };
  }, [clearEffectTimers]);

  const triggerCriticalEffects = () => {
    clearEffectTimers();
    setShouldShake(true);
    shakeTimerRef.current = setTimeout(() => {
      setShouldShake(false);
      shakeTimerRef.current = null;
    }, 500);

    const colors = ['#fbbf24', '#f59e0b', '#d97706', '#eab308', '#fffbeb', '#dfb15b'];
    const newParticles = Array.from({ length: 65 }).map((_, i) => ({
      id: Date.now() + i + Math.random(),
      color: colors[Math.floor(Math.random() * colors.length)],
      size: 6 + Math.random() * 12,
      duration: 1.2 + Math.random() * 1.8,
      delay: Math.random() * 0.15,
      angle: Math.random() * Math.PI * 2,
      speed: 3 + Math.random() * 9,
    }));
    setParticles(newParticles);
    particleTimerRef.current = setTimeout(() => {
      setParticles([]);
      particleTimerRef.current = null;
    }, 3200);
  };

  const physicsDiceRef = useRef<PhysicsDiceRef>(null);
  const rollAttemptIdRef = useRef(0);
  const isRollingRef = useRef(false);
  const tableRollLockRef = useRef(false);
  const [rainbowColor, setRainbowColor] = useState('#ff3366');
  const materialRef = useRef(material);
  materialRef.current = material;
  const rainbowColorRef = useRef(rainbowColor);
  rainbowColorRef.current = rainbowColor;

  useEffect(() => {
    try {
      localStorage.setItem('arcane_dice_material', material);
    } catch {
      // Ignore storage error
    }
  }, [material]);

  useEffect(() => {
    if (
      material !== 'prismatic' ||
      workspaceMode !== 'dice' ||
      isRolling ||
      isSettingsOpen ||
      isVaultOpen ||
      isA2ABridgeOpen ||
      isHistoryOpen
    ) {
      return;
    }
    const colors = MATERIALS.filter((m) => m.id !== 'prismatic').map((m) => m.hex);
    let idx = 0;
    const interval = setInterval(() => {
      idx = (idx + 1) % colors.length;
      setRainbowColor(colors[idx]);
    }, 1500);
    return () => clearInterval(interval);
  }, [
    material,
    workspaceMode,
    isRolling,
    isSettingsOpen,
    isVaultOpen,
    isA2ABridgeOpen,
    isHistoryOpen,
  ]);

  const initialMaterialConfig = MATERIALS.find((m) => m.id === material) || MATERIALS[0];
  const initialDiceConfigRef = useRef<{ theme: string; hex: string }>({
    theme: initialMaterialConfig.theme,
    hex: initialMaterialConfig.hex,
  });
  const lastAppliedConfigRef = useRef<{ theme: string; hex: string } | null>({
    theme: initialMaterialConfig.theme,
    hex: initialMaterialConfig.hex,
  });

  useEffect(() => {
    if (!isPhysicsReady || !physicsDiceRef.current || isRolling) return;
    const selectedMaterial = MATERIALS.find((m) => m.id === material) || MATERIALS[0];
    const targetHex = material === 'prismatic' ? rainbowColor : selectedMaterial.hex;
    const targetPreset = workspaceMode === 'table' ? 'table' : 'dice';
    const last = lastAppliedConfigRef.current;
    if (last && last.theme === selectedMaterial.theme && last.hex === targetHex) {
      return;
    }
    lastAppliedConfigRef.current = { theme: selectedMaterial.theme, hex: targetHex };
    physicsDiceRef.current.updateConfig(targetHex, selectedMaterial.theme, targetPreset);
  }, [material, rainbowColor, isPhysicsReady, isRolling, workspaceMode]);

  useEffect(() => {
    const saved = localStorage.getItem('arcane_dice_history');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setHistory(parsed);
        }
      } catch {
        console.error('Failed to parse history');
      }
    }
  }, []);

  const saveHistory = (updater: RollResult[] | ((prev: RollResult[]) => RollResult[])) => {
    setHistory((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        localStorage.setItem('arcane_dice_history', JSON.stringify(next.slice(0, 20)));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const clearHistory = () => {
    soundFx.click(soundEnabled);
    setHistory([]);
    localStorage.setItem('arcane_dice_history', JSON.stringify([]));
  };

  const seenTableRollIdsRef = useRef<Set<string>>(new Set());
  const handleTableRollReceived = useCallback((shared: TableSharedRoll) => {
    if (!shared || !shared.id || seenTableRollIdsRef.current.has(shared.id)) return;
    seenTableRollIdsRef.current.add(shared.id);

    const notationStr = String(shared.notation || '1d20');
    const dieMatch = /(\d*)d(\d+)/i.exec(notationStr);
    const parsedSides = dieMatch ? parseInt(dieMatch[2], 10) || 20 : 20;
    const primaryDiceType = (
      DICE_TYPES.includes(`d${parsedSides}` as DiceType) ? `d${parsedSides}` : 'd20'
    ) as DiceType;

    const modMatches = notationStr.replace(/\d*d\d+/gi, '').match(/[+-]\s*\d+/g);
    const parsedModifier = modMatches
      ? modMatches.reduce((acc, m) => acc + parseInt(m.replace(/\s+/g, ''), 10), 0)
      : 0;

    const rollsArr = Array.isArray(shared.rolls) && shared.rolls.length > 0 ? shared.rolls : [shared.total];
    const rollResult: RollResult = {
      id: shared.id,
      timestamp: shared.timestamp || Date.now(),
      notation: notationStr,
      total: shared.total,
      rolls: rollsArr,
      modifier: parsedModifier,
      diceType: primaryDiceType,
      isCriticalSuccess: shared.isCriticalSuccess,
      isCriticalFailure: shared.isCriticalFailure,
      advantageMode: 'none',
      allDiceRolls: rollsArr.map((v) => ({ type: primaryDiceType, value: v })),
      dcTarget: shared.dcTarget ?? null,
      dcPassed: shared.dcPassed,
      checkLabel: `${shared.senderName} · ${shared.checkLabel || 'Table Roll'}`,
    };

    setCurrentRoll(rollResult);
    setLastRollWasPool(rollsArr.length > 1);
    setNarration(getNarrativeForRoll(rollsArr[0] ?? shared.total, parsedSides));
    saveHistory((prev) => [rollResult, ...prev.filter((r) => r.id !== rollResult.id)].slice(0, 20));
  }, []);

  const handleRoll = async (singleDiceType?: DiceType, count: number = 1) => {
    if (isRollingRef.current) return;
    isRollingRef.current = true;

    const attemptId = ++rollAttemptIdRef.current;
    if (resultTimerRef.current !== null) {
      clearTimeout(resultTimerRef.current);
      resultTimerRef.current = null;
    }
    clearEffectTimers();
    setShouldShake(false);
    setParticles([]);
    setIsCheckMenuOpen(false);

    setCurrentRoll(null);
    setIsRolling(true);
    setNarration('');
    soundFx.rollStart(soundEnabled);

    const isPoolRoll = isMultiMode && !singleDiceType;
    const applyGuidance = isGuidanceActive;
    const activeDc = dcEnabled ? dcValue : null;
    const activeCheckLabel = customCheckLabel || CHECK_PRESETS[checkIndex];

    try {
      const selectedMaterial = MATERIALS.find((m) => m.id === material) || MATERIALS[0];

      let notation: string | string[] = '';
      let expectedD100Pairs = 0;

      if (isPoolRoll) {
        const poolMap: Record<string, number> = {};
        (Object.entries(selectedPool) as [DiceType, number][])
          .filter(([_, poolCount]) => poolCount > 0)
          .forEach(([type, poolCount]) => {
            if (type === 'd100') {
              expectedD100Pairs += poolCount;
            }
            poolMap[type] = (poolMap[type] || 0) + poolCount;
          });
        if (Object.keys(poolMap).length === 0) {
          if (rollAttemptIdRef.current === attemptId) {
            isRollingRef.current = false;
            setIsRolling(false);
          }
          return;
        }
        if (applyGuidance) {
          poolMap.d4 = (poolMap.d4 || 0) + 1;
        }
        notation = Object.entries(poolMap).map(([type, qty]) => `${qty}${type}`);
      } else {
        const diceType = singleDiceType || activeDice;
        const isAdvantageRoll = advantageMode === 'advantage';
        const isDisadvantageRoll = advantageMode === 'disadvantage';
        const actualCount = isAdvantageRoll || isDisadvantageRoll ? 2 : count;

        if (diceType === 'd100') {
          expectedD100Pairs = actualCount;
        }
        if (applyGuidance) {
          if (diceType === 'd4') {
            notation = `${actualCount + 1}d4`;
          } else {
            notation = [`${actualCount}${diceType}`, '1d4'];
          }
        } else {
          notation = `${actualCount}${diceType}`;
        }
        setActiveDice(diceType);
      }

      if (!notation || (Array.isArray(notation) && notation.length === 0)) {
        if (rollAttemptIdRef.current === attemptId) {
          isRollingRef.current = false;
          setIsRolling(false);
        }
        return;
      }

      let result = null;
      if (physicsDiceRef.current) {
        try {
          const targetHex = material === 'prismatic' ? rainbowColor : selectedMaterial.hex;
          result = await physicsDiceRef.current.roll(notation, targetHex, selectedMaterial.theme);
        } catch (rollErr) {
          console.warn('3D physics roll failed, falling back to math:', rollErr);
          result = null;
        }
      }

      if (rollAttemptIdRef.current !== attemptId) {
        return;
      }

      const parsePhysicsBoxResult = (
        boxResult: any,
        d100PairExpected: number
      ): { rawRolls: { type: DiceType; value: number }[]; parsedRolls: { type: DiceType; value: number }[] } => {
        const rawRolls: { type: DiceType; value: number }[] = [];

        if (boxResult && Array.isArray(boxResult)) {
          boxResult.forEach((group: any) => {
            if (group) {
              let typeStr = '';
              if (group.dieType) {
                typeStr = group.dieType.toLowerCase();
              } else if (group.sides) {
                const sidesStr = String(group.sides).toLowerCase();
                typeStr = sidesStr.startsWith('d') ? sidesStr : `d${sidesStr}`;
              } else {
                typeStr = 'd20';
              }
              const groupType = typeStr as DiceType;
              const rollsList = Array.isArray(group.rolls)
                ? group.rolls
                : group.value !== undefined
                ? [{ value: group.value }]
                : [];

              rollsList.forEach((r: any) => {
                rawRolls.push({
                  type: groupType,
                  value: Number(r.value),
                });
              });
            }
          });
        }

        const parsed: { type: DiceType; value: number }[] = [];
        if (rawRolls.length > 0) {
          if (d100PairExpected > 0) {
            const d100Tens: number[] = [];
            const d10Ones: number[] = [];
            const otherDice: { type: DiceType; value: number }[] = [];

            rawRolls.forEach((r) => {
              if (r.type === 'd100') {
                d100Tens.push(r.value);
              } else if (r.type === 'd10') {
                d10Ones.push(r.value);
              } else {
                otherDice.push(r);
              }
            });

            const pairCount = Math.min(d100PairExpected, d100Tens.length);
            for (let i = 0; i < pairCount; i++) {
              const rawTens = d100Tens[i];
              const tens = rawTens === 100 ? 0 : rawTens;
              const rawOnes = i < d10Ones.length ? d10Ones[i] : 0;
              const ones = rawOnes === 10 ? 0 : rawOnes;
              const combined = tens + ones;
              const pct = combined === 0 ? 100 : Math.min(100, Math.max(1, combined));
              parsed.push({ type: 'd100', value: pct });
            }

            for (let i = pairCount; i < d10Ones.length; i++) {
              const val = d10Ones[i] === 0 ? 10 : d10Ones[i];
              parsed.push({ type: 'd10', value: val });
            }

            otherDice.forEach((r) => {
              parsed.push(r);
            });
          } else {
            rawRolls.forEach((r) => {
              const normalizedVal = r.type === 'd10' && r.value === 0 ? 10 : r.value;
              parsed.push({ type: r.type, value: normalizedVal });
            });
          }
        }

        return { rawRolls, parsedRolls: parsed };
      };

      const { rawRolls, parsedRolls: extractedRolls } = parsePhysicsBoxResult(
        result,
        expectedD100Pairs
      );
      let parsedRolls = extractedRolls;

      if (parsedRolls.length === 0) {
        if (isPoolRoll) {
          (Object.entries(selectedPool) as [DiceType, number][]).forEach(([type, c]) => {
            const sides = parseInt(type.substring(1), 10);
            for (let i = 0; i < c; i++) {
              const val = Math.floor(Math.random() * sides) + 1;
              parsedRolls.push({ type, value: val });
            }
          });
          if (applyGuidance) {
            const gVal = Math.floor(Math.random() * 4) + 1;
            parsedRolls.push({ type: 'd4', value: gVal });
          }
        } else {
          const dt = singleDiceType || activeDice;
          const sides = parseInt(dt.substring(1), 10);
          const isAdvantageRoll = advantageMode === 'advantage';
          const isDisadvantageRoll = advantageMode === 'disadvantage';
          const actualCount = isAdvantageRoll || isDisadvantageRoll ? 2 : count;

          for (let i = 0; i < actualCount; i++) {
            const val = Math.floor(Math.random() * sides) + 1;
            parsedRolls.push({ type: dt, value: val });
          }
          if (applyGuidance) {
            const gVal = Math.floor(Math.random() * 4) + 1;
            parsedRolls.push({ type: 'd4', value: gVal });
          }
        }
      }

      // Extract Guidance (+1d4) cleanly from parsedRolls if Guidance was active
      let guidanceValue = 0;
      let primaryRolls = parsedRolls;
      if (applyGuidance) {
        const gIdx = parsedRolls.map((r) => r.type).lastIndexOf('d4');
        if (gIdx !== -1) {
          guidanceValue = parsedRolls[gIdx].value;
          primaryRolls = parsedRolls.filter((_, idx) => idx !== gIdx);
        }
      }

      const primarySum = primaryRolls.reduce((sum, r) => sum + r.value, 0);
      let rolledValue = primarySum;
      let finalTotal = primarySum + modifier + guidanceValue;
      let isCriticalSuccess = false;
      let isCriticalFailure = false;
      let displayNotation = '';
      let activeMode: 'advantage' | 'disadvantage' | 'none' = 'none';

      if (!isPoolRoll) {
        const dt = singleDiceType || activeDice;
        const rollsOnly = primaryRolls.map((r) => r.value);
        const isAdvantageRoll = advantageMode === 'advantage';
        const isDisadvantageRoll = advantageMode === 'disadvantage';
        activeMode = isAdvantageRoll || isDisadvantageRoll ? advantageMode : 'none';

        if (activeMode === 'advantage' && rollsOnly.length >= 2) {
          rolledValue = Math.max(...rollsOnly);
        } else if (activeMode === 'disadvantage' && rollsOnly.length >= 2) {
          rolledValue = Math.min(...rollsOnly);
        } else {
          rolledValue = rollsOnly[0] ?? primarySum;
        }

        finalTotal = rolledValue + modifier + guidanceValue;
        isCriticalSuccess = dt === 'd20' && rolledValue === 20;
        isCriticalFailure = dt === 'd20' && rolledValue === 1;

        displayNotation = `${count}${dt}`;
        if (activeMode === 'advantage') displayNotation = `${dt} (Adv)`;
        else if (activeMode === 'disadvantage') displayNotation = `${dt} (Dis)`;
      } else {
        displayNotation = (Object.entries(selectedPool) as [DiceType, number][])
          .filter(([_, poolCount]) => poolCount > 0)
          .map(([type, poolCount]) => `${poolCount}${type}`)
          .join(' + ');
      }

      const sidesOfFirst = parseInt(primaryRolls[0]?.type.substring(1) || '20', 10);
      const dcPassed =
        activeDc !== null
          ? isCriticalSuccess
            ? true
            : isCriticalFailure
            ? false
            : finalTotal >= activeDc
          : undefined;

      const notationSuffix = [
        applyGuidance ? '+ 1d4' : '',
        modifier > 0 ? `+ ${modifier}` : modifier < 0 ? `- ${Math.abs(modifier)}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const rollBase: RollResult = {
        id: createRollId(),
        timestamp: Date.now(),
        diceType: isPoolRoll ? primaryRolls[0]?.type || 'd20' : singleDiceType || activeDice,
        modifier,
        notation: notationSuffix ? `${displayNotation} ${notationSuffix}` : displayNotation,
        rolls: primaryRolls.map((r) => r.value),
        total: finalTotal,
        isCriticalSuccess,
        isCriticalFailure,
        advantageMode: activeMode,
        allDiceRolls: primaryRolls,
        guidanceValue: applyGuidance ? guidanceValue : undefined,
        dcTarget: activeDc,
        dcPassed,
        checkLabel: activeDc !== null ? activeCheckLabel : undefined,
      };

      const rollSource: '3d-physics' | 'math-fallback' =
        result && rawRolls.length > 0 ? '3d-physics' : 'math-fallback';
      const attestation = await computeRollAttestation(rollBase, rollSource);
      if (rollAttemptIdRef.current !== attemptId) return;

      const rollData: RollResult = {
        ...rollBase,
        attestation,
      };

      const showDelay = result ? 600 : 200;

      resultTimerRef.current = setTimeout(() => {
        resultTimerRef.current = null;
        if (rollAttemptIdRef.current !== attemptId) return;
        setCurrentRoll(rollData);
        saveHistory((prev) => [rollData, ...prev]);
        setLastRollWasPool(isPoolRoll);

        if (isPoolRoll) {
          const maxPossible = primaryRolls.reduce(
            (sum, r) => sum + parseInt(r.type.substring(1), 10),
            0
          );
          setNarration(getNarrativeForRoll(primarySum, maxPossible, lang));
        } else {
          setNarration(getNarrativeForRoll(rolledValue, sidesOfFirst, lang));
        }
        setIsRolling(false);
        isRollingRef.current = false;

        if (rollData.isCriticalSuccess) {
          soundFx.criticalSuccess(soundEnabled);
          triggerCriticalEffects();
        } else if (rollData.isCriticalFailure) {
          soundFx.criticalFailure(soundEnabled);
        } else if (rollData.dcPassed === true) {
          soundFx.success(soundEnabled);
        } else if (rollData.dcPassed === false) {
          soundFx.failure(soundEnabled);
        }
      }, showDelay);
    } catch (err) {
      console.error('Roll failed:', err);
      if (rollAttemptIdRef.current === attemptId) {
        isRollingRef.current = false;
        setIsRolling(false);
      }
    }
  };

  const handleClear = () => {
    rollAttemptIdRef.current += 1;
    isRollingRef.current = false;
    if (resultTimerRef.current !== null) {
      clearTimeout(resultTimerRef.current);
      resultTimerRef.current = null;
    }
    setIsRolling(false);
    clearEffectTimers();
    setShouldShake(false);
    setParticles([]);
    if (physicsDiceRef.current) {
      physicsDiceRef.current.clear();
    }
    setCurrentRoll(null);
    setNarration('');
  };

  const handleBackgroundClick = (e: React.MouseEvent) => {
    setIsCheckMenuOpen(false);
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('.bg3-deck') ||
      target.closest('.settings-modal') ||
      target.closest('.history-modal') ||
      target.closest('.interactive-card') ||
      target.closest('header') ||
      target.closest('footer')
    ) {
      return;
    }
    handleClear();
  };

  const handleMainStageClick = (e: React.MouseEvent) => {
    setIsCheckMenuOpen(false);
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('.result-card') ||
      target.closest('.bg3-deck') ||
      target.closest('.interactive-card')
    ) {
      return;
    }
    e.stopPropagation();
    if (isRollingRef.current || isRolling) return;
    if (currentRoll) {
      handleClear();
      return;
    }
    if (isMultiMode) {
      const poolTotal = (Object.values(selectedPool) as number[]).reduce((a, b) => a + b, 0);
      if (poolTotal > 0) {
        handleRoll();
      } else {
        soundFx.click(soundEnabled);
        triggerDockHighlight();
      }
      return;
    }
    handleRoll(activeDice);
  };

  // Global keyboard shortcuts: Escape closes active popover/drawer; Space triggers roll on stage
  const handleRollRef = useRef(handleRoll);
  handleRollRef.current = handleRoll;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCheckMenuOpen) {
          setIsCheckMenuOpen(false);
          return;
        }
        if (isHistoryOpen) {
          setIsHistoryOpen(false);
          return;
        }
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
          return;
        }
        return;
      }

      if (
        workspaceMode === 'dice' &&
        e.code === 'Space' &&
        !e.repeat &&
        !isVaultOpen &&
        !isA2ABridgeOpen &&
        !isHistoryOpen &&
        !isSettingsOpen &&
        !isCheckMenuOpen
      ) {
        const activeEl = document.activeElement as HTMLElement | null;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'BUTTON' ||
            activeEl.tagName === 'SELECT')
        ) {
          return;
        }
        e.preventDefault();
        if (isRollingRef.current || isRolling) return;
        if (isMultiMode) {
          const poolTotal = (Object.values(selectedPool) as number[]).reduce((a, b) => a + b, 0);
          if (poolTotal > 0) {
            handleRollRef.current();
          } else {
            soundFx.click(soundEnabled);
            triggerDockHighlight();
          }
        } else {
          handleRollRef.current(activeDice);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    workspaceMode,
    isCheckMenuOpen,
    isHistoryOpen,
    isSettingsOpen,
    isVaultOpen,
    isA2ABridgeOpen,
    isRolling,
    isMultiMode,
    selectedPool,
    activeDice,
    soundEnabled,
    triggerDockHighlight,
  ]);

  const activeCheckDisplayLabel = customCheckLabel || CHECK_PRESETS[checkIndex];

  const tableSnapshot: DndTableSnapshot = {
    updatedAt: new Date().toISOString(),
    checkLabel: activeCheckDisplayLabel,
    skillMetadata: resolveDndSkill(activeCheckDisplayLabel),
    dcEnabled,
    dcValue,
    activeDice,
    isMultiMode,
    selectedPool,
    modifier,
    advantageMode,
    isGuidanceActive,
    isRolling,
    outcomeTier: deriveOutcomeTier(isRolling, currentRoll),
    lastRoll: currentRoll,
    recentHistory: history.slice(0, 10),
    atmosphere: {
      backdropTint: bgTint,
      diceMaterial: material,
    },
    campaignState,
    canvasContext,
  };

  const tableSnapshotRef = useRef(tableSnapshot);
  tableSnapshotRef.current = tableSnapshot;

  const campaignStateRef = useRef(campaignState);
  campaignStateRef.current = campaignState;

  const internalAgentRef = useRef<ArcaneTableInternalAgent | null>(null);

  const handleInternalPrepareCheck = useCallback(
    (payload: Extract<InternalAgentAction, { type: 'prepare_check' }>['payload']) => {
      if (typeof payload.checkLabel === 'string' && payload.checkLabel.trim()) {
        const cleanLabel = payload.checkLabel.trim();
        const presetIdx = CHECK_PRESETS.findIndex(
          (p) => p.toLowerCase() === cleanLabel.toLowerCase()
        );
        if (presetIdx !== -1) {
          setCheckIndex(presetIdx);
          setCustomCheckLabel(null);
        } else {
          setCustomCheckLabel(cleanLabel);
        }
      }
      if (typeof payload.dcEnabled === 'boolean') {
        setDcEnabled(payload.dcEnabled);
      }
      if (typeof payload.dcValue === 'number' && Number.isFinite(payload.dcValue)) {
        setDcValue(Math.min(40, Math.max(2, Math.round(payload.dcValue))));
      }
      if (payload.diceType && DICE_TYPES.includes(payload.diceType)) {
        setActiveDice(payload.diceType);
      }
      if (typeof payload.modifier === 'number' && Number.isFinite(payload.modifier)) {
        setModifier(Math.round(payload.modifier));
      }
      if (
        payload.advantageMode === 'advantage' ||
        payload.advantageMode === 'disadvantage' ||
        payload.advantageMode === 'none'
      ) {
        setAdvantageMode(payload.advantageMode);
      }
      if (typeof payload.isGuidanceActive === 'boolean') {
        setIsGuidanceActive(payload.isGuidanceActive);
      }
    },
    []
  );

  const handleInternalTriggerRoll = useCallback(
    (payload?: Extract<InternalAgentAction, { type: 'trigger_roll' }>['payload']) => {
      const runRoll = () => {
        if (payload?.pool && typeof payload.pool === 'object') {
          const sanitizedPool: Record<string, number> = {};
          for (const [die, qty] of Object.entries(payload.pool)) {
            if (DICE_TYPES.includes(die as DiceType) && typeof qty === 'number' && qty > 0) {
              sanitizedPool[die] = Math.min(20, Math.round(qty));
            }
          }
          if (Object.keys(sanitizedPool).length > 0) {
            setIsMultiMode(true);
            setSelectedPool(sanitizedPool as Record<DiceType, number>);
            setTimeout(() => {
              handleRollRef.current();
            }, 0);
            return;
          }
        }
        if (payload?.diceType && DICE_TYPES.includes(payload.diceType)) {
          setIsMultiMode(false);
          const safeCount =
            typeof payload.count === 'number' && Number.isFinite(payload.count)
              ? Math.min(20, Math.max(1, Math.round(payload.count)))
              : 1;
          handleRollRef.current(payload.diceType, safeCount);
          return;
        }
        handleRollRef.current(isMultiMode ? undefined : activeDice);
      };

      if (workspaceMode !== 'dice') {
        setWorkspaceMode('dice');
        if (typeof window !== 'undefined') {
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('mode', 'dice');
            window.history.replaceState(null, '', url.toString());
          } catch {
            // Ignore history error
          }
        }
        setTimeout(runRoll, 80);
        return;
      }

      runRoll();
    },
    [isMultiMode, activeDice, workspaceMode]
  );

  const handleInternalUpdateScene = useCallback((patch: UpdateScenePayload) => {
    setCampaignState((prev) => mergeCampaignState(prev, patch));
  }, []);

  const handleInternalSpawnPin = useCallback((hook: IkolMapHookSuggestion) => {
    setPendingIkolPin(hook);
  }, []);

  useEffect(() => {
    const agent = new ArcaneTableInternalAgent({
      getSnapshot: () => tableSnapshotRef.current,
      getCampaignState: () => campaignStateRef.current,
      onPrepareCheck: handleInternalPrepareCheck,
      onTriggerRoll: handleInternalTriggerRoll,
      onUpdateScene: handleInternalUpdateScene,
      onSpawnPin: handleInternalSpawnPin,
    });
    internalAgentRef.current = agent;
    agent.mount();
    return () => {
      agent.unmount();
      internalAgentRef.current = null;
    };
  }, []);

  useEffect(() => {
    internalAgentRef.current?.updateHandlers({
      getSnapshot: () => tableSnapshotRef.current,
      getCampaignState: () => campaignStateRef.current,
      onPrepareCheck: handleInternalPrepareCheck,
      onTriggerRoll: handleInternalTriggerRoll,
      onUpdateScene: handleInternalUpdateScene,
      onSpawnPin: handleInternalSpawnPin,
    });
  }, [
    handleInternalPrepareCheck,
    handleInternalTriggerRoll,
    handleInternalUpdateScene,
    handleInternalSpawnPin,
  ]);

  useEffect(() => {
    internalAgentRef.current?.pushSnapshot(tableSnapshot);
  }, [
    activeCheckDisplayLabel,
    dcEnabled,
    dcValue,
    activeDice,
    isMultiMode,
    selectedPool,
    modifier,
    advantageMode,
    isGuidanceActive,
    isRolling,
    currentRoll,
    history,
    bgTint,
    material,
    campaignState,
    canvasContext,
  ]);

  const activeTint = BACKGROUND_TINTS.find((t) => t.id === bgTint) || BACKGROUND_TINTS[0];
  const selectedMaterialObj = MATERIALS.find((m) => m.id === material) || MATERIALS[0];
  const poolTotalCount = (Object.values(selectedPool) as number[]).reduce((a, b) => a + b, 0);

  const cartoucheAccentState = isRolling
    ? 'rolling'
    : currentRoll?.isCriticalSuccess
    ? 'crit_success'
    : currentRoll?.isCriticalFailure
    ? 'crit_failure'
    : currentRoll?.dcPassed === true
    ? 'success'
    : currentRoll?.dcPassed === false
    ? 'failure'
    : 'idle';

  const totalBonusDisplay = (() => {
    if (isMultiMode) {
      const parts = [
        poolTotalCount > 0 ? L(lang, `${poolTotalCount} Dice`, `${poolTotalCount} تاس`) : L(lang, 'Empty Pool', 'تاسی انتخاب نشده'),
        isGuidanceActive ? '+1d4' : '',
        modifier !== 0 ? (modifier > 0 ? `+${modifier}` : `${modifier}`) : '',
      ].filter(Boolean);
      return parts.join(' · ');
    }
    const minExtra = modifier + (isGuidanceActive ? 1 : 0);
    const maxExtra = modifier + (isGuidanceActive ? 4 : 0);
    if (isGuidanceActive) {
      return `${minExtra}~${maxExtra}`;
    }
    return modifier >= 0 ? `+${modifier}` : `${modifier}`;
  })();

  const cycleFateMode = () => {
    if (isMultiMode) return;
    soundFx.click(soundEnabled);
    setAdvantageMode((prev) =>
      prev === 'none' ? 'advantage' : prev === 'advantage' ? 'disadvantage' : 'none'
    );
  };

  const switchWorkspaceMode = useCallback(
    (mode: 'dice' | 'table') => {
      soundFx.click(soundEnabled);
      if (mode !== 'dice') {
        rollAttemptIdRef.current += 1;
        isRollingRef.current = false;
        if (resultTimerRef.current !== null) {
          clearTimeout(resultTimerRef.current);
          resultTimerRef.current = null;
        }
        setIsRolling(false);
        physicsDiceRef.current?.clear();
      }
      setWorkspaceMode(mode);
      if (typeof window !== 'undefined') {
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('mode', mode);
          window.history.replaceState(null, '', url.toString());
        } catch {
          // Ignore history error
        }
      }
    },
    [soundEnabled]
  );

  const handleRollTablePhysicsDice = useCallback(
    async (notation: DiceNotationInput) => {
      if (!physicsDiceRef.current || tableRollLockRef.current) return null;
      tableRollLockRef.current = true;
      const curMaterial = materialRef.current;
      const curRainbow = rainbowColorRef.current;
      const selectedMat = MATERIALS.find((m) => m.id === curMaterial) || MATERIALS[0];
      const targetHex = curMaterial === 'prismatic' ? curRainbow : selectedMat.hex;

      const countExpectedD100 = (input: DiceNotationInput): number => {
        const items = Array.isArray(input) ? input : [input];
        let totalPairs = 0;
        for (const item of items) {
          if (typeof item === 'string') {
            const m = item.trim().match(/^(\d+)d100$/i);
            if (m) totalPairs += parseInt(m[1], 10) || 1;
          } else if (item && (item.sides === 100 || item.sides === '100' || item.sides === 'd100')) {
            totalPairs += item.qty || 1;
          }
        }
        return totalPairs;
      };

      const expectedD100Pairs = countExpectedD100(notation);

      try {
        const result = await physicsDiceRef.current.roll(
          notation,
          targetHex,
          selectedMat.theme,
          'table'
        );
        if (!result || !Array.isArray(result)) return null;

        const rawRolls: { type: DiceType; value: number }[] = [];
        result.forEach((group: any) => {
          if (!group) return;
          let typeStr = '';
          if (group.dieType) {
            typeStr = String(group.dieType).toLowerCase();
          } else if (group.sides) {
            const sidesStr = String(group.sides).toLowerCase();
            typeStr = sidesStr.startsWith('d') ? sidesStr : `d${sidesStr}`;
          } else {
            typeStr = 'd20';
          }
          const groupType = (DICE_TYPES.includes(typeStr as DiceType) ? typeStr : 'd20') as DiceType;
          const rollsList = Array.isArray(group.rolls)
            ? group.rolls
            : group.value !== undefined
            ? [{ value: group.value }]
            : [];
          rollsList.forEach((r: any) => {
            rawRolls.push({ type: groupType, value: Number(r.value) });
          });
        });

        const parsed: { type: DiceType; value: number }[] = [];
        if (expectedD100Pairs > 0) {
          const d100Tens: number[] = [];
          const d10Ones: number[] = [];
          const others: { type: DiceType; value: number }[] = [];
          rawRolls.forEach((r) => {
            if (r.type === 'd100') d100Tens.push(r.value);
            else if (r.type === 'd10') d10Ones.push(r.value);
            else others.push(r);
          });
          const pairCount = Math.min(expectedD100Pairs, d100Tens.length);
          for (let i = 0; i < pairCount; i++) {
            const tens = d100Tens[i] === 100 ? 0 : d100Tens[i];
            const rawOnes = i < d10Ones.length ? d10Ones[i] : 0;
            const ones = rawOnes === 10 ? 0 : rawOnes;
            const combined = tens + ones;
            const pct = combined === 0 ? 100 : Math.min(100, Math.max(1, combined));
            parsed.push({ type: 'd100', value: pct });
          }
          for (let i = pairCount; i < d10Ones.length; i++) {
            parsed.push({ type: 'd10', value: d10Ones[i] === 0 ? 10 : d10Ones[i] });
          }
          others.forEach((r) => parsed.push(r));
        } else {
          rawRolls.forEach((r) => {
            parsed.push({
              type: r.type,
              value: r.type === 'd10' && r.value === 0 ? 10 : r.value,
            });
          });
        }

        if (parsed.length === 0) return null;
        return {
          rolls: parsed,
          total: parsed.reduce((sum, r) => sum + r.value, 0),
        };
      } catch (err) {
        console.warn('Table miniature 3D physics roll failed:', err);
        return null;
      } finally {
        tableRollLockRef.current = false;
      }
    },
    []
  );

  const handleClearTablePhysicsDice = useCallback(() => {
    tableRollLockRef.current = false;
    physicsDiceRef.current?.clear();
  }, []);

  return (
    <div
      onClick={workspaceMode === 'dice' ? handleBackgroundClick : undefined}
      className={cn(
        'min-h-[100dvh] text-slate-100 font-sans overflow-x-hidden flex flex-col relative cursor-default transition-colors duration-1000',
        activeTint.bgClass,
        shouldShake && 'animate-shake'
      )}
    >
      {/* Atmospheric Campaign Backdrop */}
      <OfflineIndicator />
      <div
        className="fixed inset-0 z-0 pointer-events-none bg-cover bg-center bg-no-repeat transition-all duration-1000"
        style={{
          backgroundImage: `url("${bgImage}")`,
          opacity: bgOpacity,
        }}
      />
      <div
        className={cn(
          'fixed inset-0 z-0 pointer-events-none bg-gradient-to-t transition-all duration-1000',
          activeTint.class
        )}
      />
      <div className="fixed inset-0 z-0 pointer-events-none shadow-[inset_0_0_180px_rgba(0,0,0,0.78)]" />

      {/* Top Header: Clean Floating Liquid-Glass Capsule in Dice Mode, Compact Bar in Canvas Mode */}
      <header
        className={cn(
          'relative z-30 w-full px-4 sm:px-7 flex items-center justify-between gap-3',
          workspaceMode === 'table'
            ? 'h-14 bg-[#0b0a12]/94 border-b border-white/12'
            : 'pt-4 pb-1'
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            dir={isFa ? 'rtl' : 'ltr'}
            className="font-serif text-xl sm:text-2xl font-semibold tracking-[0.02em] text-[#f4efe6] whitespace-nowrap shrink-0 select-none drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
          >
            {workspaceMode === 'table'
              ? L(lang, 'Arcane Table', 'میز بازی آرکین')
              : L(lang, 'Arcane Dice', 'تاس آرکین')}
          </span>
        </div>

        {workspaceMode === 'table' ? (
          <nav
            aria-label={L(lang, 'Canvas studio controls', 'ابزارهای بالای تخته بازی')}
            className="flex items-center gap-1.5 shrink-0"
          >
            <PWAInstallButton soundEnabled={soundEnabled} compact />

            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsA2ABridgeOpen(true);
              }}
              className="h-9 px-3.5 rounded-full bg-[#12101c] hover:bg-white/[0.1] border border-white/14 text-xs font-sans font-semibold tracking-[0.015em] text-[#f5e3be] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={L(lang, 'Ask Ikol Co-DM', 'مشورت با ایکول')}
            >
              <Feather className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{L(lang, 'Ask Ikol', 'از ایکول بپرس')}</span>
            </button>

            <button
              type="button"
              onClick={() => switchWorkspaceMode('dice')}
              className="h-9 px-3.5 rounded-full bg-[#12101c] hover:bg-white/[0.1] border border-[#dfc088]/45 text-xs font-sans font-semibold tracking-[0.015em] text-[#faf0d7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Dices className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{L(lang, 'Arcane Dice', 'صفحه تاس')}</span>
            </button>

            <LanguageTogglePill soundEnabled={soundEnabled} />

            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                localStorage.setItem('arcane_dice_sound_fx', String(next));
                if (next) soundFx.click(true);
              }}
              className="w-9 h-9 rounded-full bg-[#12101c] hover:bg-white/[0.1] border border-white/12 flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title={soundEnabled ? L(lang, 'Mute sound effects', 'قطع صدای بازی') : L(lang, 'Enable sound effects', 'وصل صدای بازی')}
              aria-label={soundEnabled ? L(lang, 'Mute sound effects', 'قطع صدای بازی') : L(lang, 'Enable sound effects', 'وصل صدای بازی')}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#f0e5cf]" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
            </button>
          </nav>
        ) : (
          <nav
            aria-label={L(lang, 'Workspace controls', 'منوی بالا')}
            className="liquid-glass-pill rounded-full border border-white/20 px-1.5 py-1 flex items-center gap-0.5 shrink-0 shadow-[0_12px_36px_rgba(0,0,0,0.48)]"
          >
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                localStorage.setItem('arcane_dice_sound_fx', String(next));
                if (next) soundFx.click(true);
              }}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-slate-200 hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              title={soundEnabled ? L(lang, 'Mute sound effects', 'قطع صدای بازی') : L(lang, 'Enable sound effects', 'وصل صدای بازی')}
              aria-label={soundEnabled ? L(lang, 'Mute sound effects', 'قطع صدای بازی') : L(lang, 'Enable sound effects', 'وصل صدای بازی')}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#f0e5cf]" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
            </button>

            <LanguageTogglePill soundEnabled={soundEnabled} className="mx-0.5" />

            <PWAInstallButton soundEnabled={soundEnabled} />

            <span aria-hidden="true" className="w-px h-4 bg-white/14 mx-0.5" />

            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsSettingsOpen(true);
              }}
              aria-label={L(lang, 'Customize dice & table', 'شخصی‌سازی تاس و صفحه')}
              title={L(lang, 'Customize', 'شخصی‌سازی')}
              className={cn(
                'h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full flex items-center gap-1.5 text-xs font-sans font-semibold tracking-[0.015em] transition-colors cursor-pointer whitespace-nowrap shrink-0',
                isSettingsOpen
                  ? 'bg-white/14 text-[#faf0d7]'
                  : 'text-slate-100 hover:bg-white/[0.08]'
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#dfc088]" />
              <span className="hidden sm:inline">{L(lang, 'Customize', 'شخصی‌سازی')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsHistoryOpen(true);
              }}
              aria-label={L(lang, 'Roll history', 'تاریخچه تاس‌ها')}
              title={L(lang, 'History', 'تاس‌های قبلی')}
              className={cn(
                'h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full flex items-center gap-1.5 text-xs font-sans font-semibold tracking-[0.015em] transition-colors cursor-pointer whitespace-nowrap shrink-0',
                isHistoryOpen
                  ? 'bg-white/14 text-[#faf0d7]'
                  : 'text-slate-100 hover:bg-white/[0.08]'
              )}
            >
              <History className="w-3.5 h-3.5 text-[#dfc088]" />
              <span className="hidden sm:inline">{L(lang, 'History', 'تاس‌های قبلی')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsA2ABridgeOpen(true);
              }}
              className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full flex items-center gap-1.5 text-xs font-sans font-semibold tracking-[0.015em] text-[#f5e3be] hover:bg-white/[0.08] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={L(lang, 'Ask Ikol Co-DM', 'همراه هوش مصنوعی (ایکول)')}
            >
              <Feather className="w-3.5 h-3.5 text-[#dfc088]" />
              <span className="hidden sm:inline">{L(lang, 'Ikol', 'ایکول')}</span>
            </button>

            <button
              type="button"
              onClick={() => switchWorkspaceMode('table')}
              className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full flex items-center gap-1.5 text-xs font-sans font-semibold tracking-[0.015em] bg-[#dfc088]/12 hover:bg-[#dfc088]/20 border border-[#dfc088]/30 text-[#faf0d7] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title={L(lang, 'Open Tabletop Canvas & Voice Party', 'تخته بازی و چت صوتی گروه')}
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{L(lang, 'Canvas', 'تخته بازی')}</span>
            </button>
          </nav>
        )}
      </header>

      {/* Arcane Table Virtual Tabletop Studio (kept mounted to preserve live room WS & WebRTC voice when rolling 3D dice) */}
      <div className={workspaceMode === 'table' ? 'flex-1 relative z-20' : 'hidden'}>
        <ArcaneTableStudio
          isActive={workspaceMode === 'table'}
          soundEnabled={soundEnabled}
          latestDiceRoll={currentRoll}
          onOpenDiceMode={() => switchWorkspaceMode('dice')}
          onTableRollReceived={handleTableRollReceived}
          onRollTablePhysicsDice={handleRollTablePhysicsDice}
          onClearTablePhysicsDice={handleClearTablePhysicsDice}
          onCanvasContextChange={setCanvasContext}
          pendingIkolPin={pendingIkolPin}
          onConsumePendingIkolPin={handleConsumePendingIkolPin}
          onAskIkolTurn={handleAskIkolFromTable}
        />
      </div>

      {/* Full-Screen 3D Physics Dice Canvas Overlay (Hero Scale in Dice Mode, Miniature Scale in Table Mode) */}
      <PhysicsDice
        ref={physicsDiceRef}
        isVisible={true}
        physicsPreset={workspaceMode === 'table' ? 'table' : 'dice'}
        initialTheme={initialDiceConfigRef.current.theme}
        initialThemeColor={initialDiceConfigRef.current.hex}
        onReady={() => setIsPhysicsReady(true)}
      />

      {/* Main Interactive Stage (Arcane Dice Mode) */}
      {workspaceMode === 'dice' && (
      <main
        onClick={handleMainStageClick}
        className="relative flex-1 flex flex-col items-center justify-center px-4 py-2 sm:py-3 max-w-5xl mx-auto w-full cursor-pointer"
      >
        {/* Ikol Roll Request Strip (Only visible when Ikol pauses awaiting a tabletop roll) */}
        <AnimatePresence>
          {pausedEquolTask && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              onClick={(e) => e.stopPropagation()}
              className="interactive-card relative z-30 mb-3 max-w-lg w-full liquid-glass-pill border border-[#dfc088]/45 rounded-full px-4 py-1.5 flex items-center justify-between gap-3 text-xs"
            >
              <span dir="auto" className="truncate text-[#f5e3be] font-sans">
                {L(lang, 'Ikol awaits roll', 'ایکول منتظر تاسته')} · {pausedEquolTask.promptText}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setIsA2ABridgeOpen(true)}
                  className="px-2.5 py-1 rounded-full bg-[#c9a461]/25 hover:bg-[#c9a461]/40 text-[#f6e2b7] font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  {currentRoll && currentRoll.timestamp >= new Date(pausedEquolTask.createdAt).getTime()
                    ? L(lang, 'Resume Ikol', 'ادامه با ایکول')
                    : L(lang, 'Ask Ikol', 'از ایکول بپرس')}
                </button>
                <button
                  onClick={() => setPausedEquolTask(null)}
                  className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
                  aria-label={L(lang, 'Dismiss Ikol prompt', 'بستن پیام ایکول')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Check Name Selector Above Cartouche (Pure BG3 Serif Typography) */}
        <div className="interactive-card relative z-30 mb-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              soundFx.click(soundEnabled);
              setIsCheckMenuOpen((o) => !o);
            }}
            dir={isFa ? 'rtl' : 'ltr'}
            className="group flex items-center gap-1.5 px-3 py-0.5 font-serif text-2xl sm:text-[28px] font-medium tracking-wide text-[#f4efe6] hover:text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.92)] cursor-pointer whitespace-nowrap transition-colors"
            title={L(lang, 'Choose skill check', 'انتخاب نوع چک')}
          >
            <span>{translateCheckLabel(activeCheckDisplayLabel, lang)}</span>
            <ChevronDown className="w-4 h-4 text-[#dfc088]/55 opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>

          <AnimatePresence>
            {isCheckMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                onClick={(e) => e.stopPropagation()}
                dir={isFa ? 'rtl' : 'ltr'}
                className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-48 liquid-glass-dock border border-white/18 rounded-2xl p-1.5 z-50"
              >
                {CHECK_PRESETS.map((label, idx) => (
                  <button
                    key={label}
                    onClick={() => {
                      soundFx.click(soundEnabled);
                      setCheckIndex(idx);
                      setCustomCheckLabel(null);
                      setIsCheckMenuOpen(false);
                    }}
                    className={cn(
                      'w-full px-3 py-1.5 rounded-xl font-serif text-base transition-colors cursor-pointer',
                      isFa ? 'text-right' : 'text-left',
                      !customCheckLabel && idx === checkIndex
                        ? 'bg-white/14 text-[#f5e3be] font-semibold'
                        : 'text-slate-300 hover:bg-white/8 hover:text-white'
                    )}
                  >
                    {translateCheckLabel(label, lang)}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Centerpiece Baldur's Gate 3 Liquid Glass Arched Cartouche */}
        <div className="relative z-20 flex flex-col items-center w-full">
          <AnimatePresence mode="wait">
            {currentRoll && !isRolling ? (
              /* Settled Roll Result Inside Ornate Cartouche (z-50 above 3D dice canvas) */
              <motion.div
                key={`result-${currentRoll.id}`}
                initial={{ opacity: 0, scale: 0.94, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="result-card interactive-card relative z-50 w-full flex flex-col items-center cursor-default"
              >
                <BG3CartoucheShell accentState={cartoucheAccentState}>
                  <div dir={isFa ? 'rtl' : 'ltr'} className="flex flex-col items-center text-center">
                    {/* Top Dome: DC / Outcome */}
                    {currentRoll.dcTarget != null ? (
                      <>
                        <span className="font-serif text-xs tracking-[0.2em] uppercase text-[#e6dfd1]/85">
                          {L(lang, `Difficulty Class · ${currentRoll.dcTarget}`, `درجه سختی · ${currentRoll.dcTarget}`)}
                        </span>
                        <div className="mt-1 flex items-center justify-center gap-2">
                          {currentRoll.dcPassed ? (
                            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                          ) : (
                            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
                          )}
                          <span
                            className={cn(
                              'font-serif text-2xl font-semibold tracking-wide',
                              currentRoll.isCriticalSuccess
                                ? 'text-amber-300'
                                : currentRoll.dcPassed
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                            )}
                          >
                            {currentRoll.isCriticalSuccess
                              ? L(lang, 'Critical Success', 'شاهکار! ۲۰ طلایی')
                              : currentRoll.isCriticalFailure
                              ? L(lang, 'Critical Failure', 'ای وای! ۱ بدشانس')
                              : currentRoll.dcPassed
                              ? L(lang, 'Check Succeeded', 'قبول شد!')
                              : L(lang, 'Check Failed', 'نشد این بار!')}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="font-serif text-xs tracking-[0.2em] uppercase text-[#e6dfd1]/85">
                          {currentRoll.isCriticalSuccess
                            ? L(lang, 'Natural 20', '۲۰ طبیعی!')
                            : currentRoll.isCriticalFailure
                            ? L(lang, 'Natural 1', '۱ طبیعی!')
                            : L(lang, 'Outcome', 'نتیجه تاس')}
                        </span>
                        <span dir="ltr" className="mt-1 font-serif text-xl font-medium tracking-wide text-[#f4efe6]">
                          {translateRollNotation(currentRoll.notation, lang)}
                        </span>
                      </>
                    )}

                    <BG3KnotworkDivider className="my-3.5" />

                    {/* Crisp Ivory / State Total Numeral */}
                    <div className="relative my-1 flex items-center justify-center">
                      <div
                        className={cn(
                          'text-6xl sm:text-7xl font-serif font-bold tabular-nums leading-none drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]',
                          currentRoll.isCriticalSuccess
                            ? 'text-amber-300'
                            : currentRoll.isCriticalFailure
                            ? 'text-rose-400'
                            : currentRoll.dcPassed === true
                            ? 'text-emerald-200'
                            : currentRoll.dcPassed === false
                            ? 'text-rose-200'
                            : 'text-[#faf6ee]'
                        )}
                      >
                        {currentRoll.total}
                      </div>

                      {particles.length > 0 && (
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-50">
                          {particles.map((p) => (
                            <motion.div
                              key={p.id}
                              initial={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: 0 }}
                              animate={{
                                x: Math.cos(p.angle) * p.speed * 32,
                                y: Math.sin(p.angle) * p.speed * 32 + p.duration * 20,
                                scale: [1, 1.4, 0],
                                opacity: [1, 1, 0],
                                rotate: (p.angle * 180) / Math.PI + 180,
                              }}
                              transition={{
                                duration: p.duration,
                                ease: 'easeOut',
                                delay: p.delay,
                              }}
                              style={{
                                position: 'absolute',
                                width: p.size,
                                height: p.size,
                                backgroundColor: p.color,
                                borderRadius: p.size % 2 === 0 ? '50%' : '2px',
                                boxShadow: `0 0 10px ${p.color}`,
                                pointerEvents: 'none',
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quiet Unboxed Roll Breakdown */}
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-mono text-slate-300 tabular-nums">
                      {currentRoll.advantageMode &&
                      currentRoll.advantageMode !== 'none' &&
                      currentRoll.rolls.length >= 2 ? (
                        <>
                          {currentRoll.rolls.map((r, idx) => {
                            const targetVal =
                              currentRoll.advantageMode === 'advantage'
                                ? Math.max(...currentRoll.rolls)
                                : Math.min(...currentRoll.rolls);
                            const isKept = r === targetVal && idx === currentRoll.rolls.indexOf(targetVal);
                            return (
                              <span
                                key={idx}
                                className={cn(
                                  isKept ? 'text-emerald-300 font-semibold' : 'text-slate-500 line-through'
                                )}
                              >
                                {r}
                              </span>
                            );
                          })}
                        </>
                      ) : (
                        <span>
                          {currentRoll.allDiceRolls && currentRoll.allDiceRolls.length > 0
                            ? currentRoll.allDiceRolls.map((d) => `${d.value} (${d.type})`).join(' + ')
                            : currentRoll.rolls.join(' + ')}
                        </span>
                      )}

                      {currentRoll.guidanceValue !== undefined && (
                        <>
                          <span aria-hidden="true" className="text-white/30">·</span>
                          <span className="text-amber-300">
                            {L(lang, `Guidance +${currentRoll.guidanceValue}`, `راهنمایی +${currentRoll.guidanceValue}`)}
                          </span>
                        </>
                      )}

                      {currentRoll.modifier !== 0 && (
                        <>
                          <span aria-hidden="true" className="text-white/30">·</span>
                          <span className="text-[#f0dfc0]">
                            {L(lang, 'Mod', 'ضریب')} {currentRoll.modifier > 0 ? `+${currentRoll.modifier}` : currentRoll.modifier}
                          </span>
                        </>
                      )}
                    </div>

                    {narration && (
                      <p dir="auto" className="mt-3 font-serif italic text-base text-slate-300/90 leading-snug max-w-[280px]">
                        &ldquo;{narration}&rdquo;
                      </p>
                    )}

                    {/* Clean Action Buttons */}
                    <div className="mt-5 flex items-center justify-center gap-2.5">
                      <button
                        onClick={(e) => {
                          if (e.detail > 0) e.currentTarget.blur();
                          if (isRollingRef.current || isRolling) return;
                          lastRollWasPool ? handleRoll() : handleRoll(activeDice);
                        }}
                        className="px-5 py-2 rounded-full bg-[#13101d]/55 backdrop-blur-md border border-[#b99557]/80 hover:border-[#ebd5a7] text-[#f4efe6] font-sans text-xs font-medium transition-all cursor-pointer whitespace-nowrap"
                      >
                        {L(lang, 'Roll Again', 'دوباره بنداز')}
                      </button>
                      <button
                        onClick={(e) => {
                          if (e.detail > 0) e.currentTarget.blur();
                          handleClear();
                        }}
                        className="px-4 py-2 rounded-full bg-white/8 backdrop-blur-md border border-white/18 hover:bg-white/14 text-slate-200 font-sans text-xs font-medium transition-all cursor-pointer whitespace-nowrap"
                      >
                        {L(lang, 'Clear', 'پاکش کن')}
                      </button>
                    </div>
                  </div>
                </BG3CartoucheShell>
              </motion.div>
            ) : (
              /* Active Pre-Roll Cartouche */
              <motion.div
                key="stage-cartouche"
                animate={{
                  opacity: isRolling ? 0.16 : 1,
                  scale: isRolling ? 0.95 : 1,
                }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                style={{ pointerEvents: isRolling ? 'none' : 'auto' }}
                className="w-full flex flex-col items-center"
              >
                <BG3CartoucheShell accentState={cartoucheAccentState}>
                  <div dir={isFa ? 'rtl' : 'ltr'} className="flex flex-col items-center text-center">
                    {/* Top Dome: Clean BG3 Difficulty Class */}
                    <div className="interactive-card group/dc flex flex-col items-center">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          soundFx.click(soundEnabled);
                          setDcEnabled((prev) => !prev);
                        }}
                        className="font-serif text-[12px] tracking-[0.2em] uppercase text-[#e6dfd1]/90 hover:text-white leading-tight transition-colors cursor-pointer"
                        title={L(lang, 'Toggle Difficulty Class', 'روشن/خاموش کردن درجه سختی')}
                      >
                        {dcEnabled ? (
                          isFa ? (
                            'درجه سختی'
                          ) : (
                            <>
                              Difficulty
                              <br />
                              Class
                            </>
                          )
                        ) : (
                          L(lang, 'Free Roll', 'تاس آزاد')
                        )}
                      </button>

                      {dcEnabled ? (
                        <div dir="ltr" className="mt-1 flex items-center gap-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              soundFx.click(soundEnabled);
                              setDcValue((d) => Math.max(2, d - 1));
                            }}
                            className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 opacity-50 group-hover/dc:opacity-100 hover:bg-white/10 hover:text-white transition-all cursor-pointer"
                            aria-label={L(lang, 'Decrease Difficulty Class', 'کم کردن درجه سختی')}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-serif text-5xl font-semibold tabular-nums text-[#faf6ee] leading-none drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] min-w-[52px]">
                            {dcValue}
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              soundFx.click(soundEnabled);
                              setDcValue((d) => Math.min(40, d + 1));
                            }}
                            className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 opacity-50 group-hover/dc:opacity-100 hover:bg-white/10 hover:text-white transition-all cursor-pointer"
                            aria-label={L(lang, 'Increase Difficulty Class', 'زیاد کردن درجه سختی')}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1.5 font-serif text-4xl font-semibold uppercase tracking-wide text-[#faf6ee]">
                          {isMultiMode ? L(lang, `${poolTotalCount} Dice`, `${poolTotalCount} تاس`) : activeDice}
                        </div>
                      )}
                    </div>

                    <BG3KnotworkDivider className="my-3.5" />

                    {/* Central Interactive Die / Twin Advantage Dice / Multi Pool */}
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isRolling) return;
                        if (isMultiMode) {
                          if (poolTotalCount > 0) {
                            handleRoll();
                          } else {
                            soundFx.click(soundEnabled);
                            triggerDockHighlight();
                          }
                        } else {
                          handleRoll(activeDice);
                        }
                      }}
                      className="interactive-card group relative w-full min-h-[164px] sm:min-h-[178px] flex flex-col items-center justify-center cursor-pointer"
                    >
                      {isMultiMode ? (
                        poolTotalCount === 0 ? (
                          <div className="flex flex-col items-center justify-center py-4 px-3">
                            <Dices className="w-11 h-11 text-[#dfc088]/75 mb-2 group-hover:scale-105 transition-transform" />
                            <p className="font-serif text-lg text-[#f4efe6]">
                              {L(lang, 'Select dice below', 'تاس‌ها رو از پایین بردار')}
                            </p>
                            <p className="font-sans text-xs text-slate-400 mt-0.5">
                              {L(lang, 'Tap dice in the dock to build your pool', 'روی هر تاسی بزنی به دسته‌ت اضافه میشه')}
                            </p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center py-2">
                            <div dir="ltr" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 max-w-[260px] mb-2 text-sm font-mono text-[#f0dfc0] tabular-nums">
                              {(Object.entries(selectedPool) as [DiceType, number][])
                                .filter(([_, count]) => count > 0)
                                .map(([type, count]) => (
                                  <button
                                    key={type}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      soundFx.click(soundEnabled);
                                      setSelectedPool((prev) => {
                                        const next = { ...prev };
                                        if (next[type] > 1) next[type]--;
                                        else delete next[type];
                                        return next;
                                      });
                                    }}
                                    className="hover:text-rose-300 transition-colors cursor-pointer"
                                    title={L(lang, `Remove one ${type}`, `یه دونه ${type} رو کم کن`)}
                                  >
                                    {count}×{type}
                                  </button>
                                ))}
                            </div>
                            <span className="font-serif text-3xl font-semibold text-[#faf6ee] tabular-nums">
                              {isFa
                                ? `${poolTotalCount} تاس`
                                : `${poolTotalCount} ${poolTotalCount === 1 ? 'Die' : 'Dice'}`}
                            </span>
                          </div>
                        )
                      ) : advantageMode !== 'none' ? (
                        /* Twin Faceted Dice Preview */
                        <div className="relative flex items-center justify-center py-1 transition-transform duration-300 group-hover:scale-105">
                          <div className="-rotate-12 -mr-3 drop-shadow-[0_14px_24px_rgba(0,0,0,0.82)]">
                            <DiceIcon
                              type={activeDice}
                              material={material}
                              detailed
                              isRolling={isRolling}
                              className="w-24 h-24 sm:w-28 sm:h-28"
                            />
                          </div>
                          <div className="rotate-12 -ml-3 drop-shadow-[0_14px_24px_rgba(0,0,0,0.82)]">
                            <DiceIcon
                              type={activeDice}
                              material={material}
                              detailed
                              isRolling={isRolling}
                              className="w-24 h-24 sm:w-28 sm:h-28"
                            />
                          </div>
                        </div>
                      ) : (
                        /* Single Faceted Die Preview */
                        <div className="relative flex items-center justify-center py-1 transition-transform duration-300 group-hover:scale-105">
                          <DiceIcon
                            type={activeDice}
                            material={material}
                            detailed
                            isRolling={isRolling}
                            className="w-28 h-28 sm:w-32 sm:h-32 drop-shadow-[0_18px_28px_rgba(0,0,0,0.88)]"
                          />
                        </div>
                      )}

                      {/* Authentic BG3 Slim Action Plaque ("Click dice to roll") */}
                      <div className="mt-2.5 px-6 py-1.5 rounded-sm bg-[#0d0b14]/50 backdrop-blur-md border border-[#9e7f48]/75 group-hover:border-[#e2c68f] shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-colors">
                        <span className="font-serif text-base tracking-wide whitespace-nowrap text-[#f2ece1]">
                          {isMultiMode ? (
                            poolTotalCount > 0 ? (
                              isFa ? (
                                <>
                                  بزن <span className="text-[#cfc3ad]">همه‌شو بندازه!</span>
                                </>
                              ) : (
                                <>
                                  Click <span className="text-[#cfc3ad]">to roll pool</span>
                                </>
                              )
                            ) : isFa ? (
                              <>
                                تاس‌ها رو <span className="text-[#cfc3ad]">از پایین بردار</span>
                              </>
                            ) : (
                              <>
                                Choose <span className="text-[#cfc3ad]">dice below</span>
                              </>
                            )
                          ) : isFa ? (
                            <>
                              روی تاس <span className="text-[#cfc3ad]">بزن تا بیفته!</span>
                            </>
                          ) : (
                            <>
                              Click <span className="text-[#cfc3ad]">dice to roll</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </BG3CartoucheShell>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Rolling Status */}
          <AnimatePresence>
            {isRolling && (
              <motion.div
                dir={isFa ? 'rtl' : 'ltr'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mt-2 font-serif text-lg tracking-wider text-[#f4efe6] drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] pointer-events-none"
              >
                {L(lang, 'Rolling…', 'داره می‌چرخه...')}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Advantage / Disadvantage Diamond Crest */}
          <AnimatePresence>
            {!currentRoll && !isRolling && !isMultiMode && advantageMode !== 'none' && (
              <BG3FateDiamond mode={advantageMode} />
            )}
          </AnimatePresence>
        </div>
      </main>
      )}

      {/* Compact Floating Feature Quick-Rail (Desktop Left Edge — Zero Center/Bottom Crowding) */}
      {workspaceMode === 'dice' && (
      <aside
        aria-label="Roll modifiers and modes"
        className="bg3-deck hidden md:flex fixed left-5 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-1.5 liquid-glass-dock border border-white/15 rounded-[34px] p-2 w-[74px]"
      >
        {/* 1. Modifier Stepper */}
        <div className="w-full rounded-2xl bg-white/[0.04] border border-white/10 py-1.5 px-1 flex flex-col items-center gap-1">
          <div className="flex items-center gap-1">
            <SigilModifier className="w-4 h-4" />
            <span className="font-mono text-xs font-semibold text-[#faf6ee] tabular-nums">
              {modifier > 0 ? `+${modifier}` : modifier}
            </span>
          </div>
          <div className="flex items-center justify-center gap-1 w-full">
            <button
              onClick={() => {
                soundFx.click(soundEnabled);
                setModifier((m) => m - 1);
              }}
              className="w-6 h-5 rounded-lg bg-white/8 hover:bg-white/18 flex items-center justify-center text-slate-200 cursor-pointer transition-colors"
              aria-label={L(lang, 'Decrease Modifier', 'کم کردن ضریب')}
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              onClick={() => {
                soundFx.click(soundEnabled);
                setModifier((m) => m + 1);
              }}
              className="w-6 h-5 rounded-lg bg-white/8 hover:bg-white/18 flex items-center justify-center text-slate-200 cursor-pointer transition-colors"
              aria-label={L(lang, 'Increase Modifier', 'زیاد کردن ضریب')}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* 2. Fate (Adv / Dis) */}
        <button
          onClick={cycleFateMode}
          disabled={isMultiMode}
          className={cn(
            'w-full rounded-2xl py-2 px-1 flex flex-col items-center gap-1 border transition-all',
            isMultiMode
              ? 'opacity-40 cursor-not-allowed bg-white/[0.02] border-white/5 text-slate-400'
              : advantageMode === 'advantage'
              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 cursor-pointer'
              : advantageMode === 'disadvantage'
              ? 'bg-rose-500/15 border-rose-400/50 text-rose-200 cursor-pointer'
              : 'bg-white/[0.03] border-white/8 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer'
          )}
          title={
            isMultiMode
              ? L(lang, 'Advantage/Disadvantage applies to single-die rolls', 'برتری و ضعف فقط برای تک‌تاس کار می‌کنه')
              : L(lang, 'Cycle Advantage / Disadvantage', 'تغییر حالت برتری / ضعف')
          }
        >
          <SigilFate mode={isMultiMode ? 'none' : advantageMode} className="w-4 h-4" />
          <span className="font-sans text-[10px] font-medium leading-none">
            {isMultiMode
              ? L(lang, 'Fate', 'شانس')
              : advantageMode === 'advantage'
              ? L(lang, 'Adv', 'برتری')
              : advantageMode === 'disadvantage'
              ? L(lang, 'Dis', 'ضعف')
              : L(lang, 'Fate', 'شانس')}
          </span>
        </button>

        {/* 3. Guidance +1d4 */}
        <button
          onClick={() => {
            soundFx.click(soundEnabled);
            setIsGuidanceActive((prev) => !prev);
          }}
          className={cn(
            'w-full rounded-2xl py-2 px-1 flex flex-col items-center gap-1 border transition-all cursor-pointer',
            isGuidanceActive
              ? 'bg-amber-500/16 border-amber-400/55 text-amber-200'
              : 'bg-white/[0.03] border-white/8 text-slate-300 hover:bg-white/10 hover:text-white'
          )}
          title={L(lang, 'Toggle +1d4 Guidance', 'اضافه کردن +1d4 راهنمایی')}
        >
          <SigilGuidance active={isGuidanceActive} className="w-4 h-4" />
          <span className="font-sans text-[10px] font-medium leading-none tabular-nums">
            {isGuidanceActive ? '+1d4' : L(lang, 'Guide', 'راهنما')}
          </span>
        </button>

        {/* 4. Dice Pool */}
        <div className="relative w-full">
          <button
            onClick={() => {
              soundFx.click(soundEnabled);
              setIsMultiMode((prev) => {
                const next = !prev;
                if (!next) setSelectedPool({});
                return next;
              });
            }}
            className={cn(
              'w-full rounded-2xl py-2 px-1 flex flex-col items-center gap-1 border transition-all cursor-pointer',
              isMultiMode
                ? 'bg-indigo-500/18 border-indigo-400/55 text-indigo-200'
                : 'bg-white/[0.03] border-white/8 text-slate-300 hover:bg-white/10 hover:text-white'
            )}
            title={L(lang, 'Toggle Multi-Dice Pool', 'پرتاب چند تاس با هم')}
          >
            <SigilPool active={isMultiMode} className="w-4 h-4" />
            <span className="font-sans text-[10px] font-medium leading-none tabular-nums">
              {isMultiMode ? L(lang, `${poolTotalCount} Dice`, `${poolTotalCount} تاس`) : L(lang, 'Pool', 'چندتایی')}
            </span>
          </button>
          {isMultiMode && poolTotalCount > 0 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                soundFx.click(soundEnabled);
                setSelectedPool({});
              }}
              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#120e1b] border border-rose-400/60 text-rose-300 flex items-center justify-center text-[10px] cursor-pointer"
              title={L(lang, 'Clear pool', 'خالی کردن تاس‌ها')}
              aria-label={L(lang, 'Clear pool', 'خالی کردن تاس‌ها')}
            >
              ×
            </button>
          )}
        </div>

        {/* 5. Finish */}
        <button
          onClick={() => {
            soundFx.click(soundEnabled);
            setIsSettingsOpen(true);
          }}
          className="w-full rounded-2xl py-2 px-1 flex flex-col items-center gap-1 bg-white/[0.03] border border-white/8 hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer"
          title={`${L(lang, 'Dice Finish', 'جنس تاس')}: ${translateMaterialName(selectedMaterialObj.id, selectedMaterialObj.name, lang)}`}
        >
          <DiceIcon type={activeDice} material={material} className="w-4 h-4" />
          <span className="font-sans text-[10px] font-medium leading-none truncate max-w-[58px]">
            {L(lang, 'Finish', 'جنس تاس')}
          </span>
        </button>
      </aside>
      )}

      {/* Clean Minimal Bottom Section: Tapered Bonus Rule + Compact Mobile Strip + Liquid Glass Dice Dock */}
      {workspaceMode === 'dice' && (
      <footer className="bg3-deck relative z-30 w-full pb-4 pt-1 px-3 sm:px-6">
        <div className="max-w-3xl mx-auto flex flex-col items-center gap-2">
          {/* Mobile-Only Ultra-Compact Feature Pills */}
          <div className="flex md:hidden items-center justify-start sm:justify-center gap-1.5 w-full overflow-x-auto py-0.5 hide-scrollbar">
            <div className="flex items-center gap-1 px-2 h-8 rounded-full liquid-glass-pill border border-white/15 shrink-0">
              <button
                onClick={() => {
                  soundFx.click(soundEnabled);
                  setModifier((m) => m - 1);
                }}
                className="w-5 h-5 rounded-full flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                aria-label={L(lang, 'Decrease Modifier', 'کم کردن ضریب')}
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="font-mono text-[11px] font-semibold text-[#faf6ee] tabular-nums px-0.5">
                {L(lang, 'Mod', 'ضریب')} {modifier >= 0 ? `+${modifier}` : modifier}
              </span>
              <button
                onClick={() => {
                  soundFx.click(soundEnabled);
                  setModifier((m) => m + 1);
                }}
                className="w-5 h-5 rounded-full flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                aria-label={L(lang, 'Increase Modifier', 'زیاد کردن ضریب')}
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            <button
              onClick={cycleFateMode}
              disabled={isMultiMode}
              className={cn(
                'h-8 px-3 rounded-full border text-[11px] font-sans font-medium flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all',
                isMultiMode
                  ? 'opacity-40 cursor-not-allowed bg-white/[0.02] border-white/10 text-slate-400'
                  : advantageMode === 'advantage'
                  ? 'bg-emerald-500/18 border-emerald-400/55 text-emerald-200 cursor-pointer'
                  : advantageMode === 'disadvantage'
                  ? 'bg-rose-500/18 border-rose-400/55 text-rose-200 cursor-pointer'
                  : 'liquid-glass-pill border-white/15 text-slate-200 cursor-pointer'
              )}
              title={
                isMultiMode
                  ? L(lang, 'Advantage/Disadvantage applies to single-die rolls', 'برتری و ضعف فقط برای تک‌تاس کار می‌کنه')
                  : L(lang, 'Cycle Advantage / Disadvantage', 'تغییر حالت برتری / ضعف')
              }
            >
              <SigilFate mode={isMultiMode ? 'none' : advantageMode} className="w-3.5 h-3.5" />
              <span>
                {isMultiMode
                  ? L(lang, 'Fate', 'شانس')
                  : advantageMode === 'advantage'
                  ? L(lang, 'Adv', 'برتری')
                  : advantageMode === 'disadvantage'
                  ? L(lang, 'Dis', 'ضعف')
                  : L(lang, 'Fate', 'شانس')}
              </span>
            </button>

            <button
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsGuidanceActive((prev) => !prev);
              }}
              className={cn(
                'h-8 px-3 rounded-full border text-[11px] font-sans font-medium flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer',
                isGuidanceActive
                  ? 'bg-amber-500/18 border-amber-400/55 text-amber-200'
                  : 'liquid-glass-pill border-white/15 text-slate-200'
              )}
            >
              <SigilGuidance active={isGuidanceActive} className="w-3.5 h-3.5" />
              <span>+1d4</span>
            </button>

            <button
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsMultiMode((prev) => {
                  const next = !prev;
                  if (!next) setSelectedPool({});
                  return next;
                });
              }}
              className={cn(
                'h-8 px-3 rounded-full border text-[11px] font-sans font-medium flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer',
                isMultiMode
                  ? 'bg-indigo-500/18 border-indigo-400/55 text-indigo-200'
                  : 'liquid-glass-pill border-white/15 text-slate-200'
              )}
            >
              <SigilPool active={isMultiMode} className="w-3.5 h-3.5" />
              <span>{isMultiMode ? L(lang, `${poolTotalCount} Dice`, `${poolTotalCount} تاس`) : L(lang, 'Pool', 'چندتایی')}</span>
            </button>

            <button
              onClick={() => {
                soundFx.click(soundEnabled);
                setIsSettingsOpen(true);
              }}
              className="h-8 px-3 rounded-full liquid-glass-pill border border-white/15 text-[11px] font-sans font-medium text-slate-200 flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <DiceIcon type={activeDice} material={material} className="w-3.5 h-3.5" />
              <span>{L(lang, 'Finish', 'جنس تاس')}</span>
            </button>
          </div>

          {/* BG3 Tapered Hairline & Total Bonus Readout */}
          <div className="w-full max-w-sm flex flex-col items-center gap-1">
            <div className="w-full h-px bg-gradient-to-r from-transparent via-[#c7a362]/50 to-transparent" />
            <div dir={isFa ? 'rtl' : 'ltr'} className="flex items-center gap-2.5 text-sm font-serif text-[#e8dfd0] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
              <span>{isMultiMode ? L(lang, 'Active Pool', 'دسته فعلی') : L(lang, 'Total Bonus', 'ضریب کل')}</span>
              <span dir="ltr" className="font-mono text-xs font-semibold text-[#faf6ee] tabular-nums">
                {totalBonusDisplay}
              </span>
              <span aria-hidden="true" className="text-[#c7a362]/55">·</span>
              <button
                onClick={() => {
                  soundFx.click(soundEnabled);
                  setDcEnabled((prev) => !prev);
                }}
                className="font-sans text-xs text-slate-300 hover:text-white cursor-pointer transition-colors"
              >
                {dcEnabled ? L(lang, `DC ${dcValue}`, `درجه سختی ${dcValue}`) : L(lang, 'No DC', 'بدون درجه سختی')}
              </button>
            </div>
          </div>

          {/* Single Floating Apple Liquid Glass Dice Dock */}
          <div
            className={cn(
              'liquid-glass-dock rounded-full border px-2.5 py-1.5 flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full hide-scrollbar transition-all duration-300',
              isDockHighlighted
                ? 'border-[#dfc088] shadow-[0_0_26px_rgba(223,192,136,0.45)] scale-[1.02]'
                : 'border-white/18'
            )}
          >
            {DICE_TYPES.map((dice) => {
              const countInPool = selectedPool[dice] || 0;
              const isSelected = isMultiMode ? countInPool > 0 : activeDice === dice;
              return (
                <button
                  key={dice}
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.blur();
                    if (isMultiMode) {
                      soundFx.click(soundEnabled);
                      setSelectedPool((prev) => ({
                        ...prev,
                        [dice]: (prev[dice] || 0) + 1,
                      }));
                    } else {
                      if (isRollingRef.current || isRolling) return;
                      handleRoll(dice);
                    }
                  }}
                  className={cn(
                    'relative flex items-center gap-1.5 px-3 h-10 rounded-full transition-all duration-200 cursor-pointer shrink-0 whitespace-nowrap hover:-translate-y-0.5',
                    isSelected
                      ? 'bg-white/16 border border-white/20 backdrop-blur-sm text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)]'
                      : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
                  )}
                  title={isMultiMode ? L(lang, `Add ${dice} to pool`, `اضافه کردن ${dice}`) : L(lang, `Roll ${dice}`, `پرتاب ${dice}`)}
                >
                  <DiceIcon
                    type={dice}
                    material={material}
                    className="w-5 h-5 shrink-0"
                  />
                  <span className="font-sans text-xs font-medium tracking-tight">
                    {dice}
                  </span>
                  {isMultiMode && countInPool > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-[#f5e3be] tabular-nums">
                      ×{countInPool}
                    </span>
                  )}
                </button>
              );
            })}

            {isMultiMode && poolTotalCount > 0 && (
              <>
                <span aria-hidden="true" className="w-px h-5 bg-white/15 mx-1 shrink-0" />
                <button
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.blur();
                    if (isRollingRef.current || isRolling) return;
                    handleRoll();
                  }}
                  className="h-9 px-4 rounded-full bg-[#e5cb94] hover:bg-[#f2dfb7] text-[#120e1b] font-sans text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {L(lang, 'Roll Pool', 'همه‌شو بنداز')}
                </button>
              </>
            )}
          </div>
        </div>
      </footer>
      )}

      {/* History Drawer (Liquid Glass) */}
      <AnimatePresence>
        {isHistoryOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                setIsHistoryOpen(false);
              }}
              className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm"
            />
            <motion.aside
              dir={isFa ? 'rtl' : 'ltr'}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="history-modal fixed top-0 right-0 h-full w-80 md:w-96 liquid-glass-drawer z-50 border-l border-white/12 flex flex-col"
            >
              <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center">
                <div>
                  {!isFa && (
                    <span className="block font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-[#dfc088]/85 mb-0.5">
                      Session Chronicle
                    </span>
                  )}
                  <h2 className="font-serif text-2xl font-semibold text-[#f4efe6] leading-tight">
                    {L(lang, 'Roll History', 'تاریخچه تاس‌ها')}
                  </h2>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={clearHistory}
                    className="p-2 text-slate-400 hover:text-rose-300 rounded-full hover:bg-white/8 transition-colors cursor-pointer"
                    title={L(lang, 'Clear history', 'پاک کردن تاریخچه')}
                    aria-label={L(lang, 'Clear history', 'پاک کردن تاریخچه')}
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setIsHistoryOpen(false)}
                    className="p-2 text-slate-400 hover:text-white rounded-full hover:bg-white/8 transition-colors cursor-pointer"
                    title={L(lang, 'Close', 'بستن')}
                    aria-label={L(lang, 'Close history', 'بستن تاریخچه')}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-white/8 hide-scrollbar">
                {history.length === 0 ? (
                  <p className="text-slate-400 text-center font-serif italic text-base mt-12">
                    {L(lang, 'No rolls recorded yet.', 'هنوز تاسی نینداختی!')}
                  </p>
                ) : (
                  history.map((roll) => (
                    <div key={roll.id} className="py-4 first:pt-1">
                      <div className="flex items-center justify-between text-xs text-slate-400 gap-2">
                        <span className="font-sans font-semibold text-slate-200 tracking-[0.01em] truncate">
                          {roll.checkLabel ? `${translateCheckLabel(roll.checkLabel, lang)} · ` : ''}
                          <span className="font-mono font-normal text-slate-400">
                            {translateRollNotation(roll.notation, lang)}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums shrink-0 text-slate-400">
                          {new Date(roll.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-baseline justify-between gap-3">
                        <span
                          className={cn(
                            'text-3xl font-serif font-bold tabular-nums',
                            roll.isCriticalSuccess
                              ? 'text-amber-300'
                              : roll.isCriticalFailure
                              ? 'text-rose-400'
                              : 'text-[#faf6ee]'
                          )}
                        >
                          {roll.total}
                        </span>

                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-400">
                          <span dir="ltr">[{roll.rolls.join(', ')}]</span>
                          {roll.guidanceValue !== undefined && (
                            <span className="text-amber-300">+{roll.guidanceValue}</span>
                          )}
                          {roll.dcTarget != null && (
                            <span
                              className={cn(
                                'font-sans font-semibold text-[11px]',
                                roll.dcPassed ? 'text-emerald-300' : 'text-rose-300'
                              )}
                            >
                              {roll.dcPassed
                                ? L(lang, `Pass · DC ${roll.dcTarget}`, `قبول شد (DC ${roll.dcTarget})`)
                                : L(lang, `Fail · DC ${roll.dcTarget}`, `نشد (DC ${roll.dcTarget})`)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Customize Drawer (Liquid Glass) */}
      <AnimatePresence>
        {isSettingsOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                setIsSettingsOpen(false);
              }}
              className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm"
            />
            <motion.aside
              dir={isFa ? 'rtl' : 'ltr'}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="settings-modal fixed top-0 right-0 h-full w-[92vw] sm:w-[460px] md:w-[540px] liquid-glass-drawer z-50 border-l border-white/12 flex flex-col"
            >
              <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center">
                <div>
                  {!isFa && (
                    <span className="block font-sans text-[11px] font-semibold uppercase tracking-[0.12em] text-[#dfc088]/85 mb-0.5">
                      Table Aesthetics & Audio
                    </span>
                  )}
                  <h2 className="font-serif text-2xl font-semibold text-[#f4efe6] leading-tight">
                    {L(lang, 'Customize Table', 'چیدمان و ظاهر میز')}
                  </h2>
                </div>
                <button
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-full hover:bg-white/8 transition-colors cursor-pointer"
                  aria-label={L(lang, 'Close settings', 'بستن تنظیمات')}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-7 hide-scrollbar">
                {/* Ambient Audio Player */}
                <BardicSoundscapes player={bardicPlayer} />

                {/* Dice Finishes */}
                <section className="space-y-3.5 pt-4 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-[#dfc088]" />
                      <h3 className="font-serif text-lg font-semibold text-[#f4efe6]">
                        {L(lang, 'Dice Material', 'جنس و رنگ تاس‌ها')}
                      </h3>
                    </div>
                    {!isFa && (
                      <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                        {MATERIALS.length} Finishes
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {MATERIALS.map((mat) => (
                      <button
                        key={mat.id}
                        onClick={() => {
                          soundFx.click(soundEnabled);
                          setMaterial(mat.id);
                        }}
                        className={cn(
                          'flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-all duration-150 cursor-pointer',
                          isFa ? 'text-right' : 'text-left',
                          material === mat.id
                            ? 'bg-white/12 border-[#dfc088]/75 text-white ring-1 ring-[#dfc088]/25'
                            : 'bg-black/30 border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                        )}
                      >
                        <div className={cn('w-4 h-4 rounded-full shrink-0 border border-white/25', mat.color)} />
                        <span className="text-xs font-sans font-semibold tracking-[0.01em] truncate">
                          {translateMaterialName(mat.id, mat.name, lang)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Environment Backdrops */}
                <section className="space-y-4 pt-4 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-[#dfc088]" />
                      <h3 className="font-serif text-lg font-semibold text-[#f4efe6]">
                        {L(lang, 'Environment', 'فضا و پس‌زمینه')}
                      </h3>
                    </div>
                    {!isFa && (
                      <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                        Atmosphere
                      </span>
                    )}
                  </div>

                  {/* Opacity */}
                  <div className="space-y-2 rounded-xl bg-black/25 border border-white/10 p-3.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-sans font-medium text-slate-200">
                        {L(lang, 'Backdrop Opacity', 'شفافیت عکس پس‌زمینه')}
                      </span>
                      <span className="font-mono font-medium text-[#dfc088] tabular-nums">{Math.round(bgOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={bgOpacity}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setBgOpacity(val);
                        localStorage.setItem('arcane_dice_bg_opacity', String(val));
                      }}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-[#dfc088]"
                    />
                  </div>

                  {/* Atmospheric Tint */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-sans font-semibold uppercase tracking-[0.1em] text-slate-400 block">
                      {L(lang, 'Backdrop Tint', 'تم رنگی فضا')}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {BACKGROUND_TINTS.map((tint) => (
                        <button
                          key={tint.id}
                          onClick={() => {
                            soundFx.click(soundEnabled);
                            setBgTint(tint.id);
                            localStorage.setItem('arcane_dice_bg_tint', tint.id);
                          }}
                          className={cn(
                            'py-2 px-3 rounded-xl text-xs font-sans font-semibold tracking-[0.01em] transition-all border flex items-center gap-2 cursor-pointer whitespace-nowrap',
                            bgTint === tint.id
                              ? 'bg-white/12 border-[#dfc088]/75 text-white ring-1 ring-[#dfc088]/25'
                              : 'bg-black/30 border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                          )}
                        >
                          <div className={cn('w-3 h-3 rounded-full border border-white/25 shrink-0', tint.bgClass)} />
                          <span className="truncate">{translateTintName(tint.id, tint.name, lang)}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Custom Backdrops */}
                  <div className="space-y-2.5">
                    <span className="text-[11px] font-sans font-semibold uppercase tracking-[0.1em] text-slate-400 block">
                      {L(lang, 'Custom Backdrops', 'پس‌زمینه دلخواه خودت')}
                    </span>
                    <label className="flex flex-col items-center justify-center border border-dashed border-white/20 hover:border-[#dfc088]/70 rounded-xl p-4 cursor-pointer bg-black/20 hover:bg-black/35 transition-all">
                      <Upload className="w-4 h-4 text-[#dfc088] mb-1" />
                      <span className="text-xs text-slate-200 font-sans font-semibold">
                        {L(lang, 'Upload Image or GIF', 'یه عکس یا گیف بفرست')}
                      </span>
                      <span className="text-[11px] font-sans text-slate-400 mt-0.5">
                        {L(lang, 'PNG, JPG, GIF supported', 'فرمت‌های PNG، JPG و GIF')}
                      </span>
                      <input type="file" accept="image/*" onChange={handleBgUpload} className="hidden" />
                    </label>
                    {uploadNotice && (
                      <p className="text-xs text-rose-300">{uploadNotice}</p>
                    )}

                    {customBgs.length > 0 && (
                      <div className="grid grid-cols-2 gap-2.5">
                        {customBgs.map((bg) => (
                          <div
                            key={bg.id}
                            onClick={() => {
                              soundFx.click(soundEnabled);
                              setBgImage(bg.url);
                              try {
                                localStorage.setItem('arcane_dice_bg_image', bg.url);
                              } catch {
                                // Ignore storage error
                              }
                            }}
                            className={cn(
                              'relative h-16 rounded-xl overflow-hidden border transition-all cursor-pointer group flex items-center justify-center',
                              bgImage === bg.url
                                ? 'border-[#dfc088] ring-1 ring-[#dfc088]/30'
                                : 'border-white/10 hover:border-white/30'
                            )}
                          >
                            <div
                              className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                              style={{ backgroundImage: `url(${bg.url})` }}
                            />
                            <div className="absolute inset-0 bg-black/45" />
                            <span className="relative z-10 px-2 text-center text-xs font-sans text-slate-100 font-semibold truncate w-full">
                              {bg.name}
                            </span>
                            <button
                              onClick={(e) => handleDeleteCustomBg(bg.id, e)}
                              className="absolute top-1 right-1 z-20 p-1 bg-black/80 hover:bg-rose-600 text-slate-300 hover:text-white rounded-md transition-colors opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                              title={L(lang, 'Delete Backdrop', 'حذف پس‌زمینه')}
                              aria-label={L(lang, `Delete ${bg.name} backdrop`, `حذف پس‌زمینه ${bg.name}`)}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Preset Environments */}
                  <div className="space-y-2.5">
                    <span className="text-[11px] font-sans font-semibold uppercase tracking-[0.1em] text-slate-400 block">
                      {L(lang, 'Preset Environments', 'محیط‌های آماده')}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {BACKGROUNDS.map((bg) => (
                        <button
                          key={bg.id}
                          onClick={() => {
                            soundFx.click(soundEnabled);
                            setBgImage(bg.url);
                            localStorage.setItem('arcane_dice_bg_image', bg.url);
                          }}
                          className={cn(
                            'relative h-16 rounded-xl overflow-hidden border transition-all group flex items-center justify-center cursor-pointer',
                            bgImage === bg.url
                              ? 'border-[#dfc088] ring-1 ring-[#dfc088]/30'
                              : 'border-white/10 hover:border-white/30'
                          )}
                        >
                          <div
                            className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                            style={{ backgroundImage: `url(${bg.url})` }}
                          />
                          <div className="absolute inset-0 bg-black/45 group-hover:bg-black/30 transition-colors" />
                          <span className="relative z-10 px-2 font-sans text-xs text-slate-100 font-semibold truncate">
                            {translateBackgroundName(bg.id, bg.name, lang)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Ikol Co-DM Companion */}
                <section className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Feather className="w-4 h-4 text-[#dfc088] shrink-0" />
                    <div>
                      <h3 className="text-base font-serif font-semibold text-[#f4efe6]">
                        {L(lang, 'Ikol Co-DM Companion', 'ایکول — دستیار هوش مصنوعی')}
                      </h3>
                      <p className="text-xs font-sans text-slate-400">
                        {L(lang, 'Storytelling oracle, rules guide & map hooks', 'همراه قصه‌گویی و مدیریت بازی')}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      soundFx.click(soundEnabled);
                      setIsA2ABridgeOpen(true);
                      setIsSettingsOpen(false);
                    }}
                    className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/18 border border-[#dfc088]/35 text-xs font-sans font-semibold text-[#f5e3be] transition-all flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <span>{L(lang, 'Open', 'باز کن')}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#dfc088]" />
                  </button>
                </section>

                {/* Code Sanctum */}
                <section className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Binary className="w-4 h-4 text-[#dfc088] shrink-0" />
                    <div>
                      <h3 className="text-base font-serif font-semibold text-[#f4efe6]">
                        {L(lang, 'Esoteric Code Sanctum', 'تالار کدهای باستانی')}
                      </h3>
                      <p className="text-xs font-sans text-slate-400">
                        {L(lang, 'Unlock exclusive compiler dice finishes', 'طرح‌های مخفی و باحال برای تاس')}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      soundFx.click(soundEnabled);
                      setIsVaultOpen(true);
                      setIsSettingsOpen(false);
                    }}
                    className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/18 border border-white/15 text-xs font-sans font-semibold text-white transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Terminal className="w-3.5 h-3.5 text-[#dfc088]" />
                    {L(lang, 'Open', 'باز کن')}
                  </button>
                </section>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <ArcaneVault
        isOpen={isVaultOpen}
        onClose={() => setIsVaultOpen(false)}
        onApplySkin={(newMat) => {
          setMaterial(newMat);
        }}
        currentMaterial={material}
      />

      <A2ABridgeModal
        isOpen={isA2ABridgeOpen}
        onClose={() => setIsA2ABridgeOpen(false)}
        onSwitchToDiceMode={() => switchWorkspaceMode('dice')}
        tableSnapshot={tableSnapshot}
        campaignState={campaignState}
        onUpdateCampaignState={handleInternalUpdateScene}
        pausedEquolTask={pausedEquolTask}
        onSetPausedEquolTask={setPausedEquolTask}
        agentCard={
          internalAgentRef.current?.getAgentCard() ||
          buildArcaneDiceAgentCard(
            typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
          )
        }
        onExecuteInternalAction={(action) =>
          internalAgentRef.current
            ? internalAgentRef.current.executeLocalAction(action)
            : { ok: false }
        }
        pendingPrompt={pendingIkolPrompt}
        onConsumePendingPrompt={handleConsumePendingIkolPrompt}
      />
    </div>
  );
}
