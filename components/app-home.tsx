'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  Building2,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Download,
  HeartHandshake,
  Home,
  Loader2,
  LockKeyhole,
  Menu,
  MessageCircle,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Video,
  X,
} from 'lucide-react'
import { seekerApi, SeekerApiError, type SeekerProfile } from '@/lib/seeker-api'
import {
  clearSeekerPrivateCache,
  readSeekerProfileCache,
  reconcileSeekerProfile,
  subscribeSeekerCacheEvents,
  touchSeekerProfileEtag,
} from '@/lib/seeker-local-cache'
import SiteLegalFooter from '@/components/site-legal-footer'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

const HOW_IT_WORKS_STEPS = [
  {
    num: '01',
    title: 'One Tap to Begin',
    desc: 'Choose an alias. Zero login, no real name required.',
    circleBg: 'bg-[#F1EEFF]',
    circleRing: 'ring-[#DDD6FE]',
    numColor: 'text-[#5243C2]',
  },
  {
    num: '02',
    title: 'Human in ~3 Minutes',
    desc: 'Instant connection to a supervised, empathetic listener or clinician.',
    circleBg: 'bg-[#E9E4FF]',
    circleRing: 'ring-[#CFC5FC]',
    numColor: 'text-[#4334B3]',
  },
  {
    num: '03',
    title: '8–10 Min Free Chat',
    desc: 'Emotion first, data later. No forced questionnaires or paywall.',
    circleBg: 'bg-[#141B35]',
    circleRing: 'ring-[#2B355C]',
    numColor: 'text-white',
  },
  {
    num: '04',
    title: 'Care That Fits You',
    desc: 'Stay anonymous or book Online, Offline, or At Home psychologists.',
    circleBg: 'bg-[#F1EEFF]',
    circleRing: 'ring-[#DDD6FE]',
    numColor: 'text-[#5243C2]',
  },
] as const

const TRUST_POINTS = [
  'One-tap talk',
  'Emotion first, data later',
  'End-to-end encrypted',
  'No paywall on first cry',
]

export default function AppHome() {
  const router = useRouter()
  const [redirecting, setRedirecting] = useState(false)
  const [seeker, setSeeker] = useState<SeekerProfile | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [isStandalone, setIsStandalone] = useState(false)

  // Pre-paint local hydration so reload renders cached basic session immediately with zero flash
  useIsomorphicLayoutEffect(() => {
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
    )

    const cached = readSeekerProfileCache()
    if (!cached?.data) return

    setSeeker(cached.data)
    const params = new URLSearchParams(window.location.search)
    const stayOnHome = params.get('portal') === '1' || params.get('home') === '1'
    if (!stayOnHome) {
      setRedirecting(true)
      router.replace('/seeker')
    }
  }, [router])

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams(window.location.search)
    const stayOnHome = params.get('portal') === '1' || params.get('home') === '1'
    const cached = readSeekerProfileCache()

    // If cached seeker already triggered redirect to /seeker, let /seeker run revalidation once
    if (cached?.data && !stayOnHome) {
      return
    }

    async function revalidateUserSession() {
      try {
        const res = await seekerApi.getMeConditional(cached?.etag)
        if (cancelled) return

        if (res.status === 'not_modified') {
          touchSeekerProfileEtag(res.etag)
          return
        }

        const diff = reconcileSeekerProfile(res.data, res.etag)
        if (!cached?.data || diff.changed) {
          setSeeker(diff.value)
        }
        if (!stayOnHome && diff.value) {
          setRedirecting(true)
          router.replace('/seeker')
        }
      } catch (e) {
        if (cancelled) return
        if (e instanceof SeekerApiError && (e.status === 401 || e.status === 403)) {
          clearSeekerPrivateCache()
          setSeeker(null)
          setRedirecting(false)
        }
      }
    }

    void revalidateUserSession()
    const unsubscribe = subscribeSeekerCacheEvents({
      onSignedOut: () => {
        if (!cancelled) {
          setSeeker(null)
          setRedirecting(false)
        }
      },
      onProfileUpdated: (profile) => {
        if (!cancelled) setSeeker(profile)
      },
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [router])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [mobileMenuOpen])

  function openInstallGuide() {
    setMobileMenuOpen(false)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('pb:open-install-pwa'))
    }
  }

  if (redirecting) {
    return (
      <div className="min-h-dvh bg-[#F7F8FC] text-[#12182D] grid place-items-center px-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src="/psycbridge-logo.png"
            alt="psycBridge"
            width={44}
            height={44}
            className="size-11 rounded-2xl object-cover shadow-sm ring-1 ring-[#E5E8F2]"
          />
          <div className="flex items-center gap-2 text-sm font-medium text-[#4F5973]">
            <Loader2 className="size-4 animate-spin text-[#6C5CE7]" />
            <span>Opening your quiet space…</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-[#F7F8FC] text-[#12182D] flex flex-col">
      {/* Top 24x7 Crisis Helpline Bar (Desktop + Mobile) */}
      <div className="border-b border-white/[0.08] bg-[#0D1326] px-3 py-1 text-center text-[11px] sm:text-xs font-medium text-[#C5CEE6]">
        <a
          href="tel:14416"
          className="inline-flex min-h-9 items-center justify-center gap-1.5 py-0.5 leading-snug text-[#C5CEE6] hover:text-white no-underline"
        >
          <PhoneCall className="size-3.5 shrink-0 text-[#9B8FFA]" />
          <span>
            In crisis? Call <strong className="font-semibold text-white underline decoration-[#7A6CF6] underline-offset-2 whitespace-nowrap">Tele-MANAS 24×7 (14416)</strong>
          </span>
        </a>
      </div>

      {/* Midnight Navy Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#12182D]/96 backdrop-blur-md">
        <div className="mx-auto flex min-h-15 sm:min-h-16 max-w-6xl items-center justify-between gap-2 sm:gap-3 px-3.5 sm:px-6 lg:px-8 py-2">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 text-white no-underline min-w-0">
            <img
              src="/psycbridge-logo.png"
              alt="psycBridge"
              width={36}
              height={36}
              className="size-9 shrink-0 rounded-xl object-cover shadow-xs ring-1 ring-white/15"
            />
            <span className="min-w-0">
              <strong className="block text-[15px] sm:text-base font-semibold tracking-tight leading-tight text-white">
                psycBridge
              </strong>
              <span className="hidden min-[380px]:block truncate text-[10.5px] sm:text-[11px] text-[#9BA6C5]">
                Talk. Heal. Grow.
              </span>
            </span>
          </Link>

          {/* Desktop Center Anchor Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#B8C2DE]"
          >
            <Link href="/seeker" className="hover:text-white transition-colors no-underline">
              Talk Now (Anonymous)
            </Link>
            <span aria-hidden="true" className="text-white/20">·</span>
            <a href="#how-it-works" className="hover:text-white transition-colors no-underline">
              How It Works
            </a>
            <span aria-hidden="true" className="text-white/20">·</span>
            <a href="#privacy-ethics" className="hover:text-white transition-colors no-underline">
              Privacy &amp; Ethics
            </a>
          </nav>

          {/* Desktop Right Actions */}
          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            {!isStandalone && (
              <button
                type="button"
                onClick={openInstallGuide}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-medium text-[#D6DDF0] transition-colors hover:bg-white/[0.12] hover:text-white"
              >
                <Download className="size-3.5" />
                Install App
              </button>
            )}
            {seeker ? (
              <Link
                href="/seeker"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white transition-all no-underline"
              >
                <span className="max-w-[140px] truncate">Open Portal ({seeker.displayAlias})</span>
                <ArrowRight className="size-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white transition-colors hover:bg-white/[0.12] no-underline"
                >
                  Sign In
                </Link>
                <Link
                  href="/seeker?tab=book"
                  className="inline-flex h-10 items-center justify-center rounded-xl pb-indigo-pill px-4 text-xs font-semibold text-white transition-all no-underline"
                >
                  Book Session
                </Link>
              </>
            )}
          </div>

          {/* Mobile Right Controls (44px+ touch targets) */}
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              className="grid size-11 place-items-center rounded-xl border border-white/15 bg-white/[0.07] text-white hover:bg-white/[0.14]"
            >
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <Link
              href="/seeker"
              className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl pb-indigo-pill px-3.5 text-xs font-semibold text-white no-underline"
            >
              {seeker ? 'Portal' : 'Talk Now'}
            </Link>
          </div>
        </div>

        {/* Mobile Slide-Down Drawer */}
        {mobileMenuOpen && (
          <div className="relative z-30 border-t border-white/10 bg-[#151D38] px-4 py-4 shadow-2xl md:hidden">
            <nav className="flex flex-col gap-1 text-sm font-medium text-white" aria-label="Mobile menu">
              <Link
                href="/seeker"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center justify-between rounded-xl px-3 py-2.5 hover:bg-white/[0.08] no-underline text-white"
              >
                <span>Talk Now (Anonymous)</span>
                <ArrowRight className="size-4 text-[#9B8FFA]" />
              </Link>
              <Link
                href="/seeker?tab=book"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center justify-between rounded-xl px-3 py-2.5 hover:bg-white/[0.08] no-underline text-white"
              >
                <span>Book a Psychologist</span>
                <ArrowRight className="size-4 text-[#9B8FFA]" />
              </Link>
              <a
                href="#how-it-works"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3 py-2.5 hover:bg-white/[0.08] no-underline text-[#C5CEE6]"
              >
                How It Works
              </a>
              <a
                href="#privacy-ethics"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3 py-2.5 hover:bg-white/[0.08] no-underline text-[#C5CEE6]"
              >
                Privacy &amp; Ethics
              </a>
              <div className="my-2 border-t border-white/10" />
              <div className="flex flex-col gap-2 pt-1">
                {!seeker && (
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] text-sm font-semibold text-white no-underline"
                  >
                    Sign In
                  </Link>
                )}
                {!isStandalone && (
                  <button
                    type="button"
                    onClick={openInstallGuide}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl pb-indigo-pill text-sm font-semibold text-white"
                  >
                    <Download className="size-4" />
                    Install psycBridge Web App
                  </button>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* Full-screen backdrop beneath sticky header when mobile drawer is open */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-20 bg-[#0B1020]/55 backdrop-blur-[1px] md:hidden"
        />
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 lg:px-8">
        {/* Signed-in continuity banner */}
        {seeker && (
          <section className="mt-5 rounded-2xl border border-[#C6EBD9] bg-[#ECFDF5] px-4 py-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#065F46]">
              <CheckCircle2 className="size-4 text-[#059669]" />
              <span>Signed in as {seeker.displayAlias}</span>
            </div>
            <Link
              href="/seeker"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#059669] px-3.5 text-xs font-semibold text-white hover:bg-[#047857] no-underline"
            >
              <HeartHandshake className="size-3.5" />
              Continue to Client Portal →
            </Link>
          </section>
        )}

        {/* HERO SECTION — Midnight Navy Split Banner matching Dashboard Reference */}
        <section className="pt-5 pb-10 sm:pt-8 sm:pb-14 lg:pt-10 lg:pb-16">
          <div className="pb-navy-hero overflow-hidden rounded-2xl sm:rounded-[24px] border border-[#232D52] shadow-[0_22px_54px_rgba(16,22,43,0.18)]">
            <div className="grid items-stretch lg:grid-cols-[1.28fr_0.92fr]">
              {/* Left Copy + Primary CTAs */}
              <div className="flex flex-col justify-center p-6 sm:p-8 lg:p-11 text-left">
                <p className="inline-flex items-center gap-2 font-pro-mono text-[11px] font-medium uppercase tracking-wider text-[#9FA9C9]">
                  <span className="size-2 rounded-full bg-[#7A6CF6]" />
                  Licensed Mental Health Professionals · India
                </p>

                <h1 className="mt-3 text-[28px] leading-[1.15] font-bold tracking-[-0.02em] text-white sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
                  Private support when you need it. Verified clinicians you can trust.
                </h1>

                <div className="mt-4">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7A6CF6]/35 bg-[#7A6CF6]/15 px-3.5 py-1 text-[12.5px] sm:text-[13px] font-medium text-[#D8D3FF]">
                    <LockKeyhole className="size-3.5 text-[#A59BFA]" />
                    <span>Privacy so deep, even family doesn&apos;t know if you don&apos;t want them to.</span>
                  </span>
                </div>

                <p className="mt-4 max-w-xl text-sm sm:text-[15px] leading-relaxed text-[#B8C2DE]">
                  No forced forms, no judgment, zero sign-up required. Talk anonymously with a supervised
                  listener in minutes, or book private Online, Offline, and At Home sessions with verified
                  Indian psychologists.
                </p>

                {/* Primary & Secondary CTAs */}
                <div className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                  <Link
                    href="/seeker"
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl pb-indigo-pill px-5 sm:px-6 py-3 text-center text-[13.5px] sm:text-sm font-semibold text-white transition-all hover:-translate-y-0.5 active:translate-y-0 no-underline"
                  >
                    <MessageCircle className="size-4.5 shrink-0" />
                    <span>Start Anonymous Talk Now (Free)</span>
                    <ArrowRight className="size-4 shrink-0" />
                  </Link>

                  <Link
                    href="/seeker?tab=book"
                    className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/18 bg-white/[0.06] px-5 py-3 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-white/[0.12] no-underline"
                  >
                    <CalendarCheck2 className="size-4 shrink-0 text-[#A59BFA]" />
                    Book a Psychologist
                  </Link>
                </div>

                {/* Inline Trust Checklist */}
                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-4 text-[11.5px] sm:text-xs text-[#A9B4D4]">
                  {TRUST_POINTS.map((point) => (
                    <span key={point} className="inline-flex items-center gap-1.5">
                      <Check className="size-3.5 text-[#8D82FA]" strokeWidth={2.5} />
                      <span>{point}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Right Clinician Portrait Panel */}
              <div className="relative min-h-[260px] sm:min-h-[320px] lg:min-h-full bg-[#161E3A] overflow-hidden border-t lg:border-t-0 lg:border-l border-white/10">
                <img
                  src="/hero-clinician.png"
                  alt="Verified Indian clinical psychologist ready for a calm private video consultation"
                  width={912}
                  height={632}
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover object-top"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0D1326]/95 via-[#0D1326]/55 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 text-white">
                  <p className="text-xs sm:text-[13px] font-semibold leading-snug text-white">
                    Verified Clinical Psychologists · RCI &amp; Council Checked
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#C8D1EB]">
                    <span className="inline-flex items-center gap-1 text-[#A59BFA] font-medium">
                      <span className="size-1.5 rounded-full bg-[#34D399]" /> Private video rooms active today
                    </span>
                    <span>· Online, Offline &amp; At Home</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS SECTION — Desktop Horizontal Stepper + Mobile Zig-Zag Path */}
        <section
          id="how-it-works"
          className="scroll-mt-20 border-t border-[#E5E8F2] py-10 sm:py-14"
        >
          <div className="text-center">
            <p className="font-pro-mono text-[11px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
              Simple &amp; Confidential
            </p>
            <h2 className="mt-1 text-2xl sm:text-[32px] font-bold tracking-tight text-[#12182D]">
              How It Works — Simple &amp; Gentle
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#66708A]">
              Zero bureaucracy. Designed so reaching out feels effortless on mobile or desktop.
            </p>
          </div>

          {/* DESKTOP HORIZONTAL 4-STEP FLOW WITH CURVED DASHED ARROWS */}
          <div className="relative mt-10 hidden md:block">
            <div className="grid grid-cols-4 gap-6">
              {HOW_IT_WORKS_STEPS.map((item, idx) => (
                <div key={item.num} className="relative flex flex-col items-center text-center">
                  {/* Curved dashed SVG connector arcing to the next circle */}
                  {idx < HOW_IT_WORKS_STEPS.length - 1 && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 130 34"
                      fill="none"
                      className="pointer-events-none absolute top-5 left-[calc(50%+44px)] w-[calc(100%-64px)] text-[#A59BFA]"
                    >
                      {idx % 2 === 0 ? (
                        <>
                          <path
                            d="M4 22 C 36 4, 88 4, 120 19"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeDasharray="5 5"
                            strokeLinecap="round"
                          />
                          <path
                            d="M113 12.5 L121.5 19.5 L112 23.5"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </>
                      ) : (
                        <>
                          <path
                            d="M4 12 C 36 28, 88 28, 120 14"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeDasharray="5 5"
                            strokeLinecap="round"
                          />
                          <path
                            d="M112 10.5 L121.5 13.5 L114 21"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </>
                      )}
                    </svg>
                  )}

                  {/* Double-ring navy/indigo medallion */}
                  <div
                    className={`grid size-19 place-items-center rounded-full ${item.circleBg} ring-1 ${item.circleRing} p-1.5 shadow-[0_6px_18px_rgba(18,24,45,0.08)]`}
                  >
                    <div className="grid size-full place-items-center rounded-full border border-white/25">
                      <span className={`font-pro-mono text-xl font-bold ${item.numColor}`}>
                        {item.num}
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-4 text-sm font-semibold text-[#12182D]">{item.title}</h3>
                  <p className="mt-1.5 max-w-[210px] text-xs leading-relaxed text-[#555E7A]">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* MOBILE WINDING ZIG-ZAG STEPPER */}
          <div className="mt-7 space-y-1 md:hidden">
            {HOW_IT_WORKS_STEPS.map((item, idx) => {
              const alignRight = idx % 2 === 1
              return (
                <div key={item.num}>
                  <div
                    className={`flex items-center gap-3.5 ${
                      alignRight ? 'flex-row-reverse text-right pl-6' : 'flex-row text-left pr-6'
                    }`}
                  >
                    <div
                      className={`grid size-13 shrink-0 place-items-center rounded-full ${item.circleBg} ring-1 ${item.circleRing} p-1 shadow-xs`}
                    >
                      <div className="grid size-full place-items-center rounded-full border border-white/25">
                        <span className={`font-pro-mono text-base font-bold ${item.numColor}`}>
                          {item.num}
                        </span>
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[13.5px] font-semibold text-[#12182D]">{item.title}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#555E7A]">{item.desc}</p>
                    </div>
                  </div>

                  {idx < HOW_IT_WORKS_STEPS.length - 1 && (
                    <div className="flex justify-center py-0.5">
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 180 34"
                        fill="none"
                        className="h-7 w-44 text-[#A59BFA]"
                      >
                        {idx % 2 === 0 ? (
                          <>
                            <path
                              d="M26 3 C 42 22, 128 12, 152 29"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeDasharray="4 4"
                              strokeLinecap="round"
                            />
                            <path
                              d="M145 23.5 L153.5 30 L144.5 32.5"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </>
                        ) : (
                          <>
                            <path
                              d="M154 3 C 138 22, 52 12, 28 29"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeDasharray="4 4"
                              strokeLinecap="round"
                            />
                            <path
                              d="M35 23.5 L26.5 30 L35.5 32.5"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </>
                        )}
                      </svg>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        {/* CARE OPTIONS + PRIVACY & ETHICS + MOBILE PWA SECTION */}
        <section id="privacy-ethics" className="scroll-mt-20 pb-12 sm:pb-16">
          <div className="grid gap-5 md:grid-cols-2">
            {/* Care Modes Card */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-7 shadow-[0_4px_20px_rgba(17,23,43,0.04)]">
              <div>
                <p className="font-pro-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                  Choose How You Want to Connect
                </p>
                <h2 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-[#12182D]">
                  Start anonymously. Step up when ready.
                </h2>
                <p className="mt-2 text-xs sm:text-[13.5px] leading-relaxed text-[#4F5973]">
                  Begin with a free anonymous conversation, or schedule a structured consultation
                  with verified psychologists across three focused service modes.
                </p>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border-2 border-[#7A6CF6] bg-[#F7F5FF] px-2 py-3 text-center">
                    <span className="mx-auto grid size-8 place-items-center rounded-lg bg-[#141A33] text-white">
                      <Video className="size-4" />
                    </span>
                    <strong className="mt-2 block text-xs font-semibold text-[#12182D]">Online</strong>
                    <span className="block text-[10.5px] leading-tight text-[#555E7A]">In-app video</span>
                  </div>
                  <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] px-2 py-3 text-center">
                    <span className="mx-auto grid size-8 place-items-center rounded-lg bg-[#F1EEFF] text-[#6354DC]">
                      <Building2 className="size-4" />
                    </span>
                    <strong className="mt-2 block text-xs font-semibold text-[#12182D]">Offline</strong>
                    <span className="block text-[10.5px] leading-tight text-[#66708A]">Private clinic</span>
                  </div>
                  <div className="rounded-xl border border-[#F5E0A3] bg-[#FFFBEB]/85 px-2 py-3 text-center">
                    <span className="mx-auto grid size-8 place-items-center rounded-lg bg-[#FEF3C7] text-[#B45309]">
                      <Home className="size-4" />
                    </span>
                    <strong className="mt-2 block text-xs font-semibold text-[#78350F]">At Home</strong>
                    <span className="block text-[10.5px] leading-tight text-[#92400E]">Gold Premium</span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#ECEFF7] pt-4 text-xs">
                <Link
                  href="/seeker?tab=book"
                  className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-[#5B4BD6] hover:underline no-underline"
                >
                  Explore Verified Psychologists <ArrowRight className="size-3.5 shrink-0" />
                </Link>
                <Link
                  href="/seeker"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#F1EEFF] px-3.5 font-semibold text-[#5243C2] hover:bg-[#E5DFFF] no-underline"
                >
                  Talk Free Now
                </Link>
              </div>
            </article>

            {/* Privacy, Ethics & Installable WebApp Card */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E5E8F2] bg-white p-5 sm:p-7 shadow-[0_4px_20px_rgba(17,23,43,0.04)]">
              <div>
                <p className="font-pro-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#6C5CE7]">
                  Confidential Care &amp; Web App
                </p>
                <h2 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-[#12182D]">
                  Built for deep discretion on every screen.
                </h2>
                <ul className="mt-3.5 space-y-2.5 text-xs sm:text-[13px] text-[#4F5973]">
                  <li className="flex items-start gap-2.5">
                    <LockKeyhole className="mt-0.5 size-4 shrink-0 text-[#6C5CE7]" />
                    <span>
                      <strong className="text-[#12182D]">AES-256-GCM encryption &amp; 48h auto-purge</strong>{' '}
                      for anonymous chats — nothing lingers unless you choose to save it.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#059669]" />
                    <span>
                      <strong className="text-[#12182D]">MHCA 2017 &amp; DPDP Act 2023 aligned</strong>{' '}
                      with instant Tele-MANAS (14416) SOS escalation whenever needed.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Smartphone className="mt-0.5 size-4 shrink-0 text-[#6C5CE7]" />
                    <span>
                      <strong className="text-[#12182D]">Mobile Web + Installable PWA WebApp</strong> — use
                      instantly in your browser or install on Android, iPhone, or desktop for stealth
                      one-tap access.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#ECEFF7] pt-4 text-xs">
                {!isStandalone ? (
                  <button
                    type="button"
                    onClick={openInstallGuide}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl pb-indigo-pill px-3.5 py-2 font-semibold text-white transition-all"
                  >
                    <Download className="size-3.5 shrink-0" />
                    Install Mobile / Desktop App
                  </button>
                ) : (
                  <span className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-[#059669]">
                    <CheckCircle2 className="size-3.5" /> Running as Installed Web App
                  </span>
                )}
                <a
                  href="tel:14416"
                  className="inline-flex min-h-10 items-center font-pro-mono text-[11px] font-semibold text-[#5243C2] hover:underline no-underline"
                >
                  SOS · 14416
                </a>
              </div>
            </article>
          </div>
        </section>
      </main>

      {/* Full Editorial Legal & Crisis Footer (from Webpage Landing page Bottom.docx) */}
      <SiteLegalFooter
        showInstallButton={!isStandalone}
        onInstallClick={openInstallGuide}
      />
    </div>
  )
}
