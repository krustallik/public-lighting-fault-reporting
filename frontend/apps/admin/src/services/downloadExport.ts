import { readAnswer, sendWithSession } from './adminHttp';

export type ExportFormat = 'csv' | 'json' | 'geojson';

function exportFilename(response: Response, format: ExportFormat): string {
  const filename = response.headers.get('Content-Disposition')?.match(/filename="([\w.-]{1,255})"/)?.[1];
  return filename?.endsWith(`.${format}`) ? filename : `street-lights.${format}`;
}

/** Fetches the file with the session of the admin and lets the browser save it. */
export async function downloadExport(path: string, format: ExportFormat): Promise<void> {
  const response = await sendWithSession(path);
  if (!response.ok) await readAnswer(response);
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = exportFilename(response, format);
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
