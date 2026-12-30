import type { Metadata } from 'next';
import './globals.css';
import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';
import { ThemeProvider } from '@/components/theme/theme-provider';

export const metadata: Metadata = {
  title: 'Qawire — API Testing Platform',
  description: 'Contract discovery, scenario generation, and live API testing.',
  icons: {
    icon: [
      { url: '/qawire-icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

const THEME_BOOTSTRAP_SCRIPT = `
(function () {
  try {
    var stored = window.localStorage.getItem('qawire-theme');
    var pref = (stored === 'light' || stored === 'dark' || stored === 'system') ? stored : 'dark';
    var resolved = pref === 'system'
      ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : pref;
    var storedAccent = window.localStorage.getItem('qawire-accent');
    var accent = (storedAccent === 'mono' || storedAccent === 'cobalt' || storedAccent === 'emerald') ? storedAccent : 'mono';
    var root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolved);
    root.setAttribute('data-accent', accent);
    root.style.colorScheme = resolved;
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" data-accent="mono" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="flex h-screen w-screen overflow-hidden text-zinc-900 dark:text-zinc-100 antialiased selection:bg-zinc-500/25 selection:text-zinc-900 dark:selection:bg-zinc-500/30 dark:selection:text-zinc-100">
        <ThemeProvider>
          <Sidebar />
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <Header />
            <main className="flex-1 overflow-y-auto">
              {children}
            </main>
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
