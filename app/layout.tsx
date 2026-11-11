import './globals.css';
import './ux-design-tokens.css';
import './ux-grammar-foundation.css';
import './ux-today-calm.css';
import './ux-capture-proposals.css';
import './ux-cross-lens-identity.css';
import './dokkit-v4-foundation.css';
import './desktop-surface.css';
import './desktop-phase-2.css';
import './desktop-heart.css';
import './desktop-legacy.css';
import './desktop-complete.css';
import './desktop-jobs-convergence.css';
import './desktop-settings.css';
import './error-boundary.css';
import './dokkit-splash.css';
import './observation-layout-fix.css';
import './observation-capture.css';
import './dokkit-player.css';
import './job-mobile.css';
import './today-header.css';
import './ux-instrument.css';
import './ux-nav.css';
import './ux-surface-tabs.css';
import './ux-task-card.css';
import './ux-task-reveal.css';
import './ux-task-detail.css';
import './ux-desk-today.css';
import './ux-meetings.css';
import './ux-travel.css';
import './surface-system.css';
import './pill-reveal.css';
import './travel-aware.css';
import './ux-world-class-instrument.css';
import './ux-capture-paper.css';
import './ux-today-product.css';
import './ux-act-product.css';
import './ux-design-primitives.css';
import './ux-trip-design-parity.css';
import './phase-d-motion.css';
import './phase-f-wayfinding.css';
import './experience-frame.css';
import './experience-objects.css';
import './experience-job-object.css';
import './experience-meeting-object.css';
import './experience-travel-object.css';
import './experience-navigation.css';
import './instrument-tokens.css';
import './instrument-shell.css';
import './instrument-r4-layout.css';
import './instrument-objects.css';
import './instrument-today.css';
import './today-day-figure.css';
import './instrument-jobs-meetings.css';
import './instrument-travel.css';
import './instrument-nav.css';
import './instrument-system-dock.css';
/* Last: product expression aligns to dokkit.space (tool, not spa) */
import './visual-align-space.css';
import DokkitSplash from '@/components/DokkitSplash';
import AppChrome from '@/components/AppChrome';
import AppProviders from '@/components/providers/AppProviders';

export const metadata = {
  title: 'Dokkit',
  description: 'A personal thinking tool that understands time',
  manifest: '/app/manifest.json',
  icons: {
    icon: [
      { url: '/app/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/app/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/app/android-chrome-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/app/android-chrome-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/app/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: ['/favicon.ico'],
  },
};

export const viewport = {
  themeColor: '#2451d4',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function () {
                try {
                  var stored = localStorage.getItem('dokkit-theme');
                  var resolved = stored;
                  if (!resolved || resolved === 'system') {
                    resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
                      ? 'dark'
                      : 'light';
                  }
                  if (resolved === 'dark') {
                    document.documentElement.setAttribute('data-theme', 'dark');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..800&family=JetBrains+Mono:wght@500;600&family=Space+Mono:wght@400;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <DokkitSplash />
        <AppProviders>
          <AppChrome>{children}</AppChrome>
        </AppProviders>
      </body>
    </html>
  );
}
