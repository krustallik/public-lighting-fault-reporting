import type { Request, Response } from 'express';
import multer from 'multer';
import { AUSEMIO_FIELDS } from '../config/ausemioForm.js';

export interface ReportUploadLimits {
  maxFileBytes: number;
  maxFiles: number;
  maxTotalBytes: number;
}

/** The public form promises these limits. The total stays below the 17 MiB request cap of Nginx. */
export const REPORT_UPLOAD_LIMITS: ReportUploadLimits = {
  maxFileBytes: 10 * 1024 * 1024,
  maxFiles: 5,
  maxTotalBytes: 16 * 1024 * 1024,
};

const MAX_FIELD_BYTES = 64 * 1024;

export class ReportUploadError extends Error {
  constructor(readonly tooLarge: boolean) {
    super(tooLarge ? 'The attachments or the text are too large.' : 'The request is not a valid form.');
  }
}

const TOO_LARGE_CODES = new Set<string>(['LIMIT_FILE_SIZE', 'LIMIT_FILE_COUNT', 'LIMIT_FIELD_VALUE']);

function isTooLarge(error: unknown): boolean {
  if (error instanceof ReportUploadError) return error.tooLarge;
  return (
    error instanceof multer.MulterError &&
    (TOO_LARGE_CODES.has(error.code) ||
      (error.code === 'LIMIT_UNEXPECTED_FILE' && error.field === AUSEMIO_FIELDS.files))
  );
}

/**
 * Attachments stay in memory only, for as long as the request takes, and only when they are going to be forwarded.
 * Multer limits each file; the sum over all files is counted here, while they are still arriving.
 */
class MemoryStorage implements multer.StorageEngine {
  private readonly received = new WeakMap<Request, number>();

  constructor(
    private readonly limits: ReportUploadLimits,
    private readonly keepBytes: boolean,
  ) {}

  _handleFile(
    request: Request,
    file: Express.Multer.File,
    done: (error?: unknown, info?: Partial<Express.Multer.File>) => void,
  ): void {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const settle = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (error) {
        file.stream.resume();
        done(error);
      } else {
        done(null, { size, buffer: Buffer.concat(chunks) });
      }
    };

    file.stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      const total = (this.received.get(request) ?? 0) + chunk.length;
      this.received.set(request, total);
      if (size > this.limits.maxFileBytes || total > this.limits.maxTotalBytes) settle(new ReportUploadError(true));
      else if (this.keepBytes) chunks.push(chunk);
    });
    file.stream.once('error', settle);
    file.stream.once('end', () => settle());
  }

  _removeFile(_request: Request, _file: Express.Multer.File, done: (error: Error | null) => void): void {
    done(null);
  }
}

export type ReportUpload = (request: Request, response: Response) => Promise<File[]>;

/** Reads the form: text goes to `request.body`, the attachments are returned. */
export function createReportUpload(
  keepBytes: boolean,
  limits: ReportUploadLimits = REPORT_UPLOAD_LIMITS,
): ReportUpload {
  const parse = multer({
    storage: new MemoryStorage(limits, keepBytes),
    limits: { files: limits.maxFiles, fields: 24, fieldSize: MAX_FIELD_BYTES, fieldNameSize: 128 },
  }).array(AUSEMIO_FIELDS.files, limits.maxFiles);

  return (request, response) =>
    new Promise((resolve, reject) => {
      parse(request, response, (error?: unknown) => {
        if (error) {
          reject(new ReportUploadError(isTooLarge(error)));
          return;
        }
        const files = (request.files as Express.Multer.File[] | undefined) ?? [];
        resolve(
          files.map(
            ({ buffer, originalname, mimetype }) =>
              new File([new Uint8Array(buffer)], originalname, { type: mimetype || 'application/octet-stream' }),
          ),
        );
      });
    });
}
