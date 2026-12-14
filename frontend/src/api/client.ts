/**
 * API Client — Centralized functions for communicating with the backend.
 *
 * All requests go to '/api/...' which Vite's dev server proxy forwards
 * to http://localhost:5000 during development. In production, you'd
 * configure your reverse proxy (nginx, etc.) to handle this.
 */

import type { Attendant, AttendantDaySchedule, Booking, BookingStatus, MultiSlotOption } from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

let activeTenantSlug: string | null = null;
let activeAuthToken: string | null = null;

export function getEffectiveTenantSlug(): string | null {
  if (activeTenantSlug) return activeTenantSlug;
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    // Don't inject fallback tenant if on generic multi-tenant selection or registration screens
    if (pathname.startsWith('/select') || pathname.startsWith('/register')) {
      return null;
    }
    const segments = pathname.split('/').filter(Boolean);
    if (
      segments.length > 0 &&
      !['select', 'register', 'admin', 'staff', 'owner', 'attendant', 'notifications', 'api'].includes(segments[0])
    ) {
      return segments[0];
    }
    return (
      localStorage.getItem('lastTenantSlug') ||
      localStorage.getItem('ownerTenantSlug') ||
      localStorage.getItem('staffTenantSlug') ||
      'flo-sisterlocks'
    );
  }
  return 'flo-sisterlocks';
}

// Safely initialize with initial effective slug
activeTenantSlug = getEffectiveTenantSlug();

export function setApiTenantSlug(slug: string | null) {
  activeTenantSlug = slug;
}

export function setApiAuthToken(token: string | null) {
  activeAuthToken = token;
}

// Intercept window.fetch to inject X-Tenant-Slug and Authorization headers automatically
const originalFetch = window.fetch;
window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
  init = init || {};
  init.headers = init.headers || {};

  const setHeader = (name: string, value: string) => {
    if (init!.headers instanceof Headers) {
      init!.headers.set(name, value);
    } else if (Array.isArray(init!.headers)) {
      const index = init!.headers.findIndex(([k]) => k.toLowerCase() === name.toLowerCase());
      if (index >= 0) {
        init!.headers[index] = [name, value];
      } else {
        init!.headers.push([name, value]);
      }
    } else {
      (init!.headers as Record<string, string>)[name] = value;
    }
  };

  const tenantSlugToUse = activeTenantSlug || getEffectiveTenantSlug();
  if (tenantSlugToUse) {
    setHeader('X-Tenant-Slug', tenantSlugToUse);
  }

  if (activeAuthToken) {
    setHeader('Authorization', `Bearer ${activeAuthToken}`);
  }

  return originalFetch(input, init);
};

/** Adds Authorization Bearer header when a token is provided */
function authHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}


/**
 * Pings backend /health to wake it up from cold-start or keep connection warm.
 */
export function pingBackendKeepWarm(): void {
  try {
    const healthUrl = API_BASE.startsWith('http')
      ? `${API_BASE.replace(/\/api\/?$/, '')}/health`
      : '/health';
    fetch(healthUrl, { method: 'GET', keepalive: true }).catch(() => {});
  } catch {}
}

/**
 * Fetches all available services from the backend with delta-sync and ETag caching.
 * Endpoint: GET /api/services
 * - Sends If-None-Match to only transfer data if modified (304 Not Modified).
 * - Gracefully falls back to local data on weak/offline connections.
 */
export async function getServices(options?: { fresh?: boolean }): Promise<any[]> {
  const url = options?.fresh ? `${API_BASE}/services?_fresh=1` : `${API_BASE}/services`;
  const savedEtag = localStorage.getItem('services_etag');

  const headers: Record<string, string> = {};
  if (savedEtag && !options?.fresh) {
    headers['If-None-Match'] = savedEtag;
  }

  try {
    const res = await fetch(url, {
      headers,
      cache: options?.fresh ? 'no-cache' : 'default',
    });

    // 304 Not Modified: server confirmed local version is current
    if (res.status === 304) {
      const cached = localStorage.getItem('cachedServices');
      if (cached) {
        return JSON.parse(cached);
      }
    }

    if (!res.ok) throw new Error('Failed to fetch services');

    const newEtag = res.headers.get('ETag');
    if (newEtag) {
      localStorage.setItem('services_etag', newEtag);
    }

    const data = await res.json();
    if (Array.isArray(data)) {
      try {
        localStorage.setItem('cachedServices', JSON.stringify(data));
      } catch {}
    }
    return data;
  } catch (err) {
    // If request failed (weak internet or offline), fall back to cached data
    const cached = localStorage.getItem('cachedServices');
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {}
    }
    throw err;
  }
}

/**
 * Creates a new service.
 * Endpoint: POST /api/services
 */
export async function createService(data: { name: string; duration: number; price: number; priceMax?: number; description?: string; bufferAfterMinutes?: number; canExceedClosingTime?: boolean; latestStartTime?: string }) {
  const res = await fetch(`${API_BASE}/services`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create service');
  }
  return res.json();
}

// ── Bookings ───────────────────────────────────────────────────────────────

/**
 * Fetches bookings, optionally filtered by date.
 * Endpoint: GET /api/bookings?date=YYYY-MM-DD
 */
export async function getBookings(date?: string) {
  const url = date
    ? `${API_BASE}/bookings?date=${date}`
    : `${API_BASE}/bookings`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch bookings');
  return res.json();
}

/**
 * Creates a new booking (single or multi-service).
 * Endpoint: POST /api/bookings
 */
export async function createBooking(data: {
  customerName: string;
  phone: string;
  email?: string;
  date: string;
  startTime: string;
  serviceId?: string;
  attendantId?: string | null;
  items?: Array<{ serviceId: string; attendantId?: string | null }>;
}) {
  const res = await fetch(`${API_BASE}/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create booking');
  }
  return res.json();
}

// ── Availability ───────────────────────────────────────────────────────────

/**
 * Fetches available time slots for a given date, service, and optional attendant.
 * Endpoint: GET /api/availability?date=YYYY-MM-DD&serviceId=xxx[&attendantId=yyy]
 * Returns an array of time strings like ["09:00", "09:30", "10:00"]
 */
export async function getAvailability(date: string, serviceId: string, attendantId?: string | null) {
  let url = `${API_BASE}/availability?date=${date}&serviceId=${serviceId}`;
  if (attendantId) url += `&attendantId=${attendantId}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch availability');
  return res.json();
}

/**
 * Fetches available time slots and resolved segment details for multi-service sequence.
 * Endpoint: POST /api/availability/multi
 */
export async function getMultiAvailability(
  date: string,
  items: Array<{ serviceId: string; attendantId?: string | null }>
): Promise<{
  slots: string[];
  options: MultiSlotOption[];
}> {
  const res = await fetch(`${API_BASE}/availability/multi`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, items }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch multi-service availability');
  }
  return res.json();
}


/**
 * Fetches slots across ALL active attendants for the "Any Available" option.
 * Endpoint: GET /api/availability/any?date=YYYY-MM-DD&serviceId=xxx
 */
export async function getAnyAvailability(date: string, serviceId: string): Promise<{
  slots: string[];
  attendantSlots: { attendantId: string; name: string; slots: string[] }[];
}> {
  const res = await fetch(`${API_BASE}/availability/any?date=${date}&serviceId=${serviceId}`);
  if (!res.ok) throw new Error('Failed to fetch availability');
  return res.json();
}

/**
 * Fetches slot counts for every day of the month.
 * Endpoint: GET /api/availability/month?month=YYYY-MM&items=...
 */
export async function getMonthAvailability(
  month: string,
  items: Array<{ serviceId: string; attendantId?: string | null }>
): Promise<{ counts: Record<string, number> }> {
  const query = new URLSearchParams({
    month,
    items: JSON.stringify(items),
  });
  const res = await fetch(`${API_BASE}/availability/month?${query.toString()}`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch month availability');
  }
  return res.json();
}

export interface AdminBookingFilters {
  status?: string;
  attendantId?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  page?: number;
  limit?: number;
  all?: boolean;
}

export interface AdminBookingsPagination {
  total: number;
  page: number;
  limit: number;
  pages: number;
  hasMore: boolean;
}

export interface AdminBookingsPaginatedResponse {
  bookings: Booking[];
  pagination: AdminBookingsPagination;
}

/**
 * Admin: Fetches bookings with optional search, date-range, and status filters.
 * Endpoint: GET /api/admin/bookings
 */
export async function getAdminBookings(filters?: string | AdminBookingFilters, attendantId?: string) {
  const params = new URLSearchParams();
  if (typeof filters === 'string') {
    if (filters) params.set('status', filters);
    if (attendantId) params.set('attendantId', attendantId);
  } else if (filters) {
    if (filters.status) params.set('status', filters.status);
    if (filters.attendantId) params.set('attendantId', filters.attendantId);
    if (filters.date) params.set('date', filters.date);
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.all) params.set('all', 'true');
  }
  const url = params.toString()
    ? `${API_BASE}/admin/bookings?${params}`
    : `${API_BASE}/admin/bookings`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch admin bookings');
  return res.json();
}

/**
 * Admin: Fetches a paginated batch of bookings (defaults to page 1, limit 30).
 */
export async function getAdminBookingsPaginated(
  filters: AdminBookingFilters = {}
): Promise<AdminBookingsPaginatedResponse> {
  const page = filters.page ?? 1;
  const limit = filters.limit ?? 30;
  const data = await getAdminBookings({ ...filters, page, limit });
  if (Array.isArray(data)) {
    return {
      bookings: data,
      pagination: {
        total: data.length,
        page,
        limit,
        pages: data.length > 0 ? 1 : 0,
        hasMore: false,
      },
    };
  }
  const bookings = Array.isArray(data?.bookings) ? data.bookings : [];
  const p = data?.pagination;
  return {
    bookings,
    pagination: {
      total: p?.total ?? bookings.length,
      page: p?.page ?? page,
      limit: p?.limit ?? limit,
      pages: p?.pages ?? 0,
      hasMore: typeof p?.hasMore === 'boolean' ? p.hasMore : page * limit < (p?.total ?? bookings.length),
    },
  };
}

export interface AdminCreateBookingPayload {
  customerName: string;
  phone: string;
  email?: string;
  serviceId: string;
  attendantId?: string;
  date: string;
  startTime: string;
  notes?: string;
  status?: 'confirmed' | 'pending';
  sendNotifications?: boolean;
}

/**
 * Admin: Fast appointment creation for walk-in or telephone clients.
 * Endpoint: POST /api/admin/bookings
 */
export async function createAdminBooking(data: AdminCreateBookingPayload): Promise<Booking> {
  const res = await fetch(`${API_BASE}/admin/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create booking');
  }
  return res.json();
}

export interface AdminUpdateBookingPayload {
  status?: BookingStatus;
  reason?: string;
  cancellationReason?: string;
  notes?: string;
  reschedule?: {
    date: string;
    startTime: string;
    attendantId?: string;
  };
}

/**
 * Admin: Confirm, cancel, complete, mark no-show, or reschedule a booking.
 * Endpoint: PATCH /api/admin/bookings/:id
 */
export async function updateBookingStatus(
  id: string,
  payloadOrStatus: BookingStatus | AdminUpdateBookingPayload
) {
  const body = typeof payloadOrStatus === 'string'
    ? { status: payloadOrStatus }
    : payloadOrStatus;

  const res = await fetch(`${API_BASE}/admin/bookings/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update booking');
  }
  return res.json();
}

/**
 * Admin: Update a service's details (name, duration, price, description).
 * Endpoint: PATCH /api/services/:id
 */
export async function updateService(id: string, data: Partial<{ name: string; duration: number; price: number; priceMax: number | null; description: string; bufferAfterMinutes: number | null; canExceedClosingTime: boolean; latestStartTime: string | null }>) {
  const res = await fetch(`${API_BASE}/services/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update service');
  }
  return res.json();
}

// ── Admin: Attendants ──────────────────────────────────────────────────────

/**
 * Customer-facing: fetch active attendants for a service (no auth).
 * Endpoint: GET /api/admin/attendants/public?serviceId=xxx
 */
export async function getAttendantsForService(serviceId: string): Promise<Pick<Attendant, '_id' | 'name' | 'serviceIds'>[]> {
  const res = await fetch(`${API_BASE}/admin/attendants/public?serviceId=${serviceId}`);
  if (!res.ok) throw new Error('Failed to fetch attendants');
  return res.json();
}

/**
 * Owner: Fetch all staff accounts.
 * Endpoint: GET /api/admin/attendants
 * Requires X-Owner-Pin header.
 */
export async function getAttendants(ownerPin: string): Promise<Attendant[]> {
  const res = await fetch(`${API_BASE}/admin/attendants`, {
    headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': ownerPin },
  });
  if (!res.ok) throw new Error('Failed to fetch attendants');
  return res.json();
}

/**
 * Owner: Create a new staff account.
 * Endpoint: POST /api/admin/attendants
 */
export async function createAttendant(
  ownerPin: string,
  data: { name: string; username: string; pin: string; serviceIds: string[] }
): Promise<Attendant> {
  const res = await fetch(`${API_BASE}/admin/attendants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': ownerPin },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create attendant');
  }
  return res.json();
}

/**
 * Owner: Update a staff account (name, serviceIds, isActive, pin reset).
 * Endpoint: PATCH /api/admin/attendants/:id
 */
export async function updateAttendant(
  ownerPin: string,
  id: string,
  data: Partial<{
    name: string;
    pin: string;
    serviceIds: string[];
    isActive: boolean;
    schedule: AttendantDaySchedule[];
    daysOff: string[];
    timeOff: import('../types').TimeOffEntry[];
  }>
): Promise<Attendant> {
  const res = await fetch(`${API_BASE}/admin/attendants/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': ownerPin },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update attendant');
  }
  return res.json();
}

/**
 * Owner: Delete a staff account.
 * Endpoint: DELETE /api/admin/attendants/:id
 */
export async function deleteAttendant(ownerPin: string, id: string): Promise<{ message: string, _id: string }> {
  const res = await fetch(`${API_BASE}/admin/attendants/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Pin': ownerPin },
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete attendant');
  }
  return res.json();
}

// ── Auth: Attendant Login ──────────────────────────────────────────────────

/**
 * Log in as an attendant. Returns JWT + attendant info.
 * Endpoint: POST /api/auth/attendant/login
 */
export async function loginAttendant(
  username: string,
  pin: string
): Promise<{ token: string; attendant: { _id: string; name: string; serviceIds: string[] } }> {
  const res = await fetch(`${API_BASE}/auth/attendant/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, pin }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Login failed');
  }
  return res.json();
}

// ── Attendant: Own Dashboard ───────────────────────────────────────────────

/**
 * Fetch the authenticated attendant's own bookings.
 * Endpoint: GET /api/attendant/bookings?date=&status=
 */
export async function getAttendantBookings(
  token: string,
  params?: { date?: string; status?: string }
): Promise<Booking[]> {
  const query = new URLSearchParams();
  if (params?.date) query.set('date', params.date);
  if (params?.status) query.set('status', params.status);
  const url = query.toString()
    ? `${API_BASE}/attendant/bookings?${query}`
    : `${API_BASE}/attendant/bookings`;
  const res = await fetch(url, { headers: authHeaders(token) });
  if (!res.ok) throw new Error('Failed to fetch bookings');
  return res.json();
}

/**
 * Mark a booking as completed (attendant only).
 * Endpoint: PATCH /api/attendant/bookings/:id/complete
 */
export async function markBookingCompleted(token: string, bookingId: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/attendant/bookings/${bookingId}/complete`, {
    method: 'PATCH',
    headers: authHeaders(token),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to mark booking complete');
  }
  return res.json();
}

/**
 * Looks up bookings by reference and phone.
 * Endpoint: GET /api/bookings/lookup?reference=xxx&phone=yyy
 */
export async function lookupBookings(params: { reference: string; phone: string }): Promise<Booking[]> {
  const query = new URLSearchParams();
  if (params.reference) query.set('reference', params.reference);
  if (params.phone) query.set('phone', params.phone);
  const res = await fetch(`${API_BASE}/bookings/lookup?${query}`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to find bookings');
  }
  return res.json();
}

/**
 * Customers can cancel their booking. Requires phone verification.
 * Endpoint: PATCH /api/bookings/:id/cancel-customer
 */
export async function cancelBookingCustomer(id: string, phone: string): Promise<Booking> {
  const res = await fetch(`${API_BASE}/bookings/${id}/cancel-customer`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to cancel booking');
  }
  return res.json();
}

/**
 * Customers can reschedule their booking. Requires phone verification.
 * Endpoint: PATCH /api/bookings/:id/reschedule-customer
 */
export async function rescheduleBookingCustomer(id: string, data: { date: string; startTime: string; phone: string }): Promise<Booking> {
  const res = await fetch(`${API_BASE}/bookings/${id}/reschedule-customer`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to reschedule booking');
  }
  return res.json();
}

export interface StoredBookingRef {
  reference: string;
  phone: string;
}

export function getStoredBookingRefs(): StoredBookingRef[] {
  try {
    const raw = localStorage.getItem('customerBookingRefs');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const defaultPhone = localStorage.getItem('lastBookingPhone') || '';
    return parsed
      .map(item => {
        if (typeof item === 'string') {
          return { reference: item, phone: defaultPhone };
        }
        if (item && typeof item === 'object' && item.reference) {
          return { reference: String(item.reference), phone: String(item.phone || defaultPhone) };
        }
        return null;
      })
      .filter((item): item is StoredBookingRef => Boolean(item && item.reference));
  } catch {
    return [];
  }
}

export function saveStoredBookingRef(reference: string, phone: string): void {
  try {
    const current = getStoredBookingRefs();
    const filtered = current.filter(r => r.reference.toUpperCase() !== reference.toUpperCase());
    filtered.unshift({ reference: reference.toUpperCase(), phone });
    localStorage.setItem('customerBookingRefs', JSON.stringify(filtered.slice(0, 50)));
    localStorage.setItem('lastBookingReference', reference.toUpperCase());
    if (phone) {
      localStorage.setItem('lastBookingPhone', phone);
    }
  } catch {}
}

export function findStoredPhone(reference: string, fallbackPhone?: string): string {
  if (fallbackPhone && fallbackPhone.trim()) return fallbackPhone.trim();
  const refs = getStoredBookingRefs();
  const found = refs.find(r => r.reference.toUpperCase() === reference.toUpperCase());
  if (found?.phone && found.phone.trim()) return found.phone.trim();
  const lastPhone = localStorage.getItem('lastBookingPhone');
  if (lastPhone && lastPhone.trim()) return lastPhone.trim();
  try {
    const profile = localStorage.getItem('customerProfile');
    if (profile) {
      const parsed = JSON.parse(profile);
      if (parsed?.phone && parsed.phone.trim()) return parsed.phone.trim();
    }
  } catch {}
  return '';
}

/**
 * Helper to build auth headers for notifications (Bearer token or X-Owner-Pin)
 */
function notificationHeaders(auth: { token?: string; ownerPin?: string }): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.ownerPin) {
    headers['X-Owner-Pin'] = auth.ownerPin;
  } else if (auth.token) {
    headers['Authorization'] = `Bearer ${auth.token}`;
  }
  return headers;
}

/**
 * Fetch top 50 notifications from backend
 */
export async function getBackendNotifications(auth: { token?: string; ownerPin?: string }): Promise<any[]> {
  const res = await fetch(`${API_BASE}/notifications`, {
    headers: notificationHeaders(auth),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to load notifications');
  }
  return res.json();
}

/**
 * Mark a single notification as read
 */
export async function markBackendNotificationAsRead(id: string, auth: { token?: string; ownerPin?: string }): Promise<void> {
  const res = await fetch(`${API_BASE}/notifications/${id}/read`, {
    method: 'PATCH',
    headers: notificationHeaders(auth),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to mark notification read');
  }
}

/**
 * Mark all notifications as read
 */
export async function markAllBackendNotificationsRead(auth: { token?: string; ownerPin?: string }): Promise<void> {
  const res = await fetch(`${API_BASE}/notifications/read-all`, {
    method: 'POST',
    headers: notificationHeaders(auth),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to mark all notifications read');
  }
}

/**
 * Delete a single notification
 */
export async function deleteBackendNotification(id: string, auth: { token?: string; ownerPin?: string }): Promise<void> {
  const res = await fetch(`${API_BASE}/notifications/${id}`, {
    method: 'DELETE',
    headers: notificationHeaders(auth),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete notification');
  }
}

/**
 * Clear all notifications
 */
export async function clearAllBackendNotifications(auth: { token?: string; ownerPin?: string }): Promise<void> {
  const res = await fetch(`${API_BASE}/notifications`, {
    method: 'DELETE',
    headers: notificationHeaders(auth),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to clear notifications');
  }
}

// ── Tenant Settings & Branding ──────────────────────────────────────────────

export async function loginOwner(data: {
  slug: string;
  email: string;
  password: string;
}): Promise<{ token: string; tenant: any }> {
  const res = await fetch(`${API_BASE}/auth/owner/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const err = new Error(errorData.error || 'Login failed') as any;
    err.remainingAttempts = errorData.remainingAttempts ?? null;
    err.lockoutMinutes    = errorData.lockoutMinutes    ?? null;
    throw err;
  }
  return res.json();
}

export async function registerTenant(data: {
  salonName: string;
  slug: string;
  ownerEmail: string;
  ownerPassword: string;
}): Promise<{ token: string; tenant: any }> {
  const res = await fetch(`${API_BASE}/auth/tenant/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Registration failed');
  }
  return res.json();
}

export async function getPublicTenant(): Promise<any> {
  const res = await fetch(`${API_BASE}/tenant/public`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to load salon details');
  }
  return res.json();
}

export async function getTenantSettings(token: string): Promise<any> {
  const res = await fetch(`${API_BASE}/tenant/settings`, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to load settings');
  }
  return res.json();
}

export async function updateTenantSettings(token: string, data: any): Promise<any> {
  const res = await fetch(`${API_BASE}/tenant/settings`, {
    method: 'PATCH',
    headers: authHeaders(token),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update settings');
  }
  return res.json();
}

export async function sendTestSms(token: string, phone: string): Promise<void> {
  const res = await fetch(`${API_BASE}/tenant/sms/test`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ phone }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to send test SMS');
  }
}

export async function uploadBrandingLogo(token: string, file: File): Promise<any> {
  const formData = new FormData();
  formData.append('logo', file);

  const res = await fetch(`${API_BASE}/tenant/branding/logo`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      // Do NOT set Content-Type header; fetch will automatically set it to multipart/form-data with correct boundary
    },
    body: formData,
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to upload logo');
  }
  return res.json();
}

export async function uploadBrandingFavicon(token: string, file: File): Promise<any> {
  const formData = new FormData();
  formData.append('favicon', file);

  const res = await fetch(`${API_BASE}/tenant/branding/favicon`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      // Do NOT set Content-Type header; fetch will automatically set it to multipart/form-data with correct boundary
    },
    body: formData,
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to upload favicon');
  }
  return res.json();
}

// ── Owner Password Management ────────────────────────────────────────────────

/** Change the logged-in owner's password (requires valid Bearer token). */
export async function changeOwnerPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ message: string }> {
  const token = localStorage.getItem('ownerToken');
  const res = await fetch(`${API_BASE}/auth/owner/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to change password');
  }
  return res.json();
}

/** Request a password reset email (PUBLIC — always succeeds on the API). */
export async function forgotOwnerPassword(
  slug: string,
  email: string,
): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE}/auth/owner/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, email }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to send reset email');
  }
  return res.json();
}

/** Set a new password using the one-time token from the reset email. */
export async function resetOwnerPassword(
  slug: string,
  token: string,
  newPassword: string,
): Promise<{ message: string; token: string; tenant: any }> {
  const res = await fetch(`${API_BASE}/auth/owner/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, token, newPassword }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to reset password');
  }
  return res.json();
}