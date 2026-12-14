import mongoose, { Schema, Document } from 'mongoose';
import type { IAttendant } from './Attendant';

/**
 * Booking interface — represents a customer's booked appointment.
 *
 * Fields:
 * - tenantId: The salon this booking belongs to
 * - customerName: The client's full name
 * - phone: Contact number
 * - serviceId: Reference to the Service they booked
 * - date: The appointment date (YYYY-MM-DD format)
 * - startTime: When the appointment starts (HH:mm)
 * - endTime: When it ends (HH:mm), calculated from service duration
 * - status: The booking lifecycle state (pending → confirmed | cancelled)
 */
export interface IBooking extends Document {
  tenantId: mongoose.Types.ObjectId;
  reference: string;
  groupId?: string;   // Unique group identifier linking multi-service segments
  groupOrder?: number; // 1 for first service, 2 for second service, etc. (defaults to 1)
  price?: number;     // Historical price snapshot for this segment
  customerName: string;
  phone: string;
  email?: string;     // Customer email for notifications (optional — not all legacy bookings have it)
  serviceId: mongoose.Types.ObjectId;
  /** Reference to the Attendant performing this booking. null = unassigned / "any" */
  attendantId?: mongoose.Types.ObjectId | IAttendant | null;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  /** Rest / turnaround buffer minutes held after service */
  bufferMinutes?: number;
  /** 'completed' is set by attendant/admin, 'no-show' flags unattended bookings */
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no-show';
  cancellationReason?: string;
  completedAt?: Date;
  /** Set when the day-before reminder (WhatsApp + SMS) was claimed. Null = not yet reminded. */
  reminderSentAt?: Date | null;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const BookingSchema: Schema = new Schema(
  {
    tenantId:  { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    // reference is shared across segments in a multi-service booking
    reference: { type: String, required: true, index: true },
    groupId:   { type: String, required: false, index: true },
    groupOrder: { type: Number, required: false, default: 1 },
    price:     { type: Number, required: false },
    customerName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, required: false },  // Optional — used for email notifications
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', required: true },
    /** Null means "any available" was chosen or the booking predates the attendant feature */
    attendantId: { type: Schema.Types.ObjectId, ref: 'Attendant', required: false, default: null },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    bufferMinutes: { type: Number, default: 0 },
    cancellationReason: { type: String, default: null },
    completedAt: { type: Date, default: null },
    reminderSentAt: { type: Date, default: null },
    notes: { type: String, default: null },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'cancelled', 'completed', 'no-show'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

// Compound unique: (tenantId, reference, groupOrder) ensures distinct segments within a group
BookingSchema.index({ tenantId: 1, reference: 1, groupOrder: 1 }, { unique: true });

// Performance indexes for common query patterns
// Note: { tenantId: 1, date: 1 } and { tenantId: 1, date: 1, status: 1 } are intentionally omitted
// because { tenantId: 1, date: 1, status: 1, reminderSentAt: 1 } covers both left-prefix patterns.
BookingSchema.index({ tenantId: 1, status: 1 });
BookingSchema.index({ tenantId: 1, date: 1, status: 1, reminderSentAt: 1 });
BookingSchema.index({ tenantId: 1, customerName: 1 });
BookingSchema.index({ tenantId: 1, phone: 1 });
BookingSchema.index({ tenantId: 1, groupId: 1 });
BookingSchema.index({ tenantId: 1, attendantId: 1, date: 1 });
BookingSchema.index({ tenantId: 1, attendantId: 1, status: 1 });

const Booking = mongoose.model<IBooking>('Booking', BookingSchema);

const REDUNDANT_BOOKING_INDEXES = ['tenantId_1_date_1', 'tenantId_1_date_1_status_1'] as const;

/**
 * Idempotently drops redundant prefix indexes from existing MongoDB deployments
 * that are already covered by `tenantId_1_date_1_status_1_reminderSentAt_1`.
 */
export async function dropRedundantBookingIndexes(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const existing = await Booking.collection.indexes();
    const existingNames = new Set(existing.map(idx => idx.name));
    for (const indexName of REDUNDANT_BOOKING_INDEXES) {
      if (existingNames.has(indexName)) {
        await Booking.collection.dropIndex(indexName);
        console.log(`[Booking] Dropped redundant index "${indexName}"`);
      }
    }
  } catch (err: any) {
    // Code 26 = NamespaceNotFound (collection not created yet), Code 27 = IndexNotFound
    if (err?.code !== 26 && err?.code !== 27) {
      console.warn('[Booking] Could not inspect/drop redundant indexes:', err?.message || err);
    }
  }
}

export default Booking;
