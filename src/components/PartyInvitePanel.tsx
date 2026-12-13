import React, { useId, useState } from 'react';
import {
  ArrowsClockwise,
  CaretDown,
  CaretUp,
  Check,
  Copy,
  CrownSimple,
  Key,
  LinkSimple,
  Lock,
  LockOpen,
  Plus,
  ShieldCheck,
  ShieldWarning,
  SignIn,
  UsersThree,
  UserMinus,
  X,
} from '@phosphor-icons/react';
import { cn } from '../utils';
import { L, useAppLanguage } from '../i18n';
import type {
  PartySummary,
  PlayerTablePermissions,
  TableParticipant,
} from '../table/types';
import {
  DEFAULT_PLAYER_PERMISSIONS,
  normalizePartyCode,
  sanitizePlayerPermissions,
} from '../table/validation';

interface PartyInvitePanelProps {
  party: PartySummary | null;
  isHostDm: boolean;
  isGm: boolean;
  partyBusy: boolean;
  partyError: string | null;
  localPeerId: string;
  localName: string;
  participants: TableParticipant[];
  playerPermissionsMap: Record<string, PlayerTablePermissions>;
  initialJoinCode?: string;
  onCreateParty: (title: string) => Promise<PartySummary | null>;
  onJoinPartyByCode: (code: string, playerName: string) => Promise<PartySummary | null>;
  onToggleLock: (locked: boolean) => Promise<void>;
  onRotateCode: () => Promise<void>;
  onKickMember: (targetPeerId: string) => Promise<void>;
  onSetPlayerPermissions: (targetPeerId: string, permissions: Partial<PlayerTablePermissions>) => void;
  onCopyInviteLink: (overrideCode?: string) => Promise<void>;
  onDismissError: () => void;
}

const PERMISSION_ITEMS: { key: keyof PlayerTablePermissions; label: string; faLabel: string }[] = [
  { key: 'measure', label: 'Ruler / Measure', faLabel: 'خط‌کش / متراژ' },
  { key: 'ping', label: 'Map Ping', faLabel: 'پینگ روی نقشه' },
  { key: 'moveOwnTokens', label: 'Own Token', faLabel: 'مهره خودش' },
  { key: 'manageTokens', label: 'All Tokens', faLabel: 'همه مهره‌ها' },
  { key: 'draw', label: 'Draw & Eraser', faLabel: 'نقاشی و پاک‌کن' },
  { key: 'eraseAny', label: 'Erase Any', faLabel: 'پاک کردن همه' },
  { key: 'pins', label: 'Map Pins', faLabel: 'سنجاق نقشه' },
  { key: 'fog', label: 'Fog of War', faLabel: 'مه نبرد' },
  { key: 'map', label: 'Map & Grid', faLabel: 'نقشه و گرید' },
];

const PERMISSION_PRESETS: { id: string; label: string; faLabel: string; perms: PlayerTablePermissions }[] = [
  {
    id: 'spectator',
    label: 'View Only',
    faLabel: 'فقط تماشا',
    perms: {
      measure: false,
      ping: false,
      moveOwnTokens: false,
      manageTokens: false,
      draw: false,
      eraseAny: false,
      pins: false,
      fog: false,
      map: false,
    },
  },
  {
    id: 'standard',
    label: 'Standard',
    faLabel: 'معمولی',
    perms: { ...DEFAULT_PLAYER_PERMISSIONS },
  },
  {
    id: 'builder',
    label: 'Co-Builder',
    faLabel: 'همکار نقشه',
    perms: {
      measure: true,
      ping: true,
      moveOwnTokens: true,
      manageTokens: true,
      draw: true,
      eraseAny: true,
      pins: true,
      fog: false,
      map: false,
    },
  },
];

export default function PartyInvitePanel({
  party,
  isHostDm,
  isGm,
  partyBusy,
  partyError,
  localPeerId,
  localName,
  participants,
  playerPermissionsMap,
  initialJoinCode = '',
  onCreateParty,
  onJoinPartyByCode,
  onToggleLock,
  onRotateCode,
  onKickMember,
  onSetPlayerPermissions,
  onCopyInviteLink,
  onDismissError,
}: PartyInvitePanelProps) {
  const { lang, isFa } = useAppLanguage();
  const idPrefix = useId();
  const [titleInput, setTitleInput] = useState('Midnight Sanctum');
  const [joinCodeInput, setJoinCodeInput] = useState(initialJoinCode);
  const [joinNameInput, setJoinNameInput] = useState(
    localName === 'Dungeon Master' ? '' : localName
  );
  const [showAltJoin, setShowAltJoin] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [expandedPermPeerId, setExpandedPermPeerId] = useState<string | null>(null);

  const canManagePerms = isGm && (!party || isHostDm);

  const resolvePeerPerms = (peerId: string): PlayerTablePermissions => {
    const fallback = playerPermissionsMap?.['__default__']
      ? sanitizePlayerPermissions(playerPermissionsMap['__default__'], DEFAULT_PLAYER_PERMISSIONS)
      : DEFAULT_PLAYER_PERMISSIONS;
    const specific = playerPermissionsMap?.[peerId];
    return specific ? sanitizePlayerPermissions(specific, fallback) : { ...fallback };
  };

  const renderPermissionEditor = (targetPeerId: string, targetLabel: string) => {
    const cur = resolvePeerPerms(targetPeerId);
    return (
      <div className="px-2.5 pb-2.5 pt-2 bg-[#08070e] border-t border-white/[0.06] space-y-2">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            {L(lang, `Tools for ${targetLabel}`, `دسترسی‌های ${targetLabel}`)}
          </span>
          <div className="flex items-center gap-1">
            {PERMISSION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSetPlayerPermissions(targetPeerId, preset.perms)}
                className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-[#dfc088]/22 border border-white/10 hover:border-[#dfc088]/45 text-[10px] text-slate-200 hover:text-[#f5e3be] cursor-pointer transition-colors"
              >
                {L(lang, preset.label, preset.faLabel)}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {PERMISSION_ITEMS.map((item) => {
            const enabled = cur[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={enabled}
                onClick={() =>
                  onSetPlayerPermissions(targetPeerId, {
                    ...cur,
                    [item.key]: !enabled,
                  })
                }
                className={cn(
                  'px-1.5 py-1 rounded text-[10px] font-medium border text-start truncate cursor-pointer transition-colors',
                  enabled
                    ? 'bg-[#dfc088]/18 border-[#dfc088]/55 text-[#f5e3be]'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:text-slate-200'
                )}
              >
                {enabled ? '✓ ' : ''}
                {L(lang, item.label, item.faLabel)}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const handleCopyCode = async () => {
    if (!party) return;
    try {
      await navigator.clipboard.writeText(party.formattedCode || party.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure in headless/restricted origins
    }
  };

  const handleCopyLink = async () => {
    if (!party) return;
    await onCopyInviteLink(party.code);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateParty(titleInput.trim() || 'Arcane Campaign');
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizePartyCode(joinCodeInput);
    if (cleaned.length < 4) return;
    const playerName = (joinNameInput || localName || 'Adventurer').trim() || 'Adventurer';
    const joined = await onJoinPartyByCode(cleaned, playerName);
    if (joined) {
      setShowAltJoin(false);
    }
  };

  return (
    <section
      dir={isFa ? 'rtl' : 'ltr'}
      aria-label={L(lang, 'DM Party Lobby', 'لابی گروه و کد دی‌ام')}
      className="space-y-3 pb-4 border-b border-white/[0.08]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
          <Key weight="duotone" className="w-4 h-4 text-[#dfc088]" />
          <span>{L(lang, 'Party & DM Code', 'گروه و کد دی‌ام')}</span>
        </h3>
        {party ? (
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {party.locked
              ? L(lang, 'Locked', 'قفله')
              : L(
                  lang,
                  `Open · ${party.memberCount}/${party.maxPlayers}`,
                  `باز · ${party.memberCount} از ${party.maxPlayers}`
                )}
          </span>
        ) : (
          <span className="font-mono text-[11px] text-slate-500">
            {L(lang, 'Unregistered Room', 'اتاق هنوز ثبت نشده')}
          </span>
        )}
      </div>

      {partyError && (
        <div
          role="alert"
          className="border-s-2 border-rose-400 bg-rose-950/40 px-2.5 py-2 text-xs text-rose-200 flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <ShieldWarning weight="duotone" className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
            <span className="break-words">{partyError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label={L(lang, 'Dismiss party error', 'بستن پیام خطا')}
            className="text-rose-200 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {party ? (
        <div className="space-y-3">
          {/* DM Invite Code Block */}
          <div className="rounded-md bg-[#12101c] border border-[#dfc088]/30 p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#f4efe6] truncate">
                  {party.title}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {L(lang, `Host DM: ${party.hostName}`, `میزبان (دی‌ام): ${party.hostName}`)}
                </div>
              </div>
              <span
                className={cn(
                  'text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border shrink-0',
                  party.locked
                    ? 'bg-rose-950/40 border-rose-400/40 text-rose-200'
                    : 'bg-emerald-950/40 border-emerald-400/40 text-emerald-200'
                )}
              >
                {party.locked ? L(lang, 'Locked', 'قفل') : L(lang, 'Open', 'باز')}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 bg-[#090810] border border-white/10 rounded px-3 py-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  {L(lang, 'DM Invite Code', 'کد دعوت دی‌ام')}
                </span>
                <span
                  data-testid="party-dm-code"
                  dir="ltr"
                  className="font-mono text-lg font-semibold tracking-[0.14em] text-[#f5e3be] tabular-nums inline-block"
                >
                  {party.formattedCode || party.code}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  aria-label={L(lang, 'Copy DM invite code', 'کپی کد دعوت دی‌ام')}
                  title={L(lang, 'Copy DM Code', 'کپی کد')}
                  className="px-2.5 py-1.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-[11px] font-medium text-[#f5e3be] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? L(lang, 'Copied', 'کپی شد!') : L(lang, 'Code', 'کد')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  aria-label={L(lang, 'Copy party invite link', 'کپی لینک دعوت گروه')}
                  title={L(lang, 'Copy Direct Join URL', 'کپی لینک ورود مستقیم')}
                  className="px-2.5 py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-[11px] font-medium text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <LinkSimple className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? L(lang, 'Copied', 'کپی شد!') : L(lang, 'Link', 'لینک')}</span>
                </button>
              </div>
            </div>

            {/* Host DM Controls */}
            {isHostDm && (
              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                <button
                  type="button"
                  disabled={partyBusy}
                  onClick={() => onToggleLock(!party.locked)}
                  className={cn(
                    'py-1.5 px-2 rounded border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50',
                    party.locked
                      ? 'bg-emerald-900/35 border-emerald-400/45 text-emerald-100 hover:bg-emerald-900/50'
                      : 'bg-white/[0.05] border-white/12 text-slate-200 hover:bg-white/[0.1]'
                  )}
                >
                  {party.locked ? (
                    <LockOpen className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {party.locked ? L(lang, 'Unlock Party', 'باز کردن گروه') : L(lang, 'Lock Party', 'قفل کردن گروه')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={partyBusy}
                  onClick={onRotateCode}
                  className="py-1.5 px-2 rounded border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <ArrowsClockwise className="w-3.5 h-3.5" />
                  <span>{L(lang, 'New Code', 'کد جدید بساز')}</span>
                </button>
              </div>
            )}
          </div>

          {/* Registered Party Roster */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <UsersThree weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                <span>
                  {L(lang, `Party Roster (${party.members.length})`, `اعضای گروه (${party.members.length})`)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowAltJoin((v) => !v)}
                className="text-[#dfc088] hover:text-[#f5e3be] cursor-pointer whitespace-nowrap"
              >
                {showAltJoin
                  ? L(lang, 'Hide Switch', 'بستن')
                  : L(lang, 'Join Other Code', 'رفتن به گروه دیگه')}
              </button>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded bg-[#0c0a14]">
              {party.members.map((member) => {
                const isHost = member.peerId === party.hostPeerId || member.role === 'gm';
                const isSelf = member.peerId === localPeerId;
                const livePeer = participants.find((p) => p.peerId === member.peerId);
                const permOpen = expandedPermPeerId === member.peerId;
                const peerPerms = resolvePeerPerms(member.peerId);
                const activeCount = PERMISSION_ITEMS.filter((it) => peerPerms[it.key]).length;
                return (
                  <div key={member.peerId}>
                    <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        {isHost ? (
                          <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088] shrink-0" />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/25"
                            style={{ backgroundColor: livePeer?.color || '#38bdf8' }}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-slate-100 font-medium truncate">
                            {member.name}
                            {isSelf ? L(lang, ' (You)', ' (خودت)') : ''}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {isHost
                              ? L(lang, 'Dungeon Master', 'دانجن مستر')
                              : L(lang, `Player · ${activeCount}/9 tools`, `بازیکن · ${activeCount} از ۹ ابزار`)}
                            {livePeer?.voiceJoined
                              ? L(lang, ' · In Voice', ' · توی ویس')
                              : livePeer
                              ? L(lang, ' · At Table', ' · پای میز')
                              : ''}
                          </div>
                        </div>
                      </div>

                      {canManagePerms && !isHost && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPermPeerId((prev) =>
                                prev === member.peerId ? null : member.peerId
                              )
                            }
                            aria-expanded={permOpen}
                            aria-label={L(lang, `Permissions for ${member.name}`, `دسترسی‌های ${member.name}`)}
                            className={cn(
                              'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer transition-colors',
                              permOpen
                                ? 'bg-[#dfc088]/20 border-[#dfc088]/55 text-[#f5e3be]'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/12 text-slate-200'
                            )}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{L(lang, 'Access', 'دسترسی')}</span>
                            {permOpen ? (
                              <CaretUp className="w-3 h-3" />
                            ) : (
                              <CaretDown className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={partyBusy}
                            onClick={() => onKickMember(member.peerId)}
                            title={L(lang, `Kick ${member.name}`, `اخراج ${member.name}`)}
                            aria-label={L(lang, `Kick ${member.name}`, `اخراج ${member.name}`)}
                            className="p-1.5 rounded bg-rose-950/40 hover:bg-rose-900/60 border border-rose-400/35 text-rose-200 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <UserMinus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    {canManagePerms && !isHost && permOpen && renderPermissionEditor(member.peerId, member.name)}
                  </div>
                );
              })}

              {canManagePerms && (
                <div>
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-white/[0.02]">
                    <span className="text-slate-400">
                      {L(lang, 'Default for New Joiners', 'پیش‌فرض برای تازه‌واردها')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPermPeerId((prev) =>
                          prev === '__default__' ? null : '__default__'
                        )
                      }
                      className="text-[#dfc088] hover:text-[#f5e3be] flex items-center gap-1 cursor-pointer"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>
                        {expandedPermPeerId === '__default__'
                          ? L(lang, 'Done', 'تموم')
                          : L(lang, 'Edit Defaults', 'تنظیم پیش‌فرض')}
                      </span>
                    </button>
                  </div>
                  {expandedPermPeerId === '__default__' &&
                    renderPermissionEditor('__default__', L(lang, 'New Players', 'بازیکن‌های جدید'))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Player Join by DM Code */}
          <form
            onSubmit={handleJoinSubmit}
            className="rounded-md bg-[#12101c] border border-white/12 p-3 space-y-2"
          >
            <div className="text-xs font-medium text-[#f4efe6] flex items-center gap-1.5">
              <SignIn weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{L(lang, "Join a DM's Party", 'ورود به گروه با کد دی‌ام')}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label
                  htmlFor={`${idPrefix}-join-code`}
                  className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
                >
                  {L(lang, 'DM Code', 'کد دی‌ام')}
                </label>
                <input
                  id={`${idPrefix}-join-code`}
                  aria-label={L(lang, 'DM Party Code', 'کد گروه دی‌ام')}
                  type="text"
                  dir="ltr"
                  maxLength={9}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="K7P-9M2"
                  className="w-full bg-[#090810] border border-white/15 rounded px-2.5 py-1.5 text-xs font-mono tracking-wider text-[#f5e3be] uppercase focus:border-[#dfc088]"
                />
              </div>
              <div>
                <label
                  htmlFor={`${idPrefix}-join-name`}
                  className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
                >
                  {L(lang, 'Hero Name', 'اسم قهرمانت')}
                </label>
                <input
                  id={`${idPrefix}-join-name`}
                  aria-label={L(lang, 'Player Hero Name', 'اسم شخصیت بازیکن')}
                  type="text"
                  maxLength={32}
                  value={joinNameInput}
                  onChange={(e) => setJoinNameInput(e.target.value)}
                  placeholder={L(lang, 'Aelar', 'آرشام')}
                  className="w-full bg-[#090810] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#dfc088]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={partyBusy || normalizePartyCode(joinCodeInput).length < 4}
              className="w-full py-1.5 rounded bg-[#dfc088] hover:bg-[#ebd19f] text-[#090810] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              <SignIn className="w-3.5 h-3.5" />
              <span>
                {partyBusy
                  ? L(lang, 'Joining...', 'داریم وصل می‌شیم...')
                  : L(lang, 'Join with DM Code', 'بزن بریم داخل!')}
              </span>
            </button>
          </form>

          {/* DM Host Party Creation */}
          <form
            onSubmit={handleCreateSubmit}
            className="rounded-md bg-[#100e18] border border-white/10 p-3 space-y-2"
          >
            <div className="text-xs font-medium text-[#f4efe6] flex items-center gap-1.5">
              <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>{L(lang, 'Host as Dungeon Master', 'میزبانی به عنوان دی‌ام')}</span>
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-create-title`}
                className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
              >
                {L(lang, 'Campaign Name', 'اسم کمپین یا بازی')}
              </label>
              <div className="flex gap-1.5">
                <input
                  id={`${idPrefix}-create-title`}
                  aria-label={L(lang, 'Campaign Title', 'نام کمپین')}
                  type="text"
                  maxLength={48}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={L(lang, 'Midnight Sanctum', 'قصر نیمه‌شب')}
                  className="flex-1 bg-[#090810] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#dfc088]"
                />
                <button
                  type="submit"
                  disabled={partyBusy}
                  className="px-3 py-1.5 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/30 border border-[#dfc088]/50 text-[#f5e3be] text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {partyBusy
                      ? L(lang, 'Creating...', 'در حال ساخت...')
                      : L(lang, 'Host', 'بساز')}
                  </span>
                </button>
              </div>
            </div>
          </form>

          {/* Live Room Player Permissions (even before generating a DM Party Code) */}
          {canManagePerms && (
            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded bg-[#0c0a14]">
              <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <ShieldCheck weight="duotone" className="w-3 h-3 text-[#dfc088]" />
                  <span>{L(lang, 'Room Player Permissions', 'دسترسی بازیکن‌های اتاق')}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedPermPeerId((prev) =>
                      prev === '__default__' ? null : '__default__'
                    )
                  }
                  className="text-[#dfc088] hover:text-[#f5e3be] cursor-pointer"
                >
                  {expandedPermPeerId === '__default__'
                    ? L(lang, 'Done', 'تموم')
                    : L(lang, 'New Player Defaults', 'پیش‌فرض تازه‌واردها')}
                </button>
              </div>
              {expandedPermPeerId === '__default__' &&
                renderPermissionEditor('__default__', L(lang, 'New Players', 'بازیکن‌های جدید'))}

              {participants
                .filter((p) => p.role !== 'gm' && p.peerId !== localPeerId)
                .map((peer) => {
                  const permOpen = expandedPermPeerId === peer.peerId;
                  const peerPerms = resolvePeerPerms(peer.peerId);
                  const activeCount = PERMISSION_ITEMS.filter((it) => peerPerms[it.key]).length;
                  return (
                    <div key={peer.peerId}>
                      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/25"
                            style={{ backgroundColor: peer.color || '#38bdf8' }}
                          />
                          <div className="min-w-0">
                            <div className="text-slate-100 font-medium truncate">{peer.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {L(lang, `Player · ${activeCount}/9 tools`, `بازیکن · ${activeCount} از ۹ ابزار`)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPermPeerId((prev) =>
                              prev === peer.peerId ? null : peer.peerId
                            )
                          }
                          className={cn(
                            'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer transition-colors',
                            permOpen
                              ? 'bg-[#dfc088]/20 border-[#dfc088]/55 text-[#f5e3be]'
                              : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/12 text-slate-200'
                          )}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>{L(lang, 'Access', 'دسترسی')}</span>
                        </button>
                      </div>
                      {permOpen && renderPermissionEditor(peer.peerId, peer.name)}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {party && showAltJoin && (
        <form
          onSubmit={handleJoinSubmit}
          className="rounded-md bg-[#12101c] border border-white/12 p-2.5 space-y-2"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <input
              aria-label={L(lang, 'Other DM Party Code', 'کد یک گروه دیگه')}
              type="text"
              dir="ltr"
              maxLength={9}
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder={L(lang, 'DM Code', 'کد دی‌ام')}
              className="bg-[#090810] border border-white/15 rounded px-2 py-1.5 text-xs font-mono text-[#f5e3be] uppercase"
            />
            <input
              aria-label={L(lang, 'Player Display Name', 'اسم بازیکن')}
              type="text"
              maxLength={32}
              value={joinNameInput}
              onChange={(e) => setJoinNameInput(e.target.value)}
              placeholder={L(lang, 'Player Name', 'اسم تو')}
              className="bg-[#090810] border border-white/15 rounded px-2 py-1.5 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={partyBusy || normalizePartyCode(joinCodeInput).length < 4}
            className="w-full py-1.5 rounded bg-white/12 hover:bg-white/20 text-white text-xs font-medium cursor-pointer transition-colors disabled:opacity-50"
          >
            {L(lang, 'Switch to DM Party', 'برو به این گروه')}
          </button>
        </form>
      )}
    </section>
  );
}
