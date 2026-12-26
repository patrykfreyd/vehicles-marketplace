import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Script from 'next/script';
import { ThemeProvider, Toaster } from '@vehicles-marketplace/ui-web';
import { CompareProvider } from './_components/compare-selection';
import { AnalyticsLifecycle, MarketingConsent } from './_components/analytics';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vehicles Marketplace',
  description: 'Vehicles marketplace — buyer + seller web app.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: next-themes sets the `dark` class on <html>
    // before React hydrates (reading localStorage/system preference), so
    // the server-rendered class attribute legitimately differs from the
    // client's first paint — see next-themes' own docs on this exact line.
    <html lang="en" suppressHydrationWarning>
      <body>
        <Script src="/runtime-config.js" strategy="beforeInteractive" />
        <ThemeProvider>
          <AnalyticsLifecycle />
          <CompareProvider>{children}</CompareProvider>
          <footer className="mx-auto max-w-7xl px-4 py-4 text-sm text-textMuted">
            <MarketingConsent />
          </footer>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
