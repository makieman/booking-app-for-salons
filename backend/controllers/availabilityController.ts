import { Request, Response } from 'express';
import { DateTime } from 'luxon';
import Service from '../models/Service';
import Booking, { type IBooking } from '../models/Booking';
import Attendant from '../models/Attendant';
import { generateAvailableSlots, generateMultiServiceSlots, MAX_SERVICES } from '../services/slotService';

/**
 * GET /api/availability?date=YYYY-MM-DD&serviceId=xxx[&attendantId=yyy]
 * Returns available time slots. All queries scoped to the resolved tenant.
 * Uses tenant.workingHours and attendant shift/breaks/rules to determine the bookable window.
 */
export const getAvailability = async (req: Request, res: Response) => {
  try {
    const { date, serviceId, attendantId } = req.query;
    const tenantId = req.tenant!._id;

    if (!date || !serviceId) {
      return res.status(400).json({ error: 'Date and serviceId are required' });
    }

    const service = await Service.findOne({ _id: serviceId as string, tenantId });
    if (!service) {
      return res.status(404).json({ error: 'Service not found' });
    }

    let attendant = null;
    const bookingQuery: Record<string, unknown> = { tenantId, date: date as string };
    if (attendantId) {
      bookingQuery.attendantId = attendantId as string;
      attendant = await Attendant.findOne({ _id: attendantId as string, tenantId, isActive: true });
      if (!attendant) {
        return res.json([]);
      }
    }

    const existingBookings = await Booking.find(bookingQuery);

    const availableSlots = generateAvailableSlots(
      date as string,
      service.duration,
      existingBookings,
      req.tenant!.workingHours,
      {
        bookingRules: req.tenant!.bookingRules,
        attendant,
        timezone: req.tenant!.timezone,
        serviceBufferMinutes: service.bufferAfterMinutes,
        canExceedClosingTime: service.canExceedClosingTime,
        latestStartTime: service.latestStartTime,
      }
    );

    res.json(availableSlots);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch availability' });
  }
};

/**
 * GET /api/availability/any?date=YYYY-MM-DD&serviceId=xxx
 * Returns availability for ALL active attendants in this tenant who can
 * perform this service. Scoped entirely to the resolved tenant.
 */
export const getAnyAvailability = async (req: Request, res: Response) => {
  try {
    const { date, serviceId } = req.query;
    const tenantId = req.tenant!._id;

    if (!date || !serviceId) {
      return res.status(400).json({ error: 'Date and serviceId are required' });
    }

    const service = await Service.findOne({ _id: serviceId as string, tenantId }).lean();
    if (!service) {
      return res.status(404).json({ error: 'Service not found' });
    }

    let attendants = await Attendant.find({
      tenantId,
      isActive: true,
      serviceIds: serviceId as string,
    })
      .select('_id name schedule daysOff timeOff')
      .lean();

    // If no attendants are specifically assigned to this service yet,
    // fallback to all active salon attendants so the service is immediately bookable
    if (attendants.length === 0) {
      attendants = await Attendant.find({
        tenantId,
        isActive: true,
      })
        .select('_id name schedule daysOff timeOff')
        .lean();
    }

    if (attendants.length === 0) {
      return res.json({ slots: [], attendantSlots: [] });
    }

    const attendantIds = attendants.map(a => a._id);
    const dayBookings = await Booking.find({
      tenantId,
      date: date as string,
      attendantId: { $in: attendantIds },
      status: { $ne: 'cancelled' },
    }).lean<IBooking[]>();

    const bookingsByAttendant = new Map<string, IBooking[]>();
    for (const booking of dayBookings) {
      const key = booking.attendantId?.toString();
      if (!key) continue;
      const list = bookingsByAttendant.get(key);
      if (list) list.push(booking);
      else bookingsByAttendant.set(key, [booking]);
    }

    const attendantSlots = attendants.map(attendant => {
      const attIdStr = attendant._id.toString();
      const bookings = bookingsByAttendant.get(attIdStr) ?? [];
      const slots = generateAvailableSlots(
        date as string,
        service.duration,
        bookings,
        req.tenant!.workingHours,
        {
          bookingRules: req.tenant!.bookingRules,
          attendant: attendant as any,
          timezone: req.tenant!.timezone,
          serviceBufferMinutes: service.bufferAfterMinutes,
          canExceedClosingTime: service.canExceedClosingTime,
          latestStartTime: service.latestStartTime,
        }
      );
      return { attendantId: attIdStr, name: attendant.name, slots };
    });

    const allSlots = [...new Set(attendantSlots.flatMap(a => a.slots))].sort();

    res.json({ slots: allSlots, attendantSlots });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch availability' });
  }
};

/**
 * Resolves qualified active attendants for a service from a preloaded tenant list,
 * falling back to all active attendants when none are explicitly assigned.
 */
function getQualifiedAttendantsForService<
  T extends { _id: any; name: string; serviceIds?: any[]; schedule?: any; daysOff?: any; timeOff?: any }
>(activeAttendants: T[], serviceId: string) {
  const matched = activeAttendants.filter(
    a => Array.isArray(a.serviceIds) && a.serviceIds.some(id => id.toString() === serviceId)
  );
  const pool = matched.length > 0 ? matched : activeAttendants;
  return pool.map(a => ({
    _id: a._id.toString(),
    name: a.name,
    schedule: a.schedule,
    daysOff: a.daysOff,
    timeOff: a.timeOff,
  }));
}

/**
 * GET or POST /api/availability/multi
 * Calculates back-to-back availability for 1 or more services (up to MAX_SERVICES).
 * Resolves concrete attendants for any "Any Available" request.
 * Scoped to resolved tenant.
 */
export const getMultiAvailability = async (req: Request, res: Response) => {
  try {
    const tenantId = req.tenant!._id;
    const date = (req.query.date as string) || (req.body && req.body.date);
    let items = req.body && req.body.items ? req.body.items : null;

    if (!items && req.query.items) {
      try {
        items = typeof req.query.items === 'string' ? JSON.parse(req.query.items) : req.query.items;
      } catch {
        return res.status(400).json({ error: 'Invalid items JSON query parameter' });
      }
    }

    if (!date || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'date and items array are required' });
    }

    if (items.length > MAX_SERVICES) {
      return res.status(400).json({ error: `Cannot book more than ${MAX_SERVICES} services in a single appointment` });
    }

    for (const item of items) {
      if (!item.serviceId) {
        return res.status(400).json({ error: 'serviceId is required for each item' });
      }
    }

    const serviceIds = [...new Set(items.map((item: any) => item.serviceId))];

    const [services, activeAttendants, existingBookings] = await Promise.all([
      Service.find({ _id: { $in: serviceIds }, tenantId }).lean(),
      Attendant.find({ tenantId, isActive: true })
        .select('_id name serviceIds schedule daysOff timeOff')
        .lean(),
      Booking.find({
        tenantId,
        date,
        status: { $ne: 'cancelled' },
      }).lean<IBooking[]>(),
    ]);

    const serviceMap = new Map(services.map(s => [s._id.toString(), s]));
    const attendantIdSet = new Set(activeAttendants.map(a => a._id.toString()));

    // Resolve services and qualified attendants for each segment in memory
    const itemsInput = [];
    for (const item of items) {
      const service = serviceMap.get(item.serviceId);
      if (!service) {
        return res.status(404).json({ error: `Service not found: ${item.serviceId}` });
      }

      if (item.attendantId && !attendantIdSet.has(item.attendantId)) {
        return res.status(404).json({ error: `Attendant not found or inactive: ${item.attendantId}` });
      }

      itemsInput.push({
        serviceId: item.serviceId,
        duration: service.duration,
        requestedAttendantId: item.attendantId || null,
        bufferAfterMinutes: service.bufferAfterMinutes,
        canExceedClosingTime: service.canExceedClosingTime,
        latestStartTime: service.latestStartTime,
        qualifiedAttendants: getQualifiedAttendantsForService(activeAttendants, item.serviceId),
      });
    }

    const multiOptions = generateMultiServiceSlots(
      date,
      itemsInput,
      existingBookings,
      req.tenant!.workingHours,
      {
        bookingRules: req.tenant!.bookingRules,
        timezone: req.tenant!.timezone,
      }
    );

    const slots = multiOptions.map(o => o.time);

    res.json({
      slots,
      options: multiOptions,
    });
  } catch (error) {
    console.error('[availabilityController] getMultiAvailability error:', error);
    res.status(500).json({ error: 'Failed to fetch multi-service availability' });
  }
};

/**
 * GET /api/availability/month?month=YYYY-MM[&serviceId=xxx][&attendantId=yyy][&items=JSON]
 * Returns slot counts per day for the entire month, scoped to the tenant and Africa/Nairobi timezone.
 */
export const getMonthAvailability = async (req: Request, res: Response) => {
  try {
    const tenantId = req.tenant!._id;
    const tz = req.tenant!.timezone || 'Africa/Nairobi';
    const workingHours = req.tenant!.workingHours || { start: '09:00', end: '18:00' };

    let month = req.query.month as string;
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      month = DateTime.now().setZone(tz).toFormat('yyyy-MM');
    }

    let items: Array<{ serviceId: string; attendantId?: string | null }> = [];
    if (req.query.items) {
      try {
        items = typeof req.query.items === 'string' ? JSON.parse(req.query.items as string) : req.query.items;
      } catch {
        items = [];
      }
    }
    if ((!items || items.length === 0) && req.query.serviceId) {
      items = [{
        serviceId: req.query.serviceId as string,
        attendantId: (req.query.attendantId as string) || null,
      }];
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'items or serviceId is required' });
    }

    if (items.length > MAX_SERVICES) {
      return res.status(400).json({ error: `Cannot book more than ${MAX_SERVICES} services` });
    }

    const validItems = items.filter(item => Boolean(item?.serviceId));
    if (validItems.length === 0) {
      return res.json({ counts: {} });
    }

    const serviceIds = [...new Set(validItems.map(item => item.serviceId))];
    const firstOfMonth = DateTime.fromISO(`${month}-01`, { zone: tz });
    const daysInMonth = firstOfMonth.daysInMonth || 30;
    const startDate = `${month}-01`;
    const endDate = `${month}-${String(daysInMonth).padStart(2, '0')}`;

    const [services, activeAttendants, monthBookings] = await Promise.all([
      Service.find({ _id: { $in: serviceIds }, tenantId }).lean(),
      Attendant.find({ tenantId, isActive: true })
        .select('_id name serviceIds schedule daysOff timeOff')
        .lean(),
      Booking.find({
        tenantId,
        date: { $gte: startDate, $lte: endDate },
        status: { $ne: 'cancelled' },
      }).lean<IBooking[]>(),
    ]);

    const serviceMap = new Map(services.map(s => [s._id.toString(), s]));
    const attendantIdSet = new Set(activeAttendants.map(a => a._id.toString()));

    const itemsInput = [];
    for (const item of validItems) {
      const service = serviceMap.get(item.serviceId);
      if (!service) continue;
      if (item.attendantId && !attendantIdSet.has(item.attendantId)) continue;

      itemsInput.push({
        serviceId: item.serviceId,
        duration: service.duration,
        requestedAttendantId: item.attendantId || null,
        bufferAfterMinutes: service.bufferAfterMinutes,
        canExceedClosingTime: service.canExceedClosingTime,
        latestStartTime: service.latestStartTime,
        qualifiedAttendants: getQualifiedAttendantsForService(activeAttendants, item.serviceId),
      });
    }

    if (itemsInput.length === 0) {
      return res.json({ counts: {} });
    }

    const bookingsByDate: Record<string, IBooking[]> = {};
    for (const b of monthBookings) {
      if (!bookingsByDate[b.date]) bookingsByDate[b.date] = [];
      bookingsByDate[b.date].push(b);
    }

    const nowInTz = DateTime.now().setZone(tz);
    const todayStr = nowInTz.toFormat('yyyy-MM-dd');

    const counts: Record<string, number> = {};

    for (let day = 1; day <= daysInMonth; day++) {
      const dayStr = `${month}-${String(day).padStart(2, '0')}`;
      if (dayStr < todayStr) {
        counts[dayStr] = 0;
        continue;
      }

      const dayBookings = bookingsByDate[dayStr] || [];
      const options = generateMultiServiceSlots(
        dayStr,
        itemsInput,
        dayBookings,
        workingHours,
        {
          bookingRules: req.tenant!.bookingRules,
          timezone: tz,
        }
      );

      counts[dayStr] = options.length;
    }

    res.json({ counts });
  } catch (error) {
    console.error('[availabilityController] getMonthAvailability error:', error);
    res.status(500).json({ error: 'Failed to fetch month availability' });
  }
};
