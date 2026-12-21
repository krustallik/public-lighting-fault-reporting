import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ReportFormPage } from '@/pages/ReportFormPage/ReportFormPage';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';

function renderReportForm(): string {
  const tree = createElement(
    ReportFormLocaleProvider,
    null,
    createElement(
      MemoryRouter,
      { initialEntries: [{ pathname: '/report', state: { reportTarget: { kind: 'light-point', lightPointId: 42 } } }] },
      createElement(
        Routes,
        null,
        createElement(Route, { path: '/report', element: createElement(ReportFormPage) })
      )
    )
  );
  return renderToStaticMarkup(tree);
}

describe('service-2 VO form structure', () => {
  it('renders the lamp, optional description, public fault choices and phone — and no address controls', () => {
    const markup = renderReportForm();

    expect(markup).not.toContain('id="service"');
    expect(markup).not.toContain('name="service"');
    for (const removed of ['id="locality"', 'role="combobox"', 'name="locality"', 'name="locationBlock"',
      'location-assistance', 'locality-field', 'Lokalizácia - Blok', 'Pred blokom', 'Ulica / Miesto poruchy',
      'Kopírovať súradnice']) {
      expect(markup).not.toContain(removed);
    }

    const radios = markup.match(/<input\b(?=[^>]*type="radio")[^>]*>/g) ?? [];
    const faultValues = radios
      .filter((radio) => radio.includes('name="faultType"'))
      .map((radio) => radio.match(/value="([^"]*)"/)?.[1]);
    expect(faultValues).toEqual(['Q', 'Q1', 'Q2', 'Q3', 'Q4', 'Q6', 'Q10', 'Q61', 'Q99']);
    expect(radios).toHaveLength(9);
    expect(radios.every((radio) => !/\bchecked(?:=|\s|>)/.test(radio))).toBe(true);
    expect(markup).not.toContain('<select id="faultType"');

    const lamp = markup.indexOf('data-testid="selected-lamp"');
    const detail = markup.indexOf('id="detailDescription"');
    const fault = markup.indexOf('name="faultType"');
    const phone = markup.indexOf('id="phone"');
    const formFooter = markup.indexOf('data-testid="report-form-footer"');
    expect(lamp).toBeGreaterThan(-1);
    expect(lamp).toBeLessThan(detail);
    expect(detail).toBeLessThan(fault);
    expect(fault).toBeLessThan(phone);
    expect(phone).toBeLessThan(formFooter);
    expect(markup).not.toContain('id="files"');
    expect(markup).toContain('Typ poruchy');
    expect(markup).toContain('Tel. kontakt na Vás');
    expect(markup).toContain('Svietidlo vôbec nesvieti');
    expect(markup).toContain('Iný druh poruchy');
    expect(markup).not.toContain('id="otherFaultText"');
  });

  it('places the multiple-file local control in step 2, outside the confirmed step-1 order', () => {
    const source = readFileSync(
      new URL('../../apps/public/src/pages/ReportFormPage/ReportFormPage.tsx', import.meta.url),
      'utf8'
    );
    const stepOneStart = source.indexOf('{step === 1 && (');
    const stepTwoStart = source.indexOf('{step === 2 && (');
    const stepOneSource = source.slice(stepOneStart, stepTwoStart);
    const stepTwoSource = source.slice(stepTwoStart);

    expect(stepOneSource).not.toContain('id="files"');
    expect(stepTwoSource).toContain('id="files"');
    expect(stepTwoSource).toMatch(/type="file"[\s\S]{0,80}multiple/);
    expect(stepTwoSource).not.toContain('accept=');
  });
});
