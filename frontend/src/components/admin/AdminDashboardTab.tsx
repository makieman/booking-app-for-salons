import React, { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { Booking, Service } from '../../types';
import { AdminBookingsPagination } from '../../api/client';
import { AdminTabKey } from './AdminLayout';

const SalonDashboard = lazy(() =>
  import('../SalonDashboard').then(m => ({ default: m.SalonDashboard }))
);

interface AdminDashboardTabProps {
  bookings: Booking[];
  pendingCount: number;
  services: Service[];
  todayBookings: Booking[];
  onNavigateTab: (tab: AdminTabKey) => void;
  pagination?: AdminBookingsPagination | null;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}

export function AdminDashboardTab({
  bookings,
  pendingCount,
  services,
  todayBookings,
  onNavigateTab,
  pagination,
  loadingMore,
  onLoadMore,
}: AdminDashboardTabProps) {
  return (
    <div className="space-y-6">
      <Suspense
        fallback={
          <div className="flex items-center justify-center py-16">
            <Loader2 size={22} className="animate-spin text-brand-black" />
          </div>
        }
      >
        <SalonDashboard
          bookings={bookings}
          pendingCount={pendingCount}
          onNavigateTab={onNavigateTab}
          services={services}
          todayBookings={todayBookings}
          pagination={pagination}
          loadingMore={loadingMore}
          onLoadMore={onLoadMore}
        />
      </Suspense>
    </div>
  );
}
