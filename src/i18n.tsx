import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PinCategory, TableAtmospherePreset, TableSoundscapeMood } from './table/types';

export type AppLanguage = 'en' | 'fa';

const STORAGE_KEY = 'arcane_dice_ui_lang';

interface LanguageContextValue {
  lang: AppLanguage;
  isFa: boolean;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  isFa: false,
  setLang: () => {},
  toggleLang: () => {},
});

function loadSavedLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'fa' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => loadSavedLanguage());

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'fa' ? 'en' : 'fa');
  }, [lang, setLang]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  return (
    <LanguageContext.Provider
      value={{
        lang,
        isFa: lang === 'fa',
        setLang,
        toggleLang,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useAppLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

/** Concise inline picker that keeps UI strings sharp and zero-overhead. */
export function L(lang: AppLanguage, en: string, fa: string): string {
  return lang === 'fa' ? fa : en;
}

const CHECK_LABELS_FA: Record<string, string> = {
  Charisma: 'چک کاریزما',
  Arcana: 'جادوشناسی',
  Persuasion: 'متقاعدسازی',
  Perception: 'دقت و حواس',
  Stealth: 'مخفی‌کاری',
  Investigation: 'تحقیق و کشف',
  'Ability Check': 'چک توانایی',
  'Persuasion Check': 'چک متقاعدسازی',
  'Perception Check': 'چک دقت و حواس',
  'Stealth Check': 'چک مخفی‌کاری',
  'Attack Roll': 'تاس حمله',
  'Saving Throw': 'پرتاب نجات',
  'Arcana Check': 'چک جادوشناسی',
  Initiative: 'نوبت‌گیری',
  'Sleight of Hand': 'چک تردستی',
  'Investigation Check': 'چک تحقیق و کشف',
  'Arcane Dice': 'تاس جادویی',
  'STR Check': 'چک قدرت (STR)',
  'DEX Check': 'چک چابکی (DEX)',
  'CON Check': 'چک بنیه (CON)',
  'INT Check': 'چک هوش (INT)',
  'WIS Check': 'چک بینش (WIS)',
  'CHA Check': 'چک کاریزما (CHA)',
  'Death Save': 'تاس مرگ و زندگی',
  Concentration: 'تمرکز (CON)',
  'Concentration Save': 'تاس حفظ تمرکز',
};

export function translateRollNotation(notation: string, lang: AppLanguage): string {
  if (lang !== 'fa') return notation;
  return notation.replace(/\(Adv\)/g, '(برتری)').replace(/\(Dis\)/g, '(ضعف)');
}

export function translateCheckLabel(label: string | undefined, lang: AppLanguage): string {
  if (!label) return lang === 'fa' ? 'تاس آزاد' : 'Free Roll';
  if (lang !== 'fa') return label;
  if (CHECK_LABELS_FA[label]) return CHECK_LABELS_FA[label];
  if (label.startsWith('Quick ')) {
    return `تاس سریع ${label.slice(6)}`;
  }
  return label
    .replace(/\(Hit\)/g, '(ضربه)')
    .replace(/\(Dmg\)/g, '(دمیج)')
    .replace(/\bDeath Save\b/g, 'تاس مرگ و زندگی')
    .replace(/\bConcentration\b/g, 'حفظ تمرکز')
    .replace(/\bSave\b/g, 'پرتاب نجات')
    .replace(/\bCheck\b/g, 'چک')
    .replace(/\bAttack\b/g, 'حمله')
    .replace(/\bDamage\b/g, 'دمیج')
    .replace(/\bInitiative\b/g, 'نوبت‌گیری')
    .replace(/\bPerception\b/g, 'دقت')
    .replace(/\bStealth\b/g, 'مخفی‌کاری')
    .replace(/\bPersuasion\b/g, 'متقاعدسازی')
    .replace(/\bArcana\b/g, 'جادوشناسی');
}

const MATERIAL_NAMES_FA: Record<string, string> = {
  prismatic: 'هفت‌رنگ منشوری',
  slate: 'سنگ تیره',
  gold: 'طلای درخشان',
  ruby: 'یاقوت سرخ',
  emerald: 'زمرد جنگلی',
  amethyst: 'آمیتیست بنفش',
  rock: 'گرانیت باستانی',
  sapphire: 'یاقوت کبود',
  bronze: 'برنز کهنه',
  silver: 'نقره ستاره‌ای',
  obsidian: 'ابسیدین سیاه',
  rust: 'آهن زنگ‌زده',
  wooden: 'چوب قدیمی',
  gemstone: 'فیروزه سنگی',
  marble: 'مرمر بنفش',
  metal_bg: 'فلز فیروزه‌ای',
  smooth: 'رز صیقلی',
  smooth_pip: 'زمرد نقطه‌دار',
  rolling: 'طلاکوب کلاسیک',
  holyc: 'سبک Holy C',
  zig: 'سبک Zig',
  cobol: 'سبک COBOL',
};

export function translateMaterialName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return MATERIAL_NAMES_FA[id] || enName;
}

const TINT_NAMES_FA: Record<string, string> = {
  slate: 'تیره دودی',
  indigo: 'نیلی شبانه',
  rose: 'مخملی زرشکی',
  emerald: 'زمرد تیره',
  purple: 'بنفش جادویی',
  none: 'شیشه طبیعی',
};

export function translateTintName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return TINT_NAMES_FA[id] || enName;
}

const BACKGROUND_NAMES_FA: Record<string, string> = {
  disco_harbor: 'میخانه بندرگاه',
  disco_street: 'خیابون بارونی',
  disco_ruins: 'خرابه‌های ساحلی',
  disco_study: 'اتاق کارآگاه',
  sky_temple: 'معبد آسمونی',
  cyber_arcade: 'آرکید سایبرپانک',
  coral_reef: 'پناهگاه مرجانی',
  necro_crypt: 'سرداب اسرارآمیز',
  chrono_tower: 'برج زمان',
  alchemy_lab: 'آزمایشگاه کیمیاگری',
  fey_canopy: 'جنگل پریان',
  magma_cathedral: 'کلیسای آتشفشانی',
  underwater_ruins: 'خرابه‌های زیر آب',
  desert_oasis: 'واحه کویر',
  haunted_mansion: 'عمارت تسخیرشده',
  snowy_peak: 'قله برفی',
  cursed_swamp: 'باتلاق مرموز',
  temple_falls: 'معبد آبشار',
  forge: 'آهنگری دورف‌ها',
  crystal: 'غار کریستالی',
  floating: 'جزیره معلق',
  cyber: 'خیابون سایبری',
  library: 'کتابخونه دنج',
  tavern: 'کنار آتش میخانه',
  dungeon: 'راهرو سیاه‌چال',
  void: 'سحابی ستاره‌ای',
  dragon: 'لانه اژدها',
  ruins: 'خرابه‌های باستانی',
  neon: 'تالار نئونی',
  forest: 'جنگل تاریک الف‌ها',
  underdark: 'غارهای درخشان زیرزمین',
  abyss: 'اعماق تاریک',
  desert: 'کویر سوزان',
  frozen: 'قلعه یخی',
  citadel: 'دژ معلق',
  ship: 'کشتی فضایی ستاره‌نور',
  temple: 'معبد غرق‌شده',
};

export function translateBackgroundName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return BACKGROUND_NAMES_FA[id] || enName;
}

const CONDITIONS_FA: Record<string, string> = {
  Concentrating: 'در حال تمرکز',
  Blessed: 'برکت‌گرفته',
  Hasted: 'شتاب‌گرفته',
  Poisoned: 'مسموم',
  Prone: 'زمین‌خورده',
  Stunned: 'گیج و مبهوت',
  Frightened: 'ترسیده',
  Invisible: 'نامرئی',
};

export function translateCondition(condition: string, lang: AppLanguage): string {
  if (lang !== 'fa') return condition;
  return CONDITIONS_FA[condition] || condition;
}

const SKILLS_FA: Record<string, string> = {
  Athletics: 'ورزیدگی',
  Acrobatics: 'چابکی',
  'Sleight of Hand': 'تردستی',
  Stealth: 'مخفی‌کاری',
  Arcana: 'جادوشناسی',
  History: 'تاریخ',
  Investigation: 'بررسی و تحقیق',
  Nature: 'طبیعت',
  Religion: 'مذهب',
  'Animal Handling': 'رام کردن حیوان',
  Insight: 'فراست',
  Medicine: 'پزشکی',
  Perception: 'دقت و حواس',
  Survival: 'بقا در طبیعت',
  Deception: 'فریب',
  Intimidation: 'ارعاب',
  Performance: 'هنرنمایی',
  Persuasion: 'متقاعدسازی',
};

export function translateSkillName(skill: string, lang: AppLanguage): string {
  if (lang !== 'fa') return skill;
  return SKILLS_FA[skill] || skill;
}

const PIN_LABELS_FA: Record<PinCategory, string> = {
  lore: 'داستان و نشانه',
  quest: 'مأموریت',
  danger: 'تله و خطر',
  loot: 'غنیمت و گنج',
  npc: 'شخصیت',
  secret: 'راز مخفی دی‌ام',
};

export function translatePinCategory(cat: PinCategory, enLabel: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enLabel;
  return PIN_LABELS_FA[cat] || enLabel;
}

const ATMOSPHERE_FA: Record<TableAtmospherePreset, { label: string; short: string }> = {
  obsidian: { label: 'فضای تاریک و جادویی', short: 'تاریک' },
  daylight: { label: 'روز آفتابی', short: 'روز' },
  sunset: { label: 'غروب طلایی', short: 'غروب' },
  night: { label: 'شب پرستاره', short: 'شب' },
  rain: { label: 'هوای بارونی', short: 'بارون' },
  snow: { label: 'هوای برفی', short: 'برف' },
  ember: { label: 'میدان نبرد و خاکستر', short: 'آتش' },
};

export function translateAtmosphere(
  id: TableAtmospherePreset,
  enLabel: string,
  enShort: string,
  lang: AppLanguage
): { label: string; short: string } {
  if (lang !== 'fa') return { label: enLabel, short: enShort };
  return ATMOSPHERE_FA[id] || { label: enLabel, short: enShort };
}

const MODEL_CATEGORIES_FA: Record<string, string> = {
  all: 'همه',
  dungeon: 'سیاه‌چال',
  tavern: 'میخانه',
  ships: 'کشتی',
  village: 'روستا',
  nature: 'طبیعت',
  arcane: 'جادویی',
};

export function translateModelCategory(cat: string, lang: AppLanguage): string {
  if (lang !== 'fa') return cat;
  return MODEL_CATEGORIES_FA[cat] || cat;
}

const CHAR_CATEGORIES_FA: Record<string, string> = {
  all: 'همه',
  heroes: 'قهرمان‌ها',
  mounts: 'اسب و حیوان',
  creatures: 'هیولاها',
};

export function translateCharCategory(cat: string, lang: AppLanguage): string {
  if (lang !== 'fa') return cat;
  return CHAR_CATEGORIES_FA[cat] || cat;
}

const STARTER_TOKENS_FA: Record<string, string> = {
  paladin: 'پالادین',
  rogue: 'دزد سایه‌ها',
  mage: 'جادوگر',
  cleric: 'روحانی نور',
  goblin: 'گابلین مهاجم',
  boss: 'غول آهنی',
};

export function translateStarterTokenName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return STARTER_TOKENS_FA[id] || enName;
}

const STARTER_MAPS_FA: Record<string, string> = {
  'obsidian-grid': 'تخته سیاه خالی (شبکه تاکتیکی)',
  'tavern-brawl': 'نقشه میخانه و شومینه',
  'dungeon-corridor': 'سرداب سیاه‌چال',
  'overgrown-ruins': 'خرابه‌های جنگلی',
  'underdark-cavern': 'غارهای تاریک زیرزمین',
};

export function translateStarterMapName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return STARTER_MAPS_FA[id] || enName;
}

const CHAR_3D_FA: Record<string, string> = {
  char_knight: 'شوالیه زره‌پوش',
  char_king: 'پادشاه تاج‌دار',
  char_adventurer: 'کماندار ماجراجو',
  char_witch: 'جادوگر کلاه‌دار',
  char_maiden: 'بانوی دربار',
  char_rogue: 'یاغی چابک',
  char_horse: 'اسب جنگی',
  char_horse_white: 'اسب سفید',
  char_wolf: 'گرگ وحشی',
  char_stag: 'گوزن جنگلی',
  char_fox: 'روباه',
  char_spider: 'عنکبوت غول‌پیکر',
  char_snake: 'مار افعی',
  char_rat: 'موش سیاه‌چال',
  char_goblin: 'گابلین',
  char_raptor: 'دایناسور شکارچی',
};

export function translate3DCharacterName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return CHAR_3D_FA[id] || enName;
}

const MODEL_3D_FA: Record<string, string> = {
  chest: 'صندوق گنج',
  barrel: 'بشکه چوبی',
  crate: 'جعبه مهمات',
  table_big: 'میز بزرگ ضیافت',
  chair: 'صندلی میخانه',
  column: 'ستون سنگی',
  column_broken: 'ستون شکسته',
  arch: 'طاق سنگی',
  pedestal: 'پایه کتیبه‌دار',
  torch: 'مشعل ایستاده',
  candelabrum: 'شمعدان بلند',
  bonfire: 'آتش کمپ',
  cauldron: 'دیگ جادوگری',
  crystal: 'کریستال جادویی',
  book_open: 'کتاب طلسم روی پایه',
  statue_horse: 'مجسمه اسب جنگی',
  well: 'چاه آب سنگی',
  trap_spikes: 'تله میخ‌دار',
  banner: 'پرچم سلطنتی',
  skull: 'جمجمه قدیمی',
  tree: 'درخت کاج',
  rock_moss: 'سنگ خزه‌دار',
  prop_bed_king: 'تخت خواب سلطنتی',
  prop_bed_single: 'تخت ساده مسافرخانه',
  prop_bookshelf: 'قفسه کتاب چوبی',
  prop_carpet_rect: 'فرش راهرو',
  prop_carpet_round: 'فرش گرد',
  prop_fireplace: 'شومینه سنگی',
  prop_chandelier: 'لوستر آهنی',
  prop_couch: 'کاناپه راحتی',
  prop_table_round: 'میز گرد میخانه',
  prop_stool: 'چارپایه بار',
  prop_drawer: 'کمد کشودار',
  prop_plant: 'گلدان سبز',
  prop_viking_boat: 'کشتی وایکینگ',
  prop_sail_ship: 'کشتی بادبانی بزرگ',
  prop_boat_sail: 'قایق بادبانی',
  prop_rowboat: 'قایق پارویی',
  prop_dock: 'اسکله چوبی',
  prop_cart: 'گاری باری',
  prop_market_stand: 'غرفه بازار',
  prop_gazebo: 'آلاچیق',
  prop_bench: 'نیمکت چوبی',
  prop_hay: 'بسته کاه',
  prop_fence: 'نرده چوبی',
  prop_tower: 'برج دیده‌بانی',
  prop_bridge: 'پل سنگی',
  prop_cannon: 'توپ جنگی',
  prop_target: 'سیبل تیراندازی',
  prop_tent: 'چادر کمپ',
  prop_stairs: 'پله‌های سنگی',
  prop_trapdoor: 'دریچه مخفی کف',
  prop_bars: 'میله‌های زندان',
  prop_cobweb: 'تار عنکبوت',
  prop_lever: 'اهرم مخفی',
  prop_coin_pile: 'تپه طلا و سکه',
  prop_bag_coins: 'کیسه سکه',
  prop_crown: 'تاج پادشاهی',
  prop_chalice: 'جام طلایی',
  prop_potion: 'شیشه معجون',
  prop_scroll: 'طومار طلسم',
  prop_sword: 'شمشیر باستانی',
  prop_armor_gold: 'پایه زره طلایی',
  prop_willow: 'درخت بید مجنون',
  prop_dead_tree: 'درخت خشک و مرموز',
  prop_stump_moss: 'کنده درخت خزه‌دار',
  prop_log_moss: 'تنه درخت افتاده',
};

export function translate3DModelName(id: string, enName: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enName;
  return MODEL_3D_FA[id] || enName;
}

const AMBIENT_MOODS_FA: Record<TableSoundscapeMood, { label: string; caption: string }> = {
  silence: { label: 'سکوت', caption: 'بدون صدای محیط' },
  tavern: { label: 'گرمای میخانه', caption: 'جرقه آتیش و صدای آروم' },
  rain: { label: 'بارون و طوفان', caption: 'صدای بارون و باد ملایم' },
  dungeon: { label: 'سرداب مرموز', caption: 'پژواک غار و چکه‌ی آب' },
  combat: { label: 'طبل نبرد', caption: 'ضرب‌آهنگ جنگی و هیجان' },
  arcane: { label: 'تالار جادویی', caption: 'نوای کریستال و مرموز' },
};

export function translateAmbientMood(
  id: TableSoundscapeMood,
  enLabel: string,
  enCaption: string,
  lang: AppLanguage
): { label: string; caption: string } {
  if (lang !== 'fa') return { label: enLabel, caption: enCaption };
  return AMBIENT_MOODS_FA[id] || { label: enLabel, caption: enCaption };
}

const SOUNDBOARD_CUES_FA: Record<string, string> = {
  bell: 'زنگ میخانه',
  horn: 'شیپور نبرد',
  chime: 'زنگوله جادویی',
  nat20: '۲۰ طلایی!',
  thunder: 'رعد و برق',
};

export function translateSoundboardCue(id: string, enLabel: string, lang: AppLanguage): string {
  if (lang !== 'fa') return enLabel;
  return SOUNDBOARD_CUES_FA[id] || enLabel;
}
