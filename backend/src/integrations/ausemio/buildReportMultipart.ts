import { AUSEMIO_FAULT_TYPE_OTHER, AUSEMIO_FIELDS, AUSEMIO_SERVICE_VO } from '../../config/ausemioForm.js';
import { composeCityReportDescription, type ReportLamp } from '../../utils/reportDetailDescription.js';
import type { ReportDraft } from './reportDraft.js';

export type AusemioParts = Array<[string, string | File]>;

/**
 * The body of the city form (`POST /public_issues`). Performs no I/O.
 * Not sent, by decision: locality, `lokalizacia_blok`, `location[...]` and `asset`.
 */
export function buildReportMultipart({
  draft,
  lamp,
  files,
  code,
}: {
  draft: Pick<ReportDraft, 'faultType' | 'otherFaultText' | 'detailDescription' | 'telephone' | 'email' | 'locale'>;
  lamp: ReportLamp;
  files: readonly File[];
  code?: string;
}): AusemioParts {
  const parts: AusemioParts = [
    [AUSEMIO_FIELDS.service, AUSEMIO_SERVICE_VO],
    [AUSEMIO_FIELDS.detailDescription, composeCityReportDescription(draft.detailDescription, lamp, code)],
  ];
  if (draft.faultType) parts.push([AUSEMIO_FIELDS.faultType, draft.faultType]);
  if (draft.faultType === AUSEMIO_FAULT_TYPE_OTHER && draft.otherFaultText) {
    parts.push([AUSEMIO_FIELDS.otherFault, draft.otherFaultText]);
  }
  parts.push([AUSEMIO_FIELDS.phone, draft.telephone]);
  for (const file of files) parts.push([AUSEMIO_FIELDS.files, file]);
  parts.push([AUSEMIO_FIELDS.email, draft.email], [AUSEMIO_FIELDS.locale, draft.locale]);
  return parts;
}
