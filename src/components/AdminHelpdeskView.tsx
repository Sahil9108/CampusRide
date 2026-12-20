import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  MessageSquare,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { extractTimestampMs, formatRelativeAge } from '../lib/cbpms-logic';
import {
  deleteHelpdeskInquiry,
  updateHelpdeskInquiryStatus,
} from '../services/firestore-service';
import type {
  HelpdeskInquiryRecord,
  HelpdeskInquiryStatus,
  UserAccount,
} from '../types/cbpms';

interface AdminHelpdeskViewProps {
  account: UserAccount;
  inquiries: HelpdeskInquiryRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminHelpdeskView({
  account,
  inquiries,
  onRefreshAll,
  onNotify,
}: AdminHelpdeskViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | HelpdeskInquiryStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openCount = inquiries.filter((i) => i.status === 'OPEN').length;
  const resolvedCount = inquiries.filter((i) => i.status === 'RESOLVED').length;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inquiries.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q)
      );
    });
  }, [inquiries, searchQuery, statusFilter]);

  async function handleToggleStatus(item: HelpdeskInquiryRecord, nextStatus: HelpdeskInquiryStatus) {
    setBusyId(item.id);
    try {
      const notes = noteDrafts[item.id] ?? item.adminNotes ?? '';
      await updateHelpdeskInquiryStatus(
        item.id,
        nextStatus,
        notes,
        account.uid,
        account.email,
      );
      onNotify(
        'success',
        nextStatus === 'RESOLVED'
          ? `Marked inquiry from ${item.name} as resolved.`
          : `Reopened inquiry from ${item.name}.`,
      );
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update inquiry.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: HelpdeskInquiryRecord) {
    setBusyId(item.id);
    try {
      await deleteHelpdeskInquiry(item.id, account.uid, account.email);
      setConfirmDeleteId(null);
      onNotify('info', `Deleted inquiry from ${item.name}.`);
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete inquiry.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      onNotify('success', `Copied ${email}`);
    } catch {
      onNotify('info', email);
    }
  }

  const nowMs = Date.now();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#AAB4CC]/15 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#00E5FF]">Transport Office Inbox</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Helpdesk Queries
          </h1>
          <p className="text-sm text-[#AAB4CC]">
            Review questions submitted from the homepage Transport Office Helpdesk form.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-tabular">
          <span className="text-[#F59E0B] font-semibold">Open: {openCount}</span>
          <span className="text-[#22C55E] font-semibold">Resolved: {resolvedCount}</span>
          <span className="text-[#AAB4CC]">Total: {inquiries.length}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {(['ALL', 'OPEN', 'RESOLVED'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === status
                  ? 'bg-[#00E5FF] text-[#080B18]'
                  : 'bg-[#080B18] border border-[#AAB4CC]/20 text-[#AAB4CC] hover:text-white'
              }`}
            >
              {status === 'ALL' ? 'All' : status === 'OPEN' ? 'Open' : 'Resolved'}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#AAB4CC] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="Search helpdesk queries"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, or message..."
            className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 pl-9 pr-3 py-2 text-xs text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
          />
        </div>
      </div>

      {/* Queries List */}
      {filtered.length === 0 ? (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-10 text-center space-y-2">
          <MessageSquare className="w-8 h-8 text-[#AAB4CC]/60 mx-auto" />
          <p className="text-sm font-medium text-white">No helpdesk queries found</p>
          <p className="text-xs text-[#AAB4CC]">
            {inquiries.length === 0
              ? 'New inquiries submitted from the homepage Helpdesk form will appear here automatically.'
              : 'Try clearing the status filter or search query.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const createdMs = extractTimestampMs(item.createdAt);
            const isOpen = item.status === 'OPEN';
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                className={`bg-[#10162B] border rounded-xl p-5 space-y-4 ${
                  isOpen ? 'border-[#00E5FF]/35' : 'border-[#AAB4CC]/15'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-base font-semibold text-white">{item.name}</h2>
                      <span
                        className={`text-[11px] font-mono-tabular font-semibold uppercase tracking-wider ${
                          isOpen ? 'text-[#F59E0B]' : 'text-[#22C55E]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#AAB4CC]">
                      <span className="truncate">{item.email}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyEmail(item.email)}
                        className="inline-flex items-center gap-1 text-[#00E5FF] hover:underline"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <span aria-hidden>·</span>
                      <span className="font-mono-tabular">
                        {formatRelativeAge(createdMs, nowMs)}
                      </span>
                    </div>
                  </div>

                  {confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[#FCA5A5]">Delete?</span>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item)}
                        className="px-2.5 py-1 rounded bg-[#EF4444] text-white font-semibold hover:bg-[#DC2626] disabled:opacity-60"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1 rounded border border-[#AAB4CC]/25 text-[#AAB4CC] hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="inline-flex items-center gap-1 text-xs text-[#AAB4CC] hover:text-[#EF4444] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                <p className="text-sm text-white/90 bg-[#080B18] border border-[#AAB4CC]/10 rounded-lg p-3.5 whitespace-pre-wrap break-words">
                  {item.message}
                </p>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  <input
                    type="text"
                    aria-label={`Admin notes for ${item.name}`}
                    value={noteDrafts[item.id] ?? item.adminNotes ?? ''}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder="Add internal resolution note (e.g. Called student, updated bus stop info)..."
                    className="flex-1 rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-xs text-white placeholder-[#AAB4CC]/50 focus:border-[#00E5FF]"
                  />
                  {isOpen ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleStatus(item, 'RESOLVED')}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#22C55E] text-[#080B18] text-xs font-semibold hover:bg-[#16A34A] disabled:opacity-60 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Saving...' : 'Mark Resolved'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleStatus(item, 'OPEN')}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-[#F59E0B]/50 text-[#F59E0B] text-xs font-semibold hover:bg-[#F59E0B]/10 disabled:opacity-60 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Saving...' : 'Reopen'}</span>
                    </button>
                  )}
                </div>

                {item.reviewedByEmail && (
                  <p className="text-[11px] text-[#AAB4CC]">
                    Last updated by <span className="text-white">{item.reviewedByEmail}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
