import Link from 'next/link'
import { LANDING_BOTTOM_CONTENT } from '@/lib/policy-content'

interface SiteLegalFooterProps {
  onInstallClick?: () => void
  showInstallButton?: boolean
}

export default function SiteLegalFooter({
  onInstallClick,
  showInstallButton = false,
}: SiteLegalFooterProps) {
  return (
    <footer className="border-t border-[#E5E8F2] bg-[#F1F3FA] text-[#555E7A]">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        {/* Top Row: Contact + Registration & Sign-In Links */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
          <p className="m-0 leading-relaxed text-[#4F5973]">
            {LANDING_BOTTOM_CONTENT.contactHeading}{' '}
            <a
              href={`mailto:${LANDING_BOTTOM_CONTENT.contactEmail}`}
              className="inline-block py-1 font-medium text-[#5243C2] hover:underline no-underline"
            >
              {LANDING_BOTTOM_CONTENT.contactEmail}
            </a>
          </p>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            <Link href="/login" className="inline-flex min-h-9 items-center text-[#5243C2] hover:underline no-underline">
              Sign In
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link
              href="/professional/register"
              className="inline-flex min-h-9 items-center text-[#5243C2] hover:underline no-underline"
            >
              Practitioner Registration
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link
              href="/professional/login"
              className="inline-flex min-h-9 items-center text-[#5243C2] hover:underline no-underline"
            >
              Practitioner Sign In
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link href="/listener/login" className="inline-flex min-h-9 items-center text-[#5243C2] hover:underline no-underline">
              Listener Sign In
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link href="/admin/login" className="inline-flex min-h-9 items-center text-[#5243C2] hover:underline no-underline">
              Admin
            </Link>
          </div>
        </div>

        {/* Middle Row: Compact Legal Links */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E8F2] pt-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-medium text-[#12182D]">{LANDING_BOTTOM_CONTENT.copyright}</span>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link href="/privacy" className="inline-flex min-h-9 items-center text-[#555E7A] hover:text-[#12182D] no-underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link
              href="/terms-of-service"
              className="inline-flex min-h-9 items-center text-[#555E7A] hover:text-[#12182D] no-underline"
            >
              Terms of Service
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link href="/terms" className="inline-flex min-h-9 items-center text-[#555E7A] hover:text-[#12182D] no-underline">
              Terms &amp; Conditions
            </Link>
            <span aria-hidden="true" className="text-[#C5CCE0]">
              ·
            </span>
            <Link href="/policies" className="inline-flex min-h-9 items-center text-[#555E7A] hover:text-[#12182D] no-underline">
              All Policies
            </Link>
          </div>

          {showInstallButton && onInstallClick && (
            <button
              type="button"
              onClick={onInstallClick}
              className="inline-flex min-h-9 items-center text-xs font-medium text-[#5243C2] hover:underline"
            >
              Install Web App
            </button>
          )}
        </div>

        {/* Bottom Plain Crisis Text (from Webpage Landing page Bottom.docx) */}
        <p className="m-0 text-[11px] leading-relaxed text-[#6B7490]">
          <strong className="font-medium text-[#4F5973]">
            {LANDING_BOTTOM_CONTENT.crisisTitle}
          </strong>{' '}
          If you or someone you know is facing a life-threatening emergency or severe mental health
          distress, please visit the nearest hospital or contact a trusted loved one for support.
          For immediate, 24/7 mental health assistance, call the national Tele MANAS helpline at{' '}
          <a href="tel:14416" className="underline text-[#4F5973]">
            14416
          </a>{' '}
          or{' '}
          <a href="tel:18008914416" className="underline text-[#4F5973]">
            1-800-891-4416
          </a>
          .
        </p>
      </div>
    </footer>
  )
}
