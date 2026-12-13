import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Play, Copy, Check, Terminal, Code, Cpu, Gem, Binary, CheckCircle2, Monitor } from 'lucide-react';
import { EASTER_EGG_LANGUAGES, EasterEggLanguage } from '../data/easterEggs';
import { DiceMaterial } from './DiceIcons';
import { L, useAppLanguage } from '../i18n';

interface ArcaneVaultProps {
  isOpen: boolean;
  onClose: () => void;
  onApplySkin: (material: DiceMaterial) => void;
  currentMaterial: DiceMaterial;
}

export default function ArcaneVault({ isOpen, onClose, onApplySkin, currentMaterial }: ArcaneVaultProps) {
  const { lang, isFa } = useAppLanguage();
  const [selectedLang, setSelectedLang] = useState<EasterEggLanguage>(EASTER_EGG_LANGUAGES[0]);
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<'editor' | 'terminal'>('terminal');
  
  // Terminal state
  const [terminalLogs, setTerminalLogs] = useState<string[]>([]);
  const [isCompiling, setIsCompiling] = useState(false);
  const [progressLine, setProgressLine] = useState('');
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const compileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compileRunIdRef = useRef(0);

  const cancelPendingTimers = () => {
    compileRunIdRef.current += 1;
    if (compileTimerRef.current !== null) {
      clearTimeout(compileTimerRef.current);
      compileTimerRef.current = null;
    }
  };

  // Reset terminal logs and cancel running compile simulation when switching languages or closing
  useEffect(() => {
    cancelPendingTimers();
    setTerminalLogs([
      `Arcane Compiler v6.7.2 initialized for target ${selectedLang.name.toUpperCase()}...`,
      `Type "run" or press the COMPILE button above to execute.`
    ]);
    setIsCompiling(false);
    setProgressLine('');
  }, [selectedLang]);

  useEffect(() => {
    if (!isOpen) {
      cancelPendingTimers();
      setIsCompiling(false);
      setProgressLine('');
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      cancelPendingTimers();
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Scroll to bottom of terminal when logs change
  useEffect(() => {
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [terminalLogs, progressLine]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(selectedLang.code);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  const runSimulatedCompilation = () => {
    if (isCompiling) return;
    cancelPendingTimers();
    const runId = compileRunIdRef.current;
    const langId = selectedLang.id;
    const langName = selectedLang.name;

    setIsCompiling(true);
    setTerminalLogs([]);
    setProgressLine('');

    let currentLogIndex = 0;
    const logs = selectedLang.simulatedOutput;

    const printNextLine = () => {
      if (compileRunIdRef.current !== runId) return;

      if (currentLogIndex < logs.length) {
        const nextLine = logs[currentLogIndex];

        // Simulate compilation spinner for command/JIT lines
        if (nextLine.startsWith('$') || nextLine.startsWith('HC_JIT:')) {
          setProgressLine(`[COMPILING] Please wait...`);
          compileTimerRef.current = setTimeout(() => {
            if (compileRunIdRef.current !== runId) return;
            setTerminalLogs((prev) => [...prev, nextLine]);
            setProgressLine('');
            currentLogIndex++;
            printNextLine();
          }, 800);
        } else {
          setTerminalLogs((prev) => [...prev, nextLine]);
          currentLogIndex++;
          compileTimerRef.current = setTimeout(printNextLine, 250);
        }
      } else {
        setIsCompiling(false);
        compileTimerRef.current = null;
        const associatedSkin = getAssociatedSkin(langId);
        if (associatedSkin) {
          setTerminalLogs((prev) => [
            ...prev,
            '',
            `System: Connected Dice Skin Detected! "${langName} Style" can now be applied below.`
          ]);
        }
      }
    };

    printNextLine();
  };

  const getAssociatedSkin = (id: string): DiceMaterial | null => {
    if (id === 'holyc') return 'holyc';
    if (id === 'zig') return 'zig';
    if (id === 'cobol') return 'cobol';
    return null;
  };

  const associatedSkin = getAssociatedSkin(selectedLang.id);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="arcane-sanctum-title"
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          {/* Backdrop click to close */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 cursor-pointer"
            onClick={onClose}
          />

          {/* Modal Card */}
          <motion.div
            dir={isFa ? 'rtl' : 'ltr'}
            initial={{ scale: 0.95, y: 20, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: 20, opacity: 0 }}
            transition={{ type: 'spring', damping: 26, stiffness: 340 }}
            className="relative w-full max-w-6xl h-[85vh] flex flex-col liquid-glass-drawer border border-[#c9a461]/30 rounded-2xl overflow-hidden shadow-2xl z-10"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-black/40 border-b border-[#c9a461]/20 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <Binary className="w-5 h-5 text-[#dfc088] shrink-0" aria-hidden="true" />
                <div>
                  <h2 id="arcane-sanctum-title" className="text-lg sm:text-xl font-semibold font-serif text-[#f4efe6] tracking-wide">
                    {L(lang, 'Arcane Code Sanctum', 'تالار کدهای باستانی')}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {L(lang, 'Simulated esoteric compilers and arcane dice shader definitions', 'کامپایلرهای باحال قدیمی و باز کردن ظاهرهای مخفی برای تاس')}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                aria-label={L(lang, 'Close Sanctum', 'بستن تالار')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sidebar + Workspace layout */}
            <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
              {/* Left Sidebar: Language Tabs */}
              <div className="w-full md:w-64 bg-black/35 border-r border-[#c9a461]/15 p-4 overflow-y-auto flex md:flex-col gap-2 shrink-0 border-b md:border-b-0 hide-scrollbar">
                <div className="text-[11px] font-serif font-semibold text-[#dfc088]/75 uppercase tracking-[0.18em] px-2 mb-1 hidden md:block">
                  {L(lang, 'Ancient Multiverse', 'زبان‌های قدیمی')}
                </div>
                {EASTER_EGG_LANGUAGES.map((lang) => {
                  const isActive = selectedLang.id === lang.id;
                  const hasSkin = getAssociatedSkin(lang.id) !== null;

                  return (
                    <button
                      key={lang.id}
                      onClick={() => setSelectedLang(lang)}
                      className={`flex items-center justify-between w-full p-2.5 rounded-xl transition-all text-left group cursor-pointer shrink-0 md:shrink ${
                        isActive
                          ? 'bg-[#c9a461]/18 border border-[#dfc088]/55 text-[#f6e2b7]'
                          : 'border border-transparent hover:bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`text-xs font-mono px-1.5 py-0.5 rounded shrink-0 ${
                            isActive
                              ? 'bg-[#c9a461]/25 text-[#f6e2b7]'
                              : 'bg-black/50 text-slate-400 group-hover:text-slate-200'
                          }`}
                        >
                          .{lang.extension}
                        </span>
                        <span className="font-serif font-medium truncate text-sm">
                          {lang.name}
                        </span>
                      </div>

                      {hasSkin && (
                        <Gem
                          className={`w-3.5 h-3.5 shrink-0 hidden md:inline-block ${
                            isActive ? 'text-[#dfc088]' : 'text-slate-500'
                          }`}
                          aria-label="Dice Skin Available"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Central Workspace */}
              <div className="flex-1 flex flex-col overflow-hidden bg-[#0a0814]/80">
                {/* Language Info Header */}
                <div className="p-5 bg-black/30 border-b border-[#c9a461]/15 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-serif font-bold text-[#f3dfb6] flex flex-wrap items-center gap-2">
                      <span>{selectedLang.name} Architecture</span>
                      <span className="text-xs font-mono font-normal text-slate-400">
                        · arcane_dice.{selectedLang.extension}
                      </span>
                    </h3>
                    <p className="text-sm text-slate-300 mt-1 max-w-2xl font-light">
                      {selectedLang.description}
                    </p>
                    <p className="text-xs text-[#dfc088]/75 italic mt-1">
                      &ldquo;{selectedLang.philosophy}&rdquo;
                    </p>
                  </div>

                  {/* Mode Selector */}
                  <div className="flex items-center gap-2 self-start md:self-center shrink-0">
                    <button
                      onClick={() => setViewMode('terminal')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-serif tracking-wider uppercase flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                        viewMode === 'terminal'
                          ? 'bg-[#c9a461]/22 border border-[#dfc088]/60 text-[#f6e2b7]'
                          : 'bg-black/40 border border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      {L(lang, 'Terminal', 'ترمینال')}
                    </button>
                    <button
                      onClick={() => setViewMode('editor')}
                      className={`px-3.5 py-2 rounded-xl text-xs font-serif tracking-wider uppercase flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                        viewMode === 'editor'
                          ? 'bg-[#c9a461]/22 border border-[#dfc088]/60 text-[#f6e2b7]'
                          : 'bg-black/40 border border-white/10 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" />
                      {L(lang, 'Source', 'کد منبع')}
                    </button>
                  </div>
                </div>

                {/* Workspace Panels */}
                <div className="flex-1 overflow-hidden relative">
                  {viewMode === 'editor' ? (
                    <div className="absolute inset-0 flex flex-col p-4">
                      <div className="flex items-center justify-between mb-2 bg-black/55 px-4 py-2.5 rounded-t-xl border border-[#c9a461]/20 border-b-0 shrink-0">
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                          <Code className="w-3.5 h-3.5 text-[#dfc088]" />
                          <span>arcane_dice.{selectedLang.extension}</span>
                        </div>
                        <button
                          onClick={handleCopyCode}
                          className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-lg bg-black/50 border border-[#c9a461]/25 hover:border-[#dfc088]/60 text-slate-200 transition-all cursor-pointer"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300">{L(lang, 'Copied', 'کپی شد')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#dfc088]" />
                              <span>{L(lang, 'Copy Source', 'کپی کد')}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div dir="ltr" className="flex-1 overflow-auto bg-[#07060e] border border-[#c9a461]/20 rounded-b-xl p-4 font-mono text-xs leading-relaxed text-slate-300 select-text selection:bg-[#c9a461]/30">
                        <pre className="whitespace-pre">{selectedLang.code}</pre>
                      </div>
                    </div>
                  ) : (
                    <div className="absolute inset-0 flex flex-col p-4 gap-4">
                      {/* Terminal Run Bar */}
                      <div className="flex items-center justify-between bg-black/45 p-3 rounded-xl border border-[#c9a461]/20 shrink-0 gap-3">
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
                          <Cpu className="w-4 h-4 text-[#dfc088]" />
                          <span className="uppercase tracking-wider">
                            {isCompiling
                              ? L(lang, 'Compiling Target', 'در حال اجرا...')
                              : L(lang, 'Compiler Ready', 'آماده اجرا')}
                          </span>
                        </div>

                        <button
                          onClick={runSimulatedCompilation}
                          disabled={isCompiling}
                          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-sans font-semibold transition-all cursor-pointer whitespace-nowrap ${
                            isCompiling
                              ? 'bg-black/50 border border-white/10 text-slate-500 cursor-not-allowed'
                              : 'bg-gradient-to-b from-[#dfc088]/30 to-[#9c7a3c]/25 border border-[#dfc088]/60 hover:border-[#f5e2ba] text-[#f6e2b7] active:scale-95'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {L(lang, 'Compile & Execute', 'بزن اجرا شه')}
                        </button>
                      </div>

                      {/* Terminal Output Screen */}
                      <div className="flex-1 bg-[#06050c] rounded-xl border border-[#c9a461]/20 p-5 font-mono text-sm overflow-y-auto shadow-inner relative flex flex-col justify-between selection:bg-emerald-500/20">
                        <div className="space-y-1.5 flex-1 pb-4">
                          {terminalLogs.map((log, index) => {
                            let textClass = 'text-slate-300';
                            if (log.startsWith('$') || log.startsWith('HC_JIT:')) {
                              textClass = 'text-[#dfc088] font-semibold';
                            } else if (
                              log.includes('CRITICAL TRIUMPH') ||
                              log.includes('Success') ||
                              log.includes('SUCCESS') ||
                              log.includes('complete') ||
                              log.includes('compiled') ||
                              log.includes('Smite') ||
                              log.includes('Approved!')
                            ) {
                              textClass = 'text-emerald-300 font-bold';
                            } else if (log.includes('ERROR') || log.includes('CRITICAL FAILURE')) {
                              textClass = 'text-rose-400 font-bold';
                            } else if (log.startsWith('💡 System:')) {
                              textClass = 'text-amber-300 font-medium italic';
                            } else if (log.startsWith('---') || log.startsWith('===')) {
                              textClass = 'text-[#e8cb92] font-semibold tracking-wider';
                            } else if (
                              log.startsWith('/') ||
                              log.startsWith('\\') ||
                              log.startsWith('|') ||
                              log.startsWith('+') ||
                              log.startsWith('v-') ||
                              log.startsWith('.')
                            ) {
                              textClass = 'text-slate-400 font-bold';
                            }

                            return (
                              <div key={index} className={`${textClass} leading-relaxed whitespace-pre-wrap`}>
                                {log}
                              </div>
                            );
                          })}

                          {isCompiling && progressLine && (
                            <div className="text-amber-300 font-bold flex items-center gap-2 animate-pulse">
                              <span>{progressLine}</span>
                            </div>
                          )}

                          <div ref={terminalEndRef} />
                        </div>

                        {/* Prompt command line */}
                        <div className="pt-2 border-t border-[#c9a461]/15 flex items-center gap-2 text-[#dfc088] shrink-0 font-bold">
                          <span>$</span>
                          <span className="text-slate-300 font-normal">
                            {isCompiling ? (
                              <span className="animate-pulse">
                                compiling arcane_dice.{selectedLang.extension}...
                              </span>
                            ) : (
                              <span className="flex items-center gap-1">
                                <span className="opacity-70">select {selectedLang.id}</span>
                                <span className="w-1.5 h-4 bg-[#dfc088] animate-pulse" />
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Controls: Connect to Dice Material */}
                {associatedSkin && (
                  <div className="px-6 py-4 bg-black/45 border-t border-[#c9a461]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <Gem className="w-4 h-4 text-[#dfc088] shrink-0" aria-hidden="true" />
                      <div>
                        <span className="text-sm font-medium text-slate-300">
                          {L(lang, 'Dice Skin Unlockable:', 'طرح اختصاصی این زبان:')}
                        </span>
                        <span className="text-sm font-serif font-semibold text-[#f3dfb6] ms-1.5">
                          {selectedLang.name}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        onApplySkin(associatedSkin);
                      }}
                      className={`px-4 py-2 rounded-xl text-xs font-sans font-semibold flex items-center gap-2 transition-all border cursor-pointer whitespace-nowrap ${
                        currentMaterial === associatedSkin
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                          : 'bg-gradient-to-b from-[#dfc088]/25 to-[#9c7a3c]/20 border-[#dfc088]/60 hover:border-[#f5e2ba] text-[#f6e2b7] active:scale-95'
                      }`}
                    >
                      {currentMaterial === associatedSkin ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          {L(lang, 'Linked & Active', 'الان فعاله!')}
                        </>
                      ) : (
                        <>
                          <Monitor className="w-4 h-4" />
                          {L(lang, 'Apply Skin to Dice', 'بنداز رو تاس‌هام')}
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
