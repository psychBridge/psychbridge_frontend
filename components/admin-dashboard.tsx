'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Crown,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FolderLock,
  History,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  adminApi,
  AdminApiError,
  type AdminDocumentItem,
  type AdminUser,
  type AuditLogItem,
  type RegistrationDetail,
  type RegistrationListItem,
  type RegistrationSummary,
} from '@/lib/admin-api';
import { timeAgo, waitMinOf, type QueueCase } from '@/lib/api';

const STAGE_STYLES: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-[#F4F5FA] text-[#4F5973] border-[#D6DCEB]' },
  submitted: { label: 'Submitted', cls: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  in_review: { label: 'In Review', cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' },
  onboarding_call: { label: 'Onboarding Call', cls: 'bg-[#F4F2FF] text-[#5243C2] border-[#DDD6FE]' },
  verified: { label: 'Verified', cls: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]' },
  changes_requested: { label: 'Changes Needed', cls: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]' },
  rejected: { label: 'Declined', cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]' },
  expired_license: { label: 'Expired License', cls: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]' },
};

function StageBadge({ stage }: { stage: string }) {
  const s = STAGE_STYLES[stage] || { label: stage, cls: 'bg-[#F4F5FA] text-[#3B4461] border-[#D6DCEB]' };
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${s.cls}`}>
      {s.label}
    </span>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminDashboard() {
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeTab, setActiveTab] = useState<'registrations' | 'queue' | 'audit'>('registrations');

  // Registration review state
  const [items, setItems] = useState<RegistrationListItem[]>([]);
  const [summary, setSummary] = useState<RegistrationSummary>({
    total: 0,
    pendingReview: 0,
    verified: 0,
    rejected: 0,
    changesRequested: 0,
    draft: 0,
    emailVerifiedCount: 0,
  });
  const [stageFilter, setStageFilter] = useState('all');
  const [emailFilter, setEmailFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listErr, setListErr] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RegistrationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [internalNotesText, setInternalNotesText] = useState('');
  const [docRejectNotes, setDocRejectNotes] = useState<Record<string, string>>({});

  // Direct email composer
  const [customSubject, setCustomSubject] = useState('');
  const [customMessage, setCustomMessage] = useState('');

  // Talk Now Queue state
  const [cases, setCases] = useState<QueueCase[]>([]);
  const [queueLen, setQueueLen] = useState(0);
  const [online, setOnline] = useState<string[]>([]);
  const [onlinePractitioners, setOnlinePractitioners] = useState<string[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueErr, setQueueErr] = useState('');

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditErr, setAuditErr] = useState('');

  // Verify HttpOnly admin session on mount; unauthenticated visitors are routed to the single /admin/login page
  useEffect(() => {
    let cancelled = false;
    adminApi
      .me()
      .then((user) => {
        if (cancelled) return;
        setAdmin(user);
      })
      .catch(() => {
        if (cancelled) return;
        setAdmin(null);
        router.replace('/admin/login');
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadRegistrations = useCallback(async () => {
    if (!admin) return;
    setListLoading(true);
    setListErr('');
    try {
      const data = await adminApi.listRegistrations({
        stage: stageFilter,
        emailVerified: emailFilter,
        q: searchQuery,
        page,
        limit: 20,
      });
      setItems(data.items);
      setSummary(data.summary);
      setTotalPages(data.pagination.totalPages);
      setTotalItems(data.pagination.total);
    } catch (e) {
      const err = e as AdminApiError;
      if (err.status === 401) {
        setAdmin(null);
        router.replace('/admin/login');
      } else {
        setListErr(err.message);
      }
    } finally {
      setListLoading(false);
    }
  }, [admin, stageFilter, emailFilter, searchQuery, page]);

  const loadDetail = useCallback(async (accountId: string, preserveNotice = false) => {
    setDetailLoading(true);
    if (!preserveNotice) setActionNotice(null);
    try {
      const data = await adminApi.getRegistration(accountId);
      setDetail(data);
    } catch (e) {
      setActionNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const loadQueue = useCallback(async () => {
    if (!admin) return;
    setQueueLoading(true);
    try {
      const q = await adminApi.getQueue();
      const sorted = [...(q.cases || [])].sort(
        (a, b) => +new Date(a.created_at) - +new Date(b.created_at),
      );
      setCases(sorted);
      setQueueLen(q.queue_len ?? sorted.length);
      setOnline(q.online_listeners || []);
      setOnlinePractitioners(q.online_practitioners || []);
      setQueueErr('');
    } catch (e) {
      setQueueErr((e as Error).message);
    } finally {
      setQueueLoading(false);
    }
  }, [admin]);

  const loadAuditLogs = useCallback(async () => {
    if (!admin) return;
    setAuditLoading(true);
    setAuditErr('');
    try {
      const res = await adminApi.listAuditLogs(50);
      setAuditLogs(res.items);
    } catch (e) {
      setAuditErr((e as Error).message);
    } finally {
      setAuditLoading(false);
    }
  }, [admin]);

  useEffect(() => {
    if (admin && activeTab === 'registrations') {
      void loadRegistrations();
    }
  }, [admin, activeTab, loadRegistrations]);

  useEffect(() => {
    if (admin && selectedId) {
      void loadDetail(selectedId);
    }
  }, [admin, selectedId, loadDetail]);

  useEffect(() => {
    if (!admin || activeTab !== 'queue') return;
    void loadQueue();
    const t = setInterval(() => {
      void loadQueue();
    }, 8000);
    return () => clearInterval(t);
  }, [admin, activeTab, loadQueue]);

  useEffect(() => {
    if (admin && activeTab === 'audit') {
      void loadAuditLogs();
    }
  }, [admin, activeTab, loadAuditLogs]);

  async function handleLogout() {
    try {
      await adminApi.logout();
    } catch {
      /* ignore */
    }
    setAdmin(null);
    setSelectedId(null);
    setDetail(null);
    router.replace('/admin/login');
  }

  async function handleOpenDoc(doc: AdminDocumentItem, disposition: 'inline' | 'attachment') {
    setActionNotice(null);
    setBusyDocId(doc.id);
    try {
      const { blob } = await adminApi.downloadDocumentBlob(doc.id, disposition);
      const url = URL.createObjectURL(blob);
      if (disposition === 'inline') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.originalFilename || `${doc.kind}.bin`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setActionNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleDocReview(doc: AdminDocumentItem, status: 'approved' | 'rejected') {
    if (!selectedId) return;
    const note = docRejectNotes[doc.id]?.trim() || '';
    if (status === 'rejected' && note.length < 3) {
      setActionNotice({ kind: 'err', text: 'Enter a brief rejection reason (min 3 chars) for this document first.' });
      return;
    }
    setActionBusy(true);
    setBusyDocId(doc.id);
    setActionNotice(null);
    try {
      const res = await adminApi.reviewDocument(doc.id, status, status === 'rejected' ? note : undefined);
      setDocRejectNotes((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setActionNotice({
        kind: 'ok',
        text: `Document "${doc.kind.toUpperCase()}" marked ${status}${res.emailSent ? ' — email notification sent to applicant.' : '.'}`,
      });
      await Promise.all([loadDetail(selectedId, true), loadRegistrations()]);
    } catch (e) {
      setActionNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setActionBusy(false);
      setBusyDocId(null);
    }
  }

  async function handleApproveAllDocs() {
    if (!selectedId) return;
    setActionBusy(true);
    setActionNotice(null);
    try {
      const res = await adminApi.approveAllDocuments(selectedId);
      setActionNotice({
        kind: 'ok',
        text:
          res.approvedCount === 0
            ? 'All stored documents were already approved.'
            : `Approved ${res.approvedCount} document(s) (${res.approvedKinds.join(', ')})${
                res.emailSent ? ' — approval emails sent.' : '.'
              }`,
      });
      await Promise.all([loadDetail(selectedId, true), loadRegistrations()]);
    } catch (e) {
      setActionNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDecision(
    decision: 'approve' | 'decline' | 'request_changes' | 'in_review' | 'call_scheduled' | 'suspend',
  ) {
    if (!selectedId) return;
    if (
      ['decline', 'request_changes', 'call_scheduled', 'suspend'].includes(decision) &&
      feedbackText.trim().length < 5
    ) {
      setActionNotice({
        kind: 'err',
        text: 'Provide a clear reason / applicant feedback (at least 5 characters) for this decision.',
      });
      return;
    }
    setActionBusy(true);
    setActionNotice(null);
    try {
      const res = await adminApi.decideRegistration(selectedId, {
        decision,
        applicantFeedback: feedbackText.trim() || undefined,
        internalNotes: internalNotesText.trim() || undefined,
      });
      setActionNotice({
        kind: 'ok',
        text: `Application updated to "${res.verificationStage}" (${res.decision})${
          res.emailSent ? ' — confirmation email sent to applicant.' : '.'
        }`,
      });
      setFeedbackText('');
      setInternalNotesText('');
      await Promise.all([loadDetail(selectedId, true), loadRegistrations()]);
    } catch (e) {
      setActionNotice({ kind: 'err', text: (e as Error).message });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSendCustomEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    if (customSubject.trim().length < 3 || customMessage.trim().length < 5) {
      setActionNotice({
        kind: 'err',
        text: 'Enter an email subject (min 3 chars) and message (min 5 chars).',
      });
      return;
    }
    setActionBusy(true);
    setActionNotice(null);
    try {
      const res = await adminApi.notifyPractitioner(selectedId, {
        subject: customSubject.trim(),
        message: customMessage.trim(),
      });
      setCustomSubject('');
      setCustomMessage('');
      setActionNotice({
        kind: 'ok',
        text: res.sent
          ? `Email sent to ${res.email}.`
          : `Email logged (SMTP skipped in ${res.deliveryMode} mode).`,
      });
    } catch (err) {
      setActionNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setActionBusy(false);
    }
  }

  function clearFilters() {
    setStageFilter('all');
    setEmailFilter('all');
    setSearchQuery('');
    setPage(1);
  }

  if (authChecking || !admin) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] text-[#12182D] grid place-items-center px-4">
        <p className="text-sm text-[#4F5973]">
          {authChecking ? 'Checking admin session…' : 'Redirecting to Admin Sign-In…'}
        </p>
      </div>
    );
  }

  const oldest = cases[0]?.created_at;
  const attention = cases.slice(0, 8);
  const rowKind = (c: QueueCase) => {
    const high = (c.risk || '').toLowerCase() === 'high' || (c.risk || '').toLowerCase() === 'critical_sos';
    const stuck = waitMinOf(c.created_at) > 15;
    return {
      danger: high,
      issue: high
        ? 'High-risk flag · awaiting warm handoff'
        : stuck
          ? 'Queue wait above 15 minutes'
          : `Waiting for a listener · ${c.lang}`,
      status: high ? 'Needs attention' : stuck ? 'Stuck' : 'Monitor',
    };
  };

  const hasUnapprovedStoredDocs = Boolean(
    detail?.documents.some((d) => d.processingStatus === 'stored' && d.reviewStatus !== 'approved'),
  );
  const isVerifiedAccount = detail?.accountStatus === 'active' || detail?.verificationStage === 'verified';
  const missingDocsList = detail?.missingRequiredDocs || [];
  const rejectedDocsList = detail?.rejectedDocs || [];
  const approveLockReasons: string[] = [];
  if (detail && !detail.contact.emailVerified) approveLockReasons.push('email not verified');
  if (detail && detail.verificationStage === 'draft') approveLockReasons.push('application still in draft');
  if (detail && missingDocsList.length > 0) {
    approveLockReasons.push(`missing required doc(s): ${missingDocsList.join(', ')}`);
  }
  if (detail && rejectedDocsList.length > 0) {
    approveLockReasons.push(`rejected doc(s) must be re-uploaded/approved: ${rejectedDocsList.join(', ')}`);
  }

  return (
    <div className="min-h-dvh bg-[#F7F8FC] text-[#12182D] flex">
      {/* Desktop Midnight Navy Sidebar */}
      <aside className="hidden md:flex w-62 shrink-0 flex-col bg-[#11172B] text-white border-r border-white/[0.08] sticky top-0 h-dvh px-3.5 py-5">
        <Link href="/admin/dashboard" className="flex items-center gap-2.5 px-1.5 text-white no-underline">
          <img src="/psycbridge-logo.png" alt="psycBridge" width={34} height={34} className="size-8.5 shrink-0 rounded-xl object-cover ring-1 ring-white/15" />
          <span className="min-w-0">
            <strong className="block text-sm font-semibold tracking-tight leading-tight text-white">psycBridge</strong>
            <span className="block truncate text-[11px] text-[#8E9AB8]">Admin Console</span>
          </span>
        </Link>

        <nav className="mt-6 flex-1 space-y-1" aria-label="Admin navigation">
          <button
            type="button"
            onClick={() => setActiveTab('registrations')}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
              activeTab === 'registrations'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <UserCheck className="size-4 shrink-0" />
            <span className="flex-1 text-left">Registrations</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-pro-mono text-[10px] font-semibold ${
                activeTab === 'registrations' ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-[#C5CEE6]'
              }`}
            >
              {summary.pendingReview}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
              activeTab === 'queue'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <MessageSquare className="size-4 shrink-0" />
            <span className="flex-1 text-left">Talk Now Queue</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-pro-mono text-[10px] font-semibold ${
                activeTab === 'queue' ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-[#C5CEE6]'
              }`}
            >
              {queueLen}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
              activeTab === 'audit'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <History className="size-4 shrink-0" />
            <span className="flex-1 text-left">Audit Trail</span>
          </button>
        </nav>

        {/* Bottom Operator Card */}
        <div className="mt-4 pt-4 border-t border-white/[0.08]">
          <div className="rounded-xl border border-white/[0.09] bg-white/[0.04] p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-white">
              <ShieldCheck className="size-3.5 text-[#9B8FFA]" /> Clinical Quality Board
            </p>
            <p className="mt-1 truncate text-[11px] text-[#C5CEE6]">{admin.email}</p>
            <p className="mt-0.5 font-pro-mono text-[10px] uppercase text-[#8E9AB8]">Role: {admin.role}</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#8E9AB8]">
              Every KYC view &amp; decision is logged immutably.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Shell: Midnight Navy Topbar + Light Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#141B33] text-white">
        <div className="mx-auto flex min-h-14 sm:min-h-15 max-w-7xl items-center justify-between gap-2.5 sm:gap-4 px-3.5 sm:px-6 py-2">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/admin/dashboard" className="flex md:hidden min-h-10 items-center gap-2 text-white no-underline min-w-0">
              <img src="/psycbridge-logo.png" alt="psycBridge" width={32} height={32} className="size-8 shrink-0 rounded-xl object-cover ring-1 ring-white/15" />
              <span className="min-w-0">
                <strong className="block text-sm font-semibold leading-tight">psycBridge</strong>
                <span className="block truncate text-[11px] text-[#9BA6C5]">Admin Console</span>
              </span>
            </Link>
            <div className="hidden md:block min-w-0">
              <strong className="block truncate text-[13.5px] font-semibold text-white">
                {activeTab === 'registrations'
                  ? 'Practitioner KYC & Document Verification'
                  : activeTab === 'queue'
                    ? 'Live Talk Now Queue & Safety Operations'
                    : 'Security & Immutable Audit Trail'}
              </strong>
              <span className="block truncate text-[11px] text-[#9BA6C5]">
                Clinical Quality Board · PostgreSQL live state
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 text-xs shrink-0">
            <button
              type="button"
              onClick={() =>
                void (activeTab === 'registrations'
                  ? loadRegistrations()
                  : activeTab === 'queue'
                    ? loadQueue()
                    : loadAuditLogs())
              }
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl pb-indigo-pill px-3.5 font-semibold text-white"
            >
              <RefreshCw
                className={`size-3.5 ${
                  listLoading || queueLoading || auditLoading ? 'animate-spin' : ''
                }`}
              />{' '}
              Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-9.5 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.06] px-3 font-medium text-[#D6DDF0] hover:bg-white/[0.12] hover:text-white"
            >
              <Lock className="size-3.5 shrink-0" /> Sign out
            </button>
          </div>
        </div>

        {/* Mobile Tab Switcher */}
        <nav
          aria-label="Admin sections"
          className="grid grid-cols-3 gap-1.5 border-t border-white/[0.08] bg-[#18203B] px-3 py-1.5 md:hidden"
        >
          <button
            type="button"
            onClick={() => setActiveTab('registrations')}
            className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium ${
              activeTab === 'registrations'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'bg-white/[0.06] border border-white/10 text-[#C5CEE6]'
            }`}
          >
            <UserCheck className="size-3.5 shrink-0" />
            <span className="truncate">Review ({summary.pendingReview})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium ${
              activeTab === 'queue'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'bg-white/[0.06] border border-white/10 text-[#C5CEE6]'
            }`}
          >
            <MessageSquare className="size-3.5 shrink-0" />
            <span className="truncate">Queue ({queueLen})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex min-h-10 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium ${
              activeTab === 'audit'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'bg-white/[0.06] border border-white/10 text-[#C5CEE6]'
            }`}
          >
            <History className="size-3.5 shrink-0" />
            <span className="truncate">Audit</span>
          </button>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {activeTab === 'registrations' ? (
          <>
            <div className="pb-navy-hero flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#232D52] p-5 sm:p-6 text-white shadow-[0_14px_34px_rgba(16,22,43,0.14)]">
              <div>
                <p className="inline-flex items-center gap-1.5 font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#A59BFA]">
                  <FolderLock className="size-3.5" /> Clinical Quality Board · KYC Vault
                </p>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">
                  Practitioner Registrations &amp; Document Verification
                </h1>
                <p className="mt-1 text-sm text-[#B8C2DE]">
                  Every document approval/rejection and application decision notifies the applicant via email.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadRegistrations()}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-xl border border-white/18 bg-white/[0.08] px-3.5 text-xs font-medium text-white hover:bg-white/[0.15]"
                >
                  <RefreshCw className={`size-3.5 ${listLoading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
            </div>

            {/* Clickable KPI Filter Cards */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <button
                type="button"
                onClick={clearFilters}
                className={`rounded-2xl border p-4 text-left transition-all shadow-[0_2px_10px_rgba(17,23,43,0.04)] ${
                  stageFilter === 'all' && emailFilter === 'all'
                    ? 'border-2 border-[#7A6CF6] bg-[#F7F5FF] ring-2 ring-[#7A6CF6]/12'
                    : 'border-[#E5E8F2] bg-white hover:border-[#C2BAF8]'
                }`}
              >
                <span className="text-xs text-[#66708A]">Total Registered</span>
                <p className="font-pro-mono mt-1.5 text-2xl font-bold text-[#12182D]">{summary.total}</p>
                <p className="mt-0.5 text-[11px] text-[#66708A]">{summary.draft} draft(s)</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStageFilter('all');
                  setEmailFilter('true');
                  setPage(1);
                }}
                className={`rounded-2xl border p-4 text-left transition-all shadow-[0_2px_10px_rgba(17,23,43,0.04)] ${
                  emailFilter === 'true'
                    ? 'border-2 border-[#7A6CF6] bg-[#F7F5FF] ring-2 ring-[#7A6CF6]/12'
                    : 'border-[#E5E8F2] bg-white hover:border-[#C2BAF8]'
                }`}
              >
                <span className="text-xs text-[#66708A]">Email Verified</span>
                <p className="font-pro-mono mt-1.5 text-2xl font-bold text-[#5243C2]">{summary.emailVerifiedCount}</p>
                <p className="mt-0.5 text-[11px] text-[#66708A]">Click to filter verified</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStageFilter('submitted');
                  setEmailFilter('all');
                  setPage(1);
                }}
                className={`rounded-2xl border p-4 text-left transition-all shadow-[0_2px_10px_rgba(17,23,43,0.04)] ${
                  stageFilter === 'submitted'
                    ? 'border-2 border-[#1D4ED8] bg-[#EFF6FF] ring-2 ring-[#1D4ED8]/10'
                    : 'border-[#E5E8F2] bg-white hover:border-[#1D4ED8]'
                }`}
              >
                <span className="text-xs text-[#66708A]">Pending Review</span>
                <p className="font-pro-mono mt-1.5 text-2xl font-bold text-[#1D4ED8]">{summary.pendingReview}</p>
                <p className="mt-0.5 text-[11px] text-[#66708A]">{summary.changesRequested} changes needed</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStageFilter('verified');
                  setEmailFilter('all');
                  setPage(1);
                }}
                className={`rounded-2xl border p-4 text-left transition-all shadow-[0_2px_10px_rgba(17,23,43,0.04)] ${
                  stageFilter === 'verified'
                    ? 'border-2 border-[#059669] bg-[#ECFDF5] ring-2 ring-[#059669]/10'
                    : 'border-[#E5E8F2] bg-white hover:border-[#059669]'
                }`}
              >
                <span className="text-xs text-[#66708A]">Verified / Active</span>
                <p className="font-pro-mono mt-1.5 text-2xl font-bold text-[#059669]">{summary.verified}</p>
                <p className="mt-0.5 text-[11px] text-[#66708A]">Publicly listed</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStageFilter('rejected');
                  setEmailFilter('all');
                  setPage(1);
                }}
                className={`rounded-2xl border p-4 text-left transition-all shadow-[0_2px_10px_rgba(17,23,43,0.04)] ${
                  stageFilter === 'rejected'
                    ? 'border-2 border-[#B91C1C] bg-[#FEF2F2] ring-2 ring-[#B91C1C]/10'
                    : 'border-[#E5E8F2] bg-white hover:border-[#B91C1C]'
                }`}
              >
                <span className="text-xs text-[#66708A]">Declined</span>
                <p className="font-pro-mono mt-1.5 text-2xl font-bold text-[#B91C1C]">{summary.rejected}</p>
                <p className="mt-0.5 text-[11px] text-[#66708A]">Suspended accounts</p>
              </button>
            </div>

            {listErr && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
                <AlertCircle className="size-4 shrink-0" />
                <span>{listErr}</span>
              </div>
            )}

            {/* Search & Filters */}
            <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3 rounded-2xl border border-[#E5E8F2] bg-white p-3.5 shadow-[0_2px_10px_rgba(17,23,43,0.04)]">
              <div className="relative flex-1 min-w-0 sm:min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[#7A84A0]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, email, phone, PB-PROV ID, or license…"
                  className="h-11 sm:h-10 w-full rounded-xl border border-[#D6DCEB] bg-white pl-9 pr-3 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                />
              </div>
              <select
                aria-label="Filter by stage"
                value={stageFilter}
                onChange={(e) => {
                  setStageFilter(e.target.value);
                  setPage(1);
                }}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
              >
                <option value="all">All stages</option>
                <option value="submitted">Submitted</option>
                <option value="in_review">In Review</option>
                <option value="onboarding_call">Onboarding Call</option>
                <option value="verified">Verified</option>
                <option value="changes_requested">Changes Requested</option>
                <option value="rejected">Declined</option>
                <option value="draft">Draft</option>
              </select>
              <select
                aria-label="Filter by email verification"
                value={emailFilter}
                onChange={(e) => {
                  setEmailFilter(e.target.value);
                  setPage(1);
                }}
                className="h-11 sm:h-10 w-full sm:w-auto rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
              >
                <option value="all">All email statuses</option>
                <option value="true">Email verified only</option>
                <option value="false">Email unverified</option>
              </select>
              {(stageFilter !== 'all' || emailFilter !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-11 sm:min-h-10 w-full sm:w-auto rounded-xl border border-[#D6DCEB] bg-[#FAFBFD] px-3 text-xs font-medium text-[#4F5973] hover:text-[#12182D]"
                >
                  Clear Filters
                </button>
              )}
            </div>

            {/* Split View on Desktop, Clean Master-Detail Navigation on Mobile */}
            <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] items-start">
              <section
                className={`${selectedId ? 'hidden lg:block' : 'block'} rounded-2xl border border-[#E5E8F2] bg-white overflow-hidden shadow-[0_2px_12px_rgba(17,23,43,0.04)]`}
              >
                <div className="border-b border-[#E5E8F2] px-4 py-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#12182D]">
                    Registered Users ({totalItems})
                  </h2>
                  <span className="text-[11px] text-[#66708A]">Click a row to inspect documents &amp; decide</span>
                </div>

                {listLoading && items.length === 0 ? (
                  <div className="px-4 py-12 text-center text-xs text-[#66708A]">Loading registrations…</div>
                ) : items.length === 0 ? (
                  <div className="px-4 py-12 text-center text-xs text-[#66708A]">
                    No registrations match the current filters.
                  </div>
                ) : (
                  <div className="divide-y divide-[#ECEFF7] max-h-[680px] overflow-y-auto">
                    {items.map((item) => {
                      const active = selectedId === item.accountId;
                      return (
                        <button
                          key={item.accountId}
                          type="button"
                          onClick={() => setSelectedId(item.accountId)}
                          className={`w-full text-left px-4 py-3.5 transition-colors hover:bg-[#FAFBFD] ${
                            active ? 'bg-[#F7F5FF] border-l-3 border-l-[#6C5CE7]' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <strong className="text-sm font-semibold text-[#12182D] truncate">
                                  {item.fullLegalName}
                                </strong>
                                <StageBadge stage={item.verificationStage} />
                              </div>
                              <p className="mt-1 text-xs text-[#4F5973] truncate">
                                {item.category || 'Draft — category not set'}
                                {item.statutoryGroup ? ` · ${item.statutoryGroup}` : ''}
                                {item.licenseNumber ? ` · #${item.licenseNumber}` : ''}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#66708A]">
                                <span className="inline-flex items-center gap-1">
                                  <Mail className="size-3" />
                                  {item.email || 'No email'}
                                  {item.emailVerified ? (
                                    <span className="text-[#059669] font-medium">✓ Verified</span>
                                  ) : (
                                    <span className="text-[#B45309] font-medium">Unverified</span>
                                  )}
                                </span>
                                {item.phoneE164 && (
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="size-3" />
                                    {item.phoneE164}
                                    {item.phoneVerified && <span className="text-[#059669]">✓</span>}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-right shrink-0 space-y-1">
                              {item.temporaryLoginId && (
                                <span className="font-pro-mono block text-[11px] font-medium text-[#5243C2]">
                                  {item.temporaryLoginId}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#4F5973]">
                                <FileText className="size-3" /> {item.approvedDocsCount}/{item.storedDocsCount} approved
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {totalPages > 1 && (
                  <div className="border-t border-[#E5E8F2] px-4 py-2.5 flex items-center justify-between text-xs text-[#4F5973]">
                    <span>
                      Page {page} of {totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D6DCEB] bg-white px-2 text-xs disabled:opacity-40"
                      >
                        <ChevronLeft className="size-3.5" /> Prev
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#D6DCEB] bg-white px-2 text-xs disabled:opacity-40"
                      >
                        Next <ChevronRight className="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Detail & Verification Inspector */}
              <section
                className={`${selectedId ? 'block' : 'hidden lg:block'} rounded-2xl border border-[#E5E8F2] bg-white overflow-hidden shadow-[0_2px_12px_rgba(17,23,43,0.04)]`}
              >
                {selectedId && (
                  <div className="flex items-center justify-between border-b border-[#E5E8F2] bg-[#FAFBFD] px-4 py-2.5 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-[#5243C2]"
                    >
                      <ChevronLeft className="size-4" /> Back to Registrations
                    </button>
                    <span className="text-[11px] text-[#66708A]">Applicant Dossier</span>
                  </div>
                )}
                {!selectedId ? (
                  <div className="px-6 py-16 text-center space-y-2">
                    <FolderLock className="mx-auto size-8 text-[#7A84A0]" />
                    <p className="text-sm font-semibold text-[#12182D]">Select a practitioner to inspect</p>
                    <p className="text-xs text-[#66708A]">
                      View email/OTP verification logs, preview uploaded KYC documents, approve/reject each document by email, and accept or decline the request.
                    </p>
                  </div>
                ) : detailLoading || !detail ? (
                  <div className="px-6 py-16 text-center text-xs text-[#66708A]">Loading applicant dossier…</div>
                ) : (
                  <div className="divide-y divide-[#ECEFF7] lg:max-h-[820px] lg:overflow-y-auto">
                    {/* Header */}
                    <div className="p-4 sm:p-5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-base font-bold text-[#12182D] break-words">{detail.profile.fullLegalName}</h2>
                            <StageBadge stage={detail.verificationStage} />
                            <span className="font-pro-mono rounded-md bg-[#F1EEFF] px-1.5 py-0.5 text-[10px] uppercase text-[#5243C2]">
                              acct: {detail.accountStatus}
                            </span>
                          </div>
                          <p className="font-pro-mono mt-1 text-[11px] text-[#66708A] break-all">
                            {detail.applicationId || 'Not submitted'} · {detail.temporaryLoginId || 'No temp ID'} · Folder:{' '}
                            {detail.folderName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadDetail(detail.accountId, true)}
                          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl border border-[#D6DCEB] bg-white px-2.5 text-xs font-medium text-[#3B4461] hover:bg-[#FAFBFD]"
                        >
                          <RefreshCw className={`size-3 ${detailLoading ? 'animate-spin' : ''}`} /> Reload
                        </button>
                      </div>

                      {/* Verification Status Strip */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                        <div
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            detail.contact.emailVerified
                              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            {detail.contact.emailVerified ? (
                              <BadgeCheck className="size-3.5 text-[#059669]" />
                            ) : (
                              <ShieldAlert className="size-3.5 text-[#D97706]" />
                            )}
                            <span>Email {detail.contact.emailVerified ? 'Verified' : 'Unverified (Required)'}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px]">{detail.contact.email || 'Not provided'}</p>
                        </div>

                        <div
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            detail.contact.phoneVerified
                              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-[#E5E8F2] bg-[#FAFBFD] text-[#4F5973]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            <Phone className="size-3.5" />
                            <span>Phone {detail.contact.phoneVerified ? 'Verified' : 'Optional / Unverified'}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px]">{detail.contact.phoneE164 || 'Not provided'}</p>
                        </div>
                      </div>
                    </div>

                    {/* Credentials & Addresses */}
                    <div className="p-4 sm:p-5 space-y-2.5 text-xs">
                      <h3 className="font-semibold text-[#12182D]">Credentials &amp; Location</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[#4F5973]">
                        <div>
                          <span className="text-[#66708A]">Category:</span>{' '}
                          <strong className="text-[#12182D]">{detail.profile.category || '—'}</strong>
                        </div>
                        <div>
                          <span className="text-[#66708A]">Base:</span>{' '}
                          <strong className="text-[#12182D]">
                            {detail.profile.city}, {detail.profile.state}
                          </strong>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[#66708A]">Tier &amp; Service Modes:</span>{' '}
                          <strong className="text-[#12182D]">
                            {detail.profile.tierLabel || 'Psychologist'}
                          </strong>
                          {' · '}
                          <span className="text-[#4F5973]">
                            {(detail.profile.serviceModes || ['online']).join(', ')}
                          </span>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={actionBusy || detail.profile.practitionerTier === 'psychologist'}
                              onClick={async () => {
                                setActionBusy(true);
                                setActionNotice(null);
                                try {
                                  await adminApi.updatePractitionerTier(detail.accountId, {
                                    practitionerTier: 'psychologist',
                                    enableAtHome: false,
                                  });
                                  setActionNotice({ kind: 'ok', text: 'Tier updated to Psychologist (Standard).' });
                                  await Promise.all([loadDetail(detail.accountId, true), loadRegistrations()]);
                                } catch (e) {
                                  setActionNotice({ kind: 'err', text: (e as Error).message });
                                } finally {
                                  setActionBusy(false);
                                }
                              }}
                              className="inline-flex h-7 items-center rounded-lg border border-[#D6DCEB] bg-white px-2.5 text-[11px] font-medium text-[#3B4461] hover:bg-[#F4F2FF] disabled:opacity-45"
                            >
                              Set Psychologist
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy || detail.profile.practitionerTier === 'psychologist_gold'}
                              onClick={async () => {
                                setActionBusy(true);
                                setActionNotice(null);
                                try {
                                  await adminApi.updatePractitionerTier(detail.accountId, {
                                    practitionerTier: 'psychologist_gold',
                                    enableAtHome: true,
                                  });
                                  setActionNotice({
                                    kind: 'ok',
                                    text: 'Promoted to Psychologist Gold / Premium (Online, Offline & At Home eligible).',
                                  });
                                  await Promise.all([loadDetail(detail.accountId, true), loadRegistrations()]);
                                } catch (e) {
                                  setActionNotice({ kind: 'err', text: (e as Error).message });
                                } finally {
                                  setActionBusy(false);
                                }
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#FCD34D] bg-[#FEF3C7] px-2.5 text-[11px] font-semibold text-[#92400E] hover:bg-[#FDE68A] disabled:opacity-45"
                            >
                              <Crown className="size-3" /> Promote to Gold / Premium
                            </button>
                          </div>
                        </div>
                        {detail.credentials && (
                          <>
                            <div>
                              <span className="text-[#66708A]">Board:</span>{' '}
                              <strong className="text-[#12182D]">{detail.credentials.statutoryGroup}</strong>
                            </div>
                            <div>
                              <span className="text-[#66708A]">License:</span>{' '}
                              <strong className="font-pro-mono text-[#12182D]">
                                {detail.credentials.licenseNumber || 'N/A'}
                              </strong>
                            </div>
                            <div className="col-span-2">
                              <span className="text-[#66708A]">Degree:</span>{' '}
                              <strong className="text-[#12182D]">
                                {detail.credentials.highestQualification} · {detail.credentials.universityName} (
                                {detail.credentials.qualifyingYear})
                              </strong>
                            </div>
                          </>
                        )}
                      </div>
                      {detail.addresses.residential_kyc && (
                        <div className="rounded-xl bg-[#FAFBFD] border border-[#E5E8F2] px-3 py-2 text-[11px] text-[#4F5973]">
                          <strong className="text-[#12182D]">Residential KYC (decrypted for review):</strong>{' '}
                          {detail.addresses.residential_kyc.line1}, {detail.addresses.residential_kyc.city},{' '}
                          {detail.addresses.residential_kyc.state} {detail.addresses.residential_kyc.pincode}
                        </div>
                      )}
                    </div>

                    {/* Uploaded KYC Documents */}
                    <div className="p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-semibold text-[#12182D]">
                            Uploaded Documents ({detail.documents.length})
                          </h3>
                          {missingDocsList.length > 0 && (
                            <span className="block text-[11px] font-medium text-[#B45309]">
                              Missing: {missingDocsList.join(', ')}
                            </span>
                          )}
                        </div>
                        {hasUnapprovedStoredDocs && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleApproveAllDocs()}
                            className="inline-flex h-7.5 items-center gap-1 rounded-lg pb-indigo-pill px-2.5 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            <CheckCheck className="size-3.5" /> Approve All Stored Docs
                          </button>
                        )}
                      </div>

                      {actionNotice && (
                        <div
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                            actionNotice.kind === 'ok'
                              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                          }`}
                        >
                          {actionNotice.kind === 'ok' ? (
                            <CheckCircle2 className="size-4 shrink-0" />
                          ) : (
                            <AlertCircle className="size-4 shrink-0" />
                          )}
                          <span>{actionNotice.text}</span>
                        </div>
                      )}

                      {detail.documents.length === 0 ? (
                        <p className="text-xs text-[#66708A]">No documents uploaded yet.</p>
                      ) : (
                        <div className="space-y-2.5">
                          {detail.documents.map((doc) => (
                            <div
                              key={doc.id}
                              className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3 text-xs space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-pro-mono text-[11px] font-semibold uppercase text-[#5243C2]">
                                      {doc.kind}
                                    </span>
                                    <span
                                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                        doc.reviewStatus === 'approved'
                                          ? 'bg-[#ECFDF5] text-[#047857]'
                                          : doc.reviewStatus === 'rejected'
                                            ? 'bg-[#FEF2F2] text-[#B91C1C]'
                                            : 'bg-[#F1EEFF] text-[#4334B3]'
                                      }`}
                                    >
                                      {doc.reviewStatus}
                                    </span>
                                    <span className="text-[11px] text-[#66708A]">{formatBytes(doc.sizeBytes)}</span>
                                  </div>
                                  <p className="mt-0.5 truncate text-[#3B4461]">{doc.originalFilename}</p>
                                  {doc.storageAddress && (
                                    <p className="font-pro-mono mt-0.5 truncate text-[10px] text-[#66708A]">
                                      {doc.storageAddress}
                                    </p>
                                  )}
                                  {doc.rejectionNote && (
                                    <p className="mt-1 text-[11px] text-[#B91C1C]">Rejection note: {doc.rejectionNote}</p>
                                  )}
                                </div>

                                {doc.processingStatus === 'stored' && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={busyDocId === doc.id}
                                      onClick={() => void handleOpenDoc(doc, 'inline')}
                                      title="Preview in new tab"
                                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#D6DCEB] bg-white px-2.5 text-xs font-medium text-[#12182D] hover:bg-[#F4F2FF] disabled:opacity-50"
                                    >
                                      <ExternalLink className="size-3.5" /> View
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyDocId === doc.id}
                                      onClick={() => void handleOpenDoc(doc, 'attachment')}
                                      title="Download file"
                                      aria-label="Download file"
                                      className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[#D6DCEB] bg-white px-2 text-xs font-medium text-[#12182D] hover:bg-[#F4F2FF] disabled:opacity-50"
                                    >
                                      <Download className="size-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {doc.processingStatus === 'stored' && (
                                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 pt-2 border-t border-[#E5E8F2]">
                                  <input
                                    type="text"
                                    value={docRejectNotes[doc.id] || ''}
                                    onChange={(e) =>
                                      setDocRejectNotes((prev) => ({ ...prev, [doc.id]: e.target.value }))
                                    }
                                    placeholder="Rejection reason (emailed to applicant if rejecting)…"
                                    className="h-10 sm:h-8.5 flex-1 min-w-0 sm:min-w-[140px] rounded-lg border border-[#D6DCEB] bg-white px-2.5 text-xs outline-none focus:border-[#6C5CE7]"
                                  />
                                  <div className="grid grid-cols-2 sm:flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={actionBusy || busyDocId === doc.id}
                                      onClick={() => void handleDocReview(doc, 'approved')}
                                      className="inline-flex min-h-10 sm:min-h-8.5 items-center justify-center gap-1 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 text-xs font-medium text-[#047857] hover:bg-[#D1FAE5] disabled:opacity-50"
                                    >
                                      <FileCheck2 className="size-3.5" /> {busyDocId === doc.id ? 'Saving…' : 'Approve doc'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionBusy || busyDocId === doc.id}
                                      onClick={() => void handleDocReview(doc, 'rejected')}
                                      className="inline-flex min-h-10 sm:min-h-8.5 items-center justify-center gap-1 rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-2.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                                    >
                                      <XCircle className="size-3.5" /> Reject doc
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* OTP Verification History */}
                    {detail.otpHistory.length > 0 && (
                      <div className="p-5 space-y-2">
                        <h3 className="text-xs font-semibold text-[#12182D]">Recent OTP Verification Log</h3>
                        <div className="space-y-1.5">
                          {detail.otpHistory.slice(0, 5).map((o) => (
                            <div
                              key={o.id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-[#FAFBFD] px-2.5 py-1.5 text-[11px] text-[#4F5973]"
                            >
                              <span>
                                <strong className="uppercase text-[#12182D]">{o.channel}</strong> ({o.purpose}) ·{' '}
                                {o.maskedTarget}
                              </span>
                              <span className="font-pro-mono">
                                {o.status} ({o.attempts}/{o.maxAttempts})
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Review History & Signed Declarations */}
                    {(detail.reviews.length > 0 || detail.consents.length > 0) && (
                      <div className="p-5 space-y-3">
                        {detail.consents.length > 0 && (
                          <div>
                            <h3 className="text-xs font-semibold text-[#12182D] mb-1.5">Signed Legal Attestations</h3>
                            <div className="flex flex-wrap gap-1.5">
                              {detail.consents.map((c) => (
                                <span
                                  key={c.id}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] px-2 py-0.5 text-[10px] font-medium text-[#065F46]"
                                >
                                  <CheckCircle2 className="size-3" /> {c.consent_type} (v{c.policy_version})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {detail.reviews.length > 0 && (
                          <div>
                            <h3 className="text-xs font-semibold text-[#12182D] mb-1.5">Review Timeline</h3>
                            <div className="space-y-1.5">
                              {detail.reviews.slice(0, 5).map((rv) => (
                                <div key={rv.id} className="rounded-lg bg-[#FAFBFD] border border-[#E5E8F2] px-2.5 py-1.5 text-[11px]">
                                  <div className="flex items-center justify-between text-[#12182D] font-medium">
                                    <span className="uppercase font-pro-mono text-[10px]">{rv.decision}</span>
                                    <span className="text-[10px] text-[#66708A]">
                                      {new Date(rv.created_at).toLocaleString()}
                                    </span>
                                  </div>
                                  {rv.applicant_feedback && (
                                    <p className="mt-0.5 text-[#4F5973]">Feedback: {rv.applicant_feedback}</p>
                                  )}
                                  {rv.internal_notes && (
                                    <p className="mt-0.5 text-[#66708A]">Internal: {rv.internal_notes}</p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Direct Email to Applicant */}
                    <form onSubmit={handleSendCustomEmail} className="p-5 space-y-2.5 bg-white">
                      <h3 className="text-xs font-semibold text-[#12182D]">Direct Email to Applicant</h3>
                      <input
                        type="text"
                        value={customSubject}
                        onChange={(e) => setCustomSubject(e.target.value)}
                        placeholder="Email subject (e.g. Onboarding call link or document query)…"
                        className="h-8.5 w-full rounded-lg border border-[#D6DCEB] bg-white px-3 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                      />
                      <textarea
                        rows={2}
                        value={customMessage}
                        onChange={(e) => setCustomMessage(e.target.value)}
                        placeholder="Write message to send to applicant email…"
                        className="w-full rounded-lg border border-[#D6DCEB] bg-white px-3 py-2 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                      />
                      <button
                        type="submit"
                        disabled={actionBusy || !detail.contact.email}
                        className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-[#F4F2FF] px-3 text-xs font-semibold text-[#5243C2] hover:bg-[#EAE5FF] disabled:opacity-45"
                      >
                        <Send className="size-3.5" /> Send Email to {detail.contact.email || 'applicant'}
                      </button>
                    </form>

                    {/* Decision Actions */}
                    <div className="p-5 space-y-3 bg-[#FAFBFD]">
                      <h3 className="text-xs font-semibold text-[#12182D]">Verification Decision</h3>

                      {actionNotice && (
                        <div
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                            actionNotice.kind === 'ok'
                              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                          }`}
                        >
                          {actionNotice.kind === 'ok' ? (
                            <CheckCircle2 className="size-4 shrink-0" />
                          ) : (
                            <AlertCircle className="size-4 shrink-0" />
                          )}
                          <span>{actionNotice.text}</span>
                        </div>
                      )}

                      {!detail.canApprove && approveLockReasons.length > 0 && (
                        <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E]">
                          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                          <span>Accept locked: {approveLockReasons.join('; ')}.</span>
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={feedbackText}
                        onChange={(e) => setFeedbackText(e.target.value)}
                        placeholder="Applicant feedback / reason (emailed to applicant; required for Schedule Call, Request Changes, Decline, Suspend)…"
                        className="w-full rounded-xl border border-[#D6DCEB] bg-white px-3 py-2 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                      />
                      <input
                        type="text"
                        value={internalNotesText}
                        onChange={(e) => setInternalNotesText(e.target.value)}
                        placeholder="Optional internal audit notes (never emailed to applicant)…"
                        className="h-9 w-full rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                      />

                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={actionBusy || !detail.canApprove || (detail.verificationStage === 'verified' && detail.accountStatus === 'active')}
                          onClick={() => void handleDecision('approve')}
                          className="col-span-2 sm:col-span-1 inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl bg-[#059669] px-3.5 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-45"
                        >
                          <CheckCircle2 className="size-3.5" />{' '}
                          {detail.verificationStage === 'verified' && detail.accountStatus === 'active'
                            ? 'Verified & Active'
                            : actionBusy
                              ? 'Processing…'
                              : 'Accept & Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleDecision('in_review')}
                          className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs font-medium text-[#12182D] hover:bg-[#F4F2FF] disabled:opacity-45"
                        >
                          <Clock3 className="size-3.5" /> In Review
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleDecision('call_scheduled')}
                          className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#F4F2FF] px-3 text-xs font-medium text-[#5243C2] hover:bg-[#EAE5FF] disabled:opacity-45"
                        >
                          <CalendarClock className="size-3.5" /> Schedule Call
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleDecision('request_changes')}
                          className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-3 text-xs font-medium text-[#C2410C] hover:bg-[#FFEDD5] disabled:opacity-45"
                        >
                          Request Changes
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleDecision('decline')}
                          className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] px-3.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-45"
                        >
                          <XCircle className="size-3.5" /> Decline
                        </button>
                        {isVerifiedAccount && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleDecision('suspend')}
                            className="col-span-2 sm:col-span-1 inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-45"
                          >
                            <Ban className="size-3.5" /> Suspend Account
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </>
        ) : activeTab === 'queue' ? (
          /* Live Talk Now Queue backed by /api/v1/admin/queue */
          <>
            <div className="pb-navy-hero flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#232D52] p-5 sm:p-6 text-white shadow-[0_14px_34px_rgba(16,22,43,0.14)]">
              <div>
                <p className="inline-flex items-center gap-1.5 font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#34D399]">
                  <span className="size-2 rounded-full bg-[#34D399]" /> Live Queue Monitor
                </p>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">Queue &amp; Safety Operations</h1>
                <p className="mt-1 text-sm text-[#B8C2DE]">
                  Routing health, wait durations, and active clinicians from PostgreSQL. Message contents are excluded by policy.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadQueue()}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-xl border border-white/18 bg-white/[0.08] px-3.5 text-xs font-medium text-white hover:bg-white/[0.15]"
                >
                  <RefreshCw className={`size-3.5 ${queueLoading ? 'animate-spin' : ''}`} /> Refresh Queue
                </button>
              </div>
            </div>

            {queueErr && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
                <AlertCircle className="size-4 shrink-0" />
                <span>{queueErr}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-4">
              <div className="rounded-2xl border border-[#E5E8F2] bg-white p-5 shadow-[0_2px_10px_rgba(17,23,43,0.04)]">
                <div className="flex items-center justify-between text-xs text-[#66708A]">
                  <span>Waiting now</span>
                  <Users className="size-4 text-[#6C5CE7]" />
                </div>
                <p className="font-pro-mono mt-2 text-2xl font-bold text-[#12182D]">{queueLen}</p>
              </div>
              <div className="rounded-2xl border border-[#E5E8F2] bg-white p-5 shadow-[0_2px_10px_rgba(17,23,43,0.04)]">
                <div className="flex items-center justify-between text-xs text-[#66708A]">
                  <span>Listeners online</span>
                  <CheckCircle2 className="size-4 text-[#059669]" />
                </div>
                <p className="font-pro-mono mt-2 text-2xl font-bold text-[#12182D]">{online.length}</p>
              </div>
              <div className="rounded-2xl border border-[#E5E8F2] bg-white p-5 shadow-[0_2px_10px_rgba(17,23,43,0.04)]">
                <div className="flex items-center justify-between text-xs text-[#66708A]">
                  <span>Verified clinicians online</span>
                  <ShieldCheck className="size-4 text-[#6C5CE7]" />
                </div>
                <p className="font-pro-mono mt-2 text-2xl font-bold text-[#12182D]">{onlinePractitioners.length}</p>
              </div>
              <div className="rounded-2xl border border-[#E5E8F2] bg-white p-5 shadow-[0_2px_10px_rgba(17,23,43,0.04)]">
                <div className="flex items-center justify-between text-xs text-[#66708A]">
                  <span>Oldest wait</span>
                  <Clock3 className="size-4 text-[#B45309]" />
                </div>
                <p className="font-pro-mono mt-2 text-2xl font-bold text-[#12182D]">
                  {oldest ? timeAgo(oldest) : '—'}
                </p>
              </div>
            </div>

            <section className="rounded-2xl border border-[#E5E8F2] bg-white overflow-hidden shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="border-b border-[#E5E8F2] px-5 py-4">
                <h2 className="text-sm font-semibold text-[#12182D]">Cases needing attention ({attention.length})</h2>
              </div>
              {attention.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-[#66708A]">Queue empty.</div>
              ) : (
                <div className="divide-y divide-[#ECEFF7]">
                  {attention.map((item) => {
                    const k = rowKind(item);
                    return (
                      <article key={item.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                        <div className="min-w-0">
                          <strong className="block text-sm font-semibold text-[#12182D]">{item.nickname}</strong>
                          <p className="truncate text-xs text-[#66708A]">{k.issue}</p>
                        </div>
                        <span className="font-pro-mono text-xs text-[#12182D]">{timeAgo(item.created_at)}</span>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
          /* Audit Trail Tab backed by /api/v1/admin/audit-logs */
          <>
            <div className="pb-navy-hero flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#232D52] p-5 sm:p-6 text-white shadow-[0_14px_34px_rgba(16,22,43,0.14)]">
              <div>
                <p className="inline-flex items-center gap-1.5 font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#A59BFA]">
                  <History className="size-3.5" /> Security &amp; Compliance
                </p>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">Immutable Audit Trail</h1>
                <p className="mt-1 text-sm text-[#B8C2DE]">
                  Every admin sign-in, document view/review, registration decision, and outbound email recorded in PostgreSQL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAuditLogs()}
                className="inline-flex h-9.5 items-center gap-1.5 rounded-xl border border-white/18 bg-white/[0.08] px-3.5 text-xs font-medium text-white hover:bg-white/[0.15]"
              >
                <RefreshCw className={`size-3.5 ${auditLoading ? 'animate-spin' : ''}`} /> Refresh Logs
              </button>
            </div>

            {auditErr && (
              <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
                <AlertCircle className="size-4 shrink-0" />
                <span>{auditErr}</span>
              </div>
            )}

            <section className="rounded-2xl border border-[#E5E8F2] bg-white overflow-hidden shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="border-b border-[#E5E8F2] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#12182D]">Latest {auditLogs.length} Audit Events</h2>
              </div>
              {auditLoading && auditLogs.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-[#66708A]">Loading audit trail…</div>
              ) : auditLogs.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-[#66708A]">No audit events recorded yet.</div>
              ) : (
                <div className="divide-y divide-[#ECEFF7]">
                  {auditLogs.map((ev) => (
                    <div key={ev.id} className="px-5 py-3 text-xs flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-pro-mono font-semibold text-[#5243C2]">{ev.action}</span>
                          <span className="rounded-md bg-[#F1EEFF] px-1.5 py-0.5 text-[10px] font-medium text-[#4334B3]">
                            {ev.actor_email || ev.actor_role}
                          </span>
                          <span className="text-[#66708A]">
                            → {ev.target_type}
                            {ev.target_id ? ` (${ev.target_id.slice(0, 8)})` : ''}
                          </span>
                        </div>
                        {ev.reason && <p className="text-[#4F5973]">Reason: {ev.reason}</p>}
                      </div>
                      <span className="font-pro-mono text-[11px] text-[#66708A] shrink-0">
                        {new Date(ev.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
      </div>
    </div>
  );
}
