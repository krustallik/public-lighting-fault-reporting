// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { saveReportDraft } from '@/utils/reportDraftStorage';
import {
  getLightPointMock,
  getEmailVerificationStatusMock,
  submitReportMock,
  ReportFormTestRouter,
  ReportDraftReloadRouter,
  persistedDraftId,
  point,
  waitForLamp,
  reviewAndSend,
  persistedReportValues,
  setUpReportForm,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoint: vi.fn(),
}));

setUpReportForm();

describe('report form: fields and validation', () => {
  it('clears a stale manually injected phone error as soon as a valid value is entered and still rejects a later invalid value', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));

    const phone = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    await user.type(phone, '601234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText(/platné telefónne číslo/)).not.toBeNull();

    await user.clear(phone);
    await user.type(phone, '+421951449039');
    await waitFor(() => expect(screen.queryByText(/platné telefónne číslo/)).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Späť' }));
    const phoneAfterBack = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    await user.clear(phoneAfterBack);
    await user.type(phoneAfterBack, '601234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText(/platné telefónne číslo/)).not.toBeNull();
    expect(screen.getByText('Krok 1 z 2')).not.toBeNull();
  });

  it('shows the Q99 field, clears it on a non-Q99 choice, and does not restore stale text', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 0,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
    const otherFault = screen.getByRole('textbox', { name: 'Iný druh poruchy *' }) as HTMLTextAreaElement;
    await user.type(otherFault, 'Synthetic custom fault');
    expect(otherFault.value).toBe('Synthetic custom fault');

    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    expect(screen.queryByRole('textbox', { name: 'Iný druh poruchy *' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
    expect((screen.getByRole('textbox', { name: 'Iný druh poruchy *' }) as HTMLTextAreaElement).value).toBe('');
    await user.type(screen.getByRole('textbox', { name: 'Iný druh poruchy *' }), 'Bzučí');

    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    const submitted = submitReportMock.mock.calls[0][0];
    expect(submitted.get('properties[typ_poruchy]')).toBe('Q99');
    expect(submitted.get('properties[iny_druh_poruchy]')).toBe('Bzučí');
  });

  it('renders only the allowed fields: lamp, optional description, fault type, phone', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    expect(screen.queryByLabelText('Prílohy')).toBeNull();
    expect(screen.getByLabelText(/Bližší popis poruchy/)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Typ poruchy *' })).not.toBeNull();
    expect(screen.getByLabelText(/Tel\. kontakt na Vás/)).not.toBeNull();

    // No address, locality, block or coordinate controls of any kind.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/Ulica|Lokalita|Lokalizácia|Blok|Street|Locality|Pred blokom/i)).toBeNull();
    expect(screen.queryByTestId('locality-field')).toBeNull();
    expect(screen.queryByLabelText(/Zemepisná|Latitude|Longitude/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Upraviť lokalitu|Change locality|Skopírovať|Copy/ })).toBeNull();

    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    const stepOneControls = Array.from(
      form!.querySelectorAll('label, legend, [data-testid="selected-lamp"] > p:first-child'),
    )
      .map((element) => element.textContent?.trim() ?? '')
      .filter((text) =>
        /^(Vybraný svetelný bod|Bližší popis poruchy \(nepovinné\)|Typ poruchy|Tel\. kontakt na Vás)( \*)?$/.test(text),
      );
    expect(stepOneControls).toEqual([
      'Vybraný svetelný bod',
      'Bližší popis poruchy (nepovinné)',
      'Typ poruchy *',
      'Tel. kontakt na Vás *',
    ]);
    expect(screen.getByTestId('selected-lamp').textContent).toContain('LP-1');
  });

  it('does not put the lamp number or coordinates into the description the resident edits', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    const detail = screen.getByLabelText(/Bližší popis poruchy/) as HTMLTextAreaElement;
    expect(detail.value).toBe('');
  });

  it('still lets the resident report when the lamp number cannot be loaded', async () => {
    getLightPointMock.mockRejectedValue(new Error('Synthetic lookup failure'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 0,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);

    expect(await screen.findByText(/Číslo svetelného bodu sa teraz nepodarilo načítať/)).not.toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
    expect(submitReportMock.mock.calls[0][0].get('lightPointId')).toBe('1');
  });

  it('shows attachments first, then contact and verification, with consent after them', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    expect(screen.queryByLabelText('Prílohy')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const attachments = screen.getByLabelText<HTMLInputElement>('Prílohy');
    expect(attachments.multiple).toBe(true);
    expect(attachments.accept.split(',')).toEqual(expect.arrayContaining(['image/jpeg', '.heic', 'application/pdf']));
    const email = screen.getByLabelText('E-mail *');
    const verification = screen.getByRole('group', { name: 'Overenie e-mailu' });
    const consent = screen.getByRole('checkbox');
    expect(attachments.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(email.compareDocumentPosition(verification) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(verification.compareDocumentPosition(consent) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('announces step-one required errors and focuses the first invalid field', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const faultError = 'Vyberte typ poruchy';
    const phoneError = 'Zadajte platné telefónne číslo, napr. 0901 234 567 alebo +420 601 234 567.';
    expect(await screen.findByText(faultError)).not.toBeNull();
    expect(screen.getByText(phoneError)).not.toBeNull();
    expect(screen.getByText('Krok 1 z 2')).not.toBeNull();
    const phone = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(phone.getAttribute('aria-describedby')?.split(/\s+/)).toContain('phone-error');
    expect(document.getElementById('phone-error')?.textContent).toBe(phoneError);
    expect(document.getElementById('faultType-error')?.textContent).toBe(faultError);
    expect(
      screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('Skontrolujte označené polia')),
    ).toBe(true);
  });

  it('shows how a phone without the country code was understood, also in the summary', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    const phone = screen.getByLabelText(/Tel\. kontakt na Vás/);
    await user.type(phone, '+421901234567');
    expect(screen.queryByText(/Vaše číslo/)).toBeNull();
    await user.clear(phone);
    await user.type(phone, '0901 234 567');
    expect(screen.getByText('Vaše číslo: +421901234567')).not.toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('+421901234567');
  });

  it('does not go on until the other fault is described', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText('Opíšte, o aký iný druh poruchy ide')).not.toBeNull();
    expect(screen.getByText('Krok 1 z 2')).not.toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Iný druh poruchy *' }), 'Bzučí');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText('Krok 2 z 2')).not.toBeNull();
  });

  it('preserves step-one selections on Back/Next and keeps submit disabled until consent', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const submit = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const attachment = new File(['synthetic'], 'back-next.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Prílohy'), attachment);
    expect(screen.getByText(/back-next\.jpg/)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Späť' }));
    expect((screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement).value).toBe('+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();
    expect(screen.getByText(/back-next\.jpg/)).not.toBeNull();
    const submitAfterNext = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submitAfterNext.disabled).toBe(true);

    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 1,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);
    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
    const formData = submitReportMock.mock.calls[0][0];
    expect((formData.get('files[]') as File).name).toBe('back-next.jpg');
  });

  it('keeps invalid email on the contact step and requires explicit consent before sending', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'bad-address');

    const submit = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    expect(submit.disabled).toBe(false);
    await user.click(submit);

    expect(await screen.findByText('Neplatný e-mail')).not.toBeNull();
    const email = screen.getByLabelText(/E-mail/) as HTMLInputElement;
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(email.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Neplatný e-mail');
    expect(document.activeElement).toBe(email);
    expect(screen.getByRole('alert').textContent).toContain('Skontrolujte označené polia');
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();
    expect(submitReportMock).not.toHaveBeenCalled();
  });

  it('returns to step 1 with its fields marked when step 2 was opened by address', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 1 },
      formValues: { ...persistedReportValues, faultType: '', phone: '', consent: false },
      step: 1,
      attachmentCount: 0,
    });
    const user = userEvent.setup();
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=2`} />);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));

    expect(await screen.findByText('Krok 1 z 2')).not.toBeNull();
    expect(screen.getByText('Vyberte typ poruchy')).not.toBeNull();
    expect(screen.getByLabelText(/Tel\. kontakt na Vás/).getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect((document.activeElement as HTMLInputElement | null)?.name).toBe('faultType'));
    expect(submitReportMock).not.toHaveBeenCalled();
  });
});
