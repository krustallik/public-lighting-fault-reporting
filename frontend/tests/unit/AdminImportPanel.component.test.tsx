// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AdminImportPanel } from '@admin/components/AdminImportPanel/AdminImportPanel';

const { api } = vi.hoisted(() => ({
  api: {
    importPreview: vi.fn(),
    importConfirm: vi.fn(),
    getImportStatus: vi.fn(),
    getImportRows: vi.fn(),
    getImportPreviewRows: vi.fn(),
  },
}));
vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const preview = {
  previewId: 'preview-1',
  filename: 'points.csv',
  totalRows: 2,
  results: [
    { rowIndex: 1, inventoryNumber: 'LP-1', action: 'create' as const, message: 'Nový bod' },
    { rowIndex: 2, inventoryNumber: '', action: 'error' as const, message: null },
  ],
  pagination: { page: 1, limit: 25, totalPages: 1 },
  summary: { toCreate: 1, toUpdate: 0, unchanged: 0, skipped: 0, errors: 1 },
};

const allKnown = {
  ...preview,
  totalRows: 3,
  results: [
    {
      rowIndex: 1,
      inventoryNumber: '20557',
      action: 'unchanged' as const,
      message: 'Svetelný bod už existuje s rovnakými súradnicami',
    },
  ],
  summary: { toCreate: 0, toUpdate: 0, unchanged: 3, skipped: 0, errors: 0 },
};

function Address() {
  return <span data-testid="address">{useLocation().search}</span>;
}

function renderImport(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminImportPanel />
      <Address />
    </MemoryRouter>,
  );
}

describe('AdminImportPanel', () => {
  beforeEach(() => {
    api.importPreview.mockResolvedValue(preview);
    api.importConfirm.mockResolvedValue({ batchId: 48, status: 'queued', totalRows: 2 });
    api.getImportStatus.mockResolvedValue({
      id: 48,
      filename: 'points.csv',
      uploaded_by_admin_id: 2,
      uploaded_by_username: 'operator',
      total_rows: 2,
      created_rows: 1,
      updated_rows: 0,
      skipped_rows: 0,
      failed_rows: 1,
      successful_rows: 1,
      applied_rows: 1,
      unchanged_rows: 0,
      status: 'completed_with_errors',
      created_at: '2026-10-31T10:00:00.000Z',
      queued_at: '2026-10-31T10:00:00.000Z',
      started_at: '2026-10-31T10:00:01.000Z',
      completed_at: '2026-10-31T10:00:02.000Z',
    });
    api.getImportRows.mockResolvedValue({
      items: [
        {
          source_row_number: 3,
          inventory_number: 'LP-BAD',
          outcome: 'failed',
          entity_id: null,
          reason_code: 'invalid_coordinates',
          safe_reason: 'Súradnice sú mimo platného rozsahu',
        },
      ],
      nextCursor: null,
    });
    api.getImportPreviewRows.mockResolvedValue(preview);
  });

  it('refuses a file over 16 MB at once, because the server would cut the upload off without an answer', async () => {
    const user = userEvent.setup();
    renderImport();
    const file = (size: number, name: string) =>
      Object.defineProperty(new File(['x'], name, { type: 'text/csv' }), 'size', { value: size });
    await user.upload(screen.getByLabelText('Súbor'), file(16 * 1024 * 1024 + 1, 'huge.csv'));
    expect(screen.getByRole('alert').textContent).toMatch(/huge\.csv.*najviac 16 MB/);
    expect(screen.getByRole('button', { name: 'Náhľad importu' }).hasAttribute('disabled')).toBe(true);

    await user.upload(screen.getByLabelText('Súbor'), file(16 * 1024 * 1024, 'fits.csv'));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    expect(api.importPreview).toHaveBeenCalledTimes(1);
  });

  it('previews, explicitly enables updates, confirms the batch, and displays bounded failure details', async () => {
    api.importPreview.mockResolvedValue({ ...preview, summary: { ...preview.summary, toUpdate: 1 } });
    const user = userEvent.setup();
    renderImport();
    const previewButton = screen.getByRole('button', { name: 'Náhľad importu' });
    expect(previewButton.hasAttribute('disabled')).toBe(true);
    await user.upload(
      screen.getByLabelText('Súbor'),
      new File(['inventory_number,latitude,longitude'], 'points.csv', { type: 'text/csv' }),
    );
    expect(screen.getByRole('button', { name: 'Náhľad importu' }).hasAttribute('disabled')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));

    expect(await screen.findByRole('heading', { name: 'Náhľad: points.csv' })).toBeTruthy();
    expect(screen.getByText('LP-1')).toBeTruthy();
    expect(screen.getByText('LP-1').closest('tr')?.textContent).toContain('Nový bod');
    expect(screen.getAllByRole('row')[2].textContent).toContain('Chyba');
    expect(api.importPreview).toHaveBeenCalledWith(expect.any(File));
    const update = screen.getByRole('checkbox');
    expect((update as HTMLInputElement).checked).toBe(false);
    await user.click(update);
    await user.click(screen.getByRole('button', { name: 'Potvrdiť import' }));

    expect(api.importConfirm).toHaveBeenCalledWith('preview-1', true);
    expect(await screen.findByText(/Import bol zaradený do frontu ako dávka #48/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Dávka #48: dokončená s chybami' })).toBeTruthy();
    expect(await screen.findByText('Súradnice sú mimo platného rozsahu')).toBeTruthy();
    expect(api.getImportStatus).toHaveBeenCalledWith(48);
    expect(api.getImportRows).toHaveBeenCalledWith(48, { outcome: 'failed', limit: 25, page: 1 });
  });

  it.each([
    [new Error('preview service failed'), 'preview service failed'],
    [{ reason: 'malformed' }, 'Náhľad zlyhal'],
  ])('shows a preview error without displaying stale preview data', async (failure, message) => {
    api.importPreview.mockRejectedValue(failure);
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['bad'], 'bad.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Náhľad:/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Náhľad importu' }).hasAttribute('disabled')).toBe(false);
  });

  it('restores preview from URL, sorts by a column, and keeps last good data on a refresh error', async () => {
    const user = userEvent.setup();
    renderImport('/?preview=preview-1');
    expect(await screen.findByRole('heading', { name: 'Náhľad: points.csv' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Číslo stožiara, vzostupne' }));
    await waitFor(() =>
      expect(api.getImportPreviewRows).toHaveBeenCalledWith('preview-1', 1, 25, 'inventoryNumber', 'asc'),
    );

    api.getImportPreviewRows.mockRejectedValueOnce(new Error('preview_expired'));
    await user.click(screen.getByRole('button', { name: 'Zmeniť zoradenie Číslo stožiara na zostupné' }));
    expect(await screen.findByText('preview_expired')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Náhľad: points.csv' })).toBeTruthy();
  });

  it('clears an expired preview link that cannot be restored', async () => {
    api.getImportPreviewRows.mockRejectedValueOnce(new Error('preview_expired'));
    renderImport('/?preview=preview-expired');

    expect(await screen.findByText('preview_expired')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Náhľad:/ })).toBeNull();
  });

  it('keeps asking about a waiting import until it is done, then reports it once', async () => {
    const done = await api.getImportStatus(48);
    api.getImportStatus.mockClear();
    api.getImportStatus
      .mockResolvedValueOnce({ ...done, status: 'queued' })
      .mockResolvedValueOnce({ ...done, status: 'processing' });
    const onImported = vi.fn();
    render(
      <MemoryRouter initialEntries={['/?batch=48']}>
        <AdminImportPanel onImported={onImported} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Dávka #48: vo fronte' })).toBeTruthy();
    expect(onImported).not.toHaveBeenCalled();
    expect(api.getImportRows).not.toHaveBeenCalled();
    expect(
      await screen.findByRole('heading', { name: 'Dávka #48: dokončená s chybami' }, { timeout: 4000 }),
    ).toBeTruthy();
    expect(api.getImportStatus).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
  });

  it('loads import status from the batch URL and safely renders an unavailable status', async () => {
    api.getImportStatus.mockRejectedValueOnce({ internal: 'not rendered' });
    renderImport('/?batch=48');

    await waitFor(() => expect(screen.getByText('Stav importu sa nepodarilo načítať')).toBeTruthy());
    expect(screen.queryByText(/not rendered/)).toBeNull();
  });

  it('reports an already imported file as unchanged and has nothing to confirm', async () => {
    api.importPreview.mockResolvedValue(allKnown);
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'pasport.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));

    expect((await screen.findByText('Nezmenené')).textContent?.startsWith('3')).toBeTruthy();
    expect(screen.getByText('Nezmenený')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Nie je čo importovať');
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
    // Allowing updates changes nothing here, because no row differs.
    await user.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('enables confirmation for updates only after the update option is ticked', async () => {
    api.importPreview.mockResolvedValue({
      ...allKnown,
      summary: { toCreate: 0, toUpdate: 2, unchanged: 1, skipped: 0, errors: 0 },
    });
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'pasport.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    expect((await screen.findByText('Na aktualizáciu')).textContent).toBe('2Na aktualizáciu');
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('explains the required fields briefly and shows the chosen file in the drop area', async () => {
    const user = userEvent.setup();
    renderImport();
    expect(screen.getByRole('heading', { name: 'Import svetelných bodov' })).toBeTruthy();
    expect(screen.getByText(/číslo stožiara a súradnice/)).toBeTruthy();
    expect(screen.queryByText(/cislo___04/)).toBeNull();
    expect(screen.getByText('Vyberte alebo pretiahnite súbor')).toBeTruthy();

    await user.upload(screen.getByLabelText('Súbor'), new File(['x'.repeat(2048)], 'points.csv', { type: 'text/csv' }));
    expect(screen.getByText('points.csv')).toBeTruthy();
    expect(screen.getByText('2.0 kB')).toBeTruthy();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'.repeat(5)], 'tiny.csv', { type: 'text/csv' }));
    expect(screen.getByText('5 B')).toBeTruthy();
    await user.upload(
      screen.getByLabelText('Súbor'),
      new File([new Uint8Array(1_572_864)], 'big.csv', { type: 'text/csv' }),
    );
    expect(screen.getByText('1.5 MB')).toBeTruthy();
  });

  it('shows a short CSV, JSON or GeoJSON example on demand and hides it again', async () => {
    const user = userEvent.setup();
    const { container } = renderImport();
    expect(container.querySelector('pre')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'CSV' }));
    expect(container.querySelector('pre')?.textContent).toContain('inventory_number,latitude,longitude');
    expect(screen.getByRole('button', { name: 'CSV' }).getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'JSON' }));
    expect(container.querySelector('pre')?.textContent).toContain('"inventory_number": "20557"');
    expect(screen.getByRole('button', { name: 'CSV' }).getAttribute('aria-pressed')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'GeoJSON' }));
    expect(container.querySelector('pre')?.textContent).toContain('FeatureCollection');
    expect(container.querySelector('pre')?.textContent).toContain('"coordinates"');

    await user.click(screen.getByRole('button', { name: 'GeoJSON' }));
    expect(container.querySelector('pre')).toBeNull();
  });

  it('accepts a file dropped on the drop area and ignores a drop while busy', async () => {
    renderImport();
    const area = screen.getByText('Vyberte alebo pretiahnite súbor').closest('label') as HTMLElement;
    const dropped = new File(['inventory_number,latitude,longitude'], 'dropped.csv', { type: 'text/csv' });

    fireEvent.dragOver(area);
    expect(area.className).toContain('dropzoneActive');
    fireEvent.dragLeave(area);
    expect(area.className).not.toContain('dropzoneActive');
    fireEvent.drop(area, { dataTransfer: { files: [dropped] } });
    expect(await screen.findByText('dropped.csv')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Náhľad importu' }).hasAttribute('disabled')).toBe(false);

    let release: (value: typeof preview) => void = () => undefined;
    api.importPreview.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    await screen.findByRole('button', { name: 'Spracovávam…' });
    fireEvent.dragOver(area);
    expect(area.className).not.toContain('dropzoneActive');
    fireEvent.drop(area, { dataTransfer: { files: [new File(['x'], 'late.csv')] } });
    expect(screen.queryByText('late.csv')).toBeNull();
    release(preview);
    await screen.findByText('Náhľad: points.csv');
  });

  it('renders the extra controls next to the heading', () => {
    render(
      <MemoryRouter>
        <AdminImportPanel actions={<button type="button">Export</button>} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('keeps the update option ticked while the preview is sorted', async () => {
    api.importPreview.mockResolvedValue({ ...preview, summary: { ...preview.summary, toUpdate: 1 } });
    api.getImportPreviewRows.mockResolvedValue({ ...preview, summary: { ...preview.summary, toUpdate: 1 } });
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'points.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }));
    await waitFor(() => expect(api.getImportPreviewRows).toHaveBeenCalled());
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(false),
    );
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('lets the admin pick the columns when they are not recognised', async () => {
    api.importPreview
      .mockRejectedValueOnce(
        Object.assign(new Error('Vyberte ich ručne.'), {
          code: 'IMPORT_COLUMNS_UNKNOWN',
          details: { columns: ['stlp', 'y_coord', 'x_coord'], sample: [['20557', '48,7', '21,2']] },
        }),
      )
      .mockResolvedValue({
        ...preview,
        detected: {
          format: 'csv',
          encoding: 'windows-1250',
          delimiter: ';',
          columns: ['stlp', 'y_coord', 'x_coord'],
          mapping: { number: 0, latitude: 1, longitude: 2 },
        },
      });
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'odd.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));

    expect(await screen.findByText('20557')).toBeTruthy();
    const show = screen.getByRole('button', { name: 'Zobraziť náhľad s týmito stĺpcami' }) as HTMLButtonElement;
    expect(show.disabled).toBe(true);
    await user.selectOptions(screen.getByLabelText('Číslo stožiara'), '0');
    await user.selectOptions(screen.getByLabelText('Zemepisná šírka'), '1');
    await user.selectOptions(screen.getByLabelText('Zemepisná dĺžka'), '2');
    await user.click(show);

    expect(api.importPreview).toHaveBeenLastCalledWith(expect.any(File), { number: 0, latitude: 1, longitude: 2 });
    expect(await screen.findByText(/CSV · oddeľovač: bodkočiarka · Windows-1250/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zmeniť stĺpce' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Zobraziť náhľad s týmito stĺpcami' })).toBeNull();
  });

  it('says that only updates are waiting while the option is off', async () => {
    api.importPreview.mockResolvedValue({
      ...allKnown,
      summary: { toCreate: 0, toUpdate: 2, unchanged: 1, skipped: 0, errors: 0 },
    });
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'p.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    expect((await screen.findByRole('status')).textContent).toContain('zapnite aktualizáciu');
  });

  it('cannot tick the option when nothing differs', async () => {
    api.importPreview.mockResolvedValue(allKnown);
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'p.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    expect(((await screen.findByRole('checkbox')) as HTMLInputElement).disabled).toBe(true);
  });

  it('lists why rows were skipped after the import', async () => {
    api.getImportStatus.mockResolvedValue({
      id: 48,
      filename: 'p.csv',
      total_rows: 2,
      created_rows: 0,
      updated_rows: 0,
      skipped_rows: 1,
      failed_rows: 0,
      successful_rows: 1,
      applied_rows: 0,
      unchanged_rows: 1,
      status: 'completed',
    });
    api.getImportRows.mockResolvedValue({
      items: [
        {
          source_row_number: 2,
          inventory_number: 'LP-2',
          outcome: 'skipped',
          entity_id: 7,
          reason_code: 'existing_update_disabled',
          safe_reason: 'Poloha sa líši, ale aktualizácia bola vypnutá',
        },
      ],
      nextCursor: null,
    });
    renderImport('/?batch=48');
    expect(await screen.findByText('Poloha sa líši, ale aktualizácia bola vypnutá')).toBeTruthy();
    expect(api.getImportRows).toHaveBeenCalledWith(48, { outcome: 'skipped', limit: 25, page: 1 });
  });

  describe('finished import', () => {
    const finished = {
      id: 48,
      filename: 'p.csv',
      total_rows: 617,
      created_rows: 597,
      updated_rows: 0,
      skipped_rows: 20,
      failed_rows: 0,
      successful_rows: 597,
      applied_rows: 597,
      unchanged_rows: 0,
      status: 'completed',
    };
    const address = () => screen.getByTestId('address').textContent;
    beforeEach(() => {
      api.getImportStatus.mockResolvedValue(finished);
      api.getImportRows.mockImplementation(
        async (_id: number, { outcome, page }: { outcome?: string; page: number }) => ({
          items: [
            {
              source_row_number: page,
              inventory_number: `${outcome ?? 'all'}-${page}`,
              outcome: outcome ?? 'created',
              entity_id: null,
              reason_code: null,
              safe_reason: null,
            },
          ],
          nextCursor: null,
        }),
      );
    });

    it('shows only the rows of the number that was clicked, page by page', async () => {
      const user = userEvent.setup();
      renderImport('/?batch=48');
      expect(await screen.findByText('skipped-1')).toBeTruthy();
      expect(screen.getByRole('button', { name: '20 Preskočené' }).getAttribute('aria-pressed')).toBe('true');

      await user.click(screen.getByRole('button', { name: '597 Vytvorené' }));
      expect(await screen.findByText('created-1')).toBeTruthy();
      expect(screen.queryByText('skipped-1')).toBeNull();
      expect(screen.getByRole('button', { name: '597 Vytvorené' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: '20 Preskočené' }).getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByText('Strana 1 z 24 · 597 záznamov')).toBeTruthy();

      await user.click(screen.getByRole('button', { name: 'Posledná strana' }));
      expect(await screen.findByText('created-24')).toBeTruthy();
      expect(address()).toBe('?batch=48&batchOutcome=created&batchPage=24');

      // Another number starts from its first page.
      await user.click(screen.getByRole('button', { name: '617 Riadkov' }));
      expect(await screen.findByText('all-1')).toBeTruthy();
      expect(screen.getByText('Strana 1 z 25 · 617 záznamov')).toBeTruthy();
      expect(api.getImportStatus).toHaveBeenCalledTimes(1);
    });

    it('offers no filter for a result nothing ended with', async () => {
      renderImport('/?batch=48');
      expect(await screen.findByText('skipped-1')).toBeTruthy();
      expect(screen.getByText('Aktualizované')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Aktualizované|Nezmenené|Zlyhané/ })).toBeNull();
    });

    it('keeps the chosen number after a reload and corrects a page beyond the end', async () => {
      renderImport('/?batch=48&batchOutcome=skipped&batchPage=9');
      expect(await screen.findByText('skipped-1')).toBeTruthy();
      expect(screen.getByText('Strana 1 z 1 · 20 záznamov')).toBeTruthy();
      expect(api.getImportRows).not.toHaveBeenCalledWith(48, expect.objectContaining({ page: 9 }));
    });

    it('closes the result and forgets it in the address', async () => {
      const user = userEvent.setup();
      renderImport('/?batch=48&batchOutcome=created&batchPage=2');
      expect(await screen.findByText('created-2')).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Zavrieť výsledok' }));
      expect(screen.queryByRole('heading', { name: /Dávka #48/ })).toBeNull();
      expect(screen.queryByText('created-2')).toBeNull();
      expect(address()).toBe('');
    });

    it('closes also the message that the import was queued', async () => {
      const user = userEvent.setup();
      renderImport();
      await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'p.csv', { type: 'text/csv' }));
      await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
      await user.click(await screen.findByRole('button', { name: 'Potvrdiť import' }));
      await screen.findByRole('heading', { name: 'Dávka #48: dokončená' });
      await user.click(screen.getByRole('button', { name: 'Zavrieť výsledok' }));
      expect(screen.queryByText(/zaradený do frontu/)).toBeNull();
    });

    it('can close an import whose state cannot be read', async () => {
      api.getImportStatus.mockRejectedValue(new Error('Dávka importu sa nenašla'));
      const user = userEvent.setup();
      renderImport('/?batch=48');
      expect(await screen.findByText('Dávka importu sa nenašla')).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Zavrieť výsledok' }));
      expect(screen.queryByText('Dávka importu sa nenašla')).toBeNull();
      expect(address()).toBe('');
    });
  });
});
