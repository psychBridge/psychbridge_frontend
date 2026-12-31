import type { Metadata, Viewport } from 'next'
import './globals.css'
import PwaClient from '@/components/pwa-client'

export const metadata: Metadata = {
  title: 'psycBridge — Private Support & Verified Clinicians',
  description:
    'Private anonymous Talk Now support and verified Indian mental health clinicians. Web & installable mobile web app.',
  applicationName: 'psycBridge',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'psycBridge',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: {
    telephone: true,
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/psycbridge-logo.png', sizes: '256x256', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#12182D',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;0,6..72,700;1,6..72,400&display=swap"
        />
      </head>
      <body className="font-pro-sans bg-[#F7F8FC] text-[#12182D] antialiased selection:bg-[#6C5CE7]/20 selection:text-[#12182D] relative min-h-dvh">
        <div className="relative z-10 flex min-h-dvh flex-col">
          <PwaClient />
          {children}
        </div>
      </body>
    </html>
  )
}
