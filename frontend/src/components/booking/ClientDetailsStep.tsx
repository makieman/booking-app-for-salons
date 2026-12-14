import React, { memo, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  Phone,
  User,
} from 'lucide-react';
import { Service } from '../../types';

export interface ClientContactInfo {
  name: string;
  phone: string;
  email: string;
}

export interface ClientDetailsStepProps {
  selectedServices: Service[];
  totalServicePrice: number;
  totalServiceDuration: number;
  displayDate: string;
  displayTimeRange: string;
  selectedAttendantName: string | null;
  initialClientInfo: ClientContactInfo;
  isOffline: boolean;
  isSubmittingBooking: boolean;
  onClientInfoChange: (info: ClientContactInfo) => void;
  onBack: () => void;
  onEditServices: () => void;
  onEditDateTime: () => void;
  onConfirmBooking: (info: ClientContactInfo) => void;
}

export const ClientDetailsStep = memo(function ClientDetailsStep({
  selectedServices,
  totalServicePrice,
  totalServiceDuration,
  displayDate,
  displayTimeRange,
  selectedAttendantName,
  initialClientInfo,
  isOffline,
  isSubmittingBooking,
  onClientInfoChange,
  onBack,
  onEditServices,
  onEditDateTime,
  onConfirmBooking,
}: ClientDetailsStepProps) {
  const [draftInfo, setDraftInfo] = useState<ClientContactInfo>(initialClientInfo);

  // Sync if clientInfo updates externally (e.g. from CustomerAccountModal)
  useEffect(() => {
    setDraftInfo(prev => {
      if (
        prev.name === initialClientInfo.name &&
        prev.phone === initialClientInfo.phone &&
        prev.email === initialClientInfo.email
      ) {
        return prev;
      }
      return initialClientInfo;
    });
  }, [initialClientInfo.name, initialClientInfo.phone, initialClientInfo.email]);

  const flushDraft = () => {
    onClientInfoChange(draftInfo);
  };

  return (
    <motion.div
      key="contact"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="space-y-6 pb-28"
    >
      {/* Top Navigation */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            flushDraft();
            onBack();
          }}
          aria-label="Go back to date and time selection"
          className="flex items-center gap-2 text-[#231F1D] hover:translate-x-[-3px] transition-all duration-200 min-h-[44px] -ml-2 px-2 cursor-pointer"
        >
          <ArrowLeft size={18} strokeWidth={2.5} />
          <span className="text-xs font-bold uppercase tracking-[0.2em]">Previous</span>
        </button>
      </div>

      <div className="space-y-1">
        <h1 className="text-3xl font-serif font-black tracking-tight text-[#231F1D]">
          Your Details
        </h1>
        <p className="text-xs text-[#6E655F] font-medium">
          Review your booking summary and enter where we should send your salon pass.
        </p>
      </div>

      {/* Ticket-Style Booking Summary Card with Quick Edit Links */}
      <section
        aria-label="Selected appointment summary"
        className="relative overflow-hidden bg-white/85 backdrop-blur-md p-5 sm:p-6 rounded-2xl border border-[rgba(240,213,222,0.85)] shadow-luxury space-y-4"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[rgba(240,213,222,0.6)] pb-3.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase font-extrabold tracking-[0.2em] text-[#C4466F]">
                Appointment Summary
              </span>
              <button
                type="button"
                onClick={() => {
                  flushDraft();
                  onEditServices();
                }}
                className="text-[11px] font-bold text-[#6E655F] hover:text-[#C4466F] underline cursor-pointer"
              >
                Edit Services
              </button>
            </div>
            <p className="font-serif text-xl font-black leading-snug text-[#231F1D]">
              {selectedServices.map(s => s.name).join(' + ')}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-lg font-black tracking-tight text-[#231F1D]">
              KES {totalServicePrice.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#6E655F] font-semibold">
              {Math.floor(totalServiceDuration / 60) > 0
                ? `${Math.floor(totalServiceDuration / 60)}h `
                : ''}
              {totalServiceDuration % 60 > 0 ? `${totalServiceDuration % 60}m` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#6E655F]">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#231F1D]">
              <Calendar size={14} className="text-[#C4466F]" />
              <span>{displayDate}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#231F1D]">
              <Clock size={14} className="text-[#C4466F]" />
              <span>{displayTimeRange}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[#6E655F]">
              <User size={14} className="text-[#C4466F]" />
              <span>{selectedAttendantName || 'Any Available Specialist'}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              flushDraft();
              onEditDateTime();
            }}
            className="text-[11px] font-bold text-[#C4466F] hover:text-[#A83257] underline cursor-pointer"
          >
            Change Time
          </button>
        </div>
      </section>

      {/* Client Details Glass Form */}
      <section className="bg-white/80 backdrop-blur-md p-5 sm:p-6 rounded-2xl border border-[rgba(240,213,222,0.85)] shadow-soft space-y-5">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="booking-client-name"
              className="block text-xs font-bold uppercase tracking-wider text-[#523E46]"
            >
              Full Name <span className="text-[#C4466F]">*</span>
            </label>
            <div className="relative">
              <User
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E655F]"
                aria-hidden="true"
              />
              <input
                id="booking-client-name"
                type="text"
                required
                autoComplete="name"
                placeholder="e.g. Maryann Wangechi"
                value={draftInfo.name}
                onChange={e => setDraftInfo(prev => ({ ...prev, name: e.target.value }))}
                onBlur={flushDraft}
                className="w-full bg-[#FAF8F5] border border-[#F0D5DE] rounded-xl py-3.5 pl-10 pr-4 focus:outline-none focus:border-[#C4466F] focus:ring-2 focus:ring-[#C4466F]/15 focus:bg-white transition-all font-semibold text-sm text-[#231F1D] placeholder:text-[#6E655F]/50"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="booking-client-phone"
              className="block text-xs font-bold uppercase tracking-wider text-[#523E46]"
            >
              WhatsApp / Mobile Number <span className="text-[#C4466F]">*</span>
            </label>
            <div className="relative">
              <Phone
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E655F]"
                aria-hidden="true"
              />
              <input
                id="booking-client-phone"
                type="tel"
                required
                inputMode="tel"
                autoComplete="tel"
                placeholder="e.g. 0712 345 678"
                value={draftInfo.phone}
                onChange={e => setDraftInfo(prev => ({ ...prev, phone: e.target.value }))}
                onBlur={flushDraft}
                className="w-full bg-[#FAF8F5] border border-[#F0D5DE] rounded-xl py-3.5 pl-10 pr-4 focus:outline-none focus:border-[#C4466F] focus:ring-2 focus:ring-[#C4466F]/15 focus:bg-white transition-all font-semibold text-sm text-[#231F1D] placeholder:text-[#6E655F]/50"
              />
            </div>
            <p className="text-[11px] text-[#6E655F] flex items-center gap-1.5 pt-0.5">
              <MessageCircle size={12} className="text-[#25D366] shrink-0" aria-hidden="true" />
              <span>Instant booking pass &amp; 24h reminder sent via WhatsApp.</span>
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="booking-client-email"
              className="block text-xs font-bold uppercase tracking-wider text-[#523E46]"
            >
              Email Address <span className="text-[#C4466F]">*</span>
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E655F] text-xs font-bold"
                aria-hidden="true"
              >
                @
              </span>
              <input
                id="booking-client-email"
                type="email"
                required
                inputMode="email"
                autoComplete="email"
                placeholder="e.g. chumba@example.com"
                value={draftInfo.email}
                onChange={e => setDraftInfo(prev => ({ ...prev, email: e.target.value }))}
                onBlur={flushDraft}
                className="w-full bg-[#FAF8F5] border border-[#F0D5DE] rounded-xl py-3.5 pl-10 pr-4 focus:outline-none focus:border-[#C4466F] focus:ring-2 focus:ring-[#C4466F]/15 focus:bg-white transition-all font-semibold text-sm text-[#231F1D] placeholder:text-[#6E655F]/50"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Sticky Bottom Dock for Final Confirmation */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-[rgba(44,34,30,0.92)] backdrop-blur-[16px] border-t border-white/12 shadow-2xl">
        <div className="max-w-md mx-auto px-4 py-3 sm:py-3.5 flex items-center justify-between gap-4 text-white">
          <div className="space-y-0.5">
            <p className="text-[11px] uppercase tracking-wider font-bold text-white/75">
              Total Due at Salon
            </p>
            <p className="text-base font-black tracking-tight text-white">
              KES {totalServicePrice.toLocaleString()}
            </p>
          </div>

          <button
            type="button"
            disabled={
              !draftInfo.name.trim() ||
              !draftInfo.phone.trim() ||
              !draftInfo.email.trim() ||
              isOffline ||
              isSubmittingBooking
            }
            onClick={() => {
              onClientInfoChange(draftInfo);
              onConfirmBooking(draftInfo);
            }}
            aria-busy={isSubmittingBooking}
            className="min-h-[46px] px-6 bg-[#C4466F] text-white font-bold text-xs uppercase tracking-[0.18em] rounded-xl transition-all disabled:opacity-30 hover:bg-[#A83257] active:scale-[0.98] shadow-lg shrink-0 flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            {isOffline ? (
              <span>Offline</span>
            ) : isSubmittingBooking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-white shrink-0" />
                <span>Booking...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={15} />
                <span>Confirm Booking</span>
              </>
            )}
          </button>
        </div>
      </div>
    </motion.div>
  );
});
