import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { L, useAppLanguage } from '../i18n';

export default function OfflineIndicator() {
  const { lang, isFa } = useAppLanguage();
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      role="status"
      className="fixed bottom-4 left-4 z-50 px-3 py-1.5 rounded-full bg-[#171224]/95 border border-amber-400/45 text-amber-200 text-xs font-sans font-medium flex items-center gap-2 shadow-xl backdrop-blur-md pointer-events-none"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      <span>
        {L(
          lang,
          'Offline mode · Local dice & table cache active',
          'حالت آفلاین · تاس و میز ذخیره محلی فعالن'
        )}
      </span>
    </div>
  );
}
