import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const THEME_CONTEXT_KEY = Symbol.for('tiptable.admin.ThemeContext');
const globalThemeStore = globalThis as Record<
  symbol,
  React.Context<ThemeContextValue | undefined> | undefined
>;

export const ThemeContext: React.Context<ThemeContextValue | undefined> =
  globalThemeStore[THEME_CONTEXT_KEY] ??
  (globalThemeStore[THEME_CONTEXT_KEY] = createContext<ThemeContextValue | undefined>(undefined));

export const ADMIN_THEME_STORAGE_KEY = 'admin_theme';
const THEME_SYNC_EVENT = 'tiptable:admin-theme-change';

/**
 * Synchronously syncs the `.dark` class onto `<html>` and `<body>` and persists
 * the selection so native View Transitions capture the exact dark/light frame.
 */
export function applyAdminThemeToDom(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;
  if (theme === 'dark') {
    root.classList.add('dark');
    body?.classList.add('dark');
  } else {
    root.classList.remove('dark');
    body?.classList.remove('dark');
  }
  try {
    localStorage.setItem(ADMIN_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted environments
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Theme>(THEME_SYNC_EVENT, { detail: theme }));
  }
}

function readDomOrStoredTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage read issues
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      const saved = localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage read issues
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  });

  useEffect(() => {
    applyAdminThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSync = (event: Event) => {
      const next = (event as CustomEvent<Theme>).detail;
      if (next === 'light' || next === 'dark') {
        setThemeState((prev) => (prev === next ? prev : next));
      }
    };
    window.addEventListener(THEME_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(THEME_SYNC_EVENT, handleSync);
  }, []);

  const setTheme = useCallback((nextTheme: Theme) => {
    applyAdminThemeToDom(nextTheme);
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === 'light' ? 'dark' : 'light';
      applyAdminThemeToDom(next);
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    return {
      theme: readDomOrStoredTheme(),
      toggleTheme: () => {
        const next: Theme = readDomOrStoredTheme() === 'dark' ? 'light' : 'dark';
        applyAdminThemeToDom(next);
      },
      setTheme: (nextTheme: Theme) => {
        applyAdminThemeToDom(nextTheme);
      },
    };
  }
  return context;
};
