'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';
export type AccentTheme = 'mono' | 'cobalt' | 'emerald';

const THEME_STORAGE_KEY = 'qawire-theme';
const ACCENT_STORAGE_KEY = 'qawire-accent';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  accent: AccentTheme;
  setTheme: (next: ThemePreference) => void;
  setAccent: (next: AccentTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'dark' || value === 'light' || value === 'system';
}

function isAccentTheme(value: unknown): value is AccentTheme {
  return value === 'mono' || value === 'cobalt' || value === 'emerald';
}

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') {
    return pref;
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

function applyThemeToDom(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.remove('light', 'dark');
  root.classList.add(resolved);
  root.style.colorScheme = resolved;
}

function applyAccentToDom(accent: AccentTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-accent', accent);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>('dark');
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('dark');
  const [accent, setAccentState] = useState<AccentTheme>('mono');

  const applyPreference = useCallback((next: ThemePreference, persistStorage = true) => {
    const resolved = resolveTheme(next);
    setThemeState(next);
    setResolvedTheme(resolved);
    applyThemeToDom(resolved);
    if (persistStorage && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors in restricted browser contexts
      }
    }
  }, []);

  const applyAccent = useCallback((next: AccentTheme, persistStorage = true) => {
    setAccentState(next);
    applyAccentToDom(next);
    if (persistStorage && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ACCENT_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors in restricted browser contexts
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    let storedTheme: string | null = null;
    let storedAccent: string | null = null;
    try {
      storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY) || window.localStorage.getItem('argus-theme');
      storedAccent = window.localStorage.getItem(ACCENT_STORAGE_KEY) || window.localStorage.getItem('argus-accent');
    } catch {
      storedTheme = null;
      storedAccent = null;
    }

    const hasLocalTheme = isThemePreference(storedTheme);
    const hasLocalAccent = isAccentTheme(storedAccent);

    if (isThemePreference(storedTheme)) {
      applyPreference(storedTheme, false);
    } else {
      applyPreference('dark', false);
    }

    if (isAccentTheme(storedAccent)) {
      applyAccent(storedAccent, false);
    } else {
      applyAccent('mono', false);
    }

    if (!hasLocalTheme || !hasLocalAccent) {
      api
        .getSettings()
        .then((data) => {
          if (!mounted) return;
          if (!hasLocalTheme && isThemePreference(data?.ui?.theme)) {
            applyPreference(data.ui.theme, true);
          }
          if (!hasLocalAccent && isAccentTheme(data?.ui?.accent)) {
            applyAccent(data.ui.accent, true);
          }
        })
        .catch(() => {
          // Keep default theme/accent if settings fetch fails
        });
    }

    return () => {
      mounted = false;
    };
  }, [applyPreference, applyAccent]);

  useEffect(() => {
    if (theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handleChange = () => {
      const resolved = media.matches ? 'light' : 'dark';
      setResolvedTheme(resolved);
      applyThemeToDom(resolved);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [theme]);

  const setTheme = useCallback(
    (next: ThemePreference) => {
      applyPreference(next, true);
    },
    [applyPreference]
  );

  const setAccent = useCallback(
    (next: AccentTheme) => {
      applyAccent(next, true);
    },
    [applyAccent]
  );

  const toggleTheme = useCallback(() => {
    const next: ThemePreference = resolvedTheme === 'dark' ? 'light' : 'dark';
    applyPreference(next, true);
  }, [applyPreference, resolvedTheme]);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, accent, setTheme, setAccent, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
