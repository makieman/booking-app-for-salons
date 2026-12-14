import React from 'react';
import { SalonDashboard } from '../SalonDashboard';
import { Booking, Service } from '../../types';
import { AdminBookingsPagination } from '../../api/client';
import { AdminTabKey } from './AdminLayout';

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
    </div>
  );
}
