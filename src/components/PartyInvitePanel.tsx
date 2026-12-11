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

const PERMISSION_ITEMS: { key: keyof PlayerTablePermissions; label: string }[] = [
  { key: 'measure', label: 'Ruler / Measure' },
  { key: 'ping', label: 'Map Ping' },
  { key: 'moveOwnTokens', label: 'Own Token' },
  { key: 'manageTokens', label: 'All Tokens' },
  { key: 'draw', label: 'Draw & Eraser' },
  { key: 'eraseAny', label: 'Erase Any' },
  { key: 'pins', label: 'Map Pins' },
  { key: 'fog', label: 'Fog of War' },
  { key: 'map', label: 'Map & Grid' },
];

const PERMISSION_PRESETS: { id: string; label: string; perms: PlayerTablePermissions }[] = [
  {
    id: 'spectator',
    label: 'View Only',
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
    perms: { ...DEFAULT_PLAYER_PERMISSIONS },
  },
  {
    id: 'builder',
    label: 'Co-Builder',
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
            Tools for {targetLabel}
          </span>
          <div className="flex items-center gap-1">
            {PERMISSION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSetPlayerPermissions(targetPeerId, preset.perms)}
                className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-[#dfc088]/22 border border-white/10 hover:border-[#dfc088]/45 text-[10px] text-slate-200 hover:text-[#f5e3be] cursor-pointer transition-colors"
              >
                {preset.label}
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
                  'px-1.5 py-1 rounded text-[10px] font-medium border text-left truncate cursor-pointer transition-colors',
                  enabled
                    ? 'bg-[#dfc088]/18 border-[#dfc088]/55 text-[#f5e3be]'
                    : 'bg-white/[0.02] border-white/10 text-slate-400 hover:text-slate-200'
                )}
              >
                {enabled ? '✓ ' : ''}
                {item.label}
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
      aria-label="DM Party Lobby"
      className="space-y-3 pb-4 border-b border-white/[0.08]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-serif text-[15px] font-semibold text-[#f4efe6] flex items-center gap-1.5">
          <Key weight="duotone" className="w-4 h-4 text-[#dfc088]" />
          <span>Party &amp; DM Code</span>
        </h3>
        {party ? (
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {party.locked ? 'Locked' : `Open · ${party.memberCount}/${party.maxPlayers}`}
          </span>
        ) : (
          <span className="font-mono text-[11px] text-slate-500">Unregistered Room</span>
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
            aria-label="Dismiss party error"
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
                  Host DM: {party.hostName}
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
                {party.locked ? 'Locked' : 'Open'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 bg-[#090810] border border-white/10 rounded px-3 py-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  DM Invite Code
                </span>
                <span
                  data-testid="party-dm-code"
                  className="font-mono text-lg font-semibold tracking-[0.14em] text-[#f5e3be] tabular-nums"
                >
                  {party.formattedCode || party.code}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  aria-label="Copy DM invite code"
                  title="Copy DM Code"
                  className="px-2.5 py-1.5 rounded bg-[#dfc088]/18 hover:bg-[#dfc088]/28 border border-[#dfc088]/45 text-[11px] font-medium text-[#f5e3be] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  aria-label="Copy party invite link"
                  title="Copy Direct Join URL"
                  className="px-2.5 py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-[11px] font-medium text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <LinkSimple className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Link'}</span>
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
                  <span>{party.locked ? 'Unlock Party' : 'Lock Party'}</span>
                </button>
                <button
                  type="button"
                  disabled={partyBusy}
                  onClick={onRotateCode}
                  className="py-1.5 px-2 rounded border border-white/12 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <ArrowsClockwise className="w-3.5 h-3.5" />
                  <span>New Code</span>
                </button>
              </div>
            )}
          </div>

          {/* Registered Party Roster */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <UsersThree weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
                <span>Party Roster ({party.members.length})</span>
              </span>
              <button
                type="button"
                onClick={() => setShowAltJoin((v) => !v)}
                className="text-[#dfc088] hover:text-[#f5e3be] cursor-pointer whitespace-nowrap"
              >
                {showAltJoin ? 'Hide Switch' : 'Join Other Code'}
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
                            {isSelf ? ' (You)' : ''}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {isHost ? 'Dungeon Master' : `Player · ${activeCount}/9 tools`}
                            {livePeer?.voiceJoined ? ' · In Voice' : livePeer ? ' · At Table' : ''}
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
                            aria-label={`Permissions for ${member.name}`}
                            className={cn(
                              'px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer transition-colors',
                              permOpen
                                ? 'bg-[#dfc088]/20 border-[#dfc088]/55 text-[#f5e3be]'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/12 text-slate-200'
                            )}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Access</span>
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
                            title={`Kick ${member.name}`}
                            aria-label={`Kick ${member.name}`}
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
                    <span className="text-slate-400">Default for New Joiners</span>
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
                      <span>{expandedPermPeerId === '__default__' ? 'Done' : 'Edit Defaults'}</span>
                    </button>
                  </div>
                  {expandedPermPeerId === '__default__' &&
                    renderPermissionEditor('__default__', 'New Players')}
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
              <span>Join a DM&apos;s Party</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label
                  htmlFor={`${idPrefix}-join-code`}
                  className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
                >
                  DM Code
                </label>
                <input
                  id={`${idPrefix}-join-code`}
                  aria-label="DM Party Code"
                  type="text"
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
                  Hero Name
                </label>
                <input
                  id={`${idPrefix}-join-name`}
                  aria-label="Player Hero Name"
                  type="text"
                  maxLength={32}
                  value={joinNameInput}
                  onChange={(e) => setJoinNameInput(e.target.value)}
                  placeholder="Aelar"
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
              <span>{partyBusy ? 'Joining...' : 'Join with DM Code'}</span>
            </button>
          </form>

          {/* DM Host Party Creation */}
          <form
            onSubmit={handleCreateSubmit}
            className="rounded-md bg-[#100e18] border border-white/10 p-3 space-y-2"
          >
            <div className="text-xs font-medium text-[#f4efe6] flex items-center gap-1.5">
              <CrownSimple weight="duotone" className="w-3.5 h-3.5 text-[#dfc088]" />
              <span>Host as Dungeon Master</span>
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-create-title`}
                className="block text-[10px] font-mono uppercase text-slate-400 mb-1"
              >
                Campaign Name
              </label>
              <div className="flex gap-1.5">
                <input
                  id={`${idPrefix}-create-title`}
                  aria-label="Campaign Title"
                  type="text"
                  maxLength={48}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Midnight Sanctum"
                  className="flex-1 bg-[#090810] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#dfc088]"
                />
                <button
                  type="submit"
                  disabled={partyBusy}
                  className="px-3 py-1.5 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/30 border border-[#dfc088]/50 text-[#f5e3be] text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{partyBusy ? 'Creating...' : 'Host'}</span>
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
                  <span>Room Player Permissions</span>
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
                  {expandedPermPeerId === '__default__' ? 'Done' : 'New Player Defaults'}
                </button>
              </div>
              {expandedPermPeerId === '__default__' &&
                renderPermissionEditor('__default__', 'New Players')}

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
                              Player · {activeCount}/9 tools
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
                          <span>Access</span>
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
              aria-label="Other DM Party Code"
              type="text"
              maxLength={9}
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder="DM Code"
              className="bg-[#090810] border border-white/15 rounded px-2 py-1.5 text-xs font-mono text-[#f5e3be] uppercase"
            />
            <input
              aria-label="Player Display Name"
              type="text"
              maxLength={32}
              value={joinNameInput}
              onChange={(e) => setJoinNameInput(e.target.value)}
              placeholder="Player Name"
              className="bg-[#090810] border border-white/15 rounded px-2 py-1.5 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={partyBusy || normalizePartyCode(joinCodeInput).length < 4}
            className="w-full py-1.5 rounded bg-white/12 hover:bg-white/20 text-white text-xs font-medium cursor-pointer transition-colors disabled:opacity-50"
          >
            Switch to DM Party
          </button>
        </form>
      )}
    </section>
  );
}
