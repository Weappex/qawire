'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  ShieldCheck,
  FolderGit2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';

interface SidebarProject {
  id: string;
  name: string;
  lastHealthScore?: number | null;
}

export function Sidebar() {
  const pathname = usePathname();
  const [recentProjects, setRecentProjects] = useState<SidebarProject[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [planBadge, setPlanBadge] = useState<{ label: string; isPaid: boolean }>({
    label: 'FREE',
    isPaid: false,
  });

  useEffect(() => {
    let mounted = true;
    api
      .getProjects()
      .then((list) => {
        if (mounted && Array.isArray(list)) {
          setRecentProjects(list.slice(0, 7));
        }
      })
      .catch(() => {});
    api
      .getLicense()
      .then((lic) => {
        if (!mounted || !lic?.plan) return;
        const map: Record<string, { label: string; isPaid: boolean }> = {
          community: { label: 'FREE', isPaid: false },
          trial: { label: 'TRIAL', isPaid: true },
          pro: { label: 'PRO', isPaid: true },
          team: { label: 'TEAM', isPaid: true },
          enterprise: { label: 'ENT', isPaid: true },
        };
        setPlanBadge(map[lic.plan] || { label: 'FREE', isPaid: false });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [pathname]);

  const navItems = [
    { href: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    { href: '/projects/new', label: 'New Project', icon: Plus, exact: false },
    { href: '/settings', label: 'Settings', icon: Settings, exact: false },
  ];

  return (
    <aside
      className={cn(
        'border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0c0c0e] flex flex-col justify-between select-none shrink-0 h-screen overflow-hidden z-30 transition-all duration-200',
        collapsed ? 'w-16' : 'w-56'
      )}
    >
      <div className="flex flex-col flex-1 min-h-0">
        {/* Brand Header */}
        <div
          className={cn(
            'h-16 flex items-center border-b border-zinc-200 dark:border-zinc-800 shrink-0 bg-white dark:bg-[#0c0c0e]',
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          )}
        >
          {!collapsed && (
            <Link
              href="/"
              className="flex items-center gap-3 min-w-0 hover:opacity-90 transition-opacity"
            >
              <div className="w-8 h-8 rounded-lg qawire-brand-mark flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-1.5">
                  Qawire
                  <span
                    className={cn(
                      'text-[9px] uppercase font-mono px-1.5 py-0.5 rounded border font-semibold',
                      planBadge.isPaid
                        ? 'qawire-nav-active'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800'
                    )}
                  >
                    {planBadge.label}
                  </span>
                </h1>
                <p className="text-[9px] text-zinc-500 dark:text-zinc-400 tracking-wider font-mono font-medium truncate">
                  API QA CONTROL
                </p>
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 border border-transparent hover:border-zinc-200 dark:hover:border-zinc-800 transition-colors shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Primary Navigation */}
        <nav className={cn('space-y-5 overflow-y-auto flex-1', collapsed ? 'p-2' : 'p-3')}>
          <div className="space-y-1">
            {!collapsed && (
              <div className="px-3 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
                PLATFORM
              </div>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'flex items-center rounded-lg text-sm font-medium transition-colors',
                    collapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2',
                    isActive
                      ? 'qawire-nav-active font-semibold'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-transparent'
                  )}
                >
                  <Icon
                    className={cn(
                      'w-4 h-4 shrink-0',
                      isActive ? 'opacity-100' : 'text-zinc-500 dark:text-zinc-500'
                    )}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>

          {/* Quick-Jump Workspaces */}
          {recentProjects.length > 0 && (
            <div className="space-y-1">
              {!collapsed && (
                <div className="px-3 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
                  WORKSPACES
                </div>
              )}
              <div className="space-y-1">
                {recentProjects.map((proj) => {
                  const active = pathname.startsWith(`/projects/${proj.id}`);
                  const score =
                    typeof proj.lastHealthScore === 'number' ? proj.lastHealthScore : null;
                  return (
                    <Link
                      key={proj.id}
                      href={`/projects/${proj.id}`}
                      title={collapsed ? `${proj.name}${score !== null ? ` (${score}%)` : ''}` : undefined}
                      className={cn(
                        'flex items-center rounded-lg text-xs font-medium transition-colors',
                        collapsed ? 'justify-center p-2.5' : 'justify-between gap-2 px-3 py-2',
                        active
                          ? 'qawire-nav-active font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 border border-transparent'
                      )}
                    >
                      <span className={cn('inline-flex items-center min-w-0', collapsed ? '' : 'gap-2')}>
                        <FolderGit2
                          className={cn(
                            'w-3.5 h-3.5 shrink-0',
                            active ? 'opacity-100' : 'text-zinc-400 dark:text-zinc-500'
                          )}
                        />
                        {!collapsed && <span className="truncate">{proj.name}</span>}
                      </span>
                      {!collapsed && score !== null && (
                        <span
                          className={cn(
                            'text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md shrink-0',
                            score >= 85
                              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20'
                              : score >= 70
                                ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20'
                                : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20'
                          )}
                        >
                          {score}%
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </nav>
      </div>

      {/* Status Footer */}
      <div
        className={cn(
          'border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 flex items-center shrink-0 bg-white dark:bg-[#0c0c0e] font-mono',
          collapsed ? 'justify-center p-3' : 'justify-between gap-2 px-3 py-3.5'
        )}
      >
        {!collapsed && <span className="text-[11px] whitespace-nowrap">v1.1.0 Local</span>}
        <span
          className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap"
          title="Engine Online"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          {!collapsed && 'Online'}
        </span>
      </div>
    </aside>
  );
}
