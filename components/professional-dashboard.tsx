'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Home,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  UploadCloud,
  Users,
  Video,
  Wallet,
  XCircle,
} from 'lucide-react'
import OtpBoxes from '@/components/professional-otp'
import { bookingApi, type PractitionerBookingItem } from '@/lib/booking-api'
import {
  clearProPrivateCache,
  patchProProfileCache,
  readProBookingsCache,
  readProProfileCache,
  reconcileProBookings,
  reconcileProProfile,
  subscribeProCacheEvents,
  touchProBookingsEtag,
  touchProProfileEtag,
} from '@/lib/professional-local-cache'
import {
  ProApiError,
  professionalRegistrationApi,
  type PractitionerMeResponse,
} from '@/lib/professional-registration-api'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

const SAMPLE_SLOTS = [
  { time: '04:00 PM', name: 'Consultation Slot 1', detail: 'Video Consultation · Ready when live' },
  { time: '05:30 PM', name: 'Consultation Slot 2', detail: 'Audio Follow-Up · Ready when live' },
]

const WORKFLOW_STAGES = [
  { key: 'submitted', label: 'Submitted' },
  { key: 'in_review', label: 'Clinical Review' },
  { key: 'onboarding_call', label: 'Onboarding Call' },
  { key: 'verified', label: 'Verified & Live' },
] as const

function stageIndexOf(stage: PractitionerMeResponse['verificationStage']): number {
  if (stage === 'verified') return 3
  if (stage === 'onboarding_call') return 2
  if (stage === 'in_review' || stage === 'changes_requested') return 1
  if (stage === 'submitted') return 0
  return -1
}

type AvailMode = 'scheduled_only' | 'available' | 'offline'

function normalizeAvail(raw: string | undefined): AvailMode {
  if (raw === 'available') return 'available'
  if (raw === 'scheduled_only') return 'scheduled_only'
  return 'offline'
}

export default function ProfessionalDashboard() {
  const router = useRouter()
  const [me, setMe] = useState<PractitionerMeResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [syncNotice, setSyncNotice] = useState<string | null>(null)
  const [redirecting, setRedirecting] = useState(false)
  const [availability, setAvailability] = useState<AvailMode>('offline')
  const [availSaving, setAvailSaving] = useState(false)
  const [soapNote, setSoapNote] = useState(
    'S: Client reports improved sleep latency (4 nights/wk).\nO: Calm affect, good insight.\nA: Responding well to CBT sleep hygiene routine.\nP: Continue stimulus control + review in 7 days.',
  )
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'ok' | 'err'; text: string } | null>(null)
  const [reuploadingKind, setReuploadingKind] = useState<string | null>(null)
  const [liveBookings, setLiveBookings] = useState<PractitionerBookingItem[]>([])
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryCountRef = useRef(0)

  // Settings panel & Password management state
  const [activeTab, setActiveTab] = useState<'workspace' | 'settings'>('workspace')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [pwSaving, setPwSaving] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // Inline Redis OTP reset inside Settings (for users who forgot their existing password)
  const [settingsOtpStage, setSettingsOtpStage] = useState<'idle' | 'otp' | 'new_password'>('idle')
  const [settingsOtpTarget, setSettingsOtpTarget] = useState('')
  const [settingsOtpChannel, setSettingsOtpChannel] = useState<'email' | 'phone'>('email')
  const [settingsOtpNote, setSettingsOtpNote] = useState('')
  const [settingsDevOtp, setSettingsDevOtp] = useState('')
  const [settingsOtpDigits, setSettingsOtpDigits] = useState<string[]>(Array(6).fill(''))
  const [settingsResetToken, setSettingsResetToken] = useState('')
  const [settingsOtpBusy, setSettingsOtpBusy] = useState(false)

  // Pre-paint local-first hydration so reloads & cold starts render the clinician workspace in 0ms
  useIsomorphicLayoutEffect(() => {
    const cachedMe = readProProfileCache()
    if (!cachedMe?.data) return

    if (cachedMe.data.verificationStage === 'draft') {
      setRedirecting(true)
      router.replace('/professional/register')
      return
    }

    setMe(cachedMe.data)
    setAvailability(normalizeAvail(cachedMe.data.availabilityMode))
    setLoading(false)

    const cachedBookings = readProBookingsCache(cachedMe.data.accountId)
    if (cachedBookings?.data) {
      setLiveBookings(cachedBookings.data)
    }
  }, [router])

  const loadProfile = useCallback(
    async ({ forceFull = false } = {}) => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }

      const cachedMe = readProProfileCache()
      const cachedBookings = readProBookingsCache(cachedMe?.data?.accountId)

      if (!cachedMe?.data) {
        setLoading(true)
      }
      setSyncing(true)
      setSyncNotice(null)

      // Fire profile + bookings conditional sync IN PARALLEL (zero waterfall!)
      const meEtag = forceFull ? null : cachedMe?.etag
      const bookingsEtag = forceFull ? null : cachedBookings?.etag

      const [meOutcome, bookingsOutcome] = await Promise.allSettled([
        professionalRegistrationApi.getMeConditional(meEtag),
        bookingApi.getPractitionerBookingsConditional(bookingsEtag),
      ])

      let resolvedAccountId: string | null = cachedMe?.data?.accountId ?? null

      if (meOutcome.status === 'fulfilled') {
        retryCountRef.current = 0
        const meRes = meOutcome.value
        if (meRes.status === 'not_modified') {
          touchProProfileEtag(meRes.etag)
        } else {
          const data = meRes.data
          if (data.verificationStage === 'draft') {
            reconcileProProfile(data, meRes.etag)
            setRedirecting(true)
            setSyncing(false)
            setLoading(false)
            router.replace('/professional/register')
            return
          }
          const diff = reconcileProProfile(data, meRes.etag)
          resolvedAccountId = diff.value.accountId
          if (!cachedMe?.data || diff.changed) {
            setMe(diff.value)
            setAvailability(normalizeAvail(diff.value.availabilityMode))
          }
        }
      } else {
        const err = meOutcome.reason
        const isAuthFailure = err instanceof ProApiError && (err.status === 401 || err.status === 403)
        if (isAuthFailure) {
          clearProPrivateCache()
          setMe(null)
          setRedirecting(true)
          setSyncing(false)
          setLoading(false)
          router.replace('/professional/login?reason=session_required')
          return
        }

        // Transient cold-start / network error (502/503/504/timeout): DO NOT kick clinician out to login!
        const nextRetry = retryCountRef.current + 1
        retryCountRef.current = nextRetry
        setSyncNotice(
          nextRetry <= 2
            ? 'Server is waking up — retrying live sync automatically…'
            : 'Could not reach the server right now. Showing your last synced workspace.',
        )
        if (nextRetry <= 2) {
          retryTimerRef.current = setTimeout(() => {
            void loadProfile({ forceFull: false })
          }, 4000)
        }
      }

      if (bookingsOutcome.status === 'fulfilled') {
        const bkRes = bookingsOutcome.value
        if (bkRes.status === 'not_modified') {
          touchProBookingsEtag(bkRes.etag)
        } else {
          const diff = reconcileProBookings(bkRes.data.items || [], bkRes.etag, resolvedAccountId)
          if (!cachedBookings?.data || diff.changed) {
            setLiveBookings(diff.value)
          }
        }
      }

      setSyncing(false)
      setLoading(false)
    },
    [router],
  )

  useEffect(() => {
    void loadProfile()
    const unsubscribe = subscribeProCacheEvents({
      onSignedOut: () => {
        setMe(null)
        setRedirecting(true)
        router.replace('/professional/login')
      },
      onProfileUpdated: (profile) => {
        setMe(profile)
        setAvailability(normalizeAvail(profile.availabilityMode))
      },
      onBookingsUpdated: (items) => {
        setLiveBookings(items)
      },
    })
    return () => {
      unsubscribe()
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
    }
  }, [loadProfile, router])

  async function handleLogout() {
    clearProPrivateCache()
    try {
      await professionalRegistrationApi.logout()
    } catch {
      /* ignore */
    }
    router.replace('/professional/login')
  }

  async function handleSavePassword() {
    if (!me) return
    if (me.hasPassword && !currentPassword) {
      setPwMsg({ kind: 'err', text: 'Enter your current password.' })
      return
    }
    if (newPassword.length < 8) {
      setPwMsg({ kind: 'err', text: 'Password must be at least 8 characters long.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ kind: 'err', text: 'New password and confirmation do not match.' })
      return
    }
    setPwSaving(true)
    setPwMsg(null)
    try {
      const res = await professionalRegistrationApi.setMyPassword({
        ...(me.hasPassword ? { currentPassword } : {}),
        newPassword,
        confirmPassword,
      })
      setMe((prev) => (prev ? { ...prev, hasPassword: true, authProvider: 'password' } : prev))
      patchProProfileCache((prev) => ({ ...prev, hasPassword: true, authProvider: 'password' }))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwMsg({ kind: 'ok', text: res.message })
    } catch (e) {
      setPwMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setPwSaving(false)
    }
  }

  async function handleStartSettingsOtpReset() {
    if (!me?.temporaryLoginId) {
      setPwMsg({ kind: 'err', text: 'Temporary Login ID is unavailable for OTP reset.' })
      return
    }
    setSettingsOtpBusy(true)
    setPwMsg(null)
    setSettingsDevOtp('')
    try {
      const res = await professionalRegistrationApi.sendForgotPasswordOtp({
        identifier: me.temporaryLoginId,
      })
      setSettingsOtpTarget(res.maskedTarget)
      setSettingsOtpChannel(res.channel)
      setSettingsOtpNote(
        res.deliveryMode === 'live'
          ? `6-digit OTP sent via ${res.provider.toUpperCase()} to ${res.maskedTarget}.`
          : res.note || `6-digit OTP dispatched to ${res.maskedTarget}.`,
      )
      if (res.devOtp) setSettingsDevOtp(res.devOtp)
      setSettingsOtpDigits(Array(6).fill(''))
      setSettingsOtpStage('otp')
    } catch (e) {
      setPwMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setSettingsOtpBusy(false)
    }
  }

  async function handleVerifySettingsOtp() {
    if (!me?.temporaryLoginId) return
    const code = settingsOtpDigits.join('')
    if (code.length < 6) {
      setPwMsg({ kind: 'err', text: 'Enter all 6 digits.' })
      return
    }
    setSettingsOtpBusy(true)
    setPwMsg(null)
    try {
      const res = await professionalRegistrationApi.verifyForgotPasswordOtp({
        identifier: me.temporaryLoginId,
        code,
        channel: settingsOtpChannel,
      })
      setSettingsResetToken(res.resetToken)
      setNewPassword('')
      setConfirmPassword('')
      setSettingsOtpStage('new_password')
    } catch (e) {
      setSettingsOtpDigits(Array(6).fill(''))
      setPwMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setSettingsOtpBusy(false)
    }
  }

  async function handleCompleteSettingsOtpReset() {
    if (newPassword.length < 8) {
      setPwMsg({ kind: 'err', text: 'Password must be at least 8 characters long.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ kind: 'err', text: 'Passwords do not match.' })
      return
    }
    setSettingsOtpBusy(true)
    setPwMsg(null)
    try {
      await professionalRegistrationApi.completeForgotPassword({
        resetToken: settingsResetToken,
        newPassword,
        confirmPassword,
      })
      setMe((prev) => (prev ? { ...prev, hasPassword: true, authProvider: 'password' } : prev))
      patchProProfileCache((prev) => ({ ...prev, hasPassword: true, authProvider: 'password' }))
      setSettingsOtpStage('idle')
      setSettingsResetToken('')
      setSettingsOtpDigits(Array(6).fill(''))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwMsg({ kind: 'ok', text: 'Password updated via Redis OTP verification. Your session remains active.' })
    } catch (e) {
      setPwMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setSettingsOtpBusy(false)
    }
  }

  async function handleReuploadDoc(
    kind: 'govt_id' | 'degree' | 'license' | 'signature' | 'clinic_proof' | 'supporting_doc',
    file: File | null,
  ) {
    if (!file) return
    setReuploadingKind(kind)
    setStatusMsg(null)
    try {
      await professionalRegistrationApi.uploadDocument(kind, file)
      setStatusMsg({
        kind: 'ok',
        text: `Replacement file uploaded for "${kind.toUpperCase()}" and queued for clinical review.`,
      })
      await loadProfile({ forceFull: true })
    } catch (e) {
      setStatusMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setReuploadingKind(null)
    }
  }

  if (loading && !me) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] text-[#12182D] grid place-items-center px-4">
        <div className="flex flex-col items-center gap-2 text-center text-sm text-[#4F5973]">
          <div className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin text-[#6C5CE7]" />
            <span>{redirecting ? 'Redirecting…' : 'Loading your clinician workspace…'}</span>
          </div>
          {syncNotice && <p className="text-xs text-[#66708A]">{syncNotice}</p>}
        </div>
      </div>
    )
  }

  if (!me) {
    return (
      <div className="min-h-screen bg-[#F7F8FC] text-[#12182D] grid place-items-center px-4">
        <div className="flex flex-col items-center gap-3 text-center text-sm text-[#4F5973]">
          <div className="flex items-center gap-2">
            {redirecting ? <Loader2 className="size-4 animate-spin text-[#6C5CE7]" /> : <AlertCircle className="size-4 text-[#D97706]" />}
            <span>{redirecting ? 'Redirecting to Practitioner Sign-In…' : syncNotice || 'Unable to reach workspace server.'}</span>
          </div>
          {!redirecting && (
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => void loadProfile({ forceFull: true })}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg pb-indigo-pill px-3.5 font-medium text-white"
              >
                <RefreshCw className="size-3.5" /> Retry
              </button>
              <Link
                href="/professional/login"
                className="inline-flex h-9 items-center rounded-lg border border-[#D6DCEB] bg-white px-3.5 font-medium text-[#12182D] hover:bg-[#F4F2FF] no-underline"
              >
                Go to Sign-In
              </Link>
            </div>
          )}
        </div>
      </div>
    )
  }

  const isSuspended = me.accountStatus === 'suspended' || me.accountStatus === 'deactivated'
  const isVerified = me.verificationStage === 'verified' && me.accountStatus === 'active'
  const isRejected = me.verificationStage === 'rejected'
  const isExpiredLicense = me.verificationStage === 'expired_license'
  const isChangesRequested = me.verificationStage === 'changes_requested'
  const isOnboardingCall = me.verificationStage === 'onboarding_call'
  const isInReview = me.verificationStage === 'in_review'
  const provisional = !isVerified
  const latestFeedback = me.reviews.find((r) => r.applicant_feedback)?.applicant_feedback || null
  const currentStageIdx = stageIndexOf(me.verificationStage)

  const hasRejectedDocs = me.documents.some((d) => d.reviewStatus === 'rejected')
  const storedDocsCount = me.documents.filter((d) => d.processingStatus === 'stored').length
  const checklistDone =
    (me.contact.emailVerified ? 1 : 0) +
    (storedDocsCount >= 3 && !hasRejectedDocs ? 1 : 0) +
    (me.applicationId ? 1 : 0) +
    (isVerified ? 1 : 0)

  async function handleAvailabilityChange(value: AvailMode) {
    if (provisional && value === 'available') {
      setStatusMsg({
        kind: 'info',
        text: 'Walk-in Talk Now availability unlocks automatically once your verification is approved.',
      })
      return
    }
    const prev = availability
    setAvailability(value)
    setAvailSaving(true)
    setStatusMsg(null)
    try {
      const res = await professionalRegistrationApi.updateAvailability(value)
      const normalized = normalizeAvail(res.availabilityMode)
      setAvailability(normalized)
      patchProProfileCache((p) => ({ ...p, availabilityMode: normalized }))
      setStatusMsg({
        kind: 'ok',
        text:
          value === 'available'
            ? 'You are now Online for live walk-in matching.'
            : value === 'scheduled_only'
              ? 'Availability saved: Scheduled consultations only.'
              : 'Availability saved: Off duty.',
      })
    } catch (e) {
      setAvailability(prev)
      setStatusMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setAvailSaving(false)
    }
  }

  return (
    <div className="min-h-dvh bg-[#F7F8FC] text-[#12182D] flex">
      {/* Desktop Midnight Navy Sidebar */}
      <aside className="hidden md:flex w-62 shrink-0 flex-col bg-[#11172B] text-white border-r border-white/[0.08] sticky top-0 h-dvh px-3.5 py-5">
        <Link href="/professional/dashboard" className="flex items-center gap-2.5 px-1.5 text-white no-underline">
          <img src="/psycbridge-logo.png" alt="psycBridge" width={34} height={34} className="size-8.5 shrink-0 rounded-xl object-cover ring-1 ring-white/15" />
          <span className="min-w-0">
            <strong className="block text-sm font-semibold tracking-tight leading-tight text-white">psycBridge</strong>
            <span className="block truncate text-[11px] text-[#8E9AB8]">Clinician Workspace</span>
          </span>
        </Link>

        {/* Compact Portal Switcher Pill */}
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-white/[0.04] p-1 text-[11.5px] font-medium">
          <Link
            href="/seeker"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[#9BA6C5] hover:bg-white/[0.06] hover:text-white transition-colors no-underline"
          >
            <Users className="size-3.5" /> Client
          </Link>
          <span className="inline-flex items-center justify-center gap-1.5 rounded-lg pb-indigo-pill py-1.5 text-white font-semibold">
            <ShieldCheck className="size-3.5" /> Clinician
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="mt-5 flex-1 space-y-1" aria-label="Clinician workspace navigation">
          <button
            type="button"
            onClick={() => {
              setActiveTab('workspace')
              setSettingsOtpStage('idle')
              setPwMsg(null)
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
              activeTab === 'workspace'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Calendar className="size-4 shrink-0" />
            <span className="flex-1 text-left">Workspace</span>
            {liveBookings.length > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 font-pro-mono text-[10px] font-semibold ${
                  activeTab === 'workspace' ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-[#C5CEE6]'
                }`}
              >
                {liveBookings.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('settings')
              setPwMsg(null)
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
              activeTab === 'settings'
                ? 'pb-indigo-pill text-white font-semibold'
                : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Settings className="size-4 shrink-0" />
            <span className="flex-1 text-left">Settings &amp; Security</span>
            {me.hasPassword === false && activeTab !== 'settings' && (
              <span title="Password not set yet" className="size-2 rounded-full bg-[#F59E0B]" />
            )}
          </button>
        </nav>

        {/* Bottom Verification Status Card */}
        <div className="mt-4">
          <div className="rounded-xl border border-white/[0.09] bg-white/[0.04] p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-white">
              <ShieldCheck className={`size-3.5 ${isVerified ? 'text-[#34D399]' : 'text-[#9B8FFA]'}`} />
              {isVerified ? 'Live Verified' : 'Confidential Care'}
            </p>
            <p className="mt-1 truncate text-[11px] text-[#C5CEE6] font-medium">{me.profile.fullLegalName}</p>
            <p className="mt-0.5 font-pro-mono text-[10.5px] text-[#9BA6C5]">
              {me.temporaryLoginId || me.applicationId || 'Pending ID'}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#8E9AB8]">
              MHCA 2017 &amp; DPDP encrypted clinical workspace.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Shell: Midnight Navy Topbar + Clean Light Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#141B33] text-white">
        <div className="mx-auto flex min-h-14 sm:min-h-15 max-w-6xl items-center justify-between gap-2.5 px-3.5 sm:px-6 py-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link href="/professional/dashboard" className="flex md:hidden min-h-10 items-center gap-2 text-white no-underline min-w-0">
              <img src="/psycbridge-logo.png" alt="psycBridge" width={32} height={32} className="size-8 shrink-0 rounded-xl object-cover ring-1 ring-white/15" />
              <span className="min-w-0">
                <strong className="block text-sm font-semibold leading-tight">psycBridge</strong>
                <span className="hidden min-[360px]:block truncate text-[11px] text-[#9BA6C5]">Clinician Workspace</span>
              </span>
            </Link>
            <div className="hidden md:block min-w-0">
              <strong className="block truncate text-[13.5px] font-semibold text-white">
                {activeTab === 'settings' ? 'Settings & Sign-In Security' : 'Clinician Workspace & Consultations'}
              </strong>
              <span className="block truncate text-[11px] text-[#9BA6C5]">
                {isVerified ? 'Verified & Live · Consultations unlocked' : `Stage: ${me.verificationStage.replace(/_/g, ' ')}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => void loadProfile({ forceFull: true })}
              className="hidden md:inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 font-medium text-[#D6DDF0] hover:bg-white/[0.12] hover:text-white"
            >
              <RefreshCw className={`size-3.5 ${loading || syncing ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <select
              aria-label="Availability status"
              disabled={availSaving || isSuspended || isRejected}
              value={availability}
              onChange={(e) => void handleAvailabilityChange(e.target.value as AvailMode)}
              className="hidden md:block h-9 rounded-xl border border-white/15 bg-[#1B2446] px-3 text-xs font-medium text-white outline-none focus:border-[#7A6CF6] disabled:opacity-50"
            >
              <option value="scheduled_only" className="bg-[#141B33] text-white">Scheduled Only</option>
              <option value="available" className="bg-[#141B33] text-white">Available for Walk-Ins{provisional ? ' (Verified only)' : ''}</option>
              <option value="offline" className="bg-[#141B33] text-white">Off Duty</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setActiveTab((prev) => (prev === 'settings' ? 'workspace' : 'settings'))
                setPwMsg(null)
              }}
              aria-pressed={activeTab === 'settings'}
              className={`relative inline-flex md:hidden min-h-9.5 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 font-medium transition-colors ${
                activeTab === 'settings'
                  ? 'border-[#7A6CF6] pb-indigo-pill text-white'
                  : 'border-white/15 bg-white/[0.06] text-[#D6DDF0] hover:bg-white/[0.12]'
              }`}
            >
              <Settings className="size-3.5 shrink-0" />
              <span>Settings</span>
              {me.hasPassword === false && activeTab !== 'settings' && (
                <span title="Password not set yet" className="size-1.5 rounded-full bg-[#F59E0B]" />
              )}
            </button>
            <button
              type="button"
              aria-label="Sign out"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-9.5 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.06] px-2.5 sm:px-3 font-medium text-[#D6DDF0] hover:bg-white/[0.12] hover:text-white"
            >
              <LogOut className="size-3.5 shrink-0" /> <span className="hidden min-[360px]:inline">Sign out</span>
            </button>
          </div>
        </div>

        {/* Mobile Secondary Toolbar (Availability + Refresh) */}
        <div className="flex items-center gap-2 border-t border-white/[0.08] bg-[#18203B] px-3.5 py-2 md:hidden">
          <select
            aria-label="Mobile availability status"
            disabled={availSaving || isSuspended || isRejected}
            value={availability}
            onChange={(e) => void handleAvailabilityChange(e.target.value as AvailMode)}
            className="h-10 min-w-0 flex-1 rounded-xl border border-white/15 bg-[#12182D] px-2.5 text-xs font-medium text-white outline-none disabled:opacity-50"
          >
            <option value="scheduled_only" className="bg-[#141B33] text-white">Scheduled Only</option>
            <option value="available" className="bg-[#141B33] text-white">Available for Walk-Ins{provisional ? ' (Verified only)' : ''}</option>
            <option value="offline" className="bg-[#141B33] text-white">Off Duty</option>
          </select>
          <button
            type="button"
            onClick={() => void loadProfile({ forceFull: true })}
            aria-label="Refresh status"
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-medium text-[#D6DDF0] hover:bg-white/[0.12]"
          >
            <RefreshCw className={`size-3.5 ${loading || syncing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </header>

      {syncNotice && (
        <div className="border-b border-[#E5E8F2] bg-[#F1EEFF] px-4 py-2 text-xs text-[#4334B3]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              {syncing ? <Loader2 className="size-3.5 animate-spin shrink-0" /> : <AlertCircle className="size-3.5 shrink-0" />}
              <span>{syncNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadProfile({ forceFull: true })}
              className="font-semibold underline hover:text-[#12182D]"
            >
              Retry now
            </button>
          </div>
        </div>
      )}

      {/* Live Status Banner from PostgreSQL */}
      {isVerified ? (
        <div className="border-b border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs text-[#065F46]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0 text-[#059669]" />
              <span>
                <strong>Verified &amp; Active Clinician ({me.temporaryLoginId || me.applicationId}):</strong> Your
                credentials are verified. Live consultations, Talk Now matching, public directory listing, referrals,
                and payouts are unlocked.
              </span>
            </span>
            <span className="font-pro-mono font-semibold text-[#059669]">STATUS: LIVE VERIFIED</span>
          </div>
        </div>
      ) : isRejected ? (
        <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#B91C1C]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <XCircle className="size-4 shrink-0" />
              <span>
                <strong>Application Declined ({me.applicationId}):</strong>{' '}
                {latestFeedback || 'Contact support@psycbridge.in for details.'}
              </span>
            </span>
            <span className="font-pro-mono font-semibold">STATUS: DECLINED</span>
          </div>
        </div>
      ) : isSuspended ? (
        <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Ban className="size-4 shrink-0" />
              <span>
                <strong>Account Suspended ({me.applicationId || me.temporaryLoginId}):</strong>{' '}
                {latestFeedback || 'Your account is temporarily suspended. Contact support@psycbridge.in.'}
              </span>
            </span>
            <span className="font-pro-mono font-semibold uppercase">STATUS: {me.accountStatus}</span>
          </div>
        </div>
      ) : isExpiredLicense ? (
        <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" />
              <span>
                <strong>License Renewal Required:</strong> Upload your renewed council certificate below to restore live
                directory status.
              </span>
            </span>
            <span className="font-pro-mono font-semibold">EXPIRED LICENSE</span>
          </div>
        </div>
      ) : isChangesRequested ? (
        <div className="border-b border-[#FED7AA] bg-[#FFF7ED] px-4 py-2.5 text-xs text-[#C2410C]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" />
              <span>
                <strong>Changes Requested ({me.applicationId}):</strong>{' '}
                {latestFeedback || 'Please update your documents or credentials and resubmit.'}
              </span>
            </span>
            <Link href="/professional/register" className="font-semibold underline text-[#C2410C]">
              Update &amp; Resubmit Application →
            </Link>
          </div>
        </div>
      ) : isOnboardingCall ? (
        <div className="border-b border-[#DDD6FE] bg-[#F5F3FF] px-4 py-2.5 text-xs text-[#5B21B6]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CalendarClock className="size-4 shrink-0 text-[#6D28D9]" />
              <span>
                <strong>Clinical Onboarding Call Scheduled ({me.applicationId}):</strong>{' '}
                {latestFeedback || 'Check your registered email for your 15-minute clinical onboarding call details.'}
              </span>
            </span>
            <span className="font-pro-mono font-semibold">ONBOARDING CALL</span>
          </div>
        </div>
      ) : isInReview ? (
        <div className="border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Clock3 className="size-4 shrink-0 text-[#D97706]" />
              <span>
                <strong>Under Clinical Review ({me.temporaryLoginId || me.applicationId}):</strong> Our Clinical Quality
                Board is verifying your documents and statutory registry record.
              </span>
            </span>
            <span className="font-pro-mono font-semibold">IN REVIEW</span>
          </div>
        </div>
      ) : (
        <div className="border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Provisional Setup Mode ({me.temporaryLoginId || 'Pending'}):</strong> Your application is queued
              for Clinical Quality Board review (typically 24–48 business hours). We will email you on approval.
            </span>
            <span className="font-pro-mono font-semibold uppercase">{me.verificationStage}</span>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {activeTab === 'settings' ? (
          <div className="mx-auto max-w-2xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                  Account Settings
                </p>
                <h1 className="mt-0.5 text-xl font-bold text-[#12182D]">
                  Settings &amp; Sign-In Security
                </h1>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('workspace')
                  setSettingsOtpStage('idle')
                  setPwMsg(null)
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs font-medium text-[#12182D] hover:bg-[#F4F2FF]"
              >
                <ArrowLeft className="size-3.5" /> Back to Workspace
              </button>
            </div>

            {/* Account Summary */}
            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <h2 className="text-sm font-semibold text-[#12182D]">Practitioner Account</h2>
              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3">
                  <span className="block text-[11px] text-[#66708A]">Name</span>
                  <strong className="mt-0.5 block text-sm font-semibold text-[#12182D]">
                    {me.profile.fullLegalName}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3">
                  <span className="block text-[11px] text-[#66708A]">Temporary Login ID</span>
                  <strong className="font-pro-mono mt-0.5 block text-sm font-semibold text-[#5243C2]">
                    {me.temporaryLoginId || 'Pending'}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3">
                  <span className="block text-[11px] text-[#66708A]">Registered Email</span>
                  <strong className="mt-0.5 block text-sm font-medium text-[#12182D]">
                    {me.contact.maskedEmail || '—'}
                  </strong>
                </div>
                <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3">
                  <span className="block text-[11px] text-[#66708A]">Sign-In Password</span>
                  {me.hasPassword ? (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                      <CheckCircle2 className="size-3" /> Password set
                    </span>
                  ) : (
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#FFFBEB] border border-[#FDE68A] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
                      <KeyRound className="size-3" /> Not set (OTP only)
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Set / Change Password Section */}
            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 space-y-4 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="flex items-start justify-between gap-3 border-b border-[#E5E8F2] pb-4">
                <div className="flex items-start gap-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#141A33] text-white">
                    <Lock className="size-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#12182D]">
                      {me.hasPassword ? 'Change Password' : 'Set Password'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#4F5973]">
                      {me.hasPassword
                        ? 'Update your sign-in password. Password sign-in is the default on the practitioner portal; OTP sign-in remains available anytime.'
                        : 'Add a password so you can sign in with Password (default) or OTP on future visits. Your automatic sign-in session stays active.'}
                    </p>
                  </div>
                </div>
              </div>

              {pwMsg && (
                <div
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                    pwMsg.kind === 'ok'
                      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  {pwMsg.kind === 'ok' ? (
                    <CheckCircle2 className="size-4 shrink-0" />
                  ) : (
                    <AlertCircle className="size-4 shrink-0" />
                  )}
                  <span>{pwMsg.text}</span>
                </div>
              )}

              {settingsOtpStage === 'otp' ? (
                <div className="space-y-4 rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-4">
                  <p className="text-xs text-[#3B4461]">
                    Enter the 6-digit OTP sent to <strong>{settingsOtpTarget}</strong> to verify via Redis and reset your password.
                  </p>
                  {settingsOtpNote && <p className="text-[11px] text-[#5243C2]">{settingsOtpNote}</p>}
                  {settingsDevOtp && (
                    <p className="text-xs text-[#3B4461]">
                      Local dev code: <strong className="font-pro-mono">{settingsDevOtp}</strong>
                    </p>
                  )}
                  <OtpBoxes
                    digits={settingsOtpDigits}
                    setDigits={setSettingsOtpDigits}
                    invalid={pwMsg?.kind === 'err' && settingsOtpDigits.join('').length === 6}
                  />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={settingsOtpBusy || settingsOtpDigits.join('').length < 6}
                      onClick={() => void handleVerifySettingsOtp()}
                      className="inline-flex h-9.5 items-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {settingsOtpBusy ? 'Verifying…' : 'Verify OTP'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOtpStage('idle')
                        setPwMsg(null)
                      }}
                      className="inline-flex h-9.5 items-center rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs font-medium text-[#4F5973] hover:text-[#12182D]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : settingsOtpStage === 'new_password' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleCompleteSettingsOtpReset()
                  }}
                  className="space-y-4 rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-4"
                >
                  <p className="text-xs font-medium text-[#065F46]">
                    OTP verified for {settingsOtpTarget}. Enter your new password below.
                  </p>
                  <div>
                    <label htmlFor="settings-otp-new-pw" className="mb-1 block text-xs font-medium text-[#2A324D]">
                      New Password
                    </label>
                    <input
                      id="settings-otp-new-pw"
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="h-10.5 w-full rounded-xl border border-[#D6DCEB] bg-white px-3 text-sm text-[#12182D] outline-none focus:border-[#6C5CE7]"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-otp-confirm-pw" className="mb-1 block text-xs font-medium text-[#2A324D]">
                      Confirm New Password
                    </label>
                    <input
                      id="settings-otp-confirm-pw"
                      type={showPasswords ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="h-10.5 w-full rounded-xl border border-[#D6DCEB] bg-white px-3 text-sm text-[#12182D] outline-none focus:border-[#6C5CE7]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={settingsOtpBusy || newPassword.length < 8 || confirmPassword.length < 8}
                      className="inline-flex h-9.5 items-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {settingsOtpBusy ? 'Saving…' : 'Save New Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOtpStage('idle')
                        setPwMsg(null)
                      }}
                      className="inline-flex h-9.5 items-center rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs font-medium text-[#4F5973] hover:text-[#12182D]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleSavePassword()
                  }}
                  className="space-y-4"
                >
                  {me.hasPassword && (
                    <div>
                      <label htmlFor="settings-current-pw" className="mb-1.5 block text-xs font-medium text-[#2A324D]">
                        Current Password
                      </label>
                      <div className="flex h-10.5 items-center gap-2 rounded-xl border border-[#D6DCEB] bg-white px-3 focus-within:border-[#6C5CE7]">
                        <input
                          id="settings-current-pw"
                          type={showPasswords ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Enter your current password"
                          className="h-full w-full bg-transparent text-sm text-[#12182D] outline-none placeholder:text-[#7A84A0]"
                        />
                        <button
                          type="button"
                          aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                          onClick={() => setShowPasswords((v) => !v)}
                          className="text-[#66708A] hover:text-[#12182D]"
                        >
                          {showPasswords ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="settings-new-pw" className="mb-1.5 block text-xs font-medium text-[#2A324D]">
                        New Password
                      </label>
                      <div className="flex h-10.5 items-center gap-2 rounded-xl border border-[#D6DCEB] bg-white px-3 focus-within:border-[#6C5CE7]">
                        <input
                          id="settings-new-pw"
                          type={showPasswords ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimum 8 characters"
                          className="h-full w-full bg-transparent text-sm text-[#12182D] outline-none placeholder:text-[#7A84A0]"
                        />
                        {!me.hasPassword && (
                          <button
                            type="button"
                            aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                            onClick={() => setShowPasswords((v) => !v)}
                            className="text-[#66708A] hover:text-[#12182D]"
                          >
                            {showPasswords ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="settings-confirm-pw" className="mb-1.5 block text-xs font-medium text-[#2A324D]">
                        Confirm Password
                      </label>
                      <input
                        id="settings-confirm-pw"
                        type={showPasswords ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="h-10.5 w-full rounded-xl border border-[#D6DCEB] bg-white px-3 text-sm text-[#12182D] outline-none placeholder:text-[#7A84A0] focus:border-[#6C5CE7]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={pwSaving || newPassword.length < 8 || confirmPassword.length < 8}
                      className="inline-flex h-10 items-center gap-2 rounded-xl pb-indigo-pill px-5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Lock className="size-3.5" />
                      {pwSaving
                        ? 'Saving…'
                        : me.hasPassword
                          ? 'Update Password'
                          : 'Set Password'}
                    </button>

                    {me.hasPassword && me.temporaryLoginId && (
                      <button
                        type="button"
                        disabled={settingsOtpBusy}
                        onClick={() => void handleStartSettingsOtpReset()}
                        className="text-xs font-semibold text-[#5243C2] hover:underline disabled:opacity-50"
                      >
                        {settingsOtpBusy ? 'Sending OTP…' : 'Forgot current password? Reset via OTP'}
                      </button>
                    )}
                  </div>
                </form>
              )}
            </section>
          </div>
        ) : (
        <>
        {statusMsg && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
              statusMsg.kind === 'ok'
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                : statusMsg.kind === 'err'
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                  : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
            }`}
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Signature Dark Midnight Navy Clinician Hero Banner */}
        <div className="pb-navy-hero flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#232D52] p-5 sm:p-6 text-white shadow-[0_14px_34px_rgba(16,22,43,0.14)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">{me.profile.fullLegalName}</h1>
              {me.profile.practitionerTier === 'psychologist_gold' ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FCD34D]/50 bg-[#FEF3C7]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#FDE68A]">
                  <Crown className="size-3" /> Psychologist Gold / Premium
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#D6DDF0]">
                  Psychologist
                </span>
              )}
              {me.temporaryLoginId && (
                <span className="font-pro-mono rounded-lg bg-[#7A6CF6]/20 border border-[#7A6CF6]/40 px-2 py-0.5 text-xs font-medium text-[#D8D3FF]">
                  {me.temporaryLoginId}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm text-[#C5CEE6]">
              {me.profile.category || 'Practitioner'}
              {me.credentials?.highestQualification ? ` · ${me.credentials.highestQualification}` : ''}
              {me.credentials?.licenseNumber ? ` · ${me.credentials.statutoryGroup} #${me.credentials.licenseNumber}` : ''}
            </p>
            <p className="mt-1 text-xs text-[#9BA6C5]">
              {me.profile.city}, {me.profile.state} · Languages: {me.profile.languages.join(', ') || '—'} · Email:{' '}
              {me.contact.maskedEmail} {me.contact.emailVerified ? '(Verified ✓)' : '(Unverified)'}
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
            <div className="rounded-xl border border-white/12 bg-white/[0.06] px-4 py-2.5 text-center">
              <span className="block text-[11px] text-[#9BA6C5]">Session Fee</span>
              <strong className="font-pro-mono text-base font-bold text-white">
                ₹{me.profile.sessionFeeInr ?? 0}
              </strong>
            </div>
            <div className="rounded-xl border border-white/12 bg-white/[0.06] px-4 py-2.5 text-center">
              <span className="block text-[11px] text-[#9BA6C5]">KYC Docs</span>
              <strong className="font-pro-mono text-base font-bold text-[#B8B0FF]">{storedDocsCount}</strong>
            </div>
          </div>
        </div>

        {/* Verification Progress Stepper */}
        {!isRejected && !isSuspended && (
          <section className="rounded-2xl border border-[#E5E8F2] bg-white px-5 py-4 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#66708A]">
                Verification Workflow Progress
              </h2>
              <span className="font-pro-mono text-[11px] text-[#5243C2] font-medium">
                {me.applicationId || 'Pending ID'}
              </span>
            </div>
            <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {WORKFLOW_STAGES.map((st, idx) => {
                const done = currentStageIdx > idx || (isVerified && idx === 3)
                const active = currentStageIdx === idx && !done
                return (
                  <li
                    key={st.key}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
                      done
                        ? 'border-[#A7F3D0] bg-[#ECFDF5]/70 text-[#065F46]'
                        : active
                          ? 'border-2 border-[#7A6CF6] bg-[#F7F5FF] text-[#12182D] font-semibold'
                          : 'border-[#E5E8F2] bg-[#FAFBFD] text-[#66708A]'
                    }`}
                  >
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                        done
                          ? 'bg-[#059669] text-white'
                          : active
                            ? 'bg-[#141A33] text-white'
                            : 'bg-[#E5E8F2] text-[#4F5973]'
                      }`}
                    >
                      {done ? '✓' : idx + 1}
                    </span>
                    <span>{st.label}</span>
                  </li>
                )
              })}
            </ol>
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left Column */}
          <div className="lg:col-span-7 space-y-6">
            <section className="rounded-2xl border border-[#E5E8F2] bg-white overflow-hidden shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="flex items-center justify-between border-b border-[#E5E8F2] px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-lg bg-[#141A33] text-white">
                    <Calendar className="size-4" />
                  </span>
                  <h2 className="text-sm font-semibold text-[#12182D]">Consultations &amp; Live Routing</h2>
                </div>
                <span className="rounded-full bg-[#F1EEFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#5243C2]">
                  {isVerified ? 'Live enabled' : 'Sandbox mode'}
                </span>
              </div>

              <div className="divide-y divide-[#ECEFF7]">
                {liveBookings.length > 0 ? (
                  liveBookings.map((bk) => (
                    <div key={bk.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                      <div className="flex items-start gap-3">
                        <span className="font-pro-mono rounded-lg border border-[#E5E8F2] bg-[#FAFBFD] px-2.5 py-1 text-xs font-semibold text-[#12182D]">
                          {new Date(bk.scheduledStartAt).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                        <div>
                          <strong className="block text-sm font-medium text-[#12182D]">
                            {bk.seekerAlias} · {bk.serviceModeLabel}
                            {bk.isPremiumService ? ' (Premium)' : ''}
                          </strong>
                          <span className="text-xs text-[#66708A]">
                            Status: {bk.status} · Fee: ₹{bk.totalFeeInr.toLocaleString('en-IN')}
                          </span>
                          {bk.serviceMode === 'at_home' && bk.homeVisitAddress && (
                            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-[#B45309]">
                              <Home className="size-3" /> {bk.homeVisitAddress}, {bk.homeCity} {bk.homePincode}
                            </span>
                          )}
                        </div>
                      </div>
                      {bk.serviceMode === 'online' && bk.status === 'confirmed' && bk.videoCallPath ? (
                        <Link
                          href={bk.videoCallPath}
                          className="inline-flex h-8.5 items-center gap-1.5 rounded-xl pb-indigo-pill px-3 text-xs font-semibold text-white no-underline"
                        >
                          <Video className="size-3.5" /> Join Video Call <ExternalLink className="size-3" />
                        </Link>
                      ) : (
                        <span className="font-pro-mono rounded-lg bg-[#F1EEFF] px-2.5 py-1 text-[11px] font-semibold uppercase text-[#5243C2]">
                          {bk.status.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                  ))
                ) : (
                  SAMPLE_SLOTS.map((a) => (
                    <div key={a.time} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-pro-mono shrink-0 rounded-lg border border-[#E5E8F2] bg-[#FAFBFD] px-2.5 py-1 text-xs font-semibold text-[#12182D]">
                          {a.time}
                        </span>
                        <div className="min-w-0">
                          <strong className="block text-sm font-medium text-[#12182D]">{a.name}</strong>
                          <span className="text-xs text-[#66708A]">{a.detail}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={provisional}
                        onClick={() =>
                          setStatusMsg({ kind: 'ok', text: `Encrypted consultation room ready for ${a.time}.` })
                        }
                        className="inline-flex min-h-10 w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-3.5 text-xs font-medium text-white disabled:bg-none disabled:bg-[#E5E8F2] disabled:text-[#66708A] disabled:shadow-none"
                      >
                        <Video className="size-3.5" />
                        {provisional ? 'Locked' : 'Open Room'}
                      </button>
                    </div>
                  ))
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAFBFD] px-4 sm:px-5 py-3.5">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <span className="font-pro-mono shrink-0 rounded-lg border border-[#D6DCEB] bg-white px-2 py-1 text-[11px] font-semibold text-[#12182D]">
                      TALK NOW
                    </span>
                    <div className="min-w-0">
                      <strong className="block text-sm font-medium text-[#12182D]">Walk-in distress matching pool</strong>
                      <span className="text-xs text-[#66708A]">
                        {provisional
                          ? 'Locked until Clinical Quality Board approves your credentials'
                          : availability === 'available'
                            ? 'Online — visible for incoming walk-in seekers'
                            : 'Ready — click Go Online to enter walk-in routing'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={provisional || availSaving}
                    onClick={() =>
                      void handleAvailabilityChange(availability === 'available' ? 'scheduled_only' : 'available')
                    }
                    className={`min-h-10 w-full sm:w-auto shrink-0 rounded-xl border px-3.5 text-xs font-medium disabled:opacity-50 ${
                      availability === 'available' && !provisional
                        ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]'
                        : 'border-[#D6DCEB] bg-white text-[#12182D] hover:bg-[#F4F2FF]'
                    }`}
                  >
                    {provisional ? 'Locked' : availability === 'available' ? 'Online ✓ (Pause)' : 'Go Online'}
                  </button>
                </div>
              </div>
            </section>

            {/* Sandbox / Encrypted SOAP Notes */}
            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-lg bg-[#F1EEFF] text-[#6354DC]">
                    <ClipboardList className="size-4" />
                  </span>
                  <h2 className="text-sm font-semibold text-[#12182D]">
                    Clinical SOAP Note {provisional ? '(Sandbox Template)' : '(Active Workspace)'}
                  </h2>
                </div>
              </div>
              <textarea
                rows={4}
                value={soapNote}
                onChange={(e) => setSoapNote(e.target.value)}
                className="w-full rounded-xl border border-[#D6DCEB] bg-[#FAFBFD] p-3 text-xs leading-relaxed text-[#12182D] outline-none focus:border-[#6C5CE7] focus:bg-white"
              />
            </section>
          </div>

          {/* Right Column */}
          <aside className="lg:col-span-5 space-y-6">
            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <div className="flex items-center justify-between border-b border-[#E5E8F2] pb-3">
                <h2 className="text-sm font-semibold text-[#12182D]">Verification Checklist</h2>
                <span className="font-pro-mono text-xs font-semibold text-[#5243C2]">
                  {checklistDone} / 4
                </span>
              </div>
              <ul className="space-y-2.5 text-xs text-[#3B4461]">
                <li className="flex items-center gap-2">
                  {me.contact.emailVerified ? (
                    <CheckCircle2 className="size-4 text-[#059669]" />
                  ) : (
                    <AlertCircle className="size-4 text-[#D97706]" />
                  )}
                  Email {me.contact.emailVerified ? 'verified via live OTP / link' : 'not yet verified'}
                </li>
                <li className="flex items-center gap-2">
                  {storedDocsCount >= 3 && !hasRejectedDocs ? (
                    <CheckCircle2 className="size-4 text-[#059669]" />
                  ) : (
                    <AlertTriangle className="size-4 text-[#C2410C]" />
                  )}
                  {storedDocsCount} KYC document(s) stored in private vault
                  {hasRejectedDocs ? ' (action needed on rejected doc)' : ''}
                </li>
                <li className="flex items-center gap-2">
                  {me.applicationId ? (
                    <CheckCircle2 className="size-4 text-[#059669]" />
                  ) : (
                    <Lock className="size-4 text-[#66708A]" />
                  )}
                  MHCA 2017 &amp; DPDP 2023 declarations signed
                </li>
                <li className="flex items-center gap-2">
                  {isVerified ? (
                    <ShieldCheck className="size-4 text-[#059669]" />
                  ) : isRejected || isSuspended ? (
                    <XCircle className="size-4 text-[#DC2626]" />
                  ) : (
                    <Lock className="size-4 text-[#B45309]" />
                  )}
                  Clinical Quality Board ({isVerified ? 'Approved ✓' : me.verificationStage})
                </li>
              </ul>
            </section>

            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <h2 className="text-sm font-semibold text-[#12182D]">Stored KYC Documents</h2>
              {me.documents.length === 0 ? (
                <p className="text-xs text-[#66708A]">No documents uploaded yet.</p>
              ) : (
                <div className="divide-y divide-[#ECEFF7] text-xs">
                  {me.documents.map((d) => (
                    <div key={d.id} className="py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <FileText className="size-3.5 shrink-0 text-[#6C5CE7]" />
                          <span className="truncate text-[#3B4461]">
                            <strong className="uppercase font-pro-mono text-[11px]">{d.kind}</strong> · {d.originalFilename}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            d.reviewStatus === 'approved'
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : d.reviewStatus === 'rejected'
                                ? 'bg-[#FEF2F2] text-[#B91C1C]'
                                : 'bg-[#F1EEFF] text-[#5243C2]'
                          }`}
                        >
                          {d.reviewStatus}
                        </span>
                      </div>
                      {d.reviewStatus === 'rejected' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] text-[#991B1B]">
                          <span>{d.rejectionNote || 'Document rejected — upload a clearer replacement.'}</span>
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#D6DCEB] bg-white px-2 py-0.5 font-medium text-[#12182D] hover:bg-[#FAFBFD]">
                            <UploadCloud className="size-3 text-[#6C5CE7]" />
                            {reuploadingKind === d.kind ? 'Uploading…' : 'Re-upload'}
                            <input
                              type="file"
                              accept={d.kind === 'signature' ? 'image/png,image/jpeg' : '.pdf,image/png,image/jpeg'}
                              className="hidden"
                              onChange={(e) => {
                                void handleReuploadDoc(d.kind, e.target.files?.[0] ?? null)
                                e.target.value = ''
                              }}
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
              <h2 className="text-sm font-semibold text-[#12182D]">Unlocked Capabilities</h2>
              <div className="divide-y divide-[#ECEFF7] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-[#3B4461]">
                    <Users className="size-4 text-[#6C5CE7]" /> Public Directory &amp; Circle Referrals
                  </span>
                  <span className={provisional ? 'text-[#B45309] font-medium' : 'text-[#059669] font-semibold'}>
                    {provisional ? 'Locked' : 'Active'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="flex items-center gap-2 text-[#3B4461]">
                    <Wallet className="size-4 text-[#6C5CE7]" /> UPI / Bank Payouts
                  </span>
                  <span className={provisional ? 'text-[#B45309] font-medium' : 'text-[#059669] font-semibold'}>
                    {provisional ? 'Locked' : 'Enabled'}
                  </span>
                </div>
              </div>
            </section>
          </aside>
        </div>
        </>
        )}
      </main>
      </div>
    </div>
  )
}
