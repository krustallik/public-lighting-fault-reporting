// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ResultPage } from '@/pages/ResultPage/ResultPage';
import type { ReportResultState } from '@/types/reportResult';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import { REPORT_FORM_LOCALE_STORAGE_KEY } from '@/i18n/reportFormLocale';

afterEach(cleanup);

function renderMountedResult(state?: ReportResultState): void {
  sessionStorage.setItem(REPORT_FORM_LOCALE_STORAGE_KEY, state?.locale ?? 'sk');
  const entry = state ? { pathname: '/result', state } : '/result';
  render(
    createElement(
      ReportFormLocaleProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: [entry] },
        createElement(Routes, null, createElement(Route, { path: '/result', element: createElement(ResultPage) })),
      ),
    ),
  );
}

function renderStaticWithLocale(tree: ReturnType<typeof createElement>, locale = 'sk'): string {
  sessionStorage.setItem(REPORT_FORM_LOCALE_STORAGE_KEY, locale);
  return renderToStaticMarkup(createElement(ReportFormLocaleProvider, null, tree));
}

describe('result page', () => {
  it('says that a report was not sent without showing the technical reason', () => {
    const tree = createElement(
      MemoryRouter,
      {
        initialEntries: [
          {
            pathname: '/result',
            state: {
              success: false,
              errorCode: 'REPORT_CONNECTION_FAILED',
            },
          },
        ],
      },
      createElement(Routes, null, createElement(Route, { path: '/result', element: createElement(ResultPage) })),
    );
    const markup = renderStaticWithLocale(tree, 'en');

    expect(markup).toContain('The report could not be sent');
    expect(markup).not.toContain('REPORT_CONNECTION_FAILED');
    expect(markup).toContain('Could not reach the server.');
    expect(markup).not.toContain('Report stored locally');
  });

  it.each([
    ['sk', 'Toto hlásenie už máme uložené. Druhýkrát sa nezapísalo.'],
    ['en', 'We already have this report. It was not recorded a second time.'],
  ] as const)('explains an idempotent replay truthfully in %s', (locale, expectedMessage) => {
    renderMountedResult({ success: true, alreadyRecorded: true, locale });

    expect(screen.getByText(expectedMessage)).not.toBeNull();
    expect(
      screen.queryByText(
        locale === 'sk'
          ? 'Uložili sme čas, typ a miesto poruchy. Popis, kontaktné údaje a prílohy sa neuchovávajú.'
          : 'We saved the time, type and location of the fault. The description, contact details and attachments are not kept.',
      ),
    ).toBeNull();
  });

  it('keeps the direct-navigation fallback and returns users to the map-first flow', () => {
    const tree = createElement(
      MemoryRouter,
      { initialEntries: ['/result'] },
      createElement(Routes, null, createElement(Route, { path: '/result', element: createElement(ResultPage) })),
    );
    const markup = renderStaticWithLocale(tree);

    expect(markup).toContain('Výsledok hlásenia');
    expect(markup).toContain('Nie je tu žiadne odoslané hlásenie.');
    expect(markup).toContain('Späť na mapu');
    expect(markup).not.toContain('href="/report"');
    expect(markup).not.toContain('Hlásenie uložené lokálne — nie je oficiálne prijaté');
  });

  it.each([
    ['sk', 'Hlásenie uložené lokálne — nie je oficiálne prijaté', /Neodoslalo sa do systému mesta AUSEMIO/],
    ['en', 'Report stored locally — not officially accepted', /It was not sent to the city system AUSEMIO/],
  ] as const)('claims only that the report is stored here (%s)', (locale, title, explanation) => {
    renderMountedResult({ success: true, locale });

    expect(screen.getByRole('heading', { level: 1, name: title })).not.toBeNull();
    expect(screen.getByText(explanation)).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/Hlásenie bolo odoslané|report was sent/i);
  });

  it.each([
    ['sk', 'Aplikácia sa ich pokúsi odstrániť pri ďalšom otvorení.'],
    ['en', 'The app will retry when it is opened again.'],
  ] as const)('shows an accurate attachment cleanup warning in %s', (locale, expectedNotice) => {
    renderMountedResult({
      success: true,
      attachmentCleanup: 'retryable',
      locale,
    });

    expect(screen.getByRole('alert').textContent).toContain(expectedNotice);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/uložené lokálne|stored locally/);
  });

  it('does not promise automatic attachment cleanup without a durable retry path', () => {
    renderMountedResult({ success: true, attachmentCleanup: 'manual', locale: 'en' });

    expect(screen.getByRole('alert').textContent).toContain('clear this site’s local browser data');
    expect(screen.getByRole('alert').textContent).not.toContain('The app will retry');
  });

  it.each([
    ['REPORT_CONNECTION_FAILED', /Could not reach the server/, true],
    ['REPORT_RATE_LIMITED', /Too many reports came from this network/, true],
    ['REPORT_TOO_LARGE', /attachments are too large/, true],
    ['REPORT_FILE_TYPE', /neither a photo nor a PDF/, true],
    ['REPORT_INVALID_LAMP', /no longer in the inventory/, false],
    ['REPORT_INVALID', /did not accept the report/, true],
    ['REPORT_RESPONSE_INVALID', /on our side/, true],
    [undefined, /on our side/, true],
  ])('says in plain words why sending failed (%s) and offers the way back', (errorCode, reason, canReturn) => {
    renderMountedResult({ success: false, errorCode, returnTo: '/report?draft=d&step=2', locale: 'en' });

    expect(screen.getByRole('heading', { level: 1, name: 'The report could not be sent' })).not.toBeNull();
    expect(screen.getByText(reason)).not.toBeNull();
    if (errorCode) expect(document.body.textContent).not.toContain(errorCode);
    const back = screen.queryByRole('link', { name: 'Return to the report and try again' });
    expect(back?.getAttribute('href') ?? null).toBe(canReturn ? '/report?draft=d&step=2' : null);
  });
});
