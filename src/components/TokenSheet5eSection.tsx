import React, { useState } from 'react';
import {
  DiceFive,
  Eye,
  HeartBreak,
  Lightning,
  Plus,
  Skull,
  Sparkle,
  Sword,
  Trash,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import { soundFx } from '../utils/soundFx';
import { L, useAppLanguage } from '../i18n';
import { createUid } from '../table/presets';
import { createDefaultTokenStats5e } from '../table/validation';
import type {
  TableCombatFxEvent,
  TableCombatState,
  TableSharedRoll,
  TableToken,
  TableTokenStats5e,
} from '../table/types';

interface TokenSheet5eSectionProps {
  token: TableToken;
  targetToken?: TableToken | null;
  canEdit: boolean;
  canManage: boolean;
  soundEnabled: boolean;
  localPeerName: string;
  localPeerColor: string;
  combat: TableCombatState;
  onUpsertToken: (token: TableToken) => void;
  onUpdateCombat: (combat: TableCombatState) => void;
  onBroadcastRoll: (roll: TableSharedRoll) => void;
  onCombatFx?: (fx: Omit<TableCombatFxEvent, 'id' | 'timestamp'>) => void;
  onRollTableNotation?: (
    expr: string
  ) => Promise<{ total: number; rolls: number[]; clean: string } | null>;
}

const ABILITY_KEYS: Array<{
  key: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  label: string;
  faLabel: string;
}> = [
  { key: 'str', label: 'STR', faLabel: 'قدرت' },
  { key: 'dex', label: 'DEX', faLabel: 'چابکی' },
  { key: 'con', label: 'CON', faLabel: 'بنیه' },
  { key: 'int', label: 'INT', faLabel: 'هوش' },
  { key: 'wis', label: 'WIS', faLabel: 'بینش' },
  { key: 'cha', label: 'CHA', faLabel: 'کاریزما' },
];

function formatMod(score: number): { mod: number; text: string } {
  const mod = Math.floor((score - 10) / 2);
  return { mod, text: mod >= 0 ? `+${mod}` : String(mod) };
}

function evaluateDiceExpression(expr: string): { total: number; rolls: number[]; clean: string } {
  const clean = expr.replace(/\s+/g, '').toLowerCase();
  const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!match) {
    const flat = parseInt(clean, 10);
    if (Number.isFinite(flat)) return { total: flat, rolls: [flat], clean: String(flat) };
    const fallback = Math.floor(Math.random() * 6) + 1;
    return { total: fallback, rolls: [fallback], clean: '1d6' };
  }
  const count = Math.max(1, Math.min(20, parseInt(match[1] || '1', 10)));
  const sides = Math.max(2, Math.min(100, parseInt(match[2], 10)));
  const bonus = parseInt(match[3] || '0', 10);
  const rolls: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const val = Math.floor(Math.random() * sides) + 1;
    rolls.push(val);
    sum += val;
  }
  return {
    total: sum + bonus,
    rolls,
    clean: `${count}d${sides}${bonus !== 0 ? (bonus > 0 ? `+${bonus}` : bonus) : ''}`,
  };
}

export default function TokenSheet5eSection({
  token,
  targetToken = null,
  canEdit,
  canManage,
  soundEnabled,
  localPeerName,
  localPeerColor,
  combat,
  onUpsertToken,
  onUpdateCombat,
  onBroadcastRoll,
  onCombatFx,
  onRollTableNotation,
}: TokenSheet5eSectionProps) {
  const { lang, isFa } = useAppLanguage();
  const stats: TableTokenStats5e = token.stats5e || createDefaultTokenStats5e();
  const [newAtkName, setNewAtkName] = useState('');
  const [newAtkBonus, setNewAtkBonus] = useState('5');
  const [newAtkDamage, setNewAtkDamage] = useState('1d8+3');
  const [showAddAttack, setShowAddAttack] = useState(false);
  const rollingRef = React.useRef(false);

  const patchStats = (patch: Partial<TableTokenStats5e>) => {
    onUpsertToken({
      ...token,
      stats5e: {
        ...stats,
        ...patch,
      },
    });
  };

  const handleRollAbility = async (label: string, score: number) => {
    if (rollingRef.current) return;
    rollingRef.current = true;
    try {
      const { mod, text } = formatMod(score);
      soundFx.rollStart(soundEnabled);
      const phys = onRollTableNotation ? await onRollTableNotation(`1d20${text}`) : null;
      const raw = phys?.rolls[0] ?? Math.floor(Math.random() * 20) + 1;
      const total = phys ? phys.total : raw + mod;
      if (raw === 20) soundFx.criticalSuccess(soundEnabled);
      else if (raw === 1) soundFx.criticalFailure(soundEnabled);
      onBroadcastRoll({
        id: createUid('roll'),
        senderName: token.name || localPeerName,
        senderColor: token.borderColor || localPeerColor,
        checkLabel: `${label} Check`,
        notation: `1d20${text}`,
        total,
        rolls: [raw],
        isCriticalSuccess: raw === 20,
        isCriticalFailure: raw === 1,
        timestamp: Date.now(),
      });
    } finally {
      rollingRef.current = false;
    }
  };

  const handleRollInitiative = async () => {
    if (rollingRef.current) return;
    rollingRef.current = true;
    let total = 0;
    let dexMod = 0;
    try {
      dexMod = formatMod(stats.dex).mod;
      const totalBonus = dexMod + (stats.initBonus || 0);
      const bonusStr = totalBonus >= 0 ? `+${totalBonus}` : `${totalBonus}`;
      soundFx.rollStart(soundEnabled);
      const phys = onRollTableNotation ? await onRollTableNotation(`1d20${bonusStr}`) : null;
      const raw = phys?.rolls[0] ?? Math.floor(Math.random() * 20) + 1;
      total = phys ? phys.total : raw + totalBonus;
      if (raw === 20) soundFx.criticalSuccess(soundEnabled);
      else if (raw === 1) soundFx.criticalFailure(soundEnabled);
      onBroadcastRoll({
        id: createUid('roll'),
        senderName: token.name || localPeerName,
        senderColor: token.borderColor || localPeerColor,
        checkLabel: 'Initiative',
        notation: `1d20${bonusStr}`,
        total,
        rolls: [raw],
        isCriticalSuccess: raw === 20,
        isCriticalFailure: raw === 1,
        timestamp: Date.now(),
      });
    } finally {
      rollingRef.current = false;
    }

    const existing = combat.entries.find((e) => e.tokenId === token.id);
    if (existing) {
      onUpdateCombat({
        ...combat,
        entries: combat.entries.map((e) =>
          e.tokenId === token.id ? { ...e, initiative: total, dexMod } : e
        ),
      });
    } else if (canManage) {
      onUpdateCombat({
        ...combat,
        entries: [
          ...combat.entries,
          {
            id: createUid('cbt'),
            tokenId: token.id,
            initiative: total,
            dexMod,
            actionUsed: false,
            bonusUsed: false,
            reactionUsed: false,
          },
        ],
      });
    }
  };

  const handleRollAttack = async (atkName: string, bonus: number) => {
    if (rollingRef.current) return;
    rollingRef.current = true;
    try {
      const bonusStr = bonus >= 0 ? `+${bonus}` : `${bonus}`;
      soundFx.rollStart(soundEnabled);
      const isSpellLike = /fire|bolt|ray|eldritch|spell|arcane|magic|blast|wand|staff/i.test(atkName);
      if (isSpellLike) {
        soundFx.spellCast(soundEnabled);
      } else {
        soundFx.swordSlash(soundEnabled);
      }

      const phys = onRollTableNotation ? await onRollTableNotation(`1d20${bonusStr}`) : null;
      const raw = phys?.rolls[0] ?? Math.floor(Math.random() * 20) + 1;
      const total = phys ? phys.total : raw + bonus;

      let attackOutcome: TableSharedRoll['attackOutcome'];
      if (targetToken) {
        if (raw === 20) attackOutcome = 'crit_hit';
        else if (raw === 1) attackOutcome = 'crit_miss';
        else attackOutcome = total >= targetToken.ac ? 'hit' : 'miss';
      }

      if (raw === 20) soundFx.criticalSuccess(soundEnabled);
      else if (raw === 1) soundFx.criticalFailure(soundEnabled);
      else if (attackOutcome === 'hit') soundFx.hitImpact(soundEnabled);
      else if (attackOutcome === 'miss') soundFx.missWhoosh(soundEnabled);

      if (onCombatFx) {
        const fxX = targetToken ? targetToken.x : token.x;
        const fxY = targetToken ? targetToken.y : token.y;
        const isMiss = attackOutcome === 'miss' || attackOutcome === 'crit_miss';
        onCombatFx({
          kind: isMiss ? 'miss' : isSpellLike ? 'spell' : 'slash',
          x: token.x,
          y: token.y,
          targetX: fxX,
          targetY: fxY,
          color: isMiss ? '#94a3b8' : isSpellLike ? '#38bdf8' : '#f59e0b',
          label:
            attackOutcome === 'crit_hit'
              ? 'CRIT!'
              : attackOutcome === 'hit'
              ? 'HIT'
              : attackOutcome === 'crit_miss'
              ? 'FUMBLE'
              : attackOutcome === 'miss'
              ? 'MISS'
              : atkName,
          isCrit: raw === 20,
        });
      }

      onBroadcastRoll({
        id: createUid('roll'),
        senderName: token.name || localPeerName,
        senderColor: token.borderColor || localPeerColor,
        checkLabel: `${atkName} (Hit)`,
        notation: `1d20${bonusStr}`,
        total,
        rolls: [raw],
        isCriticalSuccess: raw === 20,
        isCriticalFailure: raw === 1,
        targetTokenId: targetToken?.id,
        targetName: targetToken?.name,
        targetAc: targetToken?.ac,
        attackOutcome,
        timestamp: Date.now(),
      });
    } finally {
      rollingRef.current = false;
    }
  };

  const handleRollDamage = async (atkName: string, damageExpr: string) => {
    if (rollingRef.current) return;
    rollingRef.current = true;
    try {
      soundFx.rollStart(soundEnabled);
      const phys = onRollTableNotation ? await onRollTableNotation(damageExpr) : null;
      const res = phys || evaluateDiceExpression(damageExpr);
      soundFx.hitImpact(soundEnabled);
      if (onCombatFx && targetToken) {
        onCombatFx({
          kind: 'hit',
          x: targetToken.x,
          y: targetToken.y,
          color: '#f43f5e',
          label: `-${res.total}`,
        });
      }
      onBroadcastRoll({
        id: createUid('roll'),
        senderName: token.name || localPeerName,
        senderColor: token.borderColor || localPeerColor,
        checkLabel: `${atkName} (Dmg)`,
        notation: res.clean,
        total: res.total,
        rolls: res.rolls,
        targetTokenId: targetToken?.id,
        targetName: targetToken?.name,
        suggestedDamage: Math.max(0, res.total),
        timestamp: Date.now(),
      });
    } finally {
      rollingRef.current = false;
    }
  };

  const handleRollDeathSave = async () => {
    if (!canEdit || rollingRef.current) return;
    rollingRef.current = true;
    let raw = 10;
    try {
      soundFx.rollStart(soundEnabled);
      const phys = onRollTableNotation ? await onRollTableNotation('1d20') : null;
      raw = phys?.rolls[0] ?? Math.floor(Math.random() * 20) + 1;
    } finally {
      rollingRef.current = false;
    }

    if (raw === 20) {
      soundFx.criticalSuccess(soundEnabled);
      soundFx.healChime(soundEnabled);
      onUpsertToken({
        ...token,
        hpCurrent: Math.max(1, token.hpCurrent),
        stats5e: {
          ...stats,
          deathSaves: { successes: 0, failures: 0 },
        },
      });
      onCombatFx?.({
        kind: 'heal',
        x: token.x,
        y: token.y,
        color: '#34d399',
        label: '+1 HP',
        isCrit: true,
      });
    } else if (raw === 1) {
      soundFx.criticalFailure(soundEnabled);
      patchStats({
        deathSaves: {
          successes: stats.deathSaves.successes,
          failures: Math.min(3, stats.deathSaves.failures + 2),
        },
      });
    } else if (raw >= 10) {
      soundFx.click(soundEnabled);
      patchStats({
        deathSaves: {
          successes: Math.min(3, stats.deathSaves.successes + 1),
          failures: stats.deathSaves.failures,
        },
      });
    } else {
      soundFx.missWhoosh(soundEnabled);
      patchStats({
        deathSaves: {
          successes: stats.deathSaves.successes,
          failures: Math.min(3, stats.deathSaves.failures + 1),
        },
      });
    }

    onBroadcastRoll({
      id: createUid('roll'),
      senderName: token.name || localPeerName,
      senderColor: token.borderColor || localPeerColor,
      checkLabel: 'Death Save',
      notation: '1d20',
      total: raw,
      rolls: [raw],
      dcTarget: 10,
      dcPassed: raw >= 10,
      isCriticalSuccess: raw === 20,
      isCriticalFailure: raw === 1,
      timestamp: Date.now(),
    });
  };

  const handleAddAttack = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newAtkName.trim();
    if (!cleanName) return;
    const bonus = parseInt(newAtkBonus, 10);
    patchStats({
      attacks: [
        ...stats.attacks,
        {
          id: createUid('atk'),
          name: cleanName,
          bonus: Number.isFinite(bonus) ? bonus : 0,
          damage: newAtkDamage.trim() || '1d6',
        },
      ],
    });
    setNewAtkName('');
    setShowAddAttack(false);
  };

  const handleAddSpellSlotLevel = () => {
    const nextLvl =
      stats.spellSlots.length === 0
        ? 1
        : Math.min(9, Math.max(...stats.spellSlots.map((s) => s.level)) + 1);
    if (stats.spellSlots.some((s) => s.level === nextLvl)) return;
    patchStats({
      spellSlots: [...stats.spellSlots, { level: nextLvl, current: 2, max: 2 }].sort(
        (a, b) => a.level - b.level
      ),
    });
  };

  return (
    <div dir={isFa ? 'rtl' : 'ltr'} className="space-y-3 text-xs">
      {/* 6 Ability Scores with 1-Click Check Rollers */}
      <div className="grid grid-cols-3 gap-1.5">
        {ABILITY_KEYS.map(({ key, label, faLabel }) => {
          const score = stats[key];
          const { text } = formatMod(score);
          return (
            <div
              key={key}
              className="rounded border border-white/10 bg-[#14121e] px-2 py-1.5 flex flex-col items-center gap-0.5"
            >
              <div className="flex items-center justify-between w-full">
                <span className={cn('text-[10px] text-slate-400', !isFa && 'font-mono')}>
                  {isFa ? faLabel : label}
                </span>
                <button
                  type="button"
                  onClick={() => handleRollAbility(label, score)}
                  className="text-[11px] font-mono font-semibold text-[#dfc088] hover:text-white cursor-pointer tabular-nums"
                  dir="ltr"
                  title={L(
                    lang,
                    `Roll ${label} Check (1d20${text})`,
                    `تاس ${faLabel} بنداز (1d20${text})`
                  )}
                >
                  {text}
                </button>
              </div>
              {canEdit ? (
                <input
                  type="number"
                  min={1}
                  max={30}
                  aria-label={L(lang, `${label} score`, `امتیاز ${faLabel}`)}
                  value={score}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    if (!Number.isFinite(parsed)) return;
                    patchStats({ [key]: Math.max(1, Math.min(30, parsed)) });
                  }}
                  className="w-full bg-[#0d0c15] border border-white/10 rounded py-0.5 text-center font-mono text-xs text-slate-100 tabular-nums"
                />
              ) : (
                <span className="font-mono text-xs text-slate-100 tabular-nums">{score}</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Speed / Initiative / Vision Range */}
      <div className="grid grid-cols-3 gap-1.5 border-t border-white/10 pt-2.5">
        <label className="space-y-1">
          <span className="text-[10px] text-slate-400 flex items-center gap-1">
            <Lightning className="w-3 h-3 text-sky-300" /> {L(lang, 'Speed', 'سرعت')}
          </span>
          {canEdit ? (
            <input
              type="number"
              min={0}
              max={300}
              step={5}
              value={stats.speedFt}
              onChange={(e) =>
                patchStats({ speedFt: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full bg-[#14121e] border border-white/12 rounded px-1.5 py-1 font-mono text-slate-100 text-center tabular-nums"
            />
          ) : (
            <div className="font-mono text-slate-200 text-center py-1 tabular-nums" dir="ltr">
              {stats.speedFt}ft
            </div>
          )}
        </label>

        <div className="space-y-1">
          <span className="text-[10px] text-slate-400 block">{L(lang, 'Initiative', 'نوبت‌گیری')}</span>
          <button
            type="button"
            onClick={handleRollInitiative}
            className="w-full py-1 px-1.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/30 border border-[#dfc088]/50 text-[#faf0d7] font-mono flex items-center justify-center gap-1 cursor-pointer transition-colors tabular-nums"
            title={L(lang, 'Roll Initiative and sync turn tracker', 'تاس نوبت بنداز و توی ترتیب نوبت ثبت کن')}
          >
            <DiceFive weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            <span dir="ltr">
              {getSigned(formatMod(stats.dex).mod + (stats.initBonus || 0))}
            </span>
          </button>
        </div>

        <label className="space-y-1">
          <span className="text-[10px] text-slate-400 flex items-center gap-1">
            <Eye className="w-3 h-3 text-amber-300" /> {L(lang, 'Sight ft', 'دید (فوت)')}
          </span>
          {canManage ? (
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              value={token.visionRangeFt ?? 60}
              onChange={(e) =>
                onUpsertToken({
                  ...token,
                  visionRangeFt: Math.max(5, Math.min(240, Number(e.target.value) || 60)),
                })
              }
              className="w-full bg-[#14121e] border border-white/12 rounded px-1.5 py-1 font-mono text-slate-100 text-center tabular-nums"
            />
          ) : (
            <div className="font-mono text-slate-200 text-center py-1 tabular-nums" dir="ltr">
              {token.visionRangeFt ?? 60}ft
            </div>
          )}
        </label>
      </div>

      {/* Death Saves (Highlighted when 0 HP) */}
      {(token.hpCurrent === 0 ||
        stats.deathSaves.successes > 0 ||
        stats.deathSaves.failures > 0) && (
        <div
          className={cn(
            'rounded border p-2 space-y-1.5',
            token.hpCurrent === 0
              ? 'border-rose-400/45 bg-rose-950/30'
              : 'border-white/10 bg-[#14121e]'
          )}
        >
          <div className="flex items-center justify-between text-[11px] gap-1.5">
            <span className="flex items-center gap-1 text-rose-200 font-medium">
              <Skull weight="duotone" className="w-3.5 h-3.5 text-rose-300" />
              <span>{L(lang, 'Death Saves', 'تاس مرگ و زندگی')}</span>
            </span>
            <div className="flex items-center gap-1.5">
              {canEdit && token.hpCurrent === 0 && (
                <button
                  type="button"
                  onClick={handleRollDeathSave}
                  className="px-2 py-0.5 rounded bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/45 text-rose-100 text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                >
                  <DiceFive className="w-3 h-3" />
                  <span>{L(lang, 'Roll d20', 'تاس d20')}</span>
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => patchStats({ deathSaves: { successes: 0, failures: 0 } })}
                  className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                >
                  {L(lang, 'Reset', 'ریست')}
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1">
              <span className="text-emerald-300 text-[10px] min-w-8">{L(lang, 'Pass', 'نجات')}</span>
              {[1, 2, 3].map((pip) => {
                const filled = stats.deathSaves.successes >= pip;
                return (
                  <button
                    key={pip}
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      patchStats({
                        deathSaves: {
                          ...stats.deathSaves,
                          successes: stats.deathSaves.successes === pip ? pip - 1 : pip,
                        },
                      })
                    }
                    className={cn(
                      'w-3.5 h-3.5 rounded-sm border transition-colors',
                      canEdit && 'cursor-pointer',
                      filled
                        ? 'bg-emerald-400 border-emerald-200'
                        : 'bg-[#0c0b13] border-white/25'
                    )}
                    aria-label={L(lang, `Death save success ${pip}`, `نجات موفق ${pip}`)}
                  />
                );
              })}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-rose-300 text-[10px] min-w-7">{L(lang, 'Fail', 'شکست')}</span>
              {[1, 2, 3].map((pip) => {
                const filled = stats.deathSaves.failures >= pip;
                return (
                  <button
                    key={pip}
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      patchStats({
                        deathSaves: {
                          ...stats.deathSaves,
                          failures: stats.deathSaves.failures === pip ? pip - 1 : pip,
                        },
                      })
                    }
                    className={cn(
                      'w-3.5 h-3.5 rounded-sm border transition-colors',
                      canEdit && 'cursor-pointer',
                      filled ? 'bg-rose-500 border-rose-300' : 'bg-[#0c0b13] border-white/25'
                    )}
                    aria-label={L(lang, `Death save failure ${pip}`, `شکست مرگ ${pip}`)}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Spell Slots */}
      {(stats.spellSlots.length > 0 || canEdit) && (
        <div className="border-t border-white/10 pt-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1">
              <Sparkle weight="duotone" className="w-3.5 h-3.5 text-purple-300" />
              <span>{L(lang, 'Spell Slots', 'اسلات‌های جادو')}</span>
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={handleAddSpellSlotLevel}
                className="text-[10px] text-[#dfc088] hover:text-white flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{L(lang, 'Add Lvl', 'اضافه کردن سطح')}</span>
              </button>
            )}
          </div>
          {stats.spellSlots.length === 0 ? (
            <div className="text-[10px] text-slate-500">
              {L(lang, 'No spell slots configured.', 'هنوز اسلات جادویی نذاشتی.')}
            </div>
          ) : (
            <div className="space-y-1">
              {stats.spellSlots.map((slot) => (
                <div
                  key={slot.level}
                  className="flex items-center justify-between gap-2 bg-[#14121e] border border-white/10 rounded px-2 py-1"
                >
                  <span className="font-mono text-[11px] text-purple-200 tabular-nums">
                    {L(lang, `Lvl ${slot.level}`, `سطح ${slot.level}`)}
                  </span>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: slot.max }).map((_, idx) => {
                      const available = idx < slot.current;
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            const nextCurrent = available ? idx : idx + 1;
                            patchStats({
                              spellSlots: stats.spellSlots.map((s) =>
                                s.level === slot.level ? { ...s, current: nextCurrent } : s
                              ),
                            });
                          }}
                          className={cn(
                            'w-3 h-3 rounded-xs border transition-colors',
                            canEdit && 'cursor-pointer',
                            available
                              ? 'bg-purple-400 border-purple-200'
                              : 'bg-[#0c0b13] border-white/20'
                          )}
                          title={L(
                            lang,
                            `Toggle spell slot (${slot.current}/${slot.max})`,
                            `پر/خالی کردن اسلات (${slot.current}/${slot.max})`
                          )}
                        />
                      );
                    })}
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                      <button
                        type="button"
                        onClick={() =>
                          patchStats({
                            spellSlots: stats.spellSlots
                              .map((s) =>
                                s.level === slot.level
                                  ? {
                                      ...s,
                                      max: Math.max(0, s.max - 1),
                                      current: Math.min(s.current, Math.max(0, s.max - 1)),
                                    }
                                  : s
                              )
                              .filter((s) => s.max > 0),
                          })
                        }
                        className="px-1 hover:text-white cursor-pointer"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchStats({
                            spellSlots: stats.spellSlots.map((s) =>
                              s.level === slot.level
                                ? {
                                    ...s,
                                    max: Math.min(6, s.max + 1),
                                    current: Math.min(6, s.current + 1),
                                  }
                                : s
                            ),
                          })
                        }
                        className="px-1 hover:text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Attacks & Direct Rollers */}
      <div className="border-t border-white/10 pt-2.5 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1">
            <Sword weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
            <span>{L(lang, 'Attacks & Actions', 'حمله‌ها و اکشن‌ها')}</span>
          </span>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddAttack((v) => !v)}
              className="text-[10px] text-[#dfc088] hover:text-white flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{L(lang, 'Add Attack', 'حمله جدید')}</span>
            </button>
          )}
        </div>

        {showAddAttack && canEdit && (
          <form
            onSubmit={handleAddAttack}
            className="grid grid-cols-[1fr_52px_68px_auto] gap-1 bg-[#14121e] border border-white/12 rounded p-1.5"
          >
            <input
              type="text"
              placeholder={L(lang, 'Longsword', 'شمشیر بلند')}
              value={newAtkName}
              onChange={(e) => setNewAtkName(e.target.value)}
              className="bg-[#0d0c15] border border-white/12 rounded px-1.5 py-0.5 text-[11px] text-white min-w-0"
            />
            <input
              type="number"
              placeholder="+5"
              value={newAtkBonus}
              onChange={(e) => setNewAtkBonus(e.target.value)}
              className="bg-[#0d0c15] border border-white/12 rounded px-1 py-0.5 text-[11px] font-mono text-center text-white"
              title={L(lang, 'Hit bonus', 'ضریب خوردن ضربه')}
            />
            <input
              type="text"
              placeholder="1d8+3"
              dir="ltr"
              value={newAtkDamage}
              onChange={(e) => setNewAtkDamage(e.target.value)}
              className="bg-[#0d0c15] border border-white/12 rounded px-1 py-0.5 text-[11px] font-mono text-center text-white"
              title={L(lang, 'Damage dice', 'تاس دمیج')}
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded bg-[#dfc088] text-[#090810] font-semibold text-[11px] cursor-pointer"
            >
              {L(lang, 'Add', 'ثبت')}
            </button>
          </form>
        )}

        <div className="space-y-1 max-h-36 overflow-y-auto">
          {stats.attacks.map((atk) => (
            <div
              key={atk.id}
              className="flex items-center justify-between gap-1.5 bg-[#14121e] border border-white/10 rounded px-2 py-1"
            >
              <span className="truncate text-[11px] text-slate-100 font-medium flex-1 min-w-0">
                {atk.name}
              </span>
              <button
                type="button"
                onClick={() => handleRollAttack(atk.name, atk.bonus)}
                className="px-1.5 py-0.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/30 border border-[#dfc088]/45 text-[#faf0d7] font-mono text-[10px] cursor-pointer tabular-nums whitespace-nowrap"
                dir="ltr"
                title={L(
                  lang,
                  `Roll To Hit (1d20${getSigned(atk.bonus)})`,
                  `تاس ضربه (1d20${getSigned(atk.bonus)})`
                )}
              >
                {getSigned(atk.bonus)} {L(lang, 'Hit', 'ضربه')}
              </button>
              <button
                type="button"
                onClick={() => handleRollDamage(atk.name, atk.damage)}
                className="px-1.5 py-0.5 rounded bg-rose-950/45 hover:bg-rose-900/60 border border-rose-400/40 text-rose-200 font-mono text-[10px] cursor-pointer tabular-nums whitespace-nowrap flex items-center gap-0.5"
                dir="ltr"
                title={L(lang, `Roll Damage (${atk.damage})`, `تاس دمیج (${atk.damage})`)}
              >
                <HeartBreak className="w-2.5 h-2.5" />
                <span>{atk.damage}</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    patchStats({
                      attacks: stats.attacks.filter((a) => a.id !== atk.id),
                    })
                  }
                  className="p-0.5 text-slate-500 hover:text-rose-300 cursor-pointer"
                  aria-label={L(lang, `Remove ${atk.name}`, `حذف ${atk.name}`)}
                >
                  <Trash className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function getSigned(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}
