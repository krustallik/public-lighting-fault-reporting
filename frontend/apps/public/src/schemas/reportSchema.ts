import { z } from '@shared/zod';
import {
  AUSEMIO_FAULT_TYPE_CODES,
  AUSEMIO_FAULT_TYPE_OTHER,
  REPORT_FILE_MAX_COUNT,
  REPORT_FILE_MAX_MIB,
  REPORT_FILES_MAX_TOTAL_MIB,
} from '@/config/ausemioForm';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { isValidInternationalPhone } from '@/utils/internationalPhone';

const validFaultCodes = new Set<string>(AUSEMIO_FAULT_TYPE_CODES);

export function createReportFormSchema({ validation }: ReportFormMessages) {
  return z.object({
    detailDescription: z.string().trim().optional(),
    faultType: z
      .string()
      .trim()
      .min(1, validation.faultTypeRequired)
      .refine((value) => value === '' || validFaultCodes.has(value), validation.invalidOption),
    otherFaultText: z.string().trim().optional(),
    phone: z
      .string()
      .trim()
      .min(1, validation.invalidPhone)
      .refine(isValidInternationalPhone, validation.invalidPhone),
    email: z.string().trim().email(validation.invalidEmail),
    consent: z.boolean().refine((value) => value, { message: validation.consentRequired }),
  });
}

export function createReportFilesSchema(messages: ReportFormMessages) {
  return z
    .array(z.custom<File>((value) => typeof File !== 'undefined' && value instanceof File, messages.validation.invalidFile))
    .superRefine((files, context) => {
      if (files.length > REPORT_FILE_MAX_COUNT) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: messages.validation.maxFiles(REPORT_FILE_MAX_COUNT),
        });
      }
      for (const [index, file] of files.entries()) {
        if (file.size > REPORT_FILE_MAX_MIB * 1024 * 1024) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index],
            message: messages.validation.maxFileSize(REPORT_FILE_MAX_MIB),
          });
        }
      }
      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      if (totalBytes > REPORT_FILES_MAX_TOTAL_MIB * 1024 * 1024) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: messages.validation.maxTotalFileSize(REPORT_FILES_MAX_TOTAL_MIB),
        });
      }
    });
}

export type ReportFormValues = z.infer<ReturnType<typeof createReportFormSchema>>;

export function shouldShowOtherFault(value: string | undefined): boolean {
  return value === AUSEMIO_FAULT_TYPE_OTHER;
}
