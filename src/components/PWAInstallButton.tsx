import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { L, useAppLanguage } from '../i18n';
import { soundFx } from '../utils/soundFx';

export default function PWAInstallButton({
  soundEnabled = true,
  compact = false,
}: {
  soundEnabled?: boolean;
  compact?: boolean;
}) {
  const { lang } = useAppLanguage();
  const { canInstall, promptInstall } = usePWAInstall();

  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => {
        soundFx.click(soundEnabled);
        void promptInstall();
      }}
      className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-full bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-xs font-sans font-semibold text-[#faf0d7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
      title={L(lang, 'Install Arcane Dice app for offline use', 'نصب اپ آرکین دایس روی دستگاه')}
    >
      <Download className="w-3.5 h-3.5 text-[#dfc088]" />
      {!compact && <span>{L(lang, 'Install', 'نصب اپ')}</span>}
    </button>
  );
}
