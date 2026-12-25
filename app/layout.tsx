import './tokens.css';
import './reset/base.css';
import './shell.css';
import './components.css';
import './surfaces.css';
import AppChrome from '@/components/AppChrome';
import AppProviders from '@/components/providers/AppProviders';
import CalendarAutoSync from '@/components/connections/CalendarAutoSync';
import {
  ANDROID_AUTH_RETURN_SCRIPT,
  ANDROID_NATIVE_AUTH_SCRIPT,
} from '@/lib/android/openInApp';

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
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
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
                  var nativeShell = typeof window.DokkitShareFilesNative !== 'undefined';
                  if (nativeShell) {
                    try {
                      sessionStorage.setItem('dokkit-splash-seen', '1');
                    } catch (e) {}
                  }
                  if (nativeShell || sessionStorage.getItem('dokkit-splash-seen') === '1') {
                    document.documentElement.setAttribute('data-dokkit-splash-seen', '1');
                  }
                } catch (e) {}
              })();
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
              ${ANDROID_NATIVE_AUTH_SCRIPT}
              ${ANDROID_AUTH_RETURN_SCRIPT}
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
        <AppProviders>
          <AppChrome>{children}</AppChrome>
          <CalendarAutoSync />
        </AppProviders>
      </body>
    </html>
  );
}
