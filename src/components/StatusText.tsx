import React from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  FileWarning,
  PauseCircle,
  X,
  XCircle,
} from 'lucide-react';
import type { ApplicationStatus, BusStatus, PassStatus, RouteStatus } from '../types/cbpms';

type AnyStatus = ApplicationStatus | PassStatus | BusStatus | RouteStatus;

const STATUS_META: Record<
  AnyStatus,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  PENDING: { label: 'Pending Review', colorClass: 'text-[#F59E0B]', Icon: Clock },
  UNDER_REVIEW: { label: 'Under Review', colorClass: 'text-[#3B82F6]', Icon: Clock },
  CORRECTION_REQUIRED: { label: 'Correction Required', colorClass: 'text-[#F59E0B]', Icon: FileWarning },
  APPROVED: { label: 'Approved', colorClass: 'text-[#22C55E]', Icon: CheckCircle2 },
  REJECTED: { label: 'Rejected', colorClass: 'text-[#EF4444]', Icon: XCircle },
  CANCELLED: { label: 'Cancelled', colorClass: 'text-[#AAB4CC]', Icon: Ban },
  ACTIVE: { label: 'Active', colorClass: 'text-[#22C55E]', Icon: CheckCircle2 },
  EXPIRED: { label: 'Expired', colorClass: 'text-[#F59E0B]', Icon: Clock },
  SUSPENDED: { label: 'Suspended', colorClass: 'text-[#F59E0B]', Icon: PauseCircle },
  REVOKED: { label: 'Revoked', colorClass: 'text-[#EF4444]', Icon: Ban },
  INACTIVE: { label: 'Inactive', colorClass: 'text-[#AAB4CC]', Icon: Ban },
  MAINTENANCE: { label: 'Maintenance', colorClass: 'text-[#F59E0B]', Icon: AlertCircle },
};

export function StatusText({ status }: { status: AnyStatus }) {
  const meta = STATUS_META[status] ?? {
    label: status,
    colorClass: 'text-[#AAB4CC]',
    Icon: Clock,
  };
  const { Icon } = meta;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export function ToastBanner({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 no-print"
    >
      {toasts.map((toast) => {
        const border =
          toast.kind === 'success'
            ? 'border-[#22C55E]/40 text-[#22C55E]'
            : toast.kind === 'error'
              ? 'border-[#EF4444]/40 text-[#EF4444]'
              : 'border-[#00E5FF]/40 text-[#00E5FF]';
        return (
          <div
            key={toast.id}
            className={`bg-[#10162B] border ${border} rounded-lg px-4 py-3 shadow-lg flex items-start justify-between gap-3`}
          >
            <p className="text-sm text-white leading-snug">{toast.text}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#AAB4CC] hover:text-white p-0.5 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="bg-[#10162B] border border-[#AAB4CC]/20 rounded-xl max-w-md w-full p-6 space-y-5">
        <div className="space-y-2">
          <h2 id="confirm-modal-title" className="font-display text-lg font-semibold text-white">
            {title}
          </h2>
          <p className="text-sm text-[#AAB4CC] leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-sm font-medium text-[#AAB4CC] hover:text-white hover:border-[#AAB4CC]/50 transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              destructive
                ? 'bg-[#EF4444] text-white hover:bg-[#DC2626]'
                : 'bg-[#00E5FF] text-[#080B18] hover:bg-[#38EDFF]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
