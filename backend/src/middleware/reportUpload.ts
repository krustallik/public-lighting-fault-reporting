import type { Request, Response } from 'express';
import multer from 'multer';
import { AUSEMIO_FIELDS } from '../config/ausemioForm.js';
import { ATTACHMENT_HEAD_BYTES, recogniseAttachment } from '../domain/attachmentType.js';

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

const PROBLEMS = {
  'too-large': 'The attachments or the text are too large.',
  'wrong-type': 'An attachment is neither a photo nor a PDF.',
  malformed: 'The request is not a valid form.',
};

export class ReportUploadError extends Error {
  constructor(readonly problem: keyof typeof PROBLEMS) {
    super(PROBLEMS[problem]);
  }
}

const TOO_LARGE_CODES = new Set<string>(['LIMIT_FILE_SIZE', 'LIMIT_FILE_COUNT', 'LIMIT_FIELD_VALUE']);

function toUploadError(error: unknown): ReportUploadError {
  if (error instanceof ReportUploadError) return error;
  const tooLarge =
    error instanceof multer.MulterError &&
    (TOO_LARGE_CODES.has(error.code) ||
      (error.code === 'LIMIT_UNEXPECTED_FILE' && error.field === AUSEMIO_FIELDS.files));
  return new ReportUploadError(tooLarge ? 'too-large' : 'malformed');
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
    let head = Buffer.alloc(0);
    let size = 0;
    let settled = false;
    const finish = (result: Error | Partial<Express.Multer.File>) => {
      if (settled) return;
      settled = true;
      if (result instanceof Error) {
        file.stream.resume();
        done(result);
      } else done(null, result);
    };

    file.stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      const total = (this.received.get(request) ?? 0) + chunk.length;
      this.received.set(request, total);
      if (size > this.limits.maxFileBytes || total > this.limits.maxTotalBytes) {
        finish(new ReportUploadError('too-large'));
        return;
      }
      if (head.length < ATTACHMENT_HEAD_BYTES) head = Buffer.concat([head, chunk]).subarray(0, ATTACHMENT_HEAD_BYTES);
      if (this.keepBytes) chunks.push(chunk);
    });
    file.stream.once('error', finish);
    file.stream.once('end', () => {
      const mimetype = recogniseAttachment(head);
      finish(mimetype ? { size, buffer: Buffer.concat(chunks), mimetype } : new ReportUploadError('wrong-type'));
    });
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
          reject(toUploadError(error));
          return;
        }
        const files = (request.files as Express.Multer.File[] | undefined) ?? [];
        resolve(
          files.map(
            ({ buffer, originalname, mimetype }) =>
              new File([new Uint8Array(buffer)], originalname, { type: mimetype }),
          ),
        );
      });
    });
}
