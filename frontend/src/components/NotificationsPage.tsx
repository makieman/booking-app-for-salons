import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useInAppNotifications, InAppNotification } from '../hooks/useInAppNotifications';
import {
  formatNotificationTime,
  getNotificationMeta,
  humanizeNotificationBody,
} from './NotificationCenter';

interface NotificationsPageProps {
  token?: string;
  ownerPin?: string;
  selectedId?: string | null;
  salonName?: string;
  backLabel?: string;
  onBack: () => void;
  onNavigate?: (url: string) => void;
}

type FilterKey = 'all' | 'unread' | 'confirmed' | 'pending' | 'rescheduled' | 'cancelled';

function getActionLabel(url: string): string {
  if (url.includes('/bookings/')) return 'View Appointment';
  if (url.startsWith('/admin') || url.startsWith('/owner')) return 'Open Admin';
  if (url.startsWith('/staff') || url.startsWith('/attendant')) return 'Open Schedule';
  return 'Open Link';
}

function getDateBucket(timestamp: number): 'Today' | 'Yesterday' | 'Earlier' {
  const target = new Date(timestamp);
  const now = new Date();
  if (target.toDateString() === now.toDateString()) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (target.toDateString() === yesterday.toDateString()) return 'Yesterday';

  return 'Earlier';
}

export function NotificationsPage({
  token,
  ownerPin,
  selectedId,
  salonName,
  backLabel = 'Back to Salon',
  onBack,
  onNavigate,
}: NotificationsPageProps) {
  const {
    notifications,
    unreadCount,
    isLoading,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
    refresh,
  } = useInAppNotifications({ token, ownerPin });

  const [activeId, setActiveId] = useState<string | null>(selectedId || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  // Sync activeId when navigated to via a specific notification in the popup
  useEffect(() => {
    if (selectedId) {
      setActiveId(selectedId);
    }
  }, [selectedId]);

  // Smoothly scroll the selected notification card into view once loaded
  useEffect(() => {
    if (!selectedId || notifications.length === 0) return;
    const timer = setTimeout(() => {
      const targetEl = document.querySelector(`[data-notification-id="${CSS.escape(selectedId)}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [selectedId, notifications.length]);

  const filterCounts = useMemo(() => {
    const counts: Record<FilterKey, number> = {
      all: notifications.length,
      unread: 0,
      confirmed: 0,
      pending: 0,
      rescheduled: 0,
      cancelled: 0,
    };

    for (const n of notifications) {
      if (!n.read) counts.unread += 1;
      const badge = getNotificationMeta(n.title, n.body).badgeText.toLowerCase();
      if (badge === 'confirmed') counts.confirmed += 1;
      else if (badge === 'pending') counts.pending += 1;
      else if (badge === 'rescheduled') counts.rescheduled += 1;
      else if (badge === 'cancelled') counts.cancelled += 1;
    }

    return counts;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (activeFilter === 'unread' && n.read) return false;
      if (activeFilter !== 'all' && activeFilter !== 'unread') {
        const badge = getNotificationMeta(n.title, n.body).badgeText.toLowerCase();
        if (badge !== activeFilter) return false;
      }

      if (q) {
        const meta = getNotificationMeta(n.title, n.body);
        const bodyText = humanizeNotificationBody(n.body).toLowerCase();
        const hay = `${meta.title.toLowerCase()} ${bodyText} ${n.body.toLowerCase()}`;
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [notifications, activeFilter, searchQuery]);

  const grouped = useMemo(() => {
    const groups: Record<'Today' | 'Yesterday' | 'Earlier', InAppNotification[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const n of filteredNotifications) {
      groups[getDateBucket(n.timestamp)].push(n);
    }
    return groups;
  }, [filteredNotifications]);

  const filterTabs: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'unread', label: 'Unread' },
    { key: 'confirmed', label: 'Confirmed' },
    { key: 'pending', label: 'Pending' },
    { key: 'rescheduled', label: 'Rescheduled' },
    { key: 'cancelled', label: 'Cancelled' },
  ];

  return (
    <div className="flex-1 px-4 sm:px-6 pt-5 pb-14 space-y-6">
      {/* Top Bar */}
      <div className="bg-white/85 backdrop-blur-md border border-[rgba(240,213,222,0.85)] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl border border-[rgba(240,213,222,0.85)] bg-[#FAF8F5] text-xs font-bold uppercase tracking-wider text-[#231F1D] hover:bg-white hover:border-[#231F1D] transition-all cursor-pointer"
          >
            <ArrowLeft size={15} />
            <span>{backLabel}</span>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={isLoading}
              title="Refresh notifications"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl border border-[rgba(240,213,222,0.85)] bg-white text-xs font-bold uppercase tracking-wider text-[#6E655F] hover:text-[#231F1D] hover:border-[#231F1D] transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin text-[#C4466F]' : ''} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllAsRead()}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-[#C4466F]/25 bg-[#C4466F]/10 text-xs font-bold uppercase tracking-wider text-[#C4466F] hover:bg-[#C4466F] hover:text-white transition-all cursor-pointer"
              >
                <CheckCheck size={14} />
                <span>Mark All Read</span>
              </button>
            )}

            {notifications.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void clearAll();
                      setConfirmClear(false);
                      setActiveId(null);
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold uppercase tracking-wider hover:bg-rose-700 transition-colors cursor-pointer"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-black/10 bg-white text-xs font-bold uppercase tracking-wider text-[#6E655F] hover:text-[#231F1D] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50/70 text-xs font-bold uppercase tracking-wider text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Clear All</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Title & Summary */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-[rgba(240,213,222,0.45)]">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#C4466F]/10 border border-[#C4466F]/20 text-[#C4466F] flex items-center justify-center shrink-0">
              <Bell size={20} />
            </div>
            <div>
              <h1 className="font-serif italic font-bold text-2xl text-[#231F1D] leading-tight">
                Notifications
              </h1>
              <p className="text-xs text-[#6E655F]">
                {salonName ? `${salonName} updates, confirmations & alerts` : 'Salon updates, confirmations & alerts'}
              </p>
            </div>
          </div>

          <span
            className={`text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full border ${
              unreadCount > 0
                ? 'bg-[#C4466F]/10 text-[#C4466F] border-[#C4466F]/25'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {unreadCount > 0 ? `${unreadCount} Unread` : 'All Caught Up'}
          </span>
        </div>

        {/* Search & Category Filter Pills */}
        {notifications.length > 0 && (
          <div className="space-y-3 pt-1">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E655F] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notifications by client, service, status..."
                aria-label="Search notifications"
                className="w-full min-h-[44px] bg-[#FAF8F5] border border-[rgba(240,213,222,0.85)] rounded-xl pl-10 pr-9 py-2 text-sm text-[#231F1D] placeholder:text-[#6E655F]/70 focus:outline-none focus:border-[#C4466F] focus:ring-2 focus:ring-[#C4466F]/15 focus:bg-white transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#6E655F] hover:text-[#231F1D] hover:bg-black/5 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide">
              {filterTabs.map((tab) => {
                const count = filterCounts[tab.key];
                const isSelected = activeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveFilter(tab.key)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-bold tracking-wide whitespace-nowrap shrink-0 border transition-all cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-[#231F1D] text-white border-[#231F1D] shadow-xs'
                        : 'bg-white text-[#6E655F] border-[rgba(240,213,222,0.85)] hover:border-[#231F1D] hover:text-[#231F1D]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-[#FAF8F5] text-[#6E655F]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Notifications List */}
      {notifications.length === 0 ? (
        <div className="bg-white/80 border border-[rgba(240,213,222,0.85)] rounded-2xl py-16 px-6 text-center flex flex-col items-center justify-center shadow-xs">
          {isLoading ? (
            <div className="w-12 h-12 rounded-full bg-[#FAF8F5] border border-[rgba(240,213,222,0.8)] flex items-center justify-center mb-3">
              <RefreshCw size={20} className="animate-spin text-[#C4466F]" />
            </div>
          ) : (
            <>
              <div className="w-16 h-16 rounded-full bg-[#C4466F]/10 border border-[#C4466F]/20 flex items-center justify-center text-[#C4466F] mb-4">
                <Bell size={26} />
              </div>
              <h2 className="font-serif italic font-bold text-xl text-[#231F1D]">
                No notifications yet
              </h2>
              <p className="text-sm text-[#6E655F] mt-1.5 max-w-sm leading-relaxed">
                Appointment confirmations, reminders, reschedules, and staff alerts will appear here.
              </p>
            </>
          )}
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="bg-white/80 border border-[rgba(240,213,222,0.85)] rounded-2xl py-12 px-6 text-center space-y-3 shadow-xs">
          <p className="font-serif italic font-bold text-lg text-[#231F1D]">
            No matching notifications
          </p>
          <p className="text-xs text-[#6E655F]">
            Try clearing your search term or switching the filter above.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setActiveFilter('all');
            }}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#231F1D] text-white text-xs font-bold uppercase tracking-wider hover:bg-[#3A332F] transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {(['Today', 'Yesterday', 'Earlier'] as const).map((groupKey) => {
            const items = grouped[groupKey];
            if (items.length === 0) return null;

            return (
              <section key={groupKey} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#6E655F]">
                    {groupKey}
                  </h2>
                  <span className="text-[11px] font-semibold text-[#6E655F]/80">
                    {items.length} {items.length === 1 ? 'alert' : 'alerts'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {items.map((notification) => {
                    const meta = getNotificationMeta(notification.title, notification.body);
                    const IconComponent = meta.icon;
                    const humanBody = humanizeNotificationBody(notification.body);
                    const isSelected = activeId === notification.id;
                    const hasActionUrl = Boolean(
                      onNavigate && notification.url && notification.url !== '/'
                    );

                    return (
                      <article
                        key={notification.id}
                        data-notification-id={notification.id}
                        onClick={() => {
                          if (!notification.read) {
                            void markAsRead(notification.id);
                          }
                          setActiveId(isSelected ? null : notification.id);
                        }}
                        className={`rounded-2xl p-4 sm:p-5 border transition-all cursor-pointer relative ${
                          isSelected
                            ? 'bg-white border-[#C4466F] ring-2 ring-[#C4466F]/15 shadow-sm'
                            : notification.read
                            ? 'bg-white/60 border-[rgba(240,213,222,0.65)] hover:bg-white'
                            : 'bg-white border-[rgba(240,213,222,0.95)] shadow-xs hover:border-[#C4466F]/60'
                        }`}
                      >
                        {!notification.read && (
                          <div className="absolute left-0 top-4 bottom-4 w-1 bg-[#C4466F] rounded-r-full" />
                        )}

                        <div className="flex items-start gap-3.5">
                          <div
                            className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center border shadow-2xs ${meta.iconBg}`}
                          >
                            <IconComponent size={18} strokeWidth={2.2} />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1.5">
                              <span
                                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${meta.badgeBg}`}
                              >
                                {meta.badgeText}
                              </span>
                              {!notification.read && (
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#C4466F]">
                                  New
                                </span>
                              )}
                              <span className="text-[11px] text-[#6E655F] flex items-center gap-1 ml-auto">
                                <Clock size={11} />
                                {formatNotificationTime(notification.timestamp)}
                              </span>
                            </div>

                            <h3
                              className={`text-sm sm:text-base leading-snug text-[#231F1D] ${
                                notification.read ? 'font-semibold' : 'font-bold'
                              }`}
                            >
                              {meta.title}
                            </h3>

                            <p className="text-xs sm:text-sm text-[#6E655F] mt-1 leading-relaxed break-words">
                              {humanBody}
                            </p>

                            {isSelected && (
                              <div
                                className="mt-4 pt-3 border-t border-[rgba(240,213,222,0.5)] flex items-center gap-2 flex-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {hasActionUrl && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigate?.(notification.url!)}
                                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#C4466F] hover:bg-[#A83257] text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shadow-xs"
                                  >
                                    <span>{getActionLabel(notification.url!)}</span>
                                    <ExternalLink size={13} />
                                  </button>
                                )}

                                {!notification.read && (
                                  <button
                                    type="button"
                                    onClick={() => void markAsRead(notification.id)}
                                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-[rgba(240,213,222,0.85)] bg-[#FAF8F5] text-xs font-bold uppercase tracking-wider text-[#231F1D] hover:bg-white transition-colors cursor-pointer"
                                  >
                                    <Check size={13} />
                                    <span>Mark as Read</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    void deleteNotification(notification.id);
                                    if (isSelected) setActiveId(null);
                                  }}
                                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50/70 text-xs font-bold uppercase tracking-wider text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer ml-auto"
                                >
                                  <Trash2 size={13} />
                                  <span>Delete</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
