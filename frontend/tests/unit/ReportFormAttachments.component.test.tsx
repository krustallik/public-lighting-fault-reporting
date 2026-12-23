// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  advanceToContactStep,
  getLightPointMock,
  point,
  ReportFormTestRouter,
  setUpReportForm,
  waitForLamp,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({ getLightPoint: vi.fn() }));

setUpReportForm();

const photo = (name: string, type = 'image/jpeg', content = name) =>
  new File([content], name, { type, lastModified: 1 });
const field = () => screen.getByLabelText<HTMLInputElement>('Prílohy');
const chosen = () => screen.queryAllByRole('listitem').map((item) => item.textContent?.split(' ')[0]);

describe('attachments of a report', () => {
  let user: ReturnType<typeof userEvent.setup>;
  /** One visit of the file dialog, also with files the dialog would normally hide. */
  const choose = async (...files: File[]) => {
    await waitFor(() => expect(field().disabled).toBe(false));
    await user.upload(field(), files);
  };

  beforeEach(async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    user = userEvent.setup({ applyAccept: false });
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await advanceToContactStep(user);
  });

  it('are added one after another, as a phone camera gives them', async () => {
    await choose(photo('first.jpg'));
    await choose(photo('second.jpg'));
    expect(chosen()).toEqual(['first.jpg', 'second.jpg']);
  });

  it('are not doubled when the same file is chosen again', async () => {
    await choose(photo('first.jpg'));
    await choose(photo('first.jpg'), photo('second.jpg'));
    expect(chosen()).toEqual(['first.jpg', 'second.jpg']);
  });

  it('can be removed one by one and chosen again', async () => {
    await choose(photo('first.jpg'), photo('second.jpg'));
    await user.click(screen.getByRole('button', { name: 'Odstrániť prílohu first.jpg' }));
    expect(chosen()).toEqual(['second.jpg']);
    await waitFor(() => expect(document.activeElement).toBe(field()));
    await choose(photo('first.jpg'));
    expect(chosen()).toEqual(['second.jpg', 'first.jpg']);
  });

  it('that were chosen before stay when a sixth one is refused', async () => {
    await choose(...['1.jpg', '2.jpg', '3.jpg', '4.jpg'].map((name) => photo(name)));
    await choose(photo('5.jpg'), photo('6.jpg'));
    expect(chosen()).toEqual(['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg']);
    expect(screen.getByText('Môžete priložiť najviac 5 súborov')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Odstrániť prílohu 1.jpg' }));
    expect(screen.queryByText('Môžete priložiť najviac 5 súborov')).toBeNull();
  });

  it.each([
    ['photo.jpg', 'image/jpeg'],
    ['photo.HEIC', ''],
    ['photo.webp', 'image/webp'],
    ['paper.pdf', 'application/pdf'],
  ])('may be %s', async (name, type) => {
    await choose(photo(name, type));
    expect(chosen()).toEqual([name]);
  });

  it.each([
    ['setup.exe', 'application/octet-stream'],
    ['page.html', 'text/html'],
    ['drawing.svg', 'image/svg+xml'],
    ['film.mp4', 'video/mp4'],
    ['unknown', ''],
  ])('may not be %s', async (name, type) => {
    await choose(photo('good.jpg'), photo(name, type));
    expect(chosen()).toEqual(['good.jpg']);
    expect(screen.getByText(`Súbor ${name} nie je fotografia ani PDF.`)).toBeTruthy();
  });

  it('may not be empty', async () => {
    await choose(photo('empty.jpg', 'image/jpeg', ''));
    expect(chosen()).toEqual([]);
    expect(screen.getByText('Súbor empty.jpg je prázdny.')).toBeTruthy();
  });
});
