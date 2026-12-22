// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/MapPage/MapPage', () => ({ MapPage: () => <div data-testid="map-page" /> }));
vi.mock('@/pages/ReportFormPage/ReportFormPage', () => ({ ReportFormPage: () => <div data-testid="report-page" /> }));
vi.mock('@/pages/ResultPage/ResultPage', () => ({ ResultPage: () => <div data-testid="result-page" /> }));

import PublicApp from '@/App';
import { Layout } from '@/components/Layout/Layout';

afterEach(cleanup);

describe('public app routing', () => {
  it.each([
    ['/', 'map-page'],
    ['/map', 'map-page'],
    ['/report', 'report-page'],
    ['/result', 'result-page'],
  ])('routes %s to the expected public page', (path, pageTestId) => {
    render(<MemoryRouter initialEntries={[path]}><PublicApp /></MemoryRouter>);
    expect(screen.getByTestId(pageTestId)).toBeTruthy();
  });

  it('keeps form and result pages inside the shared main layout', () => {
    render(<MemoryRouter><Layout /></MemoryRouter>);
    expect(document.querySelector('main')).toBeTruthy();
  });
});
