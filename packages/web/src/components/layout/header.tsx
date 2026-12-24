'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Moon, Plus, Settings, Sun } from 'lucide-react';
import { useTheme, type AccentTheme } from '@/components/theme/theme-provider';

const ACCENT_OPTIONS: Array<{ id: AccentTheme; label: string; dotClass: string }> = [
  { id: 'mono', label: 'Monochrome Pro', dotClass: 'bg-zinc-900 dark:bg-zinc-100' },
  { id: 'cobalt', label: 'Precision Cobalt', dotClass: 'bg-blue-600' },
  { id: 'emerald', label: 'Industrial Emerald', dotClass: 'bg-emerald-500' },
];

export function Header() {
  const pathname = usePathname();
  const [serverUp, setServerUp] = useState<boolean | null>(null);
  const { resolvedTheme, accent, setAccent, toggleTheme } = useTheme();

  useEffect(() => {
    let mounted = true;
    fetch('/api/health')
      .then((res) => {
        if (mounted) setServerUp(res.ok);
      })
      .catch(() => {
        if (mounted) setServerUp(false);
      });
    return () => {
      mounted = false;
    };
  }, [pathname]);

  const sectionLabel =
    pathname === '/'
      ? 'Projects'
      : pathname.startsWith('/projects/new')
        ? 'New Project'
        : pathname.includes('/manual')
          ? 'Manual Console'
          : pathname.startsWith('/projects/')
            ? 'Workspace'
            : pathname.startsWith('/settings')
              ? 'Settings'
              : 'Projects';

  return (
    <header className="h-16 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-6 flex items-center justify-between shrink-0 z-20 transition-colors">
      {/* Left: Breadcrumb + Static Engine Status Pill */}
      <div className="flex items-center gap-4 min-w-0">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <Link
            href="/"
            className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors font-medium"
          >
            Qawire
          </Link>
          <span className="text-zinc-300 dark:text-zinc-600">/</span>
          <span className="text-zinc-900 dark:text-zinc-100 font-semibold truncate">
            {sectionLabel}
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
          <span
            className={`inline-block rounded-full h-2 w-2 ${
              serverUp === false ? 'bg-rose-500' : 'bg-emerald-500'
            }`}
          />
          <span className="text-zinc-500 dark:text-zinc-400 text-[10px] uppercase font-medium">
            Qawire Engine
          </span>
          <span
            className={
              serverUp === false
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : 'text-emerald-600 dark:text-emerald-400 font-semibold'
            }
          >
            {serverUp === false ? 'OFFLINE' : 'ONLINE'}
          </span>
        </div>
      </div>

      {/* Right: Accent Palette Switcher, Theme Toggle, Settings & Primary Action */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="hidden sm:inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
          role="group"
          aria-label="Accent color theme"
        >
          {ACCENT_OPTIONS.map((opt) => {
            const active = accent === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAccent(opt.id)}
                title={`Accent: ${opt.label}`}
                aria-label={`Accent: ${opt.label}`}
                aria-pressed={active}
                data-accent-option={opt.id}
                className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                  active
                    ? 'bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-600'
                    : 'border border-transparent hover:bg-zinc-200/70 dark:hover:bg-zinc-800/60'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${opt.dotClass}`} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          title={resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          className="p-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        <Link
          href="/settings"
          title="Settings & Appearance"
          className="p-2 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          <Settings className="w-4 h-4" />
        </Link>

        <Link href="/projects/new" className="btn btn-primary text-xs">
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </Link>
      </div>
    </header>
  );
}
