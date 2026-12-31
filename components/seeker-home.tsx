'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Headphones,
  HeartHandshake,
  Home,
  LockKeyhole,
  LogOut,
  MessageCircle,
  Pencil,
  PhoneCall,
  Play,
  ShieldCheck,
  Sparkles,
  UserRound,
  Video,
  Wind,
} from 'lucide-react'
import BookingFlow from '@/components/booking-flow'
import PaymentCheckoutModal from '@/components/payment-checkout-modal'
import { api, friendlyJoinError, getDeviceUuid } from '@/lib/api'
import {
  bookingApi,
  BookingApiError,
  type BookingItem,
  type PaymentOrder,
  type PaymentVerifyResult,
  type TalkAnonymouslyPlan,
} from '@/lib/booking-api'
import {
  getOAuthErrorMessage,
  resolveSeekerAvatarUrl,
  seekerApi,
  SeekerApiError,
  type SeekerProfile,
} from '@/lib/seeker-api'
import {
  clearSeekerPrivateCache,
  patchSeekerProfileCache,
  readPaymentConfigCache,
  readSeekerBookingsCache,
  readSeekerPrefsCache,
  readSeekerProfileCache,
  reconcilePaymentConfig,
  reconcileSeekerBookings,
  reconcileSeekerProfile,
  subscribeSeekerCacheEvents,
  touchPaymentConfigEtag,
  touchSeekerBookingsEtag,
  touchSeekerProfileEtag,
  upsertSeekerBookingCache,
  writeSeekerPrefsCache,
} from '@/lib/seeker-local-cache'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

type PortalView = 'home' | 'book' | 'sessions' | 'resources'
type Step = 'idle' | 'joining' | 'triage' | 'queued' | 'sos' | 'chat' | 'done'

interface Msg {
  id?: string
  sender: string
  body: string
  created_at?: string
}

interface PastSession {
  id: string
  alias: string
  lang: 'hi' | 'en'
  endedAt: string
  helped?: boolean
}

const SOS_FALLBACK = [
  { name: 'Tele-MANAS (24x7 National Helpline)', phone: '14416' },
  { name: 'KIRAN Mental Health Helpline', phone: '1800-599-0019' },
]

const resources = [
  { title: '4-7-8 breathing grounding routine', meta: 'Guided pause · 4 min' },
  { title: 'Settling racing thoughts at night', meta: 'Audio · 8 min' },
  { title: 'Preparing for your first conversation', meta: 'Reflection · 3 min' },
]

export default function SeekerHome() {
  const [view, setView] = useState<PortalView>('home')
  const [step, setStep] = useState<Step>('idle')
  const [err, setErr] = useState('')
  const [lang, setLang] = useState<'hi' | 'en'>('hi')
  const [caseId, setCaseId] = useState<string | null>(null)
  const [alias, setAlias] = useState('QuietPine')
  const [position, setPosition] = useState(0)
  const [etaMin, setEtaMin] = useState(0)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [helplines, setHelplines] = useState<{ name: string; phone: string }[]>([])
  const [messages, setMessages] = useState<Msg[]>([])
  const [draft, setDraft] = useState('')
  const [voteMsg, setVoteMsg] = useState('')
  const [voted, setVoted] = useState(false)
  const [pastSessions, setPastSessions] = useState<PastSession[]>([])
  const [checkinNote, setCheckinNote] = useState('')
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [seeker, setSeeker] = useState<SeekerProfile | null>(null)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [authBanner, setAuthBanner] = useState('')
  const [editingAlias, setEditingAlias] = useState(false)
  const [aliasInput, setAliasInput] = useState('')
  const [savingAlias, setSavingAlias] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [bookings, setBookings] = useState<BookingItem[]>([])
  const [copiedBookingId, setCopiedBookingId] = useState<string | null>(null)
  const [talkPlans, setTalkPlans] = useState<TalkAnonymouslyPlan[]>([])
  const [activeTalkDurationMin, setActiveTalkDurationMin] = useState(10)
  const [activePaidPassLabel, setActivePaidPassLabel] = useState<string | null>(null)
  const [talkPayOrder, setTalkPayOrder] = useState<PaymentOrder | null>(null)
  const [talkPayPlan, setTalkPayPlan] = useState<TalkAnonymouslyPlan | null>(null)
  const [talkPayModalOpen, setTalkPayModalOpen] = useState(false)
  const [creatingTalkOrder, setCreatingTalkOrder] = useState<string | null>(null)
  const [repayBooking, setRepayBooking] = useState<BookingItem | null>(null)
  const [repayOrder, setRepayOrder] = useState<PaymentOrder | null>(null)
  const [isStandalone, setIsStandalone] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)

  const inFlow = step !== 'idle'

  function selectView(next: PortalView) {
    setView(next)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (next === 'home') url.searchParams.delete('tab')
      else url.searchParams.set('tab', next)
      window.history.replaceState({}, '', url.pathname + url.search)
    }
  }

  function selectLang(next: 'hi' | 'en') {
    setLang(next)
    writeSeekerPrefsCache({ lang: next })
  }

  // Pre-paint hydration from local cache so reload shows basic saved data immediately without flicker
  useIsomorphicLayoutEffect(() => {
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
    )

    try {
      const saved = JSON.parse(localStorage.getItem('pb_seeker_sessions') || '[]')
      if (Array.isArray(saved)) setPastSessions(saved)
    } catch {
      /* ignore */
    }

    const params = new URLSearchParams(window.location.search)
    const tabParam = params.get('tab')
    if (tabParam === 'book' || tabParam === 'sessions' || tabParam === 'resources') {
      setView(tabParam)
    } else {
      setView('home')
    }

    const prefs = readSeekerPrefsCache()
    if (prefs.lang === 'hi' || prefs.lang === 'en') {
      setLang(prefs.lang)
    }

    const cachedPayCfg = readPaymentConfigCache()
    if (cachedPayCfg?.data?.talkAnonymouslyPlans) {
      setTalkPlans(cachedPayCfg.data.talkAnonymouslyPlans)
    }

    const cachedProfile = readSeekerProfileCache()
    if (cachedProfile?.data) {
      setSeeker(cachedProfile.data)
      setAlias(cachedProfile.data.displayAlias)
      setAliasInput(cachedProfile.data.displayAlias)
      if (
        !prefs.lang &&
        cachedProfile.data.preferredLanguages?.length === 1 &&
        cachedProfile.data.preferredLanguages[0] === 'en'
      ) {
        setLang('en')
      }
      const cachedBookings = readSeekerBookingsCache(cachedProfile.data.accountId)
      if (cachedBookings?.data) {
        setBookings(cachedBookings.data)
      }
    }
  }, [])

  // Background ETag/304 revalidation + field/item-level diff merge (only touches changed state)
  useEffect(() => {
    const syncTabFromUrl = () => {
      const params = new URLSearchParams(window.location.search)
      const tabParam = params.get('tab')
      if (tabParam === 'book' || tabParam === 'sessions' || tabParam === 'resources') {
        setView(tabParam)
      } else {
        setView('home')
      }
    }
    window.addEventListener('popstate', syncTabFromUrl)

    const params = new URLSearchParams(window.location.search)
    const authParam = params.get('auth')
    const oauthErr = params.get('oauth_error')
    if (authParam === 'google_success') {
      setAuthBanner('Signed in with Google. Your alias and Talk Now sessions are synced.')
    } else if (oauthErr) {
      setErr(getOAuthErrorMessage(oauthErr))
    }
    if (authParam || oauthErr) {
      params.delete('auth')
      params.delete('oauth_error')
      const remaining = params.toString()
      window.history.replaceState({}, '', window.location.pathname + (remaining ? `?${remaining}` : ''))
    }

    let cancelled = false
    const prefs = readSeekerPrefsCache()
    const cachedPayCfg = readPaymentConfigCache()
    const cachedProfile = readSeekerProfileCache()

    async function syncBookings(accountId: string) {
      const cachedBookings = readSeekerBookingsCache(accountId)
      try {
        const res = await bookingApi.getMyBookingsConditional(cachedBookings?.etag)
        if (cancelled) return
        if (res.status === 'not_modified') {
          touchSeekerBookingsEtag(res.etag)
          return
        }
        const diff = reconcileSeekerBookings(res.data.items || [], res.etag, accountId)
        if (!cachedBookings || diff.changed) {
          setBookings(diff.value)
        }
      } catch (e) {
        if (cancelled) return
        if (e instanceof BookingApiError && (e.status === 401 || e.status === 403)) {
          setBookings([])
        }
      }
    }

    // 1. Revalidate public Talk Anonymously payment config
    void bookingApi
      .getPaymentConfigConditional(cachedPayCfg?.etag)
      .then((res) => {
        if (cancelled) return
        if (res.status === 'not_modified') {
          touchPaymentConfigEtag(res.etag)
          return
        }
        const diff = reconcilePaymentConfig(res.data, res.etag)
        if (!cachedPayCfg || diff.changedFields.includes('talkAnonymouslyPlans')) {
          setTalkPlans(diff.value.talkAnonymouslyPlans || [])
        }
      })
      .catch(() => {
        /* non-fatal — keep locally cached plans if available */
      })

    // 2. If we already know the cached signed-in account, revalidate bookings in parallel
    if (cachedProfile?.data?.accountId && authParam !== 'google_success') {
      void syncBookings(cachedProfile.data.accountId)
    }

    // 3. Revalidate seeker profile with ETag (`If-None-Match`)
    void seekerApi
      .getMeConditional(authParam === 'google_success' ? null : cachedProfile?.etag)
      .then((res) => {
        if (cancelled) return
        if (res.status === 'not_modified') {
          touchSeekerProfileEtag(res.etag)
          return
        }
        const diff = reconcileSeekerProfile(res.data, res.etag)
        if (!cachedProfile || diff.changed) {
          setSeeker(diff.value)
        }
        if (
          !cachedProfile ||
          diff.changedFields.includes('avatarPath') ||
          diff.changedFields.includes('avatarUrl') ||
          diff.changedFields.includes('hasAvatar')
        ) {
          setAvatarFailed(false)
        }
        if (!cachedProfile || diff.changedFields.includes('displayAlias')) {
          setAlias(diff.value.displayAlias)
          setAliasInput(diff.value.displayAlias)
        }
        if (
          !prefs.lang &&
          (!cachedProfile || diff.changedFields.includes('preferredLanguages')) &&
          diff.value.preferredLanguages?.length === 1 &&
          diff.value.preferredLanguages[0] === 'en'
        ) {
          setLang('en')
        }
        // Fetch bookings if we didn't already kick it off for this same accountId
        if (!cachedProfile?.data?.accountId || diff.accountSwitched || authParam === 'google_success') {
          if (diff.accountSwitched) setBookings([])
          void syncBookings(diff.value.accountId)
        }
      })
      .catch((e) => {
        if (cancelled) return
        if (e instanceof SeekerApiError && (e.status === 401 || e.status === 403)) {
          // Session expired / logged out on server -> purge cached private seeker data
          clearSeekerPrivateCache()
          if (cachedProfile?.data) {
            setSeeker(null)
            setBookings([])
            setAlias('QuietPine')
            setAliasInput('')
          }
        }
        // On transient network/offline errors, keep cached basic seeker data visible
      })

    const unsubscribe = subscribeSeekerCacheEvents({
      onSignedOut: () => {
        if (cancelled) return
        setSeeker(null)
        setBookings([])
        setAlias('QuietPine')
        setAliasInput('')
        setEditingAlias(false)
      },
      onProfileUpdated: (profile) => {
        if (cancelled) return
        setSeeker(profile)
        setAlias(profile.displayAlias)
      },
      onBookingsUpdated: (nextBookings) => {
        if (cancelled) return
        setBookings(nextBookings)
      },
    })

    return () => {
      cancelled = true
      window.removeEventListener('popstate', syncTabFromUrl)
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    chatRef.current?.scrollTo(0, chatRef.current.scrollHeight)
  }, [messages, step])

  useEffect(() => {
    if (step !== 'queued' || !caseId) return
    let stop = false
    const tick = async () => {
      try {
        const s = await api.status(caseId)
        if (stop) return
        setPosition(s.position ?? 0)
        setEtaMin(s.eta_min ?? 0)
        if (s.session_id) {
          setSessionId(s.session_id)
          setStartedAt(Date.now())
          setStep('chat')
        }
      } catch (e) {
        if (!stop) setErr((e as Error).message)
      }
    }
    tick()
    const t = setInterval(tick, 3000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [step, caseId])

  useEffect(() => {
    if (step !== 'chat' || !sessionId) return
    let stop = false
    const tick = async () => {
      try {
        const j = await api.getMessages(sessionId)
        if (!stop) {
          setMessages(j.messages || [])
          if (j.ended) {
            setStep('done')
          }
        }
      } catch {
        /* polling — ignore transient errors */
      }
    }
    tick()
    const t = setInterval(tick, 2000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [step, sessionId])

  useEffect(() => {
    if (step !== 'chat') return
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [step])

  const minsLeft = startedAt ? Math.max(0, activeTalkDurationMin - (now - startedAt) / 60000) : activeTalkDurationMin

  async function talkNow(opts: { paymentOrderId?: string; durationMin?: number; passLabel?: string } = {}) {
    setErr('')
    setVoteMsg('')
    setVoted(false)
    setMessages([])
    setActiveTalkDurationMin(opts.durationMin || 10)
    setActivePaidPassLabel(opts.passLabel || null)
    setStep('joining')
    try {
      const j = await api.join({
        device_uuid: getDeviceUuid(),
        lang,
        ...(opts.paymentOrderId ? { payment_order_id: opts.paymentOrderId } : {}),
      })
      setCaseId(j.case_id)
      if (j.nickname) setAlias(j.nickname)
      if (j.duration_min) setActiveTalkDurationMin(j.duration_min)
      setPosition(j.position ?? 1)
      setEtaMin(j.eta_min ?? 0)
      setStep('triage')
    } catch (e) {
      setErr(friendlyJoinError(e as { code?: string; message: string }))
      setStep('idle')
    }
  }

  async function startPaidTalkAnonymously(plan: TalkAnonymouslyPlan) {
    setCreatingTalkOrder(plan.id)
    setErr('')
    try {
      const res = await bookingApi.createPaymentOrder({
        purpose: 'talk_anonymously',
        planId: plan.id,
        deviceUuid: getDeviceUuid(),
        lang,
      })
      setTalkPayPlan(plan)
      setTalkPayOrder(res.paymentOrder)
      setTalkPayModalOpen(true)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setCreatingTalkOrder(null)
    }
  }

  function handleTalkPaymentVerified(result: PaymentVerifyResult) {
    setTalkPayModalOpen(false)
    const orderId = result.talkPass?.paymentOrderId || result.paymentOrder.id
    const durationMin = result.talkPass?.plan?.durationMin || talkPayPlan?.durationMin || 30
    const passLabel = result.talkPass?.plan?.shortLabel || talkPayPlan?.shortLabel || 'Extended Anonymous Pass'
    setTalkPayOrder(null)
    void talkNow({ paymentOrderId: orderId, durationMin, passLabel })
  }

  async function resumeBookingPayment(b: BookingItem) {
    setErr('')
    try {
      const res = await bookingApi.createPaymentOrder({
        purpose: 'session_booking',
        bookingId: b.id,
      })
      setRepayBooking(b)
      setRepayOrder(res.paymentOrder)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  function handleRepayVerified(result: PaymentVerifyResult) {
    setRepayOrder(null)
    setRepayBooking(null)
    if (result.booking) {
      const next = upsertSeekerBookingCache(result.booking, seeker?.accountId)
      setBookings(next)
      setAuthBanner(
        result.booking.serviceMode === 'online'
          ? 'Payment verified! Your internal video call link is now active below.'
          : 'Payment verified! Your consultation booking is confirmed.',
      )
    }
  }

  async function handleCopyBookingVideoLink(b: BookingItem) {
    const link = b.videoCallUrl || (b.videoCallPath ? `${window.location.origin}${b.videoCallPath}` : '')
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopiedBookingId(b.id)
      setTimeout(() => setCopiedBookingId(null), 2000)
    } catch {
      /* ignore */
    }
  }

  async function answerTriage(v: 'yes' | 'no' | 'skip') {
    if (!caseId) return
    setErr('')
    try {
      const j = await api.triage({ case_id: caseId, unsafe_self: v })
      if (j.action === 'sos') {
        setHelplines(j.helplines || [])
        setStep('sos')
      } else setStep('queued')
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  async function send() {
    const body = draft.trim()
    if (!body || !sessionId) return
    setDraft('')
    try {
      await api.postMessage({ session_id: sessionId, sender: 'seeker', body })
      const j = await api.getMessages(sessionId)
      setMessages(j.messages || [])
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  async function endChat(helped_vote?: boolean) {
    if (!sessionId) return
    try {
      await api.endSession({ session_id: sessionId, helped_vote })
      if (helped_vote !== undefined) {
        setVoted(true)
        setVoteMsg(
          helped_vote
            ? 'Glad it helped a little. Come back anytime 7–11 PM IST.'
            : 'Thanks for telling us. You can try a follow-up session anytime.',
        )
      }
      setPastSessions((prev) => {
        const filtered = prev.filter((p) => p.id !== sessionId)
        const next: PastSession[] = [
          {
            id: sessionId,
            alias,
            lang,
            endedAt: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
            helped: helped_vote,
          },
          ...filtered,
        ].slice(0, 15)
        try {
          localStorage.setItem('pb_seeker_sessions', JSON.stringify(next))
        } catch {
          /* ignore */
        }
        return next
      })
      setStep('done')
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  function leaveFlow() {
    setStep('idle')
    setCaseId(null)
    setSessionId(null)
    setStartedAt(null)
  }

  async function saveAlias(e: React.FormEvent) {
    e.preventDefault()
    const clean = aliasInput.trim()
    if (clean.length < 2) {
      setErr('Alias must be at least 2 characters.')
      return
    }
    setSavingAlias(true)
    setErr('')
    try {
      const updated = await seekerApi.updateProfile({ displayAlias: clean })
      const cached = patchSeekerProfileCache(updated)
      setSeeker(cached)
      setAlias(cached.displayAlias)
      setAliasInput(cached.displayAlias)
      setEditingAlias(false)
      setAuthBanner('Display alias updated.')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setSavingAlias(false)
    }
  }

  async function handleSignOut() {
    setSigningOut(true)
    setErr('')
    try {
      await seekerApi.logout()
      clearSeekerPrivateCache()
      setSeeker(null)
      setBookings([])
      setAlias('QuietPine')
      setAliasInput('')
      setEditingAlias(false)
      setAuthBanner('Signed out. You can still use Talk Now anonymously anytime.')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setSigningOut(false)
    }
  }

  function openInstallGuide() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('pb:open-install-pwa'))
    }
  }

  const seekerAvatarSrc = !avatarFailed ? resolveSeekerAvatarUrl(seeker) : null

  const mergedSessions: PastSession[] = (() => {
    const byId = new Map<string, PastSession>()
    for (const s of seeker?.recentSessions || []) {
      const key = s.sessionId || s.caseId
      byId.set(key, {
        id: key,
        alias: s.alias,
        lang: s.lang === 'en' ? 'en' : 'hi',
        endedAt: new Date(s.endedAt || s.createdAt).toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }),
        helped: s.helpedVote ?? undefined,
      })
    }
    for (const ps of pastSessions) {
      if (!byId.has(ps.id)) byId.set(ps.id, ps)
    }
    return [...byId.values()]
  })()

  const viewMeta: Record<PortalView, { title: string; subtitle: string }> = {
    home: { title: 'Talk Anonymously & Care Formats', subtitle: 'Private listening & verified therapy' },
    book: { title: 'Book a Psychologist · 3 Care Modes', subtitle: 'Online, Offline & Premium At Home' },
    sessions: { title: 'My Bookings & Past Sessions', subtitle: 'Active call links & session summaries' },
    resources: { title: 'Care Guides & Grounding', subtitle: 'Self-paced calm & preparation routines' },
  }

  const sidebarItems: Array<{
    id: PortalView
    label: string
    icon: typeof MessageCircle
    badge?: number
  }> = [
    { id: 'home', label: 'Talk Now', icon: MessageCircle },
    { id: 'book', label: 'Book Session', icon: Calendar },
    { id: 'sessions', label: 'My Bookings', icon: CalendarCheck2, badge: bookings.length > 0 ? bookings.length : undefined },
    { id: 'resources', label: 'Care Support', icon: Sparkles },
  ]

  return (
    <div className="min-h-dvh bg-[#F7F8FC] text-[#12182D] flex">
      {/* Desktop Midnight Navy Sidebar */}
      <aside className="hidden md:flex w-62 shrink-0 flex-col bg-[#11172B] text-white border-r border-white/[0.08] sticky top-0 h-dvh px-3.5 py-5">
        <Link href="/?home=1" className="flex items-center gap-2.5 px-1.5 text-white no-underline">
          <img
            src="/psycbridge-logo.png"
            alt="psycBridge"
            width={34}
            height={34}
            className="size-8.5 shrink-0 rounded-xl object-cover ring-1 ring-white/15"
          />
          <span className="min-w-0">
            <strong className="block text-sm font-semibold tracking-tight leading-tight text-white">psycBridge</strong>
            <span className="block truncate text-[11px] text-[#8E9AB8]">Talk. Heal. Grow.</span>
          </span>
        </Link>

        {/* Compact Role Switcher Pill */}
        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-white/[0.04] p-1 text-[11.5px] font-medium">
          <span className="inline-flex items-center justify-center gap-1.5 rounded-lg pb-indigo-pill py-1.5 text-white font-semibold">
            <UserRound className="size-3.5" /> Client
          </span>
          <Link
            href="/professional/login"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[#9BA6C5] hover:bg-white/[0.06] hover:text-white transition-colors no-underline"
          >
            <ShieldCheck className="size-3.5" /> Clinician
          </Link>
        </div>

        {/* Navigation Links */}
        <nav className="mt-5 flex-1 space-y-1" aria-label="Seeker portal navigation">
          {sidebarItems.map((item) => {
            const Icon = item.icon
            const active = view === item.id && !inFlow
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  selectView(item.id)
                  if (inFlow) leaveFlow()
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all ${
                  active
                    ? 'pb-indigo-pill text-white font-semibold'
                    : 'text-[#A2ADC9] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1 text-left">{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-pro-mono text-[10px] font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-[#C5CEE6]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Bottom Confidential Care Card */}
        <div className="mt-4 space-y-2.5">
          <div className="rounded-xl border border-white/[0.09] bg-white/[0.04] p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-white">
              <LockKeyhole className="size-3.5 text-[#9B8FFA]" /> Confidential Care
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#9BA6C5]">
              All anonymous chats, video, clinic, and home sessions are private and protected.
            </p>
            <a
              href="tel:14416"
              className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#B8B0FF] hover:text-white no-underline"
            >
              <PhoneCall className="size-3" /> Crisis SOS · 14416
            </a>
          </div>
        </div>
      </aside>

      {/* Right Shell: Midnight Navy Topbar + Crisp Light Canvas */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top 24x7 Crisis Helpline Strip (Mobile-only compact bar; desktop has it in sidebar) */}
        <div className="md:hidden border-b border-white/[0.08] bg-[#0D1326] px-3 py-1 text-center text-[11px] font-medium text-[#C5CEE6]">
          <a
            href="tel:14416"
            className="inline-flex min-h-8 items-center justify-center gap-1.5 text-[#C5CEE6] hover:text-white no-underline"
          >
            <PhoneCall className="size-3 shrink-0 text-[#9B8FFA]" />
            <span>
              In crisis? Call <strong className="font-semibold text-white whitespace-nowrap">Tele-MANAS 24×7 (14416)</strong>
            </span>
          </a>
        </div>

        {/* Midnight Navy Topbar */}
        <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#141B33] text-white">
          <div className="mx-auto flex min-h-14 sm:min-h-15 max-w-6xl items-center justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-6 py-1.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link href="/?home=1" className="flex md:hidden min-h-10 items-center gap-2 text-white no-underline min-w-0">
                <img
                  src="/psycbridge-logo.png"
                  alt="psycBridge"
                  width={32}
                  height={32}
                  className="size-8 shrink-0 rounded-xl object-cover ring-1 ring-white/15"
                />
                <span className="truncate">
                  <strong className="block text-sm font-semibold leading-tight">psycBridge</strong>
                  <span className="block truncate text-[10.5px] text-[#9BA6C5]">{viewMeta[view].title}</span>
                </span>
              </Link>
              <div className="hidden md:block min-w-0">
                <strong className="block truncate text-[13.5px] font-semibold text-white">{viewMeta[view].title}</strong>
                <span className="block truncate text-[11px] text-[#9BA6C5]">{viewMeta[view].subtitle}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs shrink-0">
              {!isStandalone && (
                <button
                  type="button"
                  onClick={openInstallGuide}
                  title="Install psycBridge Web App"
                  aria-label="Install psycBridge Web App"
                  className="inline-flex min-h-9.5 min-w-9.5 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 font-medium text-[#D6DDF0] hover:bg-white/[0.12] hover:text-white"
                >
                  <Download className="size-3.5" />
                  <span className="hidden lg:inline">Install App</span>
                </button>
              )}

              {view !== 'book' && !inFlow && (
                <button
                  type="button"
                  onClick={() => selectView('book')}
                  className="hidden sm:inline-flex h-9.5 items-center gap-1.5 whitespace-nowrap rounded-xl pb-indigo-pill px-3.5 text-xs font-semibold text-white"
                >
                  Book Session
                </button>
              )}

              {seeker ? (
                <>
                  <span className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.07] px-2.5 py-1.5 font-medium text-[#E5E9F7]">
                    {seekerAvatarSrc ? (
                      <img
                        src={seekerAvatarSrc}
                        alt={seeker.displayAlias}
                        width={20}
                        height={20}
                        onError={() => setAvatarFailed(true)}
                        className="size-5 rounded-full object-cover ring-1 ring-white/25"
                      />
                    ) : (
                      <UserRound className="size-3.5 text-[#A59BFA]" />
                    )}
                    <span className="max-w-[120px] truncate">{seeker.displayAlias}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="inline-flex min-h-9.5 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.06] px-3 font-medium text-[#D6DDF0] hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
                  >
                    <LogOut className="size-3.5" />
                    <span className="hidden min-[380px]:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
                  </button>
                </>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex min-h-9.5 items-center gap-1.5 whitespace-nowrap rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white no-underline"
                >
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>

        <main className={`mx-auto w-full max-w-6xl flex-1 px-3.5 py-5 sm:px-6 sm:py-7 ${!inFlow ? 'pb-24 md:pb-8' : ''}`}>
        {inFlow ? (
          <section className="mx-auto max-w-2xl">
            <div className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-8 shadow-[0_10px_30px_rgba(17,23,43,0.06)]">
              {step === 'joining' && (
                <div>
                  <p className="font-pro-mono text-xs font-semibold uppercase tracking-wider text-[#6C5CE7]">
                    Connecting
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-[#12182D]">Finding your quiet match…</h2>
                  <p className="mt-1.5 text-sm text-[#4F5973]">
                    No login or real name required. We assign a private alias automatically.
                  </p>
                </div>
              )}

              {step === 'triage' && (
                <div>
                  <p className="font-pro-mono text-xs font-semibold uppercase tracking-wider text-[#6C5CE7]">
                    Quick safety check · Optional
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-[#12182D]">
                    Are you feeling unsafe with yourself right now?
                  </h2>
                  <p className="mt-1.5 text-sm text-[#4F5973]">
                    This helps us connect you directly to 24×7 crisis helplines if needed.
                  </p>
                  <div className="mt-5 grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => answerTriage('yes')}
                      className="min-h-11 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 text-sm font-medium text-[#B91C1C] hover:bg-[#FEE2E2]"
                    >
                      Yes, need urgent help
                    </button>
                    <button
                      type="button"
                      onClick={() => answerTriage('no')}
                      className="min-h-11 rounded-xl border border-[#D6DCEB] bg-white px-4 text-sm font-medium text-[#12182D] hover:bg-[#F4F2FF]"
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => answerTriage('skip')}
                      className="min-h-11 rounded-xl pb-indigo-pill px-5 text-sm font-semibold text-white"
                    >
                      Skip →
                    </button>
                  </div>
                </div>
              )}

              {step === 'queued' && (
                <div>
                  <p className="inline-flex items-center gap-1.5 font-pro-mono text-xs font-semibold text-[#059669]">
                    <span className="size-2 rounded-full bg-[#059669]" /> In Queue{position > 0 ? ` · #${position}` : ''}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-[#12182D]">
                    We are keeping your place, {alias}.
                  </h2>
                  <p className="mt-1.5 text-sm text-[#4F5973]">
                    Keep this tab open — a supervised listener will connect shortly
                    {etaMin > 0 ? ` (~${etaMin} min)` : ''}.
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={leaveFlow}
                      className="h-10 rounded-xl border border-[#D6DCEB] bg-white px-4 text-sm font-medium text-[#3B4461] hover:bg-[#F4F2FF]"
                    >
                      Leave queue
                    </button>
                  </div>
                </div>
              )}

              {step === 'sos' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#B91C1C]">
                      Immediate Human Support
                    </p>
                    <h2 className="mt-1 text-2xl font-bold text-[#12182D]">
                      A supervised listener has been paged.
                    </h2>
                    <div className="mt-3 space-y-2 text-sm text-[#3B4461]">
                      {(helplines.length > 0 ? helplines : SOS_FALLBACK).map((h) => (
                        <p key={h.phone} className="font-medium">
                          📞 {h.name}:{' '}
                          <a href={`tel:${h.phone}`} className="font-pro-mono font-bold text-[#12182D] underline">
                            {h.phone}
                          </a>
                        </p>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={leaveFlow}
                    className="h-10 rounded-xl border border-[#D6DCEB] bg-white px-4 text-sm font-medium text-[#3B4461] hover:bg-[#F4F2FF]"
                  >
                    Back to start
                  </button>
                </div>
              )}

              {step === 'chat' && (
                <div className="space-y-3.5 sm:space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E8F2] pb-3">
                    <div className="min-w-0">
                      <p className="font-pro-mono text-xs font-semibold text-[#6C5CE7]">
                        {minsLeft <= 2
                          ? `WRAPPING UP · ${minsLeft.toFixed(0)} MIN LEFT`
                          : `${minsLeft.toFixed(0)} MIN LEFT · ${activePaidPassLabel ? activePaidPassLabel.toUpperCase() : 'FREE SESSION'}`}
                      </p>
                      <h2 className="text-lg sm:text-xl font-bold text-[#12182D] truncate">
                        Private anonymous chat ({alias})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => endChat(undefined)}
                      className="min-h-10 shrink-0 rounded-xl border border-[#D6DCEB] bg-white px-3.5 text-xs font-medium text-[#3B4461] hover:bg-[#F4F2FF]"
                    >
                      End chat
                    </button>
                  </div>

                  <div
                    className="flex h-[min(52dvh,420px)] min-h-[220px] sm:h-80 flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-xl border border-[#E5E8F2] bg-[#F7F8FC] p-3.5 sm:p-4"
                    ref={chatRef}
                  >
                    {messages.length === 0 && (
                      <p className="my-auto text-center text-xs text-[#66708A]">
                        No messages yet. Say hello whenever you are ready.
                      </p>
                    )}
                    {messages.map((m, i) => (
                      <div
                        key={m.id ?? i}
                        className={`max-w-[85%] sm:max-w-[78%] break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          m.sender === 'seeker'
                            ? 'self-end rounded-br-sm pb-indigo-pill text-white'
                            : 'self-start rounded-bl-sm border border-[#E5E8F2] bg-white text-[#12182D]'
                        }`}
                      >
                        {m.body}
                      </div>
                    ))}
                  </div>

                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      send()
                    }}
                  >
                    <input
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Write how you're feeling…"
                      maxLength={2000}
                      className="min-h-11.5 flex-1 min-w-0 rounded-xl border border-[#D6DCEB] bg-white px-3.5 text-sm text-[#12182D] outline-none focus:border-[#6C5CE7] focus:ring-3 focus:ring-[#6C5CE7]/15"
                    />
                    <button
                      type="submit"
                      className="inline-flex min-h-11.5 shrink-0 items-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-sm font-semibold text-white"
                    >
                      Send <ArrowRight className="size-4" />
                    </button>
                  </form>
                </div>
              )}

              {step === 'done' && (
                <div className="space-y-4">
                  <p className="font-pro-mono text-xs font-semibold uppercase tracking-wider text-[#059669]">
                    Session Complete
                  </p>
                  <h2 className="text-2xl font-bold text-[#12182D]">
                    Did this conversation help a little?
                  </h2>
                  <p className="text-sm text-[#4F5973]">{voteMsg || 'Your anonymous chat has closed.'}</p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={voted}
                      onClick={() => endChat(true)}
                      className="h-10 rounded-xl pb-indigo-pill px-4 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      👍 Yes, it helped
                    </button>
                    <button
                      type="button"
                      disabled={voted}
                      onClick={() => endChat(false)}
                      className="h-10 rounded-xl border border-[#D6DCEB] bg-white px-4 text-sm font-medium text-[#3B4461] hover:bg-[#F4F2FF] disabled:opacity-50"
                    >
                      👎 Not really
                    </button>
                    <button
                      type="button"
                      onClick={leaveFlow}
                      className="h-10 rounded-xl border border-[#D6DCEB] bg-[#F4F2FF] px-4 text-sm font-medium text-[#12182D]"
                    >
                      Back to my space
                    </button>
                  </div>
                  {!seeker && (
                    <div className="mt-4 rounded-xl border border-[#E5E8F2] bg-[#F7F8FC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-[#4F5973]">
                        <strong className="block text-[#12182D]">Keep your alias &amp; history across devices?</strong>
                        Sign in to save your preferences and sync sessions.
                      </div>
                      <Link
                        href="/login"
                        className="inline-flex h-9.5 shrink-0 items-center justify-center rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white no-underline"
                      >
                        Sign in
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {err && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                  <AlertCircle className="size-4 shrink-0" />
                  <span>{err}</span>
                </div>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-6">
            {authBanner && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#C6EBD9] bg-[#ECFDF5] px-4 py-3 text-xs text-[#065F46]">
                <span className="inline-flex items-center gap-2 font-medium">
                  <CheckCircle2 className="size-4 shrink-0 text-[#059669]" />
                  {authBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setAuthBanner('')}
                  className="text-[11px] font-semibold text-[#047857] hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {view === 'home' && (
              <>
                {/* Signature Dark Midnight Navy Hero Banner with Clinician Portrait */}
                <section className="pb-navy-hero overflow-hidden rounded-2xl border border-[#232D52] shadow-[0_18px_44px_rgba(16,22,43,0.16)]">
                  <div className="grid items-stretch lg:grid-cols-[1.35fr_0.85fr]">
                    <div className="p-5 sm:p-7 lg:p-8 flex flex-col justify-between">
                      <div>
                        <p className="inline-flex items-center gap-2 font-pro-mono text-[11px] font-medium uppercase tracking-wider text-[#9FA9C9]">
                          <span className="size-2 rounded-full bg-[#34D399]" /> Supervised Listeners &amp; Verified Clinicians
                        </p>
                        <h1 className="mt-2.5 text-2xl sm:text-[32px] font-bold leading-tight tracking-[-0.02em] text-white">
                          Care that meets you privately — online, in-clinic, or at home.
                        </h1>
                        <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[#B8C2DE]">
                          Start a free 8–10 minute anonymous conversation with a trained listener, or book transparent sessions with verified Indian psychologists.
                        </p>
                      </div>

                      <div className="mt-5 sm:mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void talkNow()}
                          className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl pb-indigo-pill px-5 text-sm font-semibold text-white transition-all"
                        >
                          <MessageCircle className="size-4" /> Talk Anonymously · Free <ArrowRight className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => selectView('book')}
                          className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-white/18 bg-white/[0.06] px-4 text-sm font-semibold text-white transition-colors hover:bg-white/[0.12]"
                        >
                          <Calendar className="size-4 text-[#A59BFA]" /> Book Psychologist
                        </button>
                        <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] p-1">
                          <button
                            type="button"
                            onClick={() => selectLang('hi')}
                            className={`h-9 flex-1 sm:flex-none rounded-lg px-3 text-xs font-semibold transition-colors ${
                              lang === 'hi'
                                ? 'bg-[#6C5CE7] text-white'
                                : 'text-[#B8C2DE] hover:text-white'
                            }`}
                          >
                            हिंदी
                          </button>
                          <button
                            type="button"
                            onClick={() => selectLang('en')}
                            className={`h-9 flex-1 sm:flex-none rounded-lg px-3 text-xs font-semibold transition-colors ${
                              lang === 'en'
                                ? 'bg-[#6C5CE7] text-white'
                                : 'text-[#B8C2DE] hover:text-white'
                            }`}
                          >
                            English
                          </button>
                        </div>
                      </div>

                      {!seeker && (
                        <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
                          <span className="text-xs text-[#C5CEE6] inline-flex items-center gap-1.5">
                            <Headphones className="size-3.5 text-[#9B8FFA] shrink-0" />
                            Sign in to book psychologist sessions and sync your history.
                          </span>
                          <Link
                            href="/login"
                            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-white/12 px-3 text-xs font-semibold text-white hover:bg-white/20 no-underline"
                          >
                            Sign in <ArrowRight className="size-3" />
                          </Link>
                        </div>
                      )}

                      {err && (
                        <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#FCA5A5]/40 bg-[#991B1B]/30 px-3.5 py-2.5 text-xs text-[#FECACA]">
                          <AlertCircle className="size-4 shrink-0" />
                          <span>{err}</span>
                        </div>
                      )}
                    </div>

                    {/* Right Clinician Portrait */}
                    <div className="relative min-h-[210px] sm:min-h-[250px] lg:min-h-full bg-[#161E3A] overflow-hidden border-t lg:border-t-0 lg:border-l border-white/10">
                      <img
                        src="/hero-clinician.png"
                        alt="Verified Indian clinical psychologist in a calm consultation office"
                        width={912}
                        height={632}
                        className="h-full w-full object-cover object-top"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0D1326]/95 via-[#0D1326]/55 to-transparent"
                      />
                      <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                        <p className="text-xs font-semibold text-white">Verified Clinical Psychologists</p>
                        <p className="mt-0.5 text-[11px] text-[#C5CEE6]">
                          Encrypted video rooms · In-clinic · At Home care
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* Summary Strip — always shown on sm+, shown on mobile home tab */}
            <section
              className={`${
                view === 'home' ? 'grid' : 'hidden sm:grid'
              } grid-cols-2 gap-x-3 gap-y-4 sm:gap-4 sm:grid-cols-4 rounded-2xl border border-[#E5E8F2] bg-white p-3.5 sm:p-4 shadow-[0_2px_12px_rgba(17,23,43,0.04)]`}
            >
              <div className="border-r border-[#ECEFF7] pr-2.5 sm:pr-3 last:border-0 min-w-0">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#66708A]">
                  {seeker ? 'Signed-in Alias' : 'Alias Mode'}
                </span>
                {seeker && editingAlias ? (
                  <form onSubmit={saveAlias} className="mt-1 flex items-center gap-1.5">
                    <input
                      value={aliasInput}
                      onChange={(e) => setAliasInput(e.target.value)}
                      maxLength={32}
                      className="h-9 w-full min-w-0 rounded-lg border border-[#D6DCEB] px-2 text-xs text-[#12182D] outline-none focus:border-[#6C5CE7]"
                      autoFocus
                    />
                    <button
                      type="submit"
                      disabled={savingAlias}
                      className="h-9 shrink-0 rounded-lg bg-[#6C5CE7] px-2.5 text-xs font-medium text-white"
                    >
                      Save
                    </button>
                  </form>
                ) : (
                  <div className="mt-1 flex items-center gap-1">
                    <strong className="block truncate text-[15px] sm:text-base font-semibold text-[#12182D]">{alias}</strong>
                    {seeker && (
                      <button
                        type="button"
                        onClick={() => {
                          setAliasInput(seeker.displayAlias)
                          setEditingAlias(true)
                        }}
                        title="Edit display alias"
                        aria-label="Edit display alias"
                        className="grid size-8 shrink-0 place-items-center rounded-lg text-[#66708A] hover:bg-[#F1EEFF] hover:text-[#5243C2]"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <span className="text-xs text-[#66708A]">
                  {seeker ? 'Synced across devices' : 'Zero-PII session'}
                </span>
              </div>
              <div className="sm:border-r border-[#ECEFF7] pr-1 sm:pr-3 min-w-0">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#66708A]">Talk Hours</span>
                <strong className="font-pro-mono mt-1 block text-[15px] sm:text-base font-semibold text-[#12182D]">7–11 PM IST</strong>
                <span className="text-xs text-[#66708A]">Free 8–10 min support</span>
              </div>
              <div className="border-r border-[#ECEFF7] pr-2.5 sm:pr-3 min-w-0">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#66708A]">Auto-Purge</span>
                <strong className="font-pro-mono mt-1 block text-[15px] sm:text-base font-semibold text-[#12182D]">48 hours</strong>
                <span className="text-xs text-[#66708A]">Auto-deleted unless saved</span>
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#66708A]">
                  {seeker ? 'Account' : 'Privacy Status'}
                </span>
                <strong className="mt-1 flex items-center gap-1.5 text-[13.5px] sm:text-sm font-semibold text-[#059669]">
                  <span className="size-2 shrink-0 rounded-full bg-[#059669]" />
                  <span className="truncate">
                    {seeker
                      ? seeker.authProvider === 'google'
                        ? 'Google Verified'
                        : seeker.phoneVerified
                          ? 'Phone Verified'
                          : 'Email Verified'
                      : 'Protected'}
                  </span>
                </strong>
                <span className="block truncate text-xs text-[#66708A]">
                  {seeker
                    ? seeker.maskedPhone || seeker.maskedEmail || 'Verified client session'
                    : 'Sign in to book & sync'}
                </span>
              </div>
            </section>

            {view === 'home' && (
              <>
                <div className="grid gap-5 lg:grid-cols-12">
                  {/* Quick Check-In Card */}
                  <article className="lg:col-span-5 rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 flex flex-col justify-between shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
                    <div>
                      <div className="inline-flex size-10 items-center justify-center rounded-xl bg-[#141A33] text-white">
                        <Wind className="size-4.5" />
                      </div>
                      <p className="mt-3 font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                        Quick Check-In
                      </p>
                      <h2 className="mt-1 text-lg font-bold text-[#12182D]">
                        What would feel supportive?
                      </h2>
                      <p className="mt-1 text-xs text-[#4F5973]">Pick one or simply tap Talk Now directly.</p>
                    </div>
                    <div className="mt-4 space-y-2">
                      {['Just to be heard without advice', 'Help calming down right now', 'Not sure where to start'].map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => setCheckinNote(choice)}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-all ${
                            checkinNote === choice
                              ? 'border-2 border-[#7A6CF6] bg-[#F7F5FF] text-[#4334B3] font-semibold'
                              : 'border-[#E5E8F2] bg-[#FAFBFD] text-[#2F3752] hover:border-[#C2BAF8]'
                          }`}
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  </article>

                  {/* Quick Care Formats Overview matching reference cards */}
                  <article className="lg:col-span-7 rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 shadow-[0_2px_12px_rgba(17,23,43,0.04)] flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                            Choose How You Want to Connect
                          </p>
                          <h2 className="mt-0.5 text-lg font-bold text-[#12182D]">
                            3 Structured Psychologist Modes
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectView('book')}
                          className="text-xs font-semibold text-[#5B4BD6] hover:underline"
                        >
                          Browse clinicians →
                        </button>
                      </div>

                      <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <button
                          type="button"
                          onClick={() => selectView('book')}
                          className="rounded-2xl border-2 border-[#7A6CF6] bg-[#F7F5FF] p-3.5 text-left transition-all hover:shadow-sm"
                        >
                          <span className="grid size-9 place-items-center rounded-xl bg-[#141A33] text-white">
                            <Video className="size-4" />
                          </span>
                          <strong className="mt-3 block text-sm font-semibold text-[#12182D]">Online Video</strong>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-[#4F5973]">
                            Private in-app HD room with instant link after booking.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => selectView('book')}
                          className="rounded-2xl border border-[#E5E8F2] bg-white p-3.5 text-left transition-all hover:border-[#C2BAF8] hover:bg-[#FAF9FF]"
                        >
                          <span className="grid size-9 place-items-center rounded-xl bg-[#F1EEFF] text-[#6354DC]">
                            <CalendarCheck2 className="size-4" />
                          </span>
                          <strong className="mt-3 block text-sm font-semibold text-[#12182D]">Offline Clinic</strong>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-[#4F5973]">
                            In-person session at verified private clinician suites.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => selectView('book')}
                          className="rounded-2xl border border-[#F5E0A3] bg-[#FFFDF5] p-3.5 text-left transition-all hover:border-[#F59E0B]"
                        >
                          <span className="grid size-9 place-items-center rounded-xl bg-[#FEF3C7] text-[#B45309]">
                            <Home className="size-4" />
                          </span>
                          <strong className="mt-3 block text-sm font-semibold text-[#12182D]">At Home</strong>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-[#4F5973]">
                            Discreet home visit with Gold / Premium specialists.
                          </p>
                        </button>
                      </div>
                    </div>
                  </article>
                </div>

                {/* Paid "Talk Anonymously" Extended / Priority Passes wired to Payment Gateway */}
                {talkPlans.length > 0 && (
                  <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 space-y-4 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                          Talk Anonymously · Extended &amp; Priority
                        </p>
                        <h2 className="mt-0.5 text-xl font-bold text-[#12182D]">
                          Need more than 10 minutes anonymously?
                        </h2>
                        <p className="mt-0.5 text-xs text-[#4F5973]">
                          Unlock an immediate 30 or 45 minute private anonymous chat via secure checkout — zero real name required.
                        </p>
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {talkPlans.map((plan) => (
                        <div
                          key={plan.id}
                          className="flex flex-col justify-between rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-4"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <strong className="text-sm font-semibold text-[#12182D]">{plan.label}</strong>
                              {plan.badge && (
                                <span className="rounded-full bg-[#F1EEFF] border border-[#DDD6FE] px-2.5 py-0.5 text-[10px] font-semibold text-[#5243C2]">
                                  {plan.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-[#4F5973] leading-relaxed">{plan.description}</p>
                          </div>
                          <div className="mt-4 flex flex-col gap-2.5 border-t border-[#E5E8F2] pt-3 sm:flex-row sm:items-center sm:justify-between">
                            <strong className="font-pro-mono text-base font-bold text-[#5243C2]">
                              ₹{plan.amountInr.toLocaleString('en-IN')}
                            </strong>
                            <button
                              type="button"
                              disabled={creatingTalkOrder === plan.id}
                              onClick={() => void startPaidTalkAnonymously(plan)}
                              className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-xl pb-indigo-pill px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {creatingTalkOrder === plan.id ? 'Opening checkout…' : 'Pay & Talk Anonymously'}{' '}
                              <ArrowRight className="size-3.5 shrink-0" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-[#12182D]">Gentle Grounding Resources</h2>
                    <button
                      type="button"
                      onClick={() => selectView('resources')}
                      className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-lg px-2 text-xs font-semibold text-[#5B4BD6] hover:bg-[#F1EEFF] hover:underline"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="grid gap-3.5 sm:grid-cols-3">
                    {resources.map((r) => (
                      <article
                        key={r.title}
                        className="flex items-center gap-3 rounded-2xl border border-[#E5E8F2] bg-white p-4 shadow-[0_2px_10px_rgba(17,23,43,0.03)]"
                      >
                        <span className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-[#F1EEFF] text-[#6354DC]">
                          <Play className="size-3.5" fill="currentColor" />
                        </span>
                        <div>
                          <h3 className="text-xs font-semibold text-[#12182D]">{r.title}</h3>
                          <p className="mt-0.5 text-[11px] text-[#66708A]">{r.meta}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              </>
            )}

            {view === 'book' && (
              <BookingFlow
                seeker={seeker}
                onBookingConfirmed={(confirmed) => {
                  const next = upsertSeekerBookingCache(confirmed, seeker?.accountId)
                  setBookings(next)
                }}
              />
            )}

            {view === 'sessions' && (
              <div className="mx-auto max-w-4xl space-y-6">
                {/* Booked Consultations */}
                <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 space-y-4 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h1 className="text-2xl font-bold text-[#12182D]">
                        Booked Psychologist Sessions
                      </h1>
                      <p className="mt-0.5 text-xs text-[#4F5973]">
                        Online consultations include a direct link to the internal psycBridge video call room.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectView('book')}
                      className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white"
                    >
                      <Calendar className="size-3.5" /> Book New Session
                    </button>
                  </div>

                  {!seeker ? (
                    <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-5 text-center space-y-3">
                      <p className="text-xs text-[#4F5973]">
                        Sign in to view and manage your booked psychologist consultations.
                      </p>
                      <div className="flex justify-center">
                        <Link
                          href="/login?next=%2Fseeker%3Ftab%3Dsessions"
                          className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-5 text-xs font-semibold text-white no-underline"
                        >
                          Sign in <ArrowRight className="size-3.5" />
                        </Link>
                      </div>
                    </div>
                  ) : bookings.length === 0 ? (
                    <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-5 text-center text-xs text-[#4F5973]">
                      No booked psychologist sessions yet. Choose Online, Offline, or At Home (Premium) to schedule one.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {bookings.map((b) => (
                        <div key={b.id} className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-4 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <strong className="text-sm font-semibold text-[#12182D]">{b.practitionerName}</strong>
                                {b.practitionerTier === 'psychologist_gold' ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] border border-[#FCD34D] px-2 py-0.5 text-[10px] font-bold text-[#92400E]">
                                    <Crown className="size-3" /> Gold / Premium
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-white border border-[#D6DCEB] px-2 py-0.5 text-[10px] font-semibold text-[#3B4461]">
                                    Psychologist
                                  </span>
                                )}
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    b.serviceMode === 'at_home'
                                      ? 'bg-[#FEF3C7] text-[#92400E]'
                                      : 'bg-[#F1EEFF] text-[#5243C2]'
                                  }`}
                                >
                                  {b.serviceMode === 'at_home'
                                    ? 'At Home (Premium)'
                                    : b.serviceMode === 'online'
                                      ? 'Online Video'
                                      : 'Offline Clinic'}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-[#4F5973]">
                                {new Date(b.scheduledStartAt).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })}{' '}
                                · Total: <strong className="font-pro-mono text-[#12182D]">₹{b.totalFeeInr.toLocaleString('en-IN')}</strong>
                                {b.servicePremiumInr > 0 && (
                                  <span className="text-[#B45309]"> (incl. ₹{b.servicePremiumInr} At Home fee)</span>
                                )}
                              </p>
                              {b.serviceMode === 'at_home' && b.homeCity && (
                                <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#66708A]">
                                  <Home className="size-3" /> {b.maskedHomeAddress || 'Home address encrypted'} · {b.homeCity}{' '}
                                  {b.homePincode}
                                </p>
                              )}
                            </div>

                            <span
                              className={`rounded-lg px-2 py-0.5 font-pro-mono text-[10px] font-semibold uppercase ${
                                b.status === 'confirmed'
                                  ? 'bg-[#ECFDF5] text-[#047857]'
                                  : b.status === 'pending_payment'
                                    ? 'bg-[#FFFBEB] text-[#B45309]'
                                    : 'bg-[#EFF1F8] text-[#4F5973]'
                              }`}
                            >
                              {b.status.replace(/_/g, ' ')}
                            </span>
                          </div>

                          {/* Online Internal Video Call Action */}
                          {b.serviceMode === 'online' && b.status === 'confirmed' && b.videoCallPath && (
                            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 border-t border-[#E5E8F2] pt-2.5">
                              <Link
                                href={b.videoCallPath}
                                className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-3.5 text-xs font-semibold text-white no-underline"
                              >
                                <Video className="size-3.5" /> Join Video Call <ExternalLink className="size-3" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => void handleCopyBookingVideoLink(b)}
                                className="inline-flex min-h-10.5 items-center justify-center gap-1.5 rounded-xl border border-[#D6DCEB] bg-white px-3 text-xs font-medium text-[#12182D] hover:bg-[#F4F2FF]"
                              >
                                {copiedBookingId === b.id ? (
                                  <Check className="size-3.5 text-[#059669]" />
                                ) : (
                                  <Copy className="size-3.5" />
                                )}
                                {copiedBookingId === b.id ? 'Link Copied' : 'Copy Call Link'}
                              </button>
                            </div>
                          )}

                          {b.status === 'pending_payment' && (
                            <div className="border-t border-[#E5E8F2] pt-2.5">
                              <button
                                type="button"
                                onClick={() => void resumeBookingPayment(b)}
                                className="inline-flex min-h-10.5 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white"
                              >
                                Complete Payment (₹{b.totalFeeInr.toLocaleString('en-IN')}) <ArrowRight className="size-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Recent Talk Anonymously Sessions */}
                <section className="rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-6 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
                  <h2 className="text-xl font-bold text-[#12182D]">
                    Recent Talk Anonymously Sessions
                  </h2>
                  <p className="mt-1 text-sm text-[#4F5973]">
                    {seeker
                      ? 'Synced to your client account (chat text still auto-purges after 48h).'
                      : 'Anonymous summaries stored only on this browser.'}
                  </p>
                  {mergedSessions.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-6 text-center space-y-3">
                      <p className="text-sm text-[#4F5973]">No completed anonymous sessions yet.</p>
                      <button
                        type="button"
                        onClick={() => selectView('home')}
                        className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white"
                      >
                        <MessageCircle className="size-3.5" /> Start Talk Anonymously
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-[#ECEFF7] rounded-xl border border-[#E5E8F2]">
                      {mergedSessions.map((ps) => (
                        <div key={ps.id} className="flex items-center justify-between p-4">
                          <div className="flex items-center gap-3">
                            <HeartHandshake className="size-5 text-[#6C5CE7]" />
                            <div>
                              <strong className="block text-sm font-semibold text-[#12182D]">
                                Talk with Supervised Listener ({ps.alias})
                              </strong>
                              <span className="text-xs text-[#66708A]">
                                {ps.endedAt} · {ps.lang === 'hi' ? 'Hindi' : 'English'}
                              </span>
                            </div>
                          </div>
                          <Check className="size-4 text-[#059669]" />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {view === 'resources' && (
              <section className="mx-auto max-w-3xl rounded-2xl border border-[#E5E8F2] bg-white p-6 space-y-3 shadow-[0_2px_12px_rgba(17,23,43,0.04)]">
                <h1 className="text-2xl font-bold text-[#12182D]">
                  Grounding &amp; Self-Help Guides
                </h1>
                <div className="divide-y divide-[#ECEFF7] rounded-xl border border-[#E5E8F2]">
                  {resources.map((r) => (
                    <div key={r.title} className="flex items-center justify-between p-4">
                      <div className="flex items-center gap-3">
                        <Sparkles className="size-4 text-[#6C5CE7]" />
                        <div>
                          <strong className="block text-sm font-medium text-[#12182D]">{r.title}</strong>
                          <span className="text-xs text-[#66708A]">{r.meta}</span>
                        </div>
                      </div>
                      <ArrowRight className="size-4 text-[#66708A]" />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Unified Payment Checkout Modal for Talk Anonymously Passes */}
      <PaymentCheckoutModal
        open={talkPayModalOpen}
        title={talkPayPlan?.label || 'Talk Anonymously Pass'}
        subtitle="Zero-PII private anonymous session · Auto-purged in 48 hours"
        order={talkPayOrder}
        deviceUuid={getDeviceUuid()}
        lineItems={
          talkPayPlan
            ? [{ label: talkPayPlan.label, amountInr: talkPayPlan.amountInr }]
            : []
        }
        onClose={() => setTalkPayModalOpen(false)}
        onVerified={handleTalkPaymentVerified}
      />

      {/* Unified Payment Checkout Modal for Pending Session Booking Retry */}
      <PaymentCheckoutModal
        open={Boolean(repayOrder && repayBooking)}
        title={`Pay for ${repayBooking?.serviceModeLabel || 'Consultation'} Session`}
        subtitle={
          repayBooking
            ? `${repayBooking.practitionerName} (${repayBooking.practitionerTierLabel})`
            : ''
        }
        order={repayOrder}
        lineItems={
          repayBooking
            ? [
                { label: `${repayBooking.practitionerTierLabel} Session`, amountInr: repayBooking.baseFeeInr },
                ...(repayBooking.servicePremiumInr > 0
                  ? [
                      {
                        label: 'At Home Premium Service Surcharge',
                        amountInr: repayBooking.servicePremiumInr,
                        highlight: true,
                      },
                    ]
                  : []),
              ]
            : []
        }
        onClose={() => {
          setRepayOrder(null)
          setRepayBooking(null)
        }}
        onVerified={handleRepayVerified}
      />

      <footer className={`border-t border-[#E5E8F2] bg-white py-4 ${!inFlow ? 'pb-22 md:pb-4' : ''}`}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 text-xs text-[#555E7A]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5">
              <LockKeyhole className="size-3.5 text-[#6C5CE7]" /> Private by default · No diagnosis
            </span>
            <a href="tel:14416" className="inline-flex items-center gap-1.5 text-[#555E7A] hover:text-[#12182D] no-underline">
              <ShieldCheck className="size-3.5 text-[#6C5CE7]" /> Crisis SOS: Tele-MANAS <strong className="font-pro-mono text-[#12182D]">14416</strong>
            </a>
          </div>
          <span className="font-semibold text-[#12182D]">psycBridge</span>
        </div>
      </footer>

      {/* Mobile App Bottom Tab Navigation (Midnight Navy PWA Bar) */}
      {!inFlow && (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#12182D]/98 backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(11,16,32,0.28)]"
        >
          <div className="grid grid-cols-4 h-16">
            {(
              [
                { id: 'home', label: 'Talk', icon: MessageCircle },
                { id: 'book', label: 'Book', icon: Calendar },
                { id: 'sessions', label: 'Bookings', icon: CalendarCheck2, count: bookings.length },
                { id: 'resources', label: 'Guides', icon: Sparkles },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    selectView(item.id)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                    active ? 'text-white font-semibold' : 'text-[#8F9BB8]'
                  }`}
                >
                  <span className="relative">
                    <Icon className={`size-5 ${active ? 'text-[#9B8FFA]' : ''}`} />
                    {'count' in item && item.count > 0 && (
                      <span className="absolute -right-2 -top-1 grid min-w-4 h-4 place-items-center rounded-full bg-[#6C5CE7] px-1 text-[9px] font-bold text-white">
                        {item.count > 9 ? '9+' : item.count}
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                  {active && <span className="absolute top-0 left-4 right-4 h-0.5 rounded-b-full bg-[#7A6CF6]" />}
                </button>
              )
            })}
          </div>
        </nav>
      )}
      </div>
    </div>
  )
}
