import { useCallback, useEffect, useState } from 'react';
import { applyScheme, getSystemScheme, readStoredScheme, storeScheme, type ColorScheme } from '@/utils/colorScheme';

/** Uses the system preference until the user explicitly chooses a map theme. */
export function usePrefersColorScheme(): [ColorScheme, (scheme: ColorScheme) => void] {
  const [scheme, setScheme] = useState<ColorScheme>(() => readStoredScheme() ?? getSystemScheme());
  const [explicitlyChosen, setExplicitlyChosen] = useState(() => readStoredScheme() !== null);

  const chooseScheme = useCallback((next: ColorScheme) => {
    setScheme(next);
    setExplicitlyChosen(true);
    storeScheme(next);
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    let media: MediaQueryList;
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)');
    } catch {
      return;
    }
    const onChange = (event: MediaQueryListEvent) => {
      if (!explicitlyChosen && readStoredScheme() === null) setScheme(event.matches ? 'dark' : 'light');
    };
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, [explicitlyChosen]);

  useEffect(() => applyScheme(scheme), [scheme]);

  // "Back" in the browser may show the page as it was before the theme was changed on the guide.
  useEffect(() => {
    const onRestored = (event: PageTransitionEvent) => {
      if (event.persisted) setScheme((current) => readStoredScheme() ?? current);
    };
    window.addEventListener('pageshow', onRestored);
    return () => window.removeEventListener('pageshow', onRestored);
  }, []);

  return [scheme, chooseScheme];
}
