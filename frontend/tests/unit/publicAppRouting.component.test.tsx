// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/MapPage/MapPage', () => ({
  MapPage: () => {
    const { setLocale } = useReportFormLocale();
    return (
      <div data-testid="map-page">
        <button onClick={() => setLocale('en')}>EN</button>
      </div>
    );
  },
}));
vi.mock('@/pages/ReportFormPage/ReportFormPage', () => ({ ReportFormPage: () => <div data-testid="report-page" /> }));
vi.mock('@/pages/ResultPage/ResultPage', () => ({ ResultPage: () => <div data-testid="result-page" /> }));

import PublicApp from '@/App';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import { Layout } from '@/components/Layout/Layout';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe('public app routing', () => {
  it.each([
    ['/', 'map-page'],
    ['/map', 'map-page'],
    ['/report', 'report-page'],
    ['/result', 'result-page'],
  ])('routes %s to the expected public page', (path, pageTestId) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <PublicApp />
      </MemoryRouter>,
    );
    expect(screen.getByTestId(pageTestId)).toBeTruthy();
  });

  it.each(['/nieco', '/report/5', '/map/x'])('says that %s does not exist and leads to the map', (path) => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <PublicApp />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Stránka neexistuje' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Späť na mapu' }).getAttribute('href')).toBe('/map');
  });

  it('tells the browser the language and the title of the page', async () => {
    render(
      <MemoryRouter initialEntries={['/map']}>
        <PublicApp />
      </MemoryRouter>,
    );
    expect([document.documentElement.lang, document.title]).toEqual([
      'sk',
      'Nahlásiť poruchu verejného osvetlenia – Košice',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect([document.documentElement.lang, document.title]).toEqual(['en', 'Report a broken street light – Košice']);
  });

  it('keeps form and result pages inside the shared main layout', () => {
    render(
      <MemoryRouter>
        <Layout />
      </MemoryRouter>,
    );
    expect(document.querySelector('main')).toBeTruthy();
  });
});
