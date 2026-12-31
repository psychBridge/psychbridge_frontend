'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react'
import {
  bookingApi,
  type PaymentOrder,
  type PaymentVerifyResult,
} from '@/lib/booking-api'

interface LineItem {
  label: string
  amountInr: number
  highlight?: boolean
}

interface PaymentCheckoutModalProps {
  open: boolean
  title: string
  subtitle: string
  order: PaymentOrder | null
  lineItems: LineItem[]
  deviceUuid?: string
  onClose: () => void
  onVerified: (result: PaymentVerifyResult) => void
}

const METHODS = [
  { id: 'upi', label: 'UPI / QR', detail: 'GPay, PhonePe, Paytm, BHIM', icon: Smartphone },
  { id: 'card', label: 'Card', detail: 'Visa, Mastercard, RuPay', icon: CreditCard },
  { id: 'netbanking', label: 'NetBanking', detail: 'All major Indian banks', icon: Building2 },
] as const

export default function PaymentCheckoutModal({
  open,
  title,
  subtitle,
  order,
  lineItems,
  deviceUuid,
  onClose,
  onVerified,
}: PaymentCheckoutModalProps) {
  const [method, setMethod] = useState<'upi' | 'card' | 'netbanking'>('upi')
  const [upiInput, setUpiInput] = useState('client@upi')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!open || !order) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open, order, busy, onClose])

  if (!open || !order) return null

  const isPlaceholder = order.providerMode === 'placeholder'

  async function handlePay() {
    if (!order || busy) return
    setBusy(true)
    setErr('')
    try {
      if (isPlaceholder) {
        const result = await bookingApi.completePlaceholderPayment(order.id, {
          paymentMethod: method,
          deviceUuid,
        })
        onVerified(result)
      } else {
        setErr(
          `Live ${order.provider.toUpperCase()} checkout requires the provider SDK script for key ${order.keyId}.`,
        )
      }
    } catch (e) {
      setErr((e as Error).message || 'Payment verification failed. Please retry.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1020]/60 p-0 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Payment Gateway Checkout"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-[#E5E8F2] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 pb-navy-hero px-4 sm:px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="font-pro-mono text-[10px] font-semibold uppercase tracking-wider text-[#A59BFA]">
                psycBridge Secure Checkout
              </span>
              <span className="rounded-md bg-white/15 px-1.5 py-0.5 font-pro-mono text-[10px] font-medium text-white">
                {isPlaceholder ? 'GATEWAY SANDBOX' : order.provider.toUpperCase()}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold leading-snug">{title}</h2>
            <p className="mt-0.5 text-xs text-[#C5CEE6]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close checkout"
            className="grid size-10 shrink-0 place-items-center rounded-xl text-[#C5CEE6] hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <X className="size-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-4 sm:p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
          {/* Itemized Breakdown */}
          <div className="rounded-xl border border-[#E5E8F2] bg-[#FAFBFD] p-3.5 space-y-2 text-xs">
            {lineItems.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-2">
                <span className={item.highlight ? 'font-medium text-[#B45309]' : 'text-[#4F5973]'}>
                  {item.label}
                </span>
                <span
                  className={`font-pro-mono font-semibold ${
                    item.highlight ? 'text-[#B45309]' : 'text-[#12182D]'
                  }`}
                >
                  ₹{item.amountInr.toLocaleString('en-IN')}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-[#E5E8F2] pt-2 text-sm">
              <strong className="text-[#12182D]">Total Payable</strong>
              <strong className="font-pro-mono text-base text-[#5243C2]">
                ₹{order.amountInr.toLocaleString('en-IN')}
              </strong>
            </div>
          </div>

          {/* Method selector */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#12182D]">Select Payment Method</p>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map((m) => {
                const Icon = m.icon
                const active = method === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`flex flex-col items-center gap-1 rounded-xl border py-3 px-2 text-center transition-all ${
                      active
                        ? 'border-2 border-[#7A6CF6] bg-[#F7F5FF] text-[#4334B3]'
                        : 'border-[#D6DCEB] bg-white text-[#4F5973] hover:border-[#A59BFA]'
                    }`}
                  >
                    <Icon className="size-4" />
                    <span className="text-xs font-semibold">{m.label}</span>
                  </button>
                )
              })}
            </div>
            {method === 'upi' && (
              <div className="pt-1">
                <label className="mb-1 block text-[11px] font-medium text-[#4F5973]" htmlFor="pb-pay-upi">
                  UPI ID (Sandbox test handle)
                </label>
                <input
                  id="pb-pay-upi"
                  type="text"
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value)}
                  placeholder="yourname@upi"
                  className="h-10.5 w-full rounded-xl border border-[#D6DCEB] bg-white px-3 text-sm text-[#12182D] outline-none focus:border-[#6C5CE7]"
                />
              </div>
            )}
          </div>

          {isPlaceholder && (
            <div className="rounded-xl border border-[#DDD6FE] bg-[#F7F5FF] px-3 py-2 text-[11px] text-[#3B3080]">
              <strong className="font-semibold">Gateway Integration Ready:</strong> Running in sandbox placeholder
              mode with real server-side HMAC-SHA256 signature verification. Order{' '}
              <code className="font-pro-mono">{order.providerOrderId}</code>.
            </div>
          )}

          {err && (
            <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
              <AlertCircle className="size-4 shrink-0" />
              <span>{err}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col-reverse min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="min-h-11 rounded-xl border border-[#D6DCEB] bg-white px-4 text-xs font-medium text-[#3B4461] hover:bg-[#F4F2FF] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handlePay()}
              disabled={busy}
              className="inline-flex min-h-11.5 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl pb-indigo-pill px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Verifying payment…
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4 shrink-0" /> Pay ₹{order.amountInr.toLocaleString('en-IN')} securely
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#66708A] pt-1 border-t border-[#ECEFF7]">
            <span className="inline-flex items-center gap-1">
              <LockKeyhole className="size-3 text-[#059669]" /> 256-bit encrypted checkout
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="size-3 text-[#6C5CE7]" /> HMAC verified
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
