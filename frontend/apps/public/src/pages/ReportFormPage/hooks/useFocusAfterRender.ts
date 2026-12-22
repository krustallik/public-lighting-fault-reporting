import { useCallback, useEffect, useRef } from 'react';

/** Moves the focus to a field once it is on the page, which may be only after the step has changed. */
export function useFocusAfterRender(): (field: string) => void {
  const wantedField = useRef<string | null>(null);

  useEffect(() => {
    const field = wantedField.current;
    if (!field) return;
    wantedField.current = null;
    const control = document.getElementById(field) ?? document.querySelector<HTMLElement>(`[name="${field}"]`);
    control?.focus();
  });

  return useCallback((field) => {
    wantedField.current = field;
  }, []);
}
