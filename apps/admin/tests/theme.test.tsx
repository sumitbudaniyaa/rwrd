import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { ThemeProvider, useTheme, ADMIN_THEME_STORAGE_KEY } from '../src/context/ThemeContext.js';
import { ThemeToggle } from '../src/components/motion/theme-toggle.js';
import { App } from '../src/App.js';
import { api } from '../src/services/api.js';

const ThemeConsumer: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="current-theme">{theme}</span>
      <button type="button" onClick={toggleTheme} data-testid="toggle-btn">
        Toggle
      </button>
      <ThemeToggle variant="circle-blur" start="top-right" />
    </div>
  );
};

describe('Admin ThemeContext & beUI circle-blur ThemeToggle', () => {
  const originalMatchMedia = window.matchMedia;
  const originalStartViewTransition = (document as Document & { startViewTransition?: unknown })
    .startViewTransition;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.body.classList.remove('dark');
    delete document.documentElement.dataset.beuiVt;
    document.documentElement.style.removeProperty('--beui-vt-origin');
    document.documentElement.style.removeProperty('--beui-vt-from');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    if (originalStartViewTransition === undefined) {
      Reflect.deleteProperty(document, 'startViewTransition');
    } else {
      Object.defineProperty(document, 'startViewTransition', {
        writable: true,
        configurable: true,
        value: originalStartViewTransition,
      });
    }
  });

  it('defaults to light mode when localStorage is empty and system preference is not dark', () => {
    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('current-theme')).toHaveTextContent('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.body.classList.contains('dark')).toBe(false);
  });

  it('restores dark mode synchronously from localStorage admin_theme="dark"', () => {
    localStorage.setItem(ADMIN_THEME_STORAGE_KEY, 'dark');

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('current-theme')).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.body.classList.contains('dark')).toBe(true);
  });

  it('respects OS prefers-color-scheme: dark when admin_theme is unset', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-color-scheme: dark)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('current-theme')).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('synchronizes html/body .dark class and localStorage across toggles', () => {
    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByTestId('toggle-btn'));
    expect(screen.getByTestId('current-theme')).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.body.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');

    fireEvent.click(screen.getByTestId('toggle-btn'));
    expect(screen.getByTestId('current-theme')).toHaveTextContent('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.body.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('light');
  });

  it('triggers View Transition circle-blur reveal and injects VT stylesheet when supported', async () => {
    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinished = resolve;
    });

    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return { finished };
    });

    Object.defineProperty(document, 'startViewTransition', {
      writable: true,
      configurable: true,
      value: startViewTransition,
    });

    render(
      <ThemeProvider>
        <ThemeToggle variant="circle-blur" start="top-right" />
      </ThemeProvider>,
    );

    const styleEl = document.getElementById('beui-theme-toggle-vt');
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain('@keyframes beui-circle-blur-reveal');

    const toggleButton = screen.getByRole('button', { name: /switch to dark mode/i });
    expect(toggleButton).toHaveClass('cursor-pointer', 'bg-transparent');
    expect(toggleButton).not.toHaveClass('border');

    fireEvent.click(toggleButton);

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.beuiVt).toBe('circle-blur');
    expect(document.documentElement.style.getPropertyValue('--beui-vt-origin')).toBe('100% 0%');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByRole('button', { name: /switch to light mode/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /switch to light mode/i })).not.toHaveClass(
      'text-amber-400',
    );

    resolveFinished();
    await waitFor(() => {
      expect(document.documentElement.dataset.beuiVt).toBeUndefined();
    });
  });

  it('still toggles theme when document.startViewTransition throws', () => {
    Object.defineProperty(document, 'startViewTransition', {
      writable: true,
      configurable: true,
      value: vi.fn(() => {
        throw new Error('Transition aborted');
      }),
    });

    render(
      <ThemeProvider>
        <ThemeToggle variant="circle-blur" start="top-right" />
      </ThemeProvider>,
    );

    const toggleButton = screen.getByRole('button', { name: /switch to dark mode/i });
    fireEvent.click(toggleButton);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.beuiVt).toBeUndefined();
  });

  it('still updates DOM and storage if useTheme is invoked outside ThemeProvider', () => {
    const StandaloneConsumer: React.FC = () => {
      const { toggleTheme } = useTheme();
      return (
        <button type="button" onClick={toggleTheme} data-testid="standalone-toggle">
          Standalone
        </button>
      );
    };

    render(<StandaloneConsumer />);
    fireEvent.click(screen.getByTestId('standalone-toggle'));

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');
  });

  it('preserves translucent white hover glide without dark stone leakage in Sidebar and Menu Pill', async () => {
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'valid.admin.jwt',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'usr-1',
        email: 'owner@bombaycanteen.com',
        fullName: 'Sarah Miller',
        role: 'owner',
      },
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        adminLayout: 'sidebar',
      },
    });
    vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: [] });
    vi.spyOn(api, 'getQrList').mockResolvedValue({
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        logoUrl: null,
      },
      tokens: [],
    });
    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-11-01', endDate: '2026-11-07' },
      metrics: {
        scans: 120,
        staffViews: 90,
        tipsInitiatedCount: 30,
        tipsInitiatedVolumeInr: 4500,
        reviewTaps: 25,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });

    localStorage.setItem(ADMIN_THEME_STORAGE_KEY, 'dark');
    window.history.pushState({}, 'Admin Overview', '/admin');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText('Admin sidebar links')).toBeInTheDocument();
    });

    const sidebarNav = screen.getByLabelText('Admin sidebar links');
    const staffBtn = within(sidebarNav).getByRole('button', { name: /Staff Roster/i });
    fireEvent.mouseEnter(staffBtn);

    const pillDiv = staffBtn.querySelector('div > div');
    expect(pillDiv).not.toBeNull();
    expect(pillDiv).toHaveClass('bg-white/[0.07]', 'border-none');
    expect(pillDiv).not.toHaveClass('dark:bg-stone-800/80', 'dark:border-stone-700/60');
  });

  it('renders minimal ThemeToggle inside AdminLayout header and toggles workspace theme', async () => {
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'valid.admin.jwt',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'usr-1',
        email: 'owner@bombaycanteen.com',
        fullName: 'Sarah Miller',
        role: 'owner',
      },
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        adminLayout: 'pill',
      },
    });
    vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: [] });
    vi.spyOn(api, 'getQrList').mockResolvedValue({
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        logoUrl: null,
      },
      tokens: [],
    });
    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-11-01', endDate: '2026-11-07' },
      metrics: {
        scans: 120,
        staffViews: 90,
        tipsInitiatedCount: 30,
        tipsInitiatedVolumeInr: 4500,
        reviewTaps: 25,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });

    window.history.pushState({}, 'Admin Overview', '/admin');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('rwrd')).toBeInTheDocument();
    });

    const header = document.querySelector('header');
    expect(header).not.toBeNull();

    const headerToggle = within(header!).getByRole('button', { name: /switch to dark mode/i });
    expect(headerToggle).toBeInTheDocument();

    fireEvent.click(headerToggle);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');
    expect(
      within(header!).getByRole('button', { name: /switch to light mode/i }),
    ).toBeInTheDocument();
  });
});
