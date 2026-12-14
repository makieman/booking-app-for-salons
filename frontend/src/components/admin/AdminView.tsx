import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Booking, Service, Attendant, Tenant } from '../../types';
import * as api from '../../api/client';
import { useTenant } from '../../hooks/useTenant';
import { useAdminPushNotifications } from '../../hooks/useAdminPushNotifications';
import { playNotificationSound } from '../../utils/notificationSound';
import { getTodayDateString } from '../../utils/dateUtils';
import { AdminLayout, AdminTabKey } from './AdminLayout';
import { AdminDashboardTab } from './AdminDashboardTab';
import { AdminScheduleTab } from './AdminScheduleTab';
import { AdminRequestsTab } from './AdminRequestsTab';
import { AdminServicesTab } from './AdminServicesTab';
import { AdminStaffTab } from './AdminStaffTab';
import { AdminSettingsTab } from './AdminSettingsTab';
import { AdminSearchModal } from './AdminSearchModal';

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function mergeBookingsById(existing: Booking[], incoming: Booking[]): Booking[] {
  const map = new Map<string, Booking>();
  for (const b of existing) {
    if (b?._id) map.set(b._id, b);
  }
  for (const b of incoming) {
    if (b?._id) map.set(b._id, b);
  }
  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = (b.date || '').localeCompare(a.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (b.startTime || '').localeCompare(a.startTime || '');
  });
}

interface AdminViewProps {
  bookings: Booking[];
  ownerPin?: string;
  ownerToken: string;
  triggerToast: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminView({
  bookings: initialBookings,
  ownerPin: initialOwnerPin,
  ownerToken,
  triggerToast,
}: AdminViewProps) {
  const { tenant, tenantSlug, navigate, setTenant } = useTenant();

  // Read initial tab from URL if present
  const getInitialTab = (): AdminTabKey => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as AdminTabKey;
      if (['dashboard', 'ledger', 'pending', 'services', 'staff', 'settings'].includes(tabParam)) {
        return tabParam;
      }
    }
    return 'dashboard';
  };

  // Read initial ref/booking from URL if present
  const getInitialBookingRef = (): string | null => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('ref') || params.get('reference') || params.get('bookingId') || null;
    }
    return null;
  };

  const [activeTab, setActiveTab] = useState<AdminTabKey>(getInitialTab);

  // Global search modal state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchSelectedBookingId, setSearchSelectedBookingId] = useState<string | null>(getInitialBookingRef);
  const [searchSelectedDate, setSearchSelectedDate] = useState<string | null>(null);

  // Keyboard shortcut Cmd+K / Ctrl+K to open global search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(prev => !prev);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectBookingFromSearch = (booking: Booking, targetTab: 'ledger' | 'pending') => {
    if (targetTab === 'ledger') {
      setSearchSelectedDate(booking.date);
      setSearchSelectedBookingId(booking._id);
    }
    handleTabChange(targetTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', targetTab);
      if (booking.reference) {
        url.searchParams.set('ref', booking.reference);
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  // Sync tab changes with URL query string without reloading
  const handleTabChange = useCallback((tab: AdminTabKey) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      if (tab !== 'ledger' && tab !== 'pending') {
        url.searchParams.delete('ref');
        url.searchParams.delete('reference');
      }
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  // Listen to browser popstate (back/forward)
  useEffect(() => {
    const handlePopState = () => {
      const tab = getInitialTab();
      setActiveTab(tab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Centralized State
  const [allTenantBookings, setAllTenantBookings] = useState<Booking[]>(initialBookings);
  const [pendingBookings, setPendingBookings] = useState<Booking[]>([]);
  const [confirmedBookings, setConfirmedBookings] = useState<Booking[]>(initialBookings);
  const [bookingsPagination, setBookingsPagination] = useState<api.AdminBookingsPagination | null>(null);
  const [pendingPagination, setPendingPagination] = useState<api.AdminBookingsPagination | null>(null);
  const [loadingMoreBookings, setLoadingMoreBookings] = useState(false);
  const [loadingMorePending, setLoadingMorePending] = useState(false);
  const [services, setServices] = useState<Service[]>([]);
  const [attendants, setAttendants] = useState<Attendant[]>([]);

  // Sync URL ref parameter with booking selection and date
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref') || params.get('reference') || params.get('bookingId');
    if (refParam && allTenantBookings.length > 0) {
      const clean = refParam.trim().toUpperCase();
      const found = allTenantBookings.find(
        b => b._id === refParam || (b.reference && b.reference.toUpperCase() === clean)
      );
      if (found) {
        setSearchSelectedBookingId(found._id);
        setSearchSelectedDate(found.date);
      }
    }
  }, [allTenantBookings]);

  const [loadingPending, setLoadingPending] = useState(false);
  const [loadingServices, setLoadingServices] = useState(false);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const [ownerPin] = useState(initialOwnerPin || '');

  // Admin Push Notifications
  const adminPush = useAdminPushNotifications();
  const [showPushBanner, setShowPushBanner] = useState(false);

  // Auto-subscribe on mount if granted; prompt banner if default
  useEffect(() => {
    if (adminPush.permission === 'unsupported') return;
    const dismissed = localStorage.getItem('adminPushBannerDismissed') === 'true';
    if (adminPush.isSubscribed) {
      setShowPushBanner(false);
      return;
    }
    if (adminPush.permission === 'granted') {
      adminPush.subscribe();
      setShowPushBanner(false);
    } else if (adminPush.permission === 'default' && !dismissed) {
      setShowPushBanner(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminPush.permission, adminPush.isSubscribed]);

  const knownPendingIdsRef = useRef<Set<string> | null>(null);
  const todayWindowDate = getTodayDateString();
  const windowStartDate = shiftYmd(todayWindowDate, -30);
  const windowEndDate = shiftYmd(todayWindowDate, 60);

  // Load bounded paginated bookings on mount (-30d..+60d, limit 30) and poll ONLY pending bookings every 30s
  useEffect(() => {
    if (!tenant) return;
    let isCancelled = false;
    knownPendingIdsRef.current = null;

    const loadInitial = async () => {
      if (!navigator.onLine) return;
      try {
        const [windowRes, pendingRes] = await Promise.all([
          api.getAdminBookingsPaginated({
            startDate: windowStartDate,
            endDate: windowEndDate,
            page: 1,
            limit: 30,
          }),
          api.getAdminBookingsPaginated({
            status: 'pending',
            page: 1,
            limit: 30,
          }),
        ]);
        if (isCancelled) return;

        setAllTenantBookings(windowRes.bookings);
        setBookingsPagination(windowRes.pagination);
        setConfirmedBookings(windowRes.bookings.filter((b: Booking) => b.status === 'confirmed'));

        setPendingBookings(pendingRes.bookings);
        setPendingPagination(pendingRes.pagination);
        knownPendingIdsRef.current = new Set<string>(pendingRes.bookings.map((b: Booking) => b._id));
      } catch (err) {
        console.error('[AdminView] Failed to load initial bookings:', err);
      }
    };

    const pollPending = async (opts?: { silent?: boolean }) => {
      if (!navigator.onLine) return;
      if (!opts?.silent && document.visibilityState !== 'visible') return;
      try {
        const pendingRes = await api.getAdminBookingsPaginated({
          status: 'pending',
          page: 1,
          limit: 30,
        });
        if (isCancelled) return;

        setPendingBookings(pendingRes.bookings);
        setPendingPagination(pendingRes.pagination);

        const nextIds = new Set<string>(pendingRes.bookings.map((b: Booking) => b._id));
        const hasNewPending =
          knownPendingIdsRef.current !== null &&
          pendingRes.bookings.some((b: Booking) => !knownPendingIdsRef.current!.has(b._id));

        if (!opts?.silent && hasNewPending) {
          playNotificationSound(localStorage.getItem('soundPreference') || 'chime');
          triggerToast('New booking request received', 'success');
        }
        knownPendingIdsRef.current = nextIds;

        if (hasNewPending || opts?.silent) {
          const windowRes = await api.getAdminBookingsPaginated({
            startDate: windowStartDate,
            endDate: windowEndDate,
            page: 1,
            limit: 30,
          });
          if (isCancelled) return;
          setAllTenantBookings(prev => mergeBookingsById(prev, windowRes.bookings));
          setBookingsPagination(prev =>
            prev
              ? { ...prev, total: windowRes.pagination.total }
              : windowRes.pagination
          );
          setConfirmedBookings(prev =>
            mergeBookingsById(
              prev,
              windowRes.bookings.filter((b: Booking) => b.status === 'confirmed')
            )
          );
        }
      } catch (err) {
        console.error('[AdminView] Failed to poll pending bookings:', err);
      }
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PUSH_NOTIFICATION_RECEIVED') {
        void pollPending({ silent: true });
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    void loadInitial();
    const interval = setInterval(() => {
      void pollPending();
    }, 30_000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [tenant?._id, windowStartDate, windowEndDate]);

  // Load services on mount
  useEffect(() => {
    if (!tenant) return;
    setLoadingServices(true);
    api.getServices()
      .then(data => setServices(data))
      .catch(err => console.error('[AdminView] Failed to load services:', err))
      .finally(() => setLoadingServices(false));
  }, [tenant?._id]);

  // Load pending bookings when opening Pending tab
  useEffect(() => {
    if (!tenant) return;
    if (activeTab === 'pending') {
      setLoadingPending(true);
      api.getAdminBookingsPaginated({ status: 'pending', page: 1, limit: 30 })
        .then(res => {
          setPendingBookings(res.bookings);
          setPendingPagination(res.pagination);
        })
        .catch(err => console.error('[AdminView] Failed to load pending bookings:', err))
        .finally(() => setLoadingPending(false));
    }
  }, [tenant?._id, activeTab]);

  // Load staff on mount or tab change
  useEffect(() => {
    if (!tenant) return;
    setLoadingStaff(true);
    api.getAttendants(ownerPin)
      .then(data => setAttendants(data))
      .catch(err => console.error('[AdminView] Failed to load staff:', err))
      .finally(() => setLoadingStaff(false));
  }, [tenant?._id, ownerPin]);

  // Handle general booking update (reschedule, cancel, complete, no-show, notes)
  const handleUpdateBooking = async (
    bookingId: string,
    payload: api.AdminUpdateBookingPayload
  ) => {
    setActionLoadingId(bookingId);
    try {
      const updated = await api.updateBookingStatus(bookingId, payload);

      // Local optimistic update
      setAllTenantBookings(prev => {
        const target = prev.find(b => b._id === bookingId);
        const targetGroupId = target?.groupId;
        return prev.map(b => {
          const isMatch = b._id === bookingId || (targetGroupId && b.groupId === targetGroupId);
          if (!isMatch) return b;
          return {
            ...b,
            ...(payload.status ? { status: payload.status } : {}),
            ...(payload.reschedule ? { date: payload.reschedule.date, startTime: payload.reschedule.startTime } : {}),
            ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
            ...(payload.cancellationReason ? { cancellationReason: payload.cancellationReason } : {}),
          };
        });
      });

      if (payload.status) {
        setPendingBookings(prev => prev.filter(b => b._id !== bookingId));
      }

      // Re-fetch bounded window + pending page 1 in background for exact DB alignment
      Promise.all([
        api.getAdminBookingsPaginated({
          startDate: windowStartDate,
          endDate: windowEndDate,
          page: 1,
          limit: Math.min(200, Math.max(30, allTenantBookings.length)),
        }),
        api.getAdminBookingsPaginated({ status: 'pending', page: 1, limit: 30 }),
      ])
        .then(([windowRes, pendingRes]) => {
          setAllTenantBookings(windowRes.bookings);
          setBookingsPagination(windowRes.pagination);
          setConfirmedBookings(windowRes.bookings.filter((b: Booking) => b.status === 'confirmed'));
          setPendingBookings(pendingRes.bookings);
          setPendingPagination(pendingRes.pagination);
        })
        .catch(console.error);

      triggerToast('Booking updated successfully!', 'success');
    } catch (err: any) {
      console.error('[AdminView] Update booking error:', err);
      triggerToast(err.message || 'Failed to update booking', 'error');
      throw err;
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle status update (confirm / decline)
  // FIX ISSUE 8 & 11 & 17:
  // - Updates all tenant bookings so stats don't go stale
  // - Handles all segment IDs in a group
  // - Shows toast feedback on errors and successes
  const handleStatusUpdate = async (
    bookingId: string,
    status: 'confirmed' | 'cancelled',
    groupBookingIds?: string[]
  ) => {
    setActionLoadingId(bookingId);
    try {
      const updated = await api.updateBookingStatus(bookingId, status);
      const affectedIds = new Set(groupBookingIds && groupBookingIds.length > 0 ? groupBookingIds : [bookingId]);

      // Remove affected segments from pending queue
      setPendingBookings(prev => prev.filter(b => !affectedIds.has(b._id)));

      // Add to confirmed bookings if confirmed
      if (status === 'confirmed') {
        setConfirmedBookings(prev => [...prev, updated]);
      }

      // FIX ISSUE 8: Keep allTenantBookings in sync so dashboard stats reflect action immediately
      setAllTenantBookings(prev =>
        prev.map(b => (affectedIds.has(b._id) ? { ...b, status } : b))
      );

      triggerToast(
        status === 'confirmed' ? 'Appointment confirmed successfully!' : 'Appointment declined.',
        'success'
      );
    } catch (err: any) {
      console.error('[AdminView] Status update error:', err);
      triggerToast(err.message || 'Failed to update booking status', 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Sign out handler
  const handleSignOut = () => {
    localStorage.removeItem('ownerToken');
    api.setApiAuthToken(null);
    navigate('admin', tenantSlug || undefined);
    window.location.reload();
  };

  // Back to customer view
  const handleBackToSalon = () => {
    navigate('customer', tenantSlug || undefined);
  };

  // Enable push from top banner
  const handleEnablePushFromBanner = async () => {
    const ok = await adminPush.subscribe();
    if (ok) {
      setShowPushBanner(false);
      playNotificationSound('chime');
      triggerToast('Booking alerts enabled!', 'success');
    }
  };

  const handleDismissPushBanner = () => {
    setShowPushBanner(false);
    localStorage.setItem('adminPushBannerDismissed', 'true');
  };

  // Nairobi timezone today bookings for schedule and dashboard
  const todayStr = getTodayDateString();
  const todayConfirmed = allTenantBookings.filter(b => b.date === todayStr);

  // Handle new booking creation from walk-in / phone modal
  const handleBookingCreated = (newBooking: Booking) => {
    setAllTenantBookings(prev => [newBooking, ...prev]);
    if (newBooking.status === 'confirmed') {
      setConfirmedBookings(prev => [newBooking, ...prev]);
    } else if (newBooking.status === 'pending') {
      knownPendingIdsRef.current?.add(newBooking._id);
      setPendingBookings(prev => [newBooking, ...prev]);
    }
  };

  // Load next page of bookings within the -30d..+60d window
  const handleLoadMoreBookings = useCallback(async () => {
    if (loadingMoreBookings || !bookingsPagination?.hasMore) return;
    setLoadingMoreBookings(true);
    try {
      const nextPage = bookingsPagination.page + 1;
      const res = await api.getAdminBookingsPaginated({
        startDate: windowStartDate,
        endDate: windowEndDate,
        page: nextPage,
        limit: 30,
      });
      setAllTenantBookings(prev => mergeBookingsById(prev, res.bookings));
      setBookingsPagination(res.pagination);
      setConfirmedBookings(prev =>
        mergeBookingsById(
          prev,
          res.bookings.filter((b: Booking) => b.status === 'confirmed')
        )
      );
    } catch (err) {
      console.error('[AdminView] Failed to load more bookings:', err);
      triggerToast('Failed to load more bookings', 'error');
    } finally {
      setLoadingMoreBookings(false);
    }
  }, [loadingMoreBookings, bookingsPagination, windowStartDate, windowEndDate, triggerToast]);

  const handleLoadMorePending = useCallback(async () => {
    if (loadingMorePending || !pendingPagination?.hasMore) return;
    setLoadingMorePending(true);
    try {
      const nextPage = pendingPagination.page + 1;
      const res = await api.getAdminBookingsPaginated({
        status: 'pending',
        page: nextPage,
        limit: 30,
      });
      setPendingBookings(prev => mergeBookingsById(prev, res.bookings));
      setPendingPagination(res.pagination);
    } catch (err) {
      console.error('[AdminView] Failed to load more pending requests:', err);
      triggerToast('Failed to load more requests', 'error');
    } finally {
      setLoadingMorePending(false);
    }
  }, [loadingMorePending, pendingPagination, triggerToast]);

  return (
    <>
      <AdminLayout
        tenant={tenant}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        pendingCount={pendingPagination?.total ?? pendingBookings.length}
        onSignOut={handleSignOut}
        onBackToSalon={handleBackToSalon}
        adminPush={adminPush}
        showPushBanner={showPushBanner}
        onDismissPushBanner={handleDismissPushBanner}
        onEnablePushFromBanner={handleEnablePushFromBanner}
        onOpenSearch={() => setIsSearchOpen(true)}
        onOpenNotifications={() => navigate('notifications', tenantSlug || undefined)}
      >
        {activeTab === 'dashboard' && (
          <AdminDashboardTab
            bookings={allTenantBookings}
            pendingCount={pendingPagination?.total ?? pendingBookings.length}
            services={services}
            todayBookings={todayConfirmed}
            onNavigateTab={handleTabChange}
            pagination={bookingsPagination}
            loadingMore={loadingMoreBookings}
            onLoadMore={handleLoadMoreBookings}
          />
        )}

        {activeTab === 'ledger' && (
          <AdminScheduleTab
            bookings={allTenantBookings}
            attendants={attendants}
            services={services}
            onUpdateBooking={handleUpdateBooking}
            onBookingCreated={handleBookingCreated}
            triggerToast={triggerToast}
            initialDate={searchSelectedDate}
            initialBookingId={searchSelectedBookingId}
            pagination={bookingsPagination}
            loadingMore={loadingMoreBookings}
            onLoadMore={handleLoadMoreBookings}
          />
        )}

        {activeTab === 'pending' && (
          <AdminRequestsTab
            pendingBookings={pendingBookings}
            loading={loadingPending}
            actionLoadingId={actionLoadingId}
            onStatusUpdate={handleStatusUpdate}
            pagination={pendingPagination}
            loadingMore={loadingMorePending}
            onLoadMore={handleLoadMorePending}
          />
        )}

        {activeTab === 'services' && (
          <AdminServicesTab
            services={services}
            attendants={attendants}
            ownerPin={ownerPin}
            loading={loadingServices}
            onServicesUpdated={setServices}
            onAttendantsUpdated={setAttendants}
            triggerToast={triggerToast}
          />
        )}

        {activeTab === 'staff' && (
          <AdminStaffTab
            attendants={attendants}
            services={services}
            loading={loadingStaff}
            ownerPin={ownerPin}
            onAttendantsUpdated={setAttendants}
            triggerToast={triggerToast}
          />
        )}

        {activeTab === 'settings' && ownerToken && (
          <AdminSettingsTab
            tenant={tenant}
            ownerToken={ownerToken}
            onTenantUpdated={setTenant}
            triggerToast={triggerToast}
          />
        )}
      </AdminLayout>

      {/* Global Appointment Search Modal */}
      <AdminSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        bookings={allTenantBookings}
        onSelectBooking={handleSelectBookingFromSearch}
      />
    </>
  );
}
export default AdminView;
