import React, { useEffect, useRef, useState } from 'react';
import {
  ChatCircleText,
  CloudArrowDown,
  CloudArrowUp,
  Eye,
  GoogleLogo,
  LockKey,
  PaperPlaneTilt,
  Plus,
  Scroll,
  SignOut,
  Sparkle,
  Trash,
} from '@phosphor-icons/react';
import type { User } from 'firebase/auth';
import { cn } from '../utils';
import { L, useAppLanguage } from '../i18n';
import { soundFx } from '../utils/soundFx';
import { createUid } from '../table/presets';
import {
  signInWithGooglePopup,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../table/firebaseVoice';
import {
  deleteCloudCampaign,
  listCloudCampaigns,
  loadCloudCampaign,
  saveCloudCampaign,
  type CloudCampaignSummary,
} from '../table/firebaseCampaigns';
import type {
  TableChatMessage,
  TableHandout,
  TableHandoutCategory,
  TableHandoutRarity,
  TableParticipant,
  TableRoomState,
} from '../table/types';

interface TableCommsPanelProps {
  roomState: TableRoomState;
  participants: TableParticipant[];
  localPeerId: string;
  localPeerName: string;
  localPeerColor: string;
  isGm: boolean;
  soundEnabled: boolean;
  onSendChat: (message: TableChatMessage) => void;
  onUpsertHandout: (handout: TableHandout) => void;
  onDeleteHandout: (handoutId: string) => void;
  onPresentHandout: (handout: TableHandout) => void;
  onImportSnapshot: (state: TableRoomState) => void;
}

const RARITY_STYLES: Record<TableHandoutRarity, string> = {
  common: 'border-white/15 bg-white/[0.04] text-slate-200',
  uncommon: 'border-emerald-400/40 bg-emerald-950/30 text-emerald-200',
  rare: 'border-sky-400/45 bg-sky-950/35 text-sky-200',
  legendary: 'border-amber-400/55 bg-amber-950/35 text-amber-200',
};

export default function TableCommsPanel({
  roomState,
  participants,
  localPeerId,
  localPeerName,
  localPeerColor,
  isGm,
  soundEnabled,
  onSendChat,
  onUpsertHandout,
  onDeleteHandout,
  onPresentHandout,
  onImportSnapshot,
}: TableCommsPanelProps) {
  const { lang } = useAppLanguage();
  const [subTab, setSubTab] = useState<'chat' | 'cards' | 'cloud'>('chat');

  // Party Chat & Private Whispers
  const [chatText, setChatText] = useState('');
  const [recipientPeerId, setRecipientPeerId] = useState<string>('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (subTab !== 'chat') return;
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [roomState.chatMessages.length, subTab]);

  const otherPeers = participants.filter((p) => p.peerId !== localPeerId);

  const visibleMessages = roomState.chatMessages.filter((msg) => {
    if (!msg.recipientPeerId) return true;
    return msg.senderPeerId === localPeerId || msg.recipientPeerId === localPeerId;
  });

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatText.trim();
    if (!clean) return;
    const recipient = recipientPeerId
      ? otherPeers.find((p) => p.peerId === recipientPeerId)
      : undefined;
    soundFx.click(soundEnabled);
    onSendChat({
      id: createUid('msg'),
      senderPeerId: localPeerId,
      senderName: localPeerName,
      senderColor: localPeerColor,
      senderRole: isGm ? 'gm' : 'player',
      text: clean.slice(0, 1000),
      recipientPeerId: recipient?.peerId,
      recipientName: recipient?.name,
      timestamp: Date.now(),
    });
    setChatText('');
  };

  // Handouts / Item Cards
  const [showCreateCard, setShowCreateCard] = useState(false);
  const [cardTitle, setCardTitle] = useState('');
  const [cardCategory, setCardCategory] = useState<TableHandoutCategory>('item');
  const [cardRarity, setCardRarity] = useState<TableHandoutRarity>('uncommon');
  const [cardDesc, setCardDesc] = useState('');
  const [cardImageUrl, setCardImageUrl] = useState('');
  const [cardRecipientId, setCardRecipientId] = useState('');

  const visibleHandouts = roomState.handouts.filter((h) => {
    if (isGm) return true;
    return !h.recipientPeerId || h.recipientPeerId === localPeerId;
  });

  const handleCreateHandout = (e: React.FormEvent) => {
    e.preventDefault();
    const title = cardTitle.trim();
    if (!title) return;
    const recipient = cardRecipientId
      ? otherPeers.find((p) => p.peerId === cardRecipientId)
      : undefined;
    soundFx.click(soundEnabled);
    onUpsertHandout({
      id: createUid('hnd'),
      title: title.slice(0, 80),
      category: cardCategory,
      rarity: cardRarity,
      description: cardDesc.trim().slice(0, 3000),
      imageUrl: cardImageUrl.trim() || undefined,
      recipientPeerId: recipient?.peerId,
      recipientName: recipient?.name,
      createdBy: localPeerName,
      updatedAt: Date.now(),
    });
    setCardTitle('');
    setCardDesc('');
    setCardImageUrl('');
    setCardRecipientId('');
    setShowCreateCard(false);
  };

  // Cloud Campaign Saves (Firestore + Google Sign-In)
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [campaigns, setCampaigns] = useState<CloudCampaignSummary[]>([]);
  const [campaignTitle, setCampaignTitle] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth(({ authReady: ready, user }) => {
      setAuthReady(ready);
      setFbUser(user);
    });
    return unsub;
  }, []);

  const refreshCloudList = async (uid: string) => {
    try {
      setCloudError(null);
      const list = await listCloudCampaigns(uid);
      setCampaigns(list);
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? err.message
          : L(lang, 'Could not list cloud saves.', 'خطا در دریافت لیست کمپین‌های ابری.')
      );
    }
  };

  useEffect(() => {
    if (subTab === 'cloud' && authReady && fbUser) {
      refreshCloudList(fbUser.uid);
    }
  }, [subTab, authReady, fbUser?.uid]);

  const handleCloudSignIn = async () => {
    try {
      setCloudError(null);
      setCloudBusy(true);
      await signInWithGooglePopup();
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? err.message
          : L(lang, 'Google sign-in failed.', 'ورود با گوگل انجام نشد.')
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSaveCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser || !isGm) return;
    try {
      setCloudBusy(true);
      setCloudError(null);
      setCloudNotice(null);
      const title = campaignTitle.trim() || roomState.map.name || roomState.roomId;
      const res = await saveCloudCampaign({
        uid: fbUser.uid,
        title,
        roomState,
        campaignId: selectedCampaignId || undefined,
      });
      setSelectedCampaignId(res.id);
      setCampaignTitle('');
      soundFx.healChime(soundEnabled);
      setCloudNotice(
        res.strippedInlineAssetCount > 0
          ? L(
              lang,
              `Saved to cloud (${res.strippedInlineAssetCount} large inline upload skipped to fit 1MB limit).`,
              `در ابر ذخیره شد (${res.strippedInlineAssetCount} تصویر/فایل حجیم برای حفظ حجم ابر حذف شد).`
            )
          : L(lang, 'Campaign snapshot saved to cloud.', 'نسخه‌ی کمپین با موفقیت در ابر ذخیره شد.')
      );
      await refreshCloudList(fbUser.uid);
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? err.message
          : L(lang, 'Cloud save failed.', 'خطا در ذخیره‌سازی ابری.')
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleLoadCloud = async (campaignId: string) => {
    if (!fbUser || !isGm) return;
    try {
      setCloudBusy(true);
      setCloudError(null);
      const rec = await loadCloudCampaign(fbUser.uid, campaignId);
      if (!rec) {
        setCloudError(L(lang, 'Campaign not found.', 'کمپین پیدا نشد.'));
        return;
      }
      onImportSnapshot({
        ...rec.snapshot,
        roomId: roomState.roomId,
      });
      soundFx.spellCast(soundEnabled);
      setCloudNotice(
        L(lang, `Loaded "${rec.title}" into table.`, `کمپین «${rec.title}» روی میز بارگذاری شد.`)
      );
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : L(lang, 'Load failed.', 'بارگذاری ناموفق بود.')
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleDeleteCloud = async (campaignId: string) => {
    if (!fbUser) return;
    try {
      setCloudBusy(true);
      setCloudError(null);
      await deleteCloudCampaign(fbUser.uid, campaignId);
      if (selectedCampaignId === campaignId) setSelectedCampaignId('');
      await refreshCloudList(fbUser.uid);
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : L(lang, 'Delete failed.', 'حذف ناموفق بود.')
      );
    } finally {
      setCloudBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Sub-navigation */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0d0c15] border border-white/10">
        <button
          type="button"
          onClick={() => setSubTab('chat')}
          className={cn(
            'py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1',
            subTab === 'chat'
              ? 'bg-[#dfc088]/20 text-[#faf0d7] border border-[#dfc088]/40'
              : 'text-slate-400 hover:text-white border border-transparent'
          )}
        >
          <ChatCircleText className="w-3.5 h-3.5" />
          <span>{L(lang, 'Chat', 'چت')}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('cards')}
          className={cn(
            'py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1',
            subTab === 'cards'
              ? 'bg-[#dfc088]/20 text-[#faf0d7] border border-[#dfc088]/40'
              : 'text-slate-400 hover:text-white border border-transparent'
          )}
        >
          <Scroll className="w-3.5 h-3.5" />
          <span>{L(lang, 'Cards', 'کارت‌ها')}</span>
          {visibleHandouts.length > 0 && (
            <span className="px-1 rounded bg-white/10 text-[10px] tabular-nums">
              {visibleHandouts.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('cloud')}
          className={cn(
            'py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1',
            subTab === 'cloud'
              ? 'bg-[#dfc088]/20 text-[#faf0d7] border border-[#dfc088]/40'
              : 'text-slate-400 hover:text-white border border-transparent'
          )}
        >
          <CloudArrowUp className="w-3.5 h-3.5" />
          <span>{L(lang, 'Cloud', 'ابر')}</span>
        </button>
      </div>

      {/* 1. PARTY CHAT & WHISPERS */}
      {subTab === 'chat' && (
        <div className="space-y-2.5">
          <div
            ref={chatScrollRef}
            className="h-[340px] overflow-y-auto rounded-lg bg-[#0d0c15] border border-white/10 p-2.5 space-y-2"
          >
            {visibleMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 px-4">
                <ChatCircleText weight="duotone" className="w-8 h-8 text-[#dfc088]/50 mb-2" />
                <p>
                  {L(
                    lang,
                    'No messages yet. Share table notes or whisper privately to another player.',
                    'هنوز پیامی نیست. با جمع گپ بزن یا به یه بازیکن نجوای خصوصی بفرست.'
                  )}
                </p>
              </div>
            ) : (
              visibleMessages.map((m) => {
                const isPrivate = Boolean(m.recipientPeerId);
                const isSelf = m.senderPeerId === localPeerId;
                return (
                  <div
                    key={m.id}
                    className={cn(
                      'rounded-lg px-2.5 py-2 border text-xs',
                      isPrivate
                        ? 'bg-purple-950/35 border-purple-400/40'
                        : isSelf
                        ? 'bg-[#dfc088]/10 border-[#dfc088]/30'
                        : 'bg-[#171524] border-white/10'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: m.senderColor || '#dfc088' }}
                        />
                        <span className="font-semibold text-slate-100 truncate">
                          {m.senderName}
                        </span>
                        {m.senderRole === 'gm' && (
                          <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-200 text-[9px] font-semibold">
                            DM
                          </span>
                        )}
                        {isPrivate && (
                          <span className="px-1.5 py-0.2 rounded bg-purple-500/25 text-purple-200 text-[9px] font-semibold flex items-center gap-0.5">
                            <LockKey className="w-2.5 h-2.5" />
                            {m.senderPeerId === localPeerId
                              ? L(lang, `To ${m.recipientName || 'Player'}`, `به ${m.recipientName || 'بازیکن'}`)
                              : L(lang, 'Whisper', 'نجوا')}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono tabular-nums shrink-0">
                        {new Date(m.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                      {m.text}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleChatSubmit} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <label className="text-[10px] text-slate-400 shrink-0">
                {L(lang, 'Send to:', 'مخاطب:')}
              </label>
              <select
                value={recipientPeerId}
                onChange={(e) => setRecipientPeerId(e.target.value)}
                className="flex-1 bg-[#0d0c15] border border-white/15 rounded-md px-2 py-1 text-[11px] text-slate-100"
              >
                <option value="">{L(lang, 'Everyone at Table', 'همه‌ی جمع (عمومی)')}</option>
                {otherPeers.map((p) => (
                  <option key={p.peerId} value={p.peerId}>
                    {L(lang, `Whisper: ${p.name}`, `نجوا به ${p.name}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={1000}
                placeholder={
                  recipientPeerId
                    ? L(lang, 'Type a secret whisper...', 'پیام خصوصی بنویس...')
                    : L(lang, 'Message the party...', 'پیامی برای جمع بنویس...')
                }
                className="flex-1 bg-[#0d0c15] border border-white/15 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-[#dfc088]/50"
              />
              <button
                type="submit"
                disabled={!chatText.trim()}
                className="px-3 py-2 rounded-lg bg-[#dfc088] hover:bg-[#ebcf9b] disabled:opacity-40 text-[#090810] font-semibold text-xs cursor-pointer flex items-center gap-1"
              >
                <PaperPlaneTilt className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 2. HANDOUTS & ITEM CARDS */}
      {subTab === 'cards' && (
        <div className="space-y-2.5">
          {isGm && (
            <button
              type="button"
              onClick={() => setShowCreateCard((v) => !v)}
              className="w-full py-2 rounded-lg border border-dashed border-[#dfc088]/45 bg-[#dfc088]/10 hover:bg-[#dfc088]/20 text-[#faf0d7] text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {showCreateCard
                  ? L(lang, 'Cancel New Card', 'بستن فرم کارت')
                  : L(lang, 'Create Item / Lore Handout', 'ساخت کارت آیتم یا نامه')}
              </span>
            </button>
          )}

          {showCreateCard && isGm && (
            <form
              onSubmit={handleCreateHandout}
              className="rounded-xl bg-[#0d0c15] border border-[#dfc088]/30 p-3 space-y-2"
            >
              <input
                type="text"
                value={cardTitle}
                onChange={(e) => setCardTitle(e.target.value)}
                maxLength={80}
                required
                placeholder={L(lang, 'Card title (e.g. Sunblade, Guild Seal)', 'عنوان کارت (مثلاً تیغه‌ی خورشید)')}
                className="w-full bg-[#151321] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={cardCategory}
                  onChange={(e) => setCardCategory(e.target.value as TableHandoutCategory)}
                  className="bg-[#151321] border border-white/15 rounded px-2 py-1 text-[11px] text-slate-100"
                >
                  <option value="item">{L(lang, 'Item / Relic', 'آیتم / گنج')}</option>
                  <option value="letter">{L(lang, 'Letter / Note', 'نامه / دست‌نوشته')}</option>
                  <option value="lore">{L(lang, 'Lore / Clue', 'دانش / سرنخ')}</option>
                  <option value="map">{L(lang, 'Sketch / Map', 'نقشه / کروکی')}</option>
                </select>
                <select
                  value={cardRarity}
                  onChange={(e) => setCardRarity(e.target.value as TableHandoutRarity)}
                  className="bg-[#151321] border border-white/15 rounded px-2 py-1 text-[11px] text-slate-100"
                >
                  <option value="common">{L(lang, 'Common', 'عادی')}</option>
                  <option value="uncommon">{L(lang, 'Uncommon', 'کمیاب')}</option>
                  <option value="rare">{L(lang, 'Rare', 'نایاب')}</option>
                  <option value="legendary">{L(lang, 'Legendary', 'افسانه‌ای')}</option>
                </select>
              </div>
              <select
                value={cardRecipientId}
                onChange={(e) => setCardRecipientId(e.target.value)}
                className="w-full bg-[#151321] border border-white/15 rounded px-2 py-1 text-[11px] text-slate-100"
              >
                <option value="">{L(lang, 'Visible to Everyone', 'قابل مشاهده برای همه')}</option>
                {otherPeers.map((p) => (
                  <option key={p.peerId} value={p.peerId}>
                    {L(lang, `Only ${p.name}`, `فقط برای ${p.name}`)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={cardImageUrl}
                onChange={(e) => setCardImageUrl(e.target.value)}
                placeholder={L(lang, 'Optional image URL', 'آدرس تصویر (اختیاری)')}
                className="w-full bg-[#151321] border border-white/15 rounded px-2.5 py-1.5 text-[11px] text-slate-100"
                dir="ltr"
              />
              <textarea
                value={cardDesc}
                onChange={(e) => setCardDesc(e.target.value)}
                rows={3}
                maxLength={3000}
                placeholder={L(lang, 'Item stats, letter inscription, or lore...', 'توضیحات، ویژگی‌ها یا متن نامه...')}
                className="w-full bg-[#151321] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-[#dfc088] text-[#090810] font-semibold text-xs cursor-pointer"
              >
                {L(lang, 'Save Handout Card', 'ثبت کارت')}
              </button>
            </form>
          )}

          <div className="space-y-2 max-h-[340px] overflow-y-auto">
            {visibleHandouts.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#0d0c15] p-6 text-center text-xs text-slate-400">
                <Scroll weight="duotone" className="w-8 h-8 text-[#dfc088]/50 mx-auto mb-2" />
                {L(
                  lang,
                  'No handout cards shared yet.',
                  'هنوز کارت آیتم یا نامه‌ای به اشتراک گذاشته نشده.'
                )}
              </div>
            ) : (
              visibleHandouts.map((card) => (
                <div
                  key={card.id}
                  className={cn('rounded-xl border p-2.5 space-y-1.5', RARITY_STYLES[card.rarity])}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-white truncate">
                        {card.title}
                      </div>
                      <div className="text-[10px] opacity-80 flex items-center gap-1.5 flex-wrap">
                        <span className="uppercase tracking-wider">{card.rarity}</span>
                        <span>·</span>
                        <span className="uppercase tracking-wider">{card.category}</span>
                        {card.recipientName && (
                          <>
                            <span>·</span>
                            <span className="text-purple-200">
                              {L(lang, `Only ${card.recipientName}`, `مخصوص ${card.recipientName}`)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPresentHandout(card)}
                        className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white font-medium cursor-pointer flex items-center gap-1"
                        title={L(lang, 'Open Full Card', 'نمایش کامل کارت')}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{L(lang, 'View', 'نمایش')}</span>
                      </button>
                      {isGm && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onUpsertHandout({
                                ...card,
                                presentedAt: Date.now(),
                                updatedAt: Date.now(),
                              })
                            }
                            className="px-2 py-1 rounded bg-[#dfc088]/25 hover:bg-[#dfc088]/40 text-[10px] text-[#faf0d7] font-semibold cursor-pointer flex items-center gap-1"
                            title={L(lang, 'Present to Party', 'نمایش به همه')}
                          >
                            <Sparkle className="w-3 h-3" />
                            <span>{L(lang, 'Present', 'پخش')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteHandout(card.id)}
                            className="p-1 rounded text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                            aria-label={L(lang, 'Delete handout', 'حذف کارت')}
                          >
                            <Trash className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {card.description && (
                    <p className="text-[11px] text-slate-200/90 line-clamp-3 leading-relaxed">
                      {card.description}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. CLOUD CAMPAIGN SAVES */}
      {subTab === 'cloud' && (
        <div className="space-y-2.5">
          {!authReady ? (
            <div className="text-xs text-slate-400 py-6 text-center">
              {L(lang, 'Checking Google session...', 'در حال بررسی حساب گوگل...')}
            </div>
          ) : !fbUser ? (
            <div className="rounded-xl border border-white/10 bg-[#0d0c15] p-4 text-center space-y-3">
              <CloudArrowUp weight="duotone" className="w-8 h-8 text-[#dfc088] mx-auto" />
              <div className="space-y-1">
                <h4 className="text-xs font-semibold text-white">
                  {L(lang, 'Cloud Campaign Saves', 'ذخیره‌ی ابری کمپین‌ها')}
                </h4>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {L(
                    lang,
                    'Sign in with Google to back up your maps, tokens, walls, fog, handouts, and combat state across devices.',
                    'با گوگل وارد شو تا نقشه، توکن‌ها، دیوارها، مه و کارت‌های کمپینت رو توی ابر ذخیره کنی و از هر دستگاهی برگردونی.'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={handleCloudSignIn}
                className="w-full py-2 rounded-lg bg-[#dfc088] hover:bg-[#ebcf9b] text-[#090810] font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <GoogleLogo weight="bold" className="w-4 h-4" />
                <span>{L(lang, 'Sign in with Google', 'ورود با گوگل')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0d0c15] border border-white/10 px-2.5 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-white truncate">
                    {fbUser.displayName || fbUser.email}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{fbUser.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => signOutFirebase()}
                  className="px-2 py-1 rounded border border-white/15 text-[10px] text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer flex items-center gap-1"
                >
                  <SignOut className="w-3 h-3" />
                  <span>{L(lang, 'Sign out', 'خروج')}</span>
                </button>
              </div>

              {isGm ? (
                <form
                  onSubmit={handleSaveCloud}
                  className="rounded-xl bg-[#0d0c15] border border-[#dfc088]/30 p-2.5 space-y-2"
                >
                  <div className="text-[11px] font-semibold text-[#faf0d7]">
                    {L(lang, 'Save Current Table Snapshot', 'ذخیره‌ی وضعیت فعلی میز')}
                  </div>
                  <input
                    type="text"
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    maxLength={80}
                    placeholder={
                      roomState.map.name ||
                      L(lang, 'Campaign title...', 'نام کمپین...')
                    }
                    className="w-full bg-[#151321] border border-white/15 rounded px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  {campaigns.length > 0 && (
                    <select
                      value={selectedCampaignId}
                      onChange={(e) => setSelectedCampaignId(e.target.value)}
                      className="w-full bg-[#151321] border border-white/15 rounded px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="">
                        {L(lang, 'Save as new campaign slot', 'ذخیره به عنوان فایل جدید')}
                      </option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {L(lang, `Overwrite: ${c.title}`, `به‌روزرسانی: ${c.title}`)}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="submit"
                    disabled={cloudBusy}
                    className="w-full py-1.5 rounded-lg bg-[#dfc088] hover:bg-[#ebcf9b] disabled:opacity-50 text-[#090810] font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <CloudArrowUp className="w-3.5 h-3.5" />
                    <span>
                      {cloudBusy
                        ? L(lang, 'Saving...', 'در حال ذخیره...')
                        : L(lang, 'Save to Cloud', 'ذخیره در ابر')}
                    </span>
                  </button>
                </form>
              ) : (
                <div className="text-[11px] text-slate-400 rounded-lg border border-white/10 bg-[#0d0c15] p-2.5">
                  {L(
                    lang,
                    'Only the Dungeon Master can save or restore room snapshots.',
                    'فقط دانجن مستر می‌تونه کمپین رو روی میز ذخیره یا بازیابی کنه.'
                  )}
                </div>
              )}

              {cloudNotice && (
                <div className="rounded-lg border border-emerald-400/35 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] text-emerald-200">
                  {cloudNotice}
                </div>
              )}
              {cloudError && (
                <div className="rounded-lg border border-rose-400/35 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-200">
                  {cloudError}
                </div>
              )}

              <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
                {campaigns.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-white/10 bg-[#14121e] p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{c.title}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {c.mapName} · {c.tokenCount} {L(lang, 'tokens', 'توکن')} ·{' '}
                        {new Date(c.updatedAtMs).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isGm && (
                        <button
                          type="button"
                          disabled={cloudBusy}
                          onClick={() => handleLoadCloud(c.id)}
                          className="px-2 py-1 rounded bg-[#dfc088]/20 hover:bg-[#dfc088]/35 text-[#faf0d7] text-[10px] font-semibold cursor-pointer flex items-center gap-1"
                        >
                          <CloudArrowDown className="w-3 h-3" />
                          <span>{L(lang, 'Load', 'بارگذاری')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => handleDeleteCloud(c.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-300 cursor-pointer"
                        aria-label={L(lang, 'Delete campaign save', 'حذف فایل ابری')}
                      >
                        <Trash className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
