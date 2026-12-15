import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  CrownSimple,
  DiceFive,
  Feather,
  ListChecks,
  Lock,
  LockOpen,
  Play,
  Plus,
  SortDescending,
  Stop,
  Sword,
  Trash,
  UserCircleGear,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import { soundFx } from '../utils/soundFx';
import { L, useAppLanguage } from '../i18n';
import { createUid } from '../table/presets';
import {
  IKOL_CO_PLAYER_PEER_ID,
  type TableCombatEntry,
  type TableCombatState,
  type TableSharedRoll,
  type TableToken,
} from '../table/types';

export interface AssignableOwnerOption {
  peerId: string;
  name: string;
  role: 'gm' | 'player';
}

interface InitiativeTrackerBarProps {
  combat: TableCombatState;
  tokens: TableToken[];
  selectedTokenId: string | null;
  isGm: boolean;
  isGmView: boolean;
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  soundEnabled: boolean;
  assignablePlayers: AssignableOwnerOption[];
  drawerOpen: boolean;
  onUpdateCombat: (nextCombat: TableCombatState) => void;
  onUpdateTokenOwner: (tokenId: string, ownerPeerId?: string) => void;
  onSelectAndFocusToken: (token: TableToken) => void;
  onBroadcastRoll: (roll: TableSharedRoll) => void;
  onRollTableNotation?: (
    expr: string
  ) => Promise<{ total: number; rolls: number[]; clean: string } | null>;
  onAskIkolTurn?: (payload: {
    token: TableToken;
    combat: TableCombatState;
    orderedNames: string[];
  }) => void;
}

function getDexMod(token: TableToken | undefined): number {
  const dex = token?.stats5e?.dex ?? 10;
  return Math.floor((dex - 10) / 2);
}

function getInitBonus(token: TableToken | undefined): number {
  return getDexMod(token) + (token?.stats5e?.initBonus ?? 0);
}

function rollD20Init(bonus: number): { raw: number; total: number } {
  const raw = Math.floor(Math.random() * 20) + 1;
  return { raw, total: raw + bonus };
}

export default function InitiativeTrackerBar({
  combat,
  tokens,
  selectedTokenId,
  isGm,
  isGmView,
  localPeerId,
  localPeerName,
  localPeerColor,
  soundEnabled,
  assignablePlayers,
  drawerOpen,
  onUpdateCombat,
  onUpdateTokenOwner,
  onSelectAndFocusToken,
  onBroadcastRoll,
  onRollTableNotation,
  onAskIkolTurn,
}: InitiativeTrackerBarProps) {
  const { lang, isFa } = useAppLanguage();
  const [rosterOpen, setRosterOpen] = useState(false);
  const rollingRef = React.useRef(false);

  const tokenById = useMemo(() => {
    const map = new Map<string, TableToken>();
    for (const tok of tokens) map.set(tok.id, tok);
    return map;
  }, [tokens]);

  const ownerNameById = useMemo(() => {
    const map = new Map<string, string>();
    map.set(IKOL_CO_PLAYER_PEER_ID, isFa ? 'هوش ایکول' : 'Ikol AI');
    for (const p of assignablePlayers) {
      map.set(p.peerId, p.name);
    }
    return map;
  }, [assignablePlayers, isFa]);

  const validEntries = useMemo(
    () =>
      combat.entries.filter((entry) => {
        const tok = tokenById.get(entry.tokenId);
        if (!tok) return false;
        if (tok.hiddenFromPlayers && !isGmView) return false;
        return true;
      }),
    [combat.entries, tokenById, isGmView]
  );

  const safeTurnIndex =
    validEntries.length > 0
      ? Math.max(0, Math.min(combat.currentTurnIndex, validEntries.length - 1))
      : 0;
  const activeEntry = validEntries[safeTurnIndex] || null;
  const activeToken = activeEntry ? tokenById.get(activeEntry.tokenId) || null : null;

  const isLocalOwnerOfActive = Boolean(
    activeToken?.ownerPeerId && activeToken.ownerPeerId === localPeerId
  );
  const canUseTurnActions = isGm || isLocalOwnerOfActive;
  const canAdvanceTurn = isGm || isLocalOwnerOfActive;
  const activeIsIkol = activeToken?.ownerPeerId === IKOL_CO_PLAYER_PEER_ID;

  const resolveOwnerLabel = (ownerPeerId?: string) => {
    if (!ownerPeerId) return L(lang, 'DM', 'دی‌ام');
    if (ownerPeerId === IKOL_CO_PLAYER_PEER_ID) return L(lang, 'Ikol AI', 'ایکول');
    return ownerNameById.get(ownerPeerId) || L(lang, 'Player', 'بازیکن');
  };

  const buildEntriesForAllBoardTokens = (): TableCombatEntry[] => {
    const visibleBoard = tokens.filter((t) => !t.hiddenFromPlayers || isGm);
    return visibleBoard
      .map((tok) => {
        const dexMod = getDexMod(tok);
        const bonus = getInitBonus(tok);
        const { total } = rollD20Init(bonus);
        return {
          id: createUid('cbt'),
          tokenId: tok.id,
          initiative: total,
          dexMod,
          actionUsed: false,
          bonusUsed: false,
          reactionUsed: false,
        };
      })
      .sort((a, b) => b.initiative - a.initiative || b.dexMod - a.dexMod);
  };

  const handleStartTurnMode = () => {
    if (!isGm) return;
    soundFx.click(soundEnabled);
    const nextEntries =
      combat.entries.length > 0 ? combat.entries : buildEntriesForAllBoardTokens();
    onUpdateCombat({
      ...combat,
      active: true,
      round: Math.max(1, combat.round || 1),
      currentTurnIndex: 0,
      entries: nextEntries.map((e) => ({
        ...e,
        actionUsed: false,
        bonusUsed: false,
        reactionUsed: false,
      })),
    });
    if (nextEntries.length === 0) {
      setRosterOpen(true);
    }
  };

  const handleEndTurnMode = () => {
    if (!isGm) return;
    soundFx.click(soundEnabled);
    onUpdateCombat({
      ...combat,
      active: false,
    });
    setRosterOpen(false);
  };

  const handleStepTurn = (delta: 1 | -1) => {
    if (!canAdvanceTurn || combat.entries.length === 0) return;
    soundFx.click(soundEnabled);
    const len = combat.entries.length;
    let nextIndex = combat.currentTurnIndex + delta;
    let nextRound = Math.max(1, combat.round || 1);
    if (nextIndex >= len) {
      nextIndex = 0;
      nextRound += 1;
    } else if (nextIndex < 0) {
      nextIndex = len - 1;
      nextRound = Math.max(1, nextRound - 1);
    }
    const nextEntries = combat.entries.map((entry, idx) =>
      idx === nextIndex
        ? { ...entry, actionUsed: false, bonusUsed: false, reactionUsed: false }
        : entry
    );
    onUpdateCombat({
      ...combat,
      round: nextRound,
      currentTurnIndex: nextIndex,
      entries: nextEntries,
    });
    const nextToken = tokenById.get(nextEntries[nextIndex]?.tokenId || '');
    if (nextToken) {
      onSelectAndFocusToken(nextToken);
    }
  };

  const handleToggleEconomy = (field: 'actionUsed' | 'bonusUsed' | 'reactionUsed') => {
    if (!activeEntry || !canUseTurnActions) return;
    soundFx.click(soundEnabled);
    const nextEntries = combat.entries.map((entry) =>
      entry.id === activeEntry.id ? { ...entry, [field]: !entry[field] } : entry
    );
    onUpdateCombat({
      ...combat,
      entries: nextEntries,
    });
  };

  const handleMoveEntry = (index: number, direction: -1 | 1) => {
    if (!isGm) return;
    const target = index + direction;
    if (target < 0 || target >= combat.entries.length) return;
    soundFx.click(soundEnabled);
    const activeId = combat.entries[combat.currentTurnIndex]?.id;
    const nextEntries = [...combat.entries];
    const [moved] = nextEntries.splice(index, 1);
    nextEntries.splice(target, 0, moved);
    const nextActiveIndex = activeId
      ? Math.max(0, nextEntries.findIndex((e) => e.id === activeId))
      : combat.currentTurnIndex;
    onUpdateCombat({
      ...combat,
      currentTurnIndex: nextActiveIndex,
      entries: nextEntries,
    });
  };

  const handleSortByInitiative = () => {
    if (!isGm || combat.entries.length < 2) return;
    soundFx.click(soundEnabled);
    const activeId = combat.entries[combat.currentTurnIndex]?.id;
    const nextEntries = [...combat.entries].sort(
      (a, b) => b.initiative - a.initiative || b.dexMod - a.dexMod
    );
    const nextActiveIndex = activeId
      ? Math.max(0, nextEntries.findIndex((e) => e.id === activeId))
      : 0;
    onUpdateCombat({
      ...combat,
      currentTurnIndex: nextActiveIndex,
      entries: nextEntries,
    });
  };

  const handleRollSingleInitiative = async (entry: TableCombatEntry) => {
    if (!isGm || rollingRef.current) return;
    rollingRef.current = true;
    try {
      const tok = tokenById.get(entry.tokenId);
      const bonus = getInitBonus(tok);
      const bonusStr = bonus >= 0 ? `+${bonus}` : `${bonus}`;
      soundFx.rollStart(soundEnabled);
      const phys = onRollTableNotation ? await onRollTableNotation(`1d20${bonusStr}`) : null;
      const fallback = rollD20Init(bonus);
      const raw = phys?.rolls[0] ?? fallback.raw;
      const total = phys ? phys.total : fallback.total;
      if (raw === 20) soundFx.criticalSuccess(soundEnabled);
      else if (raw === 1) soundFx.criticalFailure(soundEnabled);
      onBroadcastRoll({
        id: createUid('roll'),
        senderName: tok?.name || localPeerName,
        senderColor: tok?.borderColor || localPeerColor,
        checkLabel: 'Initiative',
        notation: `1d20${bonusStr}`,
        total,
        rolls: [raw],
        isCriticalSuccess: raw === 20,
        isCriticalFailure: raw === 1,
        timestamp: Date.now(),
      });
      const nextEntries = combat.entries.map((e) =>
        e.id === entry.id ? { ...e, initiative: total, dexMod: getDexMod(tok) } : e
      );
      onUpdateCombat({ ...combat, entries: nextEntries });
    } finally {
      rollingRef.current = false;
    }
  };

  const handleRollAllInitiative = () => {
    if (!isGm || combat.entries.length === 0) return;
    soundFx.rollStart(soundEnabled);
    const activeId = combat.entries[combat.currentTurnIndex]?.id;
    const rolled = combat.entries
      .map((entry) => {
        const tok = tokenById.get(entry.tokenId);
        const dexMod = getDexMod(tok);
        const { total } = rollD20Init(getInitBonus(tok));
        return { ...entry, initiative: total, dexMod };
      })
      .sort((a, b) => b.initiative - a.initiative || b.dexMod - a.dexMod);
    const nextActiveIndex = activeId
      ? Math.max(0, rolled.findIndex((e) => e.id === activeId))
      : 0;
    onUpdateCombat({
      ...combat,
      currentTurnIndex: nextActiveIndex,
      entries: rolled,
    });
  };

  const handleSyncBoardTokens = () => {
    if (!isGm) return;
    soundFx.click(soundEnabled);
    const existingIds = new Set(combat.entries.map((e) => e.tokenId));
    const additions: TableCombatEntry[] = [];
    for (const tok of tokens) {
      if (existingIds.has(tok.id)) continue;
      const dexMod = getDexMod(tok);
      const { total } = rollD20Init(getInitBonus(tok));
      additions.push({
        id: createUid('cbt'),
        tokenId: tok.id,
        initiative: total,
        dexMod,
        actionUsed: false,
        bonusUsed: false,
        reactionUsed: false,
      });
    }
    if (additions.length === 0) return;
    onUpdateCombat({
      ...combat,
      entries: [...combat.entries, ...additions],
    });
  };

  const handleAddSelectedToken = () => {
    if (!isGm || !selectedTokenId) return;
    if (combat.entries.some((e) => e.tokenId === selectedTokenId)) return;
    const tok = tokenById.get(selectedTokenId);
    if (!tok) return;
    soundFx.click(soundEnabled);
    const dexMod = getDexMod(tok);
    const { total } = rollD20Init(getInitBonus(tok));
    onUpdateCombat({
      ...combat,
      entries: [
        ...combat.entries,
        {
          id: createUid('cbt'),
          tokenId: tok.id,
          initiative: total,
          dexMod,
          actionUsed: false,
          bonusUsed: false,
          reactionUsed: false,
        },
      ],
    });
  };

  // Players see nothing when Turn-Based Mode is off
  if (!combat.active && !isGm) {
    return null;
  }

  return (
    <div
      className={cn(
        'absolute top-3 z-20 flex flex-col items-center pointer-events-none',
        drawerOpen
          ? 'start-16 end-4 sm:end-[372px]'
          : 'start-16 end-16 sm:end-40'
      )}
    >
      {/* Compact Top Pill/Toolbar Container */}
      <div
        dir={isFa ? 'rtl' : 'ltr'}
        className="pointer-events-auto max-w-full bg-[#0c0b13]/95 border border-white/15 rounded-lg shadow-[0_16px_42px_rgba(0,0,0,0.75)]"
      >
        {!combat.active ? (
          <div className="px-2.5 py-1.5 flex items-center gap-2 text-xs">
            <Sword weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
            <span className="font-sans text-slate-300 whitespace-nowrap hidden sm:inline">
              {L(lang, 'Free Exploration', 'گشت‌وگذار آزاد')}
            </span>
            <button
              type="button"
              onClick={handleStartTurnMode}
              className="px-2.5 py-1 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/32 border border-[#dfc088]/55 text-[#faf0d7] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Play weight="fill" className="w-3 h-3 text-[#dfc088]" />
              <span>{L(lang, 'Turn Mode: Start', 'شروع نوبت‌بندی')}</span>
            </button>
            <button
              type="button"
              onClick={() => setRosterOpen((v) => !v)}
              className={cn(
                'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors',
                rosterOpen
                  ? 'bg-white/14 border-[#dfc088]/50 text-[#f5e3be]'
                  : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/12 text-slate-300'
              )}
              title={L(
                lang,
                'Prepare turn order & assign party/Ikol owners',
                'چیدن ترتیب نوبت و سپردن مهره‌ها به بازیکن‌ها یا ایکول'
              )}
            >
              <ListChecks weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
              <span className="hidden md:inline">
                {L(lang, `Order (${combat.entries.length})`, `ترتیب نوبت (${combat.entries.length})`)}
              </span>
            </button>
          </div>
        ) : (
          <div className="px-2.5 py-1.5 space-y-1.5">
            {/* Active Turn Summary Row */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#151320] border border-[#dfc088]/35 font-mono text-[11px] text-[#f5e3be] tabular-nums whitespace-nowrap">
                <Sword weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                <span>{L(lang, `ROUND ${combat.round}`, `راند ${combat.round}`)}</span>
              </div>

              {activeToken ? (
                <button
                  type="button"
                  onClick={() => onSelectAndFocusToken(activeToken)}
                  className="flex items-center gap-2 min-w-0 max-w-[230px] px-1.5 py-0.5 rounded hover:bg-white/[0.06] cursor-pointer transition-colors"
                  title={L(lang, 'Focus active character', 'زوم روی شخصیت نوبت فعلی')}
                >
                  {activeToken.imageUrl ? (
                    <img
                      src={activeToken.imageUrl}
                      alt={activeToken.name}
                      className="w-5 h-5 rounded-full object-cover border shrink-0"
                      style={{ borderColor: activeToken.borderColor }}
                    />
                  ) : (
                    <span
                      className="w-5 h-5 rounded-full border shrink-0 bg-[#141122] flex items-center justify-center text-[9px] font-serif text-[#dfc088]"
                      style={{ borderColor: activeToken.borderColor }}
                    >
                      {(activeToken.name || '?').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span className="font-serif text-sm font-semibold text-[#faf6ee] truncate">
                    {activeToken.name}
                  </span>
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded text-[10px] font-mono whitespace-nowrap shrink-0 border',
                      activeIsIkol
                        ? 'bg-[#dfc088]/18 border-[#dfc088]/60 text-[#faf0d7]'
                        : isLocalOwnerOfActive
                        ? 'bg-emerald-900/40 border-emerald-400/50 text-emerald-200'
                        : 'bg-white/[0.05] border-white/15 text-slate-300'
                    )}
                  >
                    {resolveOwnerLabel(activeToken.ownerPeerId)}
                  </span>
                </button>
              ) : (
                <span className="text-slate-400 text-xs px-1 whitespace-nowrap">
                  {L(lang, 'No combatants', 'کسی توی نوبت نیست')}
                </span>
              )}

              {/* Action Economy Toggles */}
              {activeEntry && (
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['actionUsed', 'Act', 'اکشن'],
                      ['bonusUsed', 'Bonus', 'بونس'],
                      ['reactionUsed', 'React', 'ری‌اکشن'],
                    ] as const
                  ).map(([field, enLabel, faLabel]) => {
                    const label = L(lang, enLabel, faLabel);
                    const spent = activeEntry[field];
                    return (
                      <button
                        key={field}
                        type="button"
                        disabled={!canUseTurnActions}
                        onClick={() => handleToggleEconomy(field)}
                        title={
                          spent
                            ? L(lang, `${enLabel} used (click to reset)`, `${faLabel} مصرف شد (بزن تا برگرده)`)
                            : L(lang, `${enLabel} available`, `${faLabel} هنوز داری`)
                        }
                        className={cn(
                          'px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap transition-colors',
                          canUseTurnActions ? 'cursor-pointer' : 'cursor-default opacity-80',
                          !spent
                            ? 'bg-emerald-950/45 border-emerald-400/45 text-emerald-200'
                            : 'bg-white/[0.03] border-white/10 text-slate-500 line-through'
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Explicit Ikol AI Turn Execution Button */}
              {activeIsIkol && activeToken && onAskIkolTurn && (
                <button
                  type="button"
                  onClick={() =>
                    onAskIkolTurn({
                      token: activeToken,
                      combat,
                      orderedNames: validEntries.map(
                        (e) => tokenById.get(e.tokenId)?.name || 'Unknown'
                      ),
                    })
                  }
                  className="px-2.5 py-1 rounded bg-[#dfc088] hover:bg-[#ebd19f] text-[#090810] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors shadow-[0_0_14px_rgba(223,192,136,0.28)]"
                >
                  <Feather weight="duotone" className="w-3.5 h-3.5" />
                  <span>{L(lang, 'Ask Ikol to Act', 'بگو ایکول بازی کنه')}</span>
                </button>
              )}

              {/* Turn Stepping Controls */}
              <div className="flex items-center gap-1 ms-auto" dir="ltr">
                {isGm && (
                  <button
                    type="button"
                    disabled={validEntries.length === 0}
                    onClick={() => handleStepTurn(-1)}
                    className="p-1 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-slate-200 disabled:opacity-35 cursor-pointer transition-colors"
                    title={L(lang, 'Previous Turn', 'نوبت قبلی')}
                    aria-label={L(lang, 'Previous Turn', 'نوبت قبلی')}
                  >
                    <CaretLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                {canAdvanceTurn && validEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStepTurn(1)}
                    className="px-2.5 py-1 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/32 border border-[#dfc088]/55 text-[#faf0d7] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <span>
                      {isGm ? L(lang, 'Next', 'نوبت بعدی') : L(lang, 'End My Turn', 'تموم کردن نوبتم')}
                    </span>
                    <CaretRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {isGm && (
                  <>
                    <button
                      type="button"
                      onClick={() => setRosterOpen((v) => !v)}
                      className={cn(
                        'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors',
                        rosterOpen
                          ? 'bg-white/14 border-[#dfc088]/55 text-[#f5e3be]'
                          : 'bg-white/[0.05] hover:bg-white/[0.12] border-white/12 text-slate-300'
                      )}
                      title={L(lang, 'Edit Turn Order & Character Assignments', 'ویرایش ترتیب نوبت و صاحبان مهره‌ها')}
                    >
                      <ListChecks weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                      <span>{rosterOpen ? <CaretUp className="w-3 h-3" /> : <CaretDown className="w-3 h-3" />}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleEndTurnMode}
                      className="p-1 rounded bg-rose-950/50 hover:bg-rose-900/65 border border-rose-400/40 text-rose-200 cursor-pointer transition-colors"
                      title={L(lang, 'End Turn-Based Mode', 'بستن حالت نوبتی')}
                      aria-label={L(lang, 'End Turn-Based Mode', 'بستن حالت نوبتی')}
                    >
                      <Stop weight="fill" className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Compact Turn Strip */}
            {validEntries.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar pt-1 border-t border-white/[0.08]">
                {validEntries.map((entry, idx) => {
                  const tok = tokenById.get(entry.tokenId);
                  if (!tok) return null;
                  const isCurrent = idx === safeTurnIndex;
                  const isIkol = tok.ownerPeerId === IKOL_CO_PLAYER_PEER_ID;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onSelectAndFocusToken(tok)}
                      className={cn(
                        'px-2 py-0.5 rounded border flex items-center gap-1.5 text-[11px] shrink-0 cursor-pointer transition-colors whitespace-nowrap',
                        isCurrent
                          ? 'bg-[#dfc088]/20 border-[#dfc088]/75 text-[#faf0d7]'
                          : 'bg-[#14121e] border-white/10 text-slate-300 hover:border-white/25'
                      )}
                      title={L(
                        lang,
                        `${tok.name} · Init ${entry.initiative} · Owner: ${resolveOwnerLabel(tok.ownerPeerId)}`,
                        `${tok.name} · نوبت ${entry.initiative} · دست: ${resolveOwnerLabel(tok.ownerPeerId)}`
                      )}
                    >
                      <span className="font-mono text-[10px] text-[#dfc088] tabular-nums">
                        {entry.initiative}
                      </span>
                      <span className="truncate max-w-[92px] font-medium">{tok.name}</span>
                      {isIkol && (
                        <Feather weight="fill" className="w-2.5 h-2.5 text-[#dfc088] shrink-0" />
                      )}
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums" dir="ltr">
                        {tok.hpCurrent}/{tok.hpMax}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Expandable DM Turn Order & Party Assignment Drawer */}
        {isGm && rosterOpen && (
          <div className="border-t border-white/12 p-3 space-y-2.5 w-[min(92vw,540px)] bg-[#0a0910]/96 rounded-b-lg text-xs">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                <span className="font-serif text-sm font-semibold text-[#f4efe6]">
                  {L(lang, 'Turn Order & Assignments', 'ترتیب نوبت و واگذاری مهره‌ها')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCombat({
                      ...combat,
                      lockOutOfTurn: !combat.lockOutOfTurn,
                    })
                  }
                  className={cn(
                    'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors',
                    combat.lockOutOfTurn
                      ? 'bg-amber-950/55 border-amber-400/50 text-amber-200'
                      : 'bg-white/[0.04] border-white/12 text-slate-300 hover:text-white'
                  )}
                  title={L(
                    lang,
                    'When locked, players can only drag their character on their active turn',
                    'اگه قفل باشه، بازیکن‌ها فقط تو نوبت خودشون می‌تونن مهره رو تکون بدن'
                  )}
                >
                  {combat.lockOutOfTurn ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <LockOpen className="w-3 h-3" />
                  )}
                  <span>
                    {combat.lockOutOfTurn
                      ? L(lang, 'Turn Lock On', 'قفل نوبت روشن')
                      : L(lang, 'Free Drag', 'حرکت آزاد')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleRollAllInitiative}
                  disabled={combat.entries.length === 0}
                  className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-[#f5e3be] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <DiceFive weight="duotone" className="w-3 h-3 text-[#dfc088]" />
                  <span>{L(lang, 'Roll All', 'تاس برای همه')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSortByInitiative}
                  disabled={combat.entries.length < 2}
                  className="px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-slate-200 text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  <SortDescending className="w-3 h-3 text-[#dfc088]" />
                  <span>{L(lang, 'Sort', 'مرتب‌سازی')}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleSyncBoardTokens}
                className="px-2 py-1 rounded bg-[#dfc088]/16 hover:bg-[#dfc088]/26 border border-[#dfc088]/45 text-[#f5e3be] text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ArrowsClockwise className="w-3 h-3" />
                <span>{L(lang, 'Add All Board Tokens', 'اضافه کردن همه مهره‌های میز')}</span>
              </button>
              {selectedTokenId && !combat.entries.some((e) => e.tokenId === selectedTokenId) && (
                <button
                  type="button"
                  onClick={handleAddSelectedToken}
                  className="px-2 py-1 rounded bg-emerald-900/35 hover:bg-emerald-800/50 border border-emerald-400/45 text-emerald-100 text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>{L(lang, 'Add Selected', 'اضافه کردن انتخاب‌شده')}</span>
                </button>
              )}
              {combat.entries.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCombat({
                      ...combat,
                      currentTurnIndex: 0,
                      entries: [],
                    })
                  }
                  className="ms-auto px-2 py-1 rounded bg-rose-950/40 hover:bg-rose-900/60 text-rose-200 text-[11px] cursor-pointer whitespace-nowrap"
                >
                  {L(lang, 'Clear List', 'پاک کردن لیست')}
                </button>
              )}
            </div>

            {combat.entries.length === 0 ? (
              <div className="py-4 text-center text-slate-400 border border-dashed border-white/12 rounded">
                {L(
                  lang,
                  'No characters in turn order yet. Click “Add All Board Tokens” above or start Turn Mode.',
                  'هنوز کسی توی لیست نوبت نیست. دکمه «اضافه کردن همه مهره‌های میز» رو بزن یا نوبت‌بندی رو شروع کن.'
                )}
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06] border border-white/10 rounded bg-[#12101c]">
                {combat.entries.map((entry, idx) => {
                  const tok = tokenById.get(entry.tokenId);
                  if (!tok) return null;
                  const isCurrent = combat.active && idx === combat.currentTurnIndex;
                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        'px-2 py-1.5 flex items-center gap-1.5',
                        isCurrent && 'bg-[#dfc088]/12'
                      )}
                    >
                      {/* Manual Up / Down Turn Reorder */}
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveEntry(idx, -1)}
                          className="p-0.5 rounded hover:bg-white/12 text-slate-300 disabled:opacity-25 cursor-pointer"
                          title={L(lang, 'Move earlier in turn order', 'بیار بالاتر توی نوبت')}
                          aria-label={L(lang, `Move ${tok.name} up`, `بالا بردن ${tok.name}`)}
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === combat.entries.length - 1}
                          onClick={() => handleMoveEntry(idx, 1)}
                          className="p-0.5 rounded hover:bg-white/12 text-slate-300 disabled:opacity-25 cursor-pointer"
                          title={L(lang, 'Move later in turn order', 'ببر پایین‌تر توی نوبت')}
                          aria-label={L(lang, `Move ${tok.name} down`, `پایین بردن ${tok.name}`)}
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Make Active Turn */}
                      <button
                        type="button"
                        onClick={() => {
                          soundFx.click(soundEnabled);
                          onUpdateCombat({
                            ...combat,
                            active: true,
                            currentTurnIndex: idx,
                          });
                          onSelectAndFocusToken(tok);
                        }}
                        className={cn(
                          'w-5 h-5 rounded flex items-center justify-center shrink-0 cursor-pointer border text-[10px] font-mono',
                          isCurrent
                            ? 'bg-[#dfc088] border-[#dfc088] text-[#090810] font-bold'
                            : 'bg-white/[0.04] border-white/12 text-slate-400 hover:text-white'
                        )}
                        title={L(lang, 'Set as active turn', 'بذار نوبت الان این باشه')}
                      >
                        {idx + 1}
                      </button>

                      {/* Token Portrait + Name */}
                      <button
                        type="button"
                        onClick={() => onSelectAndFocusToken(tok)}
                        className="flex items-center gap-1.5 min-w-0 w-28 sm:w-32 text-start cursor-pointer hover:text-white"
                      >
                        {tok.imageUrl ? (
                          <img
                            src={tok.imageUrl}
                            alt={tok.name}
                            className="w-5 h-5 rounded-full object-cover border shrink-0"
                            style={{ borderColor: tok.borderColor }}
                          />
                        ) : (
                          <span
                            className="w-5 h-5 rounded-full border shrink-0 bg-[#141122] flex items-center justify-center text-[9px] font-serif text-[#dfc088]"
                            style={{ borderColor: tok.borderColor }}
                          >
                            {(tok.name || '?').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span className="truncate font-medium text-slate-100">{tok.name}</span>
                      </button>

                      {/* Party / Ikol Owner Assignment */}
                      <div className="flex items-center gap-1 flex-1 min-w-0">
                        <UserCircleGear className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
                        <select
                          aria-label={L(lang, `Assign owner for ${tok.name}`, `تعیین صاحب ${tok.name}`)}
                          value={tok.ownerPeerId || ''}
                          onChange={(e) =>
                            onUpdateTokenOwner(tok.id, e.target.value || undefined)
                          }
                          className="w-full min-w-0 bg-[#171524] border border-white/15 rounded px-1.5 py-0.5 text-[11px] text-slate-200 cursor-pointer"
                        >
                          <option value="">{L(lang, 'DM Only', 'فقط دست دی‌ام')}</option>
                          <option value={IKOL_CO_PLAYER_PEER_ID}>
                            {L(lang, 'Ikol AI (Co-Player)', 'هوش ایکول (هم‌بازی)')}
                          </option>
                          {assignablePlayers.map((p) => (
                            <option key={p.peerId} value={p.peerId}>
                              {p.name} {p.role === 'gm' ? L(lang, '(DM)', '(دی‌ام)') : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Initiative Score Input + d20 Roll */}
                      <div className="flex items-center gap-1 shrink-0" dir="ltr">
                        <input
                          type="number"
                          min={-10}
                          max={60}
                          aria-label={L(lang, `Initiative for ${tok.name}`, `نوبت ${tok.name}`)}
                          value={entry.initiative}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isFinite(val)) return;
                            onUpdateCombat({
                              ...combat,
                              entries: combat.entries.map((item) =>
                                item.id === entry.id ? { ...item, initiative: val } : item
                              ),
                            });
                          }}
                          className="w-11 bg-[#171524] border border-white/15 rounded px-1 py-0.5 text-center font-mono text-slate-100 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleRollSingleInitiative(entry)}
                          className="p-1 rounded bg-white/[0.06] hover:bg-[#dfc088]/22 text-[#dfc088] cursor-pointer"
                          title={L(lang, 'Roll Initiative (1d20 + DEX)', 'تاس نوبت بنداز (1d20 + چابکی)')}
                          aria-label={L(lang, `Roll initiative for ${tok.name}`, `تاس نوبت ${tok.name}`)}
                        >
                          <DiceFive weight="duotone" className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Remove from Turn Order */}
                      <button
                        type="button"
                        onClick={() => {
                          const nextEntries = combat.entries.filter((e) => e.id !== entry.id);
                          const nextIdx =
                            nextEntries.length === 0
                              ? 0
                              : Math.min(combat.currentTurnIndex, nextEntries.length - 1);
                          onUpdateCombat({
                            ...combat,
                            currentTurnIndex: nextIdx,
                            entries: nextEntries,
                          });
                        }}
                        className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-950/40 cursor-pointer shrink-0"
                        title={L(lang, 'Remove from Turn Order', 'حذف از ترتیب نوبت')}
                        aria-label={L(lang, `Remove ${tok.name} from turn order`, `حذف ${tok.name} از لیست`)}
                      >
                        <Trash className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
