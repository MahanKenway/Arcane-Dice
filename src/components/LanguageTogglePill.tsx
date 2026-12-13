import React from 'react';
import { useAppLanguage } from '../i18n';
import { soundFx } from '../utils/soundFx';
import { cn } from '../utils';

interface LanguageTogglePillProps {
  soundEnabled?: boolean;
  className?: string;
}

export default function LanguageTogglePill({
  soundEnabled = true,
  className,
}: LanguageTogglePillProps) {
  const { lang, setLang } = useAppLanguage();

  return (
    <div
      role="group"
      aria-label={lang === 'fa' ? 'انتخاب زبان سایت' : 'Site language'}
      className={cn(
        'inline-flex items-center rounded-full bg-black/35 border border-white/12 p-0.5 shrink-0',
        className
      )}
    >
      <button
        type="button"
        onClick={() => {
          if (lang !== 'en') {
            soundFx.click(soundEnabled);
            setLang('en');
          }
        }}
        aria-pressed={lang === 'en'}
        className={cn(
          'px-2 py-0.5 rounded-full text-[11px] font-mono font-medium transition-all cursor-pointer leading-tight',
          lang === 'en'
            ? 'bg-[#dfc088]/25 text-[#faf0d7] border border-[#dfc088]/55 shadow-xs'
            : 'text-slate-400 hover:text-slate-200 border border-transparent'
        )}
        title="English"
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => {
          if (lang !== 'fa') {
            soundFx.click(soundEnabled);
            setLang('fa');
          }
        }}
        aria-pressed={lang === 'fa'}
        lang="fa"
        className={cn(
          'px-2.5 py-0.5 rounded-full text-[11px] font-sans font-medium transition-all cursor-pointer leading-tight',
          lang === 'fa'
            ? 'bg-[#dfc088]/25 text-[#faf0d7] border border-[#dfc088]/55 shadow-xs'
            : 'text-slate-400 hover:text-slate-200 border border-transparent'
        )}
        title="فارسی"
      >
        فارسی
      </button>
    </div>
  );
}
