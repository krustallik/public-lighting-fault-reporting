// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminImportPanel } from '@admin/components/AdminImportPanel/AdminImportPanel';

const { api } = vi.hoisted(() => ({ api: {
  importPreview: vi.fn(), importConfirm: vi.fn(), getImportStatus: vi.fn(),
  getImportRows: vi.fn(), getImportPreviewRows: vi.fn(),
} }));
vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const preview = {
  previewId: 'preview-1', filename: 'points.csv', totalRows: 2,
  results: [
    { rowIndex: 1, inventoryNumber: 'LP-1', action: 'create' as const, message: 'Nový bod' },
    { rowIndex: 2, inventoryNumber: '', action: 'error' as const, message: null },
  ],
  pagination: { page: 1, limit: 25, totalPages: 1 },
  summary: { toCreate: 1, toUpdate: 0, unchanged: 0, skipped: 0, errors: 1 },
};

const allKnown = {
  ...preview, totalRows: 3,
  results: [{ rowIndex: 1, inventoryNumber: '20557', action: 'unchanged' as const, message: 'Svetelný bod už existuje s rovnakými súradnicami' }],
  summary: { toCreate: 0, toUpdate: 0, unchanged: 3, skipped: 0, errors: 0 },
};

function renderImport(path = '/panel-svietidla/') {
  return render(<MemoryRouter initialEntries={[path]}><AdminImportPanel /></MemoryRouter>);
}

describe('AdminImportPanel', () => {
  beforeEach(() => {
    api.importPreview.mockResolvedValue(preview);
    api.importConfirm.mockResolvedValue({ batchId: 48, status: 'queued', totalRows: 2 });
    api.getImportStatus.mockResolvedValue({
      id: 48, filename: 'points.csv', uploaded_by_admin_id: 2, uploaded_by_username: 'operator',
      total_rows: 2, created_rows: 1, updated_rows: 0, skipped_rows: 0, failed_rows: 1,
      successful_rows: 1, applied_rows: 1, unchanged_rows: 0, status: 'completed_with_errors',
      created_at: '2026-10-31T10:00:00.000Z', queued_at: '2026-10-31T10:00:00.000Z',
      started_at: '2026-10-31T10:00:01.000Z', completed_at: '2026-10-31T10:00:02.000Z',
    });
    api.getImportRows.mockResolvedValue({ items: [{
      source_row_number: 3, inventory_number: 'LP-BAD', outcome: 'failed', entity_id: null,
      reason_code: 'invalid_coordinates', safe_reason: 'Súradnice sú mimo platného rozsahu',
    }], nextCursor: null });
    api.getImportPreviewRows.mockResolvedValue(preview);
  });

  it('previews, explicitly enables updates, confirms the batch, and displays bounded failure details', async () => {
    const user = userEvent.setup();
    renderImport();
    const previewButton = screen.getByRole('button', { name: 'Náhľad importu' });
    expect(previewButton.hasAttribute('disabled')).toBe(true);
    await user.upload(screen.getByLabelText('Súbor'), new File(['inventory_number,latitude,longitude'], 'points.csv', { type: 'text/csv' }));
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
    expect(api.getImportRows).toHaveBeenCalledWith(48, { outcome: 'failed', limit: 50 });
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
    renderImport('/panel-svietidla/?preview=preview-1');
    expect(await screen.findByRole('heading', { name: 'Náhľad: points.csv' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Inventárne č., vzostupne' }));
    await waitFor(() => expect(api.getImportPreviewRows).toHaveBeenCalledWith('preview-1', 1, 25, 'inventoryNumber', 'asc'));

    api.getImportPreviewRows.mockRejectedValueOnce(new Error('preview_expired'));
    await user.click(screen.getByRole('button', { name: 'Zmeniť zoradenie Inventárne č. na zostupné' }));
    expect(await screen.findByText('preview_expired')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Náhľad: points.csv' })).toBeTruthy();
  });

  it('clears an expired preview link that cannot be restored', async () => {
    api.getImportPreviewRows.mockRejectedValueOnce(new Error('preview_expired'));
    renderImport('/panel-svietidla/?preview=preview-expired');

    expect(await screen.findByText('preview_expired')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Náhľad:/ })).toBeNull();
  });

  it('loads import status from the batch URL and safely renders an unavailable status', async () => {
    api.getImportStatus.mockRejectedValueOnce({ internal: 'not rendered' });
    renderImport('/panel-svietidla/?batch=48');

    await waitFor(() => expect(screen.getByText('Stav importu sa nepodarilo načítať')).toBeTruthy());
    expect(screen.queryByText(/not rendered/)).toBeNull();
  });

  it('reports an already imported file as unchanged and has nothing to confirm', async () => {
    api.importPreview.mockResolvedValue(allKnown);
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'pasport.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));

    expect(await screen.findByText(/Nezmenené: 3/)).toBeTruthy();
    expect(screen.getByText('Nezmenený')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Nie je čo importovať');
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
    // Allowing updates changes nothing here, because no row differs.
    await user.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('enables confirmation for updates only after the update option is ticked', async () => {
    api.importPreview.mockResolvedValue({ ...allKnown, summary: { toCreate: 0, toUpdate: 2, unchanged: 1, skipped: 0, errors: 0 } });
    const user = userEvent.setup();
    renderImport();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'], 'pasport.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    await screen.findByText(/Na aktualizáciu: 2/);
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('button', { name: 'Potvrdiť import' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('explains the required fields briefly and shows the chosen file in the drop area', async () => {
    const user = userEvent.setup();
    renderImport();
    expect(screen.getByRole('heading', { name: 'Import svetelných bodov' })).toBeTruthy();
    expect(screen.getByText(/inventárne číslo a dve súradnice/)).toBeTruthy();
    expect(screen.queryByText(/cislo___04/)).toBeNull();
    expect(screen.getByText('Vyberte alebo pretiahnite súbor')).toBeTruthy();

    await user.upload(screen.getByLabelText('Súbor'), new File(['x'.repeat(2048)], 'points.csv', { type: 'text/csv' }));
    expect(screen.getByText('points.csv')).toBeTruthy();
    expect(screen.getByText('2.0 kB')).toBeTruthy();
    await user.upload(screen.getByLabelText('Súbor'), new File(['x'.repeat(5)], 'tiny.csv', { type: 'text/csv' }));
    expect(screen.getByText('5 B')).toBeTruthy();
    await user.upload(screen.getByLabelText('Súbor'), new File([new Uint8Array(1_572_864)], 'big.csv', { type: 'text/csv' }));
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
    api.importPreview.mockReturnValue(new Promise((resolve) => { release = resolve; }));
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
    render(<MemoryRouter><AdminImportPanel actions={<button type="button">Export</button>} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });
});
