import {
  AUSEMIO_FAULT_TYPE_OTHER,
  AUSEMIO_FIELDS,
  AUSEMIO_SERVICE_VO,
  LIGHT_POINT_ID_FIELD,
} from '@/config/ausemioForm';
import type { ReportFormLocale } from '@/i18n/reportFormLocale';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { formatInternationalPhone } from '@/utils/internationalPhone';

/**
 * Builds the multipart body for the local report endpoint. The only location
 * the resident gives is the selected lamp id; the backend adds the lamp's
 * inventory number and coordinates to the description itself.
 */
export function buildReportFormData(
  values: ReportFormValues,
  files: File[],
  locale: ReportFormLocale,
  lightPointId: number,
  submissionAttemptId: string,
  forwardingConsent = false,
): FormData {
  if (!Number.isSafeInteger(lightPointId) || lightPointId <= 0) {
    throw new Error('A report needs a selected lamp.');
  }

  const formData = new FormData();
  const detailDescription = values.detailDescription?.trim() ?? '';
  const faultType = values.faultType?.trim() ?? '';
  const otherFaultText = values.otherFaultText?.trim() ?? '';

  formData.append(AUSEMIO_FIELDS.service, AUSEMIO_SERVICE_VO);
  formData.append(LIGHT_POINT_ID_FIELD, String(lightPointId));
  if (detailDescription) {
    formData.append(AUSEMIO_FIELDS.detailDescription, detailDescription);
  }
  if (faultType) {
    formData.append(AUSEMIO_FIELDS.faultType, faultType);
  }
  if (faultType === AUSEMIO_FAULT_TYPE_OTHER && otherFaultText) {
    formData.append(AUSEMIO_FIELDS.otherFault, otherFaultText);
  }
  formData.append(AUSEMIO_FIELDS.phone, formatInternationalPhone(values.phone));

  for (const file of files) {
    formData.append(AUSEMIO_FIELDS.files, file);
  }

  formData.append(AUSEMIO_FIELDS.email, values.email.trim());
  formData.append(AUSEMIO_FIELDS.locale, locale);
  formData.append('submissionAttemptId', submissionAttemptId);
  if (forwardingConsent) formData.append('forwardingConsent', 'true');
  return formData;
}
