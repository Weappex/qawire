'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Moon, Plus, Settings, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';

export function Header() {
  const pathname = usePathname();
  const [serverUp, setServerUp] = useState<boolean | null>(null);
  const { resolvedTheme, toggleTheme } = useTheme();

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
    <header className="h-16 border-b border-slate-200 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/60 backdrop-blur-xl px-6 flex items-center justify-between shrink-0 z-20 transition-colors">
      {/* Left: Breadcrumb + NexusOps Engine Pulse Pill */}
      <div className="flex items-center gap-4 min-w-0">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <Link
            href="/"
            className="text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors font-medium"
          >
            Argus
          </Link>
          <span className="text-slate-300 dark:text-slate-600">/</span>
          <span className="text-slate-900 dark:text-slate-100 font-semibold truncate">
            {sectionLabel}
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800/80 text-[11px] font-mono text-slate-700 dark:text-slate-300">
          <span className="relative flex h-2 w-2">
            {serverUp !== false && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                serverUp === false ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
          </span>
          <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-semibold">
            Argus Engine
          </span>
          <span
            className={
              serverUp === false
                ? 'text-rose-600 dark:text-rose-400 font-bold'
                : 'text-emerald-600 dark:text-emerald-400 font-bold'
            }
          >
            {serverUp === false ? 'OFFLINE' : 'ONLINE'}
          </span>
        </div>
      </div>

      {/* Right: Theme Toggle, Settings & Primary Sky-Glow Action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          title={resolvedTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-900/60 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-800 hover:border-sky-500/40 text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-all"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-600" />
          )}
        </button>

        <Link
          href="/settings"
          title="AI & Execution Settings"
          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-900/60 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-800 hover:border-sky-500/40 text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-all"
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
