export type ColorScheme = 'light' | 'dark';
export const THEME_STORAGE_KEY = 'public-map-theme';

export function readStoredScheme(): ColorScheme | null {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : null;
  } catch {
    return null;
  }
}

/** A browser with storage switched off keeps the choice only on the open page. */
export function storeScheme(scheme: ColorScheme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, scheme);
  } catch {
    // Nothing else to do.
  }
}

export function getSystemScheme(): ColorScheme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyScheme(scheme: ColorScheme): void {
  document.documentElement.dataset.theme = scheme;
  document.documentElement.style.colorScheme = scheme;
}
