import { AUSEMIO_FIELDS, AUSEMIO_SERVICE_VO } from '../../config/ausemioMapping.js';
import { AUSEMIO_FAULT_TYPE_OTHER } from '../../config/ausemioFormOptions.js';
import { composeCityReportDescription, type ReportLamp } from '../../utils/reportDetailDescription.js';

export const MAX_VO_FILES = 5;

/** The part of a validated report draft the AUSEMIO form needs. Locality and location block are never sent. */
export interface VoDraftForMultipart {
  faultType?: string;
  otherFaultText?: string;
  detailDescription?: string;
  telephone: string;
  email: string;
  locale: string;
}

export interface VoMultipartFile {
  name: string;
  type: string;
  data: Blob;
}

/**
 * Pure builder for the AUSEMIO public form (`POST /public_issues`, multipart). It performs no I/O.
 * Not sent, by decision: locality, `lokalizacia_blok`, `location[...]` and `asset`.
 */
export function buildVoMultipart(input: {
  draft: VoDraftForMultipart;
  lamp: ReportLamp;
  files: readonly VoMultipartFile[];
  code?: string;
}): Array<[string, string | Blob]> {
  const { draft, lamp, files, code } = input;
  if (files.length > MAX_VO_FILES) throw new Error(`At most ${MAX_VO_FILES} files can be attached.`);

  const entries: Array<[string, string | Blob]> = [
    [AUSEMIO_FIELDS.service, AUSEMIO_SERVICE_VO],
    [AUSEMIO_FIELDS.detailDescription, composeCityReportDescription(draft.detailDescription, lamp, code)],
  ];
  if (draft.faultType) {
    entries.push([AUSEMIO_FIELDS.faultType, draft.faultType]);
    if (draft.faultType === AUSEMIO_FAULT_TYPE_OTHER && draft.otherFaultText) {
      entries.push([AUSEMIO_FIELDS.otherFault, draft.otherFaultText]);
    }
  }
  entries.push([AUSEMIO_FIELDS.phone, draft.telephone]);
  for (const file of files) entries.push([AUSEMIO_FIELDS.files, file.data]);
  entries.push([AUSEMIO_FIELDS.email, draft.email], [AUSEMIO_FIELDS.locale, draft.locale]);
  return entries;
}
