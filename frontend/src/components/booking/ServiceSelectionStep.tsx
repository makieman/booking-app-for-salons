import React, { memo, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowUpDown, Check, ChevronRight, Loader2, Scissors, Search, X } from 'lucide-react';
import { Service } from '../../types';
import { formatPrice } from '../../utils/formatters';

function formatServiceDurationBadge(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h} hr${h > 1 ? 's' : ''}`;
  return `${m} min`;
}

export const ServiceSelectionCardSkeleton = memo(function ServiceSelectionCardSkeleton() {
  return (
    <div className="flex flex-row items-center justify-between p-3.5 sm:p-4 gap-3.5 rounded-xl sm:rounded-2xl border border-[#F0D5DE] bg-white overflow-hidden animate-pulse">
      <div className="flex-1 space-y-2">
        <div className="h-4 w-1/2 bg-[#FCE2EA] rounded-full" />
        <div className="h-3 w-16 bg-[#FCE2EA] rounded-full" />
      </div>
      <div className="flex flex-col items-end gap-2.5 shrink-0">
        <div className="w-5 h-5 rounded-full bg-[#FCE2EA]" />
        <div className="h-3.5 w-16 bg-[#FCE2EA] rounded-full" />
      </div>
    </div>
  );
});

interface ServiceSelectionCardProps {
  service: Service;
  isSelected: boolean;
  selectionOrder: number | null;
  onToggle: (service: Service) => void;
}

export const ServiceSelectionCard = memo(function ServiceSelectionCard({
  service,
  isSelected,
  selectionOrder,
  onToggle,
}: ServiceSelectionCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      style={{ willChange: 'transform, opacity' }}
      whileTap={{ scale: 0.99 }}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle(service);
        }
      }}
      className={`
        group flex flex-row items-center justify-between p-3.5 sm:p-4 gap-3.5 cursor-pointer transition-[background-color,border-color,box-shadow] duration-200 rounded-xl sm:rounded-2xl border relative overflow-hidden
        ${isSelected
          ? 'bg-[#FFF5F8] border-[#C4466F] shadow-luxury'
          : 'bg-white/95 border-[#F0D5DE] hover:bg-white hover:border-[#C4466F]/70 hover:shadow-soft'}
      `}
      onClick={() => onToggle(service)}
    >
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-sans font-bold text-[15px] sm:text-[16px] text-[#231F1D] leading-snug">
            {service.name}
          </h3>
          {selectionOrder && (
            <span
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase text-white shadow-2xs ${
                selectionOrder === 1 ? 'bg-[#C4466F]' : 'bg-[#231F1D]'
              }`}
            >
              {selectionOrder === 1 ? '1st Service' : '2nd Service'}
            </span>
          )}
        </div>
        <p className="text-[11px] font-medium text-[#523E46]">
          {formatServiceDurationBadge(service.duration)}
        </p>
      </div>
      <div className="flex flex-col items-end justify-between gap-2.5 shrink-0">
        <div
          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
            isSelected
              ? 'border-[#C4466F] bg-[#C4466F] scale-105 shadow-2xs'
              : 'border-[#EAD3DA] bg-white group-hover:border-[#C4466F]'
          }`}
        >
          {isSelected && <Check size={11} strokeWidth={3} className="text-white" />}
        </div>
        <p className="font-extrabold text-sm text-[#231F1D] tracking-tight">
          {formatPrice(service.price, service.priceMax)}
        </p>
      </div>
    </motion.div>
  );
});

const CATEGORY_CHIPS = ['All Services', 'Hair Care', 'Sisterlocks', 'Treatments'] as const;

export interface ServiceSelectionStepProps {
  services: Service[];
  selectedServices: Service[];
  isLoading: boolean;
  isSyncingServices: boolean;
  totalServiceDuration: number;
  totalServicePrice: number;
  onToggleService: (service: Service) => void;
  onSwapServices: () => void;
  onChooseTime: () => void;
}

export const ServiceSelectionStep = memo(function ServiceSelectionStep({
  services,
  selectedServices,
  isLoading,
  isSyncingServices,
  totalServiceDuration,
  totalServicePrice,
  onToggleService,
  onSwapServices,
  onChooseTime,
}: ServiceSelectionStepProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      service =>
        service.name.toLowerCase().includes(q) ||
        service.description?.toLowerCase().includes(q)
    );
  }, [searchQuery, services]);

  const selectedOrderById = useMemo(() => {
    const map = new Map<string, number>();
    selectedServices.forEach((s, idx) => map.set(s._id, idx + 1));
    return map;
  }, [selectedServices]);

  return (
    <motion.div
      key="service"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="space-y-6"
    >
      <div className="space-y-3">
        <div className="relative group">
          <Search
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#6E5660] group-focus-within:text-[#C4466F] transition-colors pointer-events-none z-10"
            size={16}
          />
          <input
            type="text"
            placeholder="Search treatments (e.g. Retightening, Styling)..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label="Search treatments"
            className="w-full bg-white/85 backdrop-blur-md border border-[#F0D5DE] rounded-2xl py-3.5 pl-11 pr-10 focus:outline-none focus:border-[#C4466F] focus:ring-2 focus:ring-[#C4466F]/15 focus:bg-white transition-all font-semibold text-sm text-[#1A1215] placeholder:text-[#6E5660]/65 shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full text-[#6E5660] hover:text-[#1A1215] hover:bg-[#FAF8F5]"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Category Chips */}
        <div className="flex gap-1.5 sm:gap-2 overflow-x-auto scrollbar-hide py-0.5">
          {CATEGORY_CHIPS.map(cat => {
            const isActive =
              (cat === 'All Services' && !searchQuery) ||
              Boolean(searchQuery && cat.toLowerCase().includes(searchQuery.toLowerCase()));
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  if (cat === 'All Services') setSearchQuery('');
                  else setSearchQuery(cat.split(' ')[0]);
                }}
                aria-pressed={isActive}
                className={`px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all duration-200 border cursor-pointer ${
                  isActive
                    ? 'bg-[#231F1D] text-white border-[#231F1D] shadow-2xs'
                    : 'bg-white/80 text-[#523E46] border-[#F0D5DE] hover:border-[#C4466F]/60 hover:text-[#C4466F] hover:bg-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 pb-28">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => <ServiceSelectionCardSkeleton key={i} />)
        ) : filteredServices.length > 0 ? (
          <>
            {filteredServices.map(service => {
              const selectionOrder = selectedOrderById.get(service._id) ?? null;
              return (
                <ServiceSelectionCard
                  key={service._id}
                  service={service}
                  isSelected={selectionOrder !== null}
                  selectionOrder={selectionOrder}
                  onToggle={onToggleService}
                />
              );
            })}

            {isSyncingServices && !searchQuery && (
              <div className="space-y-3 pt-2">
                <div className="flex items-center gap-2 px-1 text-[11px] font-semibold text-[#8C6D77] animate-pulse">
                  <Loader2 size={12} className="animate-spin text-[#C4466F]" />
                  <span>Loading additional services...</span>
                </div>
                {Array.from({ length: 2 }).map((_, i) => (
                  <ServiceSelectionCardSkeleton key={`sync-skel-${i}`} />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="py-12 px-6 text-center border border-dashed border-[#F0D5DE] rounded-2xl bg-white/80 space-y-3">
            <Scissors size={24} className="mx-auto text-[#C4466F]/70" />
            <p className="text-[#231F1D] text-sm font-serif font-bold">
              No treatments match &ldquo;{searchQuery}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-bold uppercase tracking-wider text-[#C4466F] underline cursor-pointer"
            >
              Show all services
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedServices.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ type: 'spring', damping: 26, stiffness: 260 }}
            className="fixed bottom-0 left-0 right-0 z-40 bg-[rgba(44,34,30,0.92)] backdrop-blur-[16px] border-t border-white/12 shadow-2xl"
          >
            <div className="max-w-md mx-auto px-4 py-3 sm:py-3.5 space-y-2.5 text-white">
              {selectedServices.length === 2 && (
                <div className="flex items-center justify-between text-xs border-b border-white/12 pb-2">
                  <span className="text-white/85 truncate pr-2">
                    <strong className="text-[#E8829F]">1st:</strong> {selectedServices[0].name} ➔{' '}
                    <strong className="text-[#E8829F]">2nd:</strong> {selectedServices[1].name}
                  </span>
                  <button
                    type="button"
                    onClick={onSwapServices}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors cursor-pointer shrink-0 text-[11px]"
                    title="Swap which service comes first"
                  >
                    <ArrowUpDown size={12} />
                    <span>Swap Order</span>
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="text-[11px] text-white/75 uppercase tracking-wider font-bold">
                    {selectedServices.length === 1 ? '1 service' : '2 services'} •{' '}
                    {Math.floor(totalServiceDuration / 60) > 0
                      ? `${Math.floor(totalServiceDuration / 60)}h `
                      : ''}
                    {totalServiceDuration % 60 > 0 ? `${totalServiceDuration % 60}m` : ''}
                  </p>
                  <p className="text-base font-black tracking-tight text-white">
                    KES {totalServicePrice.toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onChooseTime}
                  className="min-h-[46px] px-7 bg-[#C4466F] text-white font-bold text-xs uppercase tracking-[0.2em] rounded-xl transition-all hover:bg-[#A83257] hover:tracking-[0.24em] active:scale-[0.98] shadow-lg shrink-0 cursor-pointer flex items-center gap-2"
                >
                  <span>Choose Time</span>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
});
