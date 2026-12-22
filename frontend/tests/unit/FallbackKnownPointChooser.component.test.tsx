// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FallbackKnownPointChooser } from '@/components/LightPointsMap/FallbackKnownPointChooser';
import { getReportFormMessages } from '@/i18n/reportFormMessages';
import type { LightPoint } from '@/types/lightPoint';

afterEach(cleanup);

function point(id: number, inventory_number: string): LightPoint {
  return { id, inventory_number, latitude: 48.7, longitude: 21.25 };
}

describe('FallbackKnownPointChooser', () => {
  const messages = getReportFormMessages('sk').map;

  it('searches the lamp number case-insensitively, including text identifiers', () => {
    const points = [point(1, '20557'), point(2, 'SOL 001, Aténska'), point(3, '3')];
    render(<FallbackKnownPointChooser points={points} locale="sk" messages={messages} onSelect={vi.fn()} />);

    const search = screen.getByRole('searchbox', { name: messages.fallbackPointsSearch });
    expect(screen.getByRole('status').textContent).toBe(messages.fallbackPointsCount(3));
    fireEvent.change(search, { target: { value: '  sol 001  ' } });
    expect(screen.getByRole('status').textContent).toBe(messages.fallbackPointsCount(1));
    expect(screen.getByRole('button', { name: 'SOL 001, Aténska' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '20557' })).toBeNull();

    fireEvent.change(search, { target: { value: '2055' } });
    expect(screen.getByRole('button', { name: '20557' })).toBeTruthy();
  });

  it('reports zero matches and passes the exact selected lamp on', () => {
    const selected = point(7, 'N-7');
    const onSelect = vi.fn();
    render(
      <FallbackKnownPointChooser
        points={[selected]}
        locale="en"
        messages={getReportFormMessages('en').map}
        onSelect={onSelect}
      />,
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no such lamp' } });
    expect(screen.getByRole('status').textContent).toBe(getReportFormMessages('en').map.fallbackPointsCount(0));

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'N-7' }));
    expect(onSelect).toHaveBeenCalledWith(selected);
  });

  it('shows a maximum of twenty choices while preserving the true match count', () => {
    const points = Array.from({ length: 25 }, (_, index) => point(index + 1, `LP-${index + 1}`));
    render(
      <FallbackKnownPointChooser
        points={points}
        locale="en"
        messages={getReportFormMessages('en').map}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByRole('status').textContent).toBe(getReportFormMessages('en').map.fallbackPointsCount(25));
    expect(screen.getAllByRole('button')).toHaveLength(20);
    expect(screen.queryByRole('button', { name: 'LP-21' })).toBeNull();
  });
});
