import {
  AUSEMIO_FIELDS,
  AUSEMIO_SERVICE_VO,
  isValidSubmitLocale,
} from '../../config/ausemioMapping.js';
import {
  AUSEMIO_FAULT_TYPE_OTHER,
  AUSEMIO_FAULT_TYPE_VALUES,
  isValidFaultType,
} from '../../config/ausemioFormOptions.js';
import { parseRecordId } from '../../utils/requestNumbers.js';

/** The longest address e-mail can deliver to. */
const MAX_EMAIL_LENGTH = 254;

export type VoFaultType = (typeof AUSEMIO_FAULT_TYPE_VALUES)[number];

/** Field that carries the selected lamp. It is ours, not an AUSEMIO field: AUSEMIO never receives it. */
export const LIGHT_POINT_ID_FIELD = 'lightPointId';

/** Metadata only. This type contains neither file bytes nor an assumed upstream part name. */
export interface VoAttachmentMetadata {
  originalName: string;
  sizeBytes: number;
  mediaType: string;
}

/**
 * Internal VO form semantics. This is not an AUSEMIO wire DTO and does not imply acceptance.
 * The report points at one inventory lamp; locality and location block do not exist any more.
 */
export interface CanonicalVoReportDraft {
  service: typeof AUSEMIO_SERVICE_VO;
  lightPointId: number;
  detailDescription?: string;
  faultType?: VoFaultType;
  otherFaultText?: string;
  telephone: string;
  email: string;
  locale: 'sk' | 'en';
  attachments: readonly VoAttachmentMetadata[];
}

export type VoDraftMappingResult =
  | { ok: true; draft: CanonicalVoReportDraft }
  | { ok: false; message: string };

/**
 * Validates and maps the already-flattened local form fields into internal VO semantics.
 * Literal keys reflect the repository's local form contract; external serialization and
 * server acceptance remain unknown.
 */
export function mapLocalVoFieldsToDraft(
  fields: Readonly<Record<string, string>>,
  attachments: readonly VoAttachmentMetadata[] = []
): VoDraftMappingResult {
  const service = fields[AUSEMIO_FIELDS.service];
  if (service !== AUSEMIO_SERVICE_VO) {
    return { ok: false, message: 'Only service 2 / VO is accepted by the local test endpoint.' };
  }

  const lightPointId = parseRecordId(fields[LIGHT_POINT_ID_FIELD]);
  if (lightPointId === null) {
    return { ok: false, message: 'Select a lamp on the map.' };
  }

  const telephone = fields[AUSEMIO_FIELDS.phone];
  // The same rule as in the public form (`isValidInternationalPhone`).
  if (!telephone || !/^\+[1-9]\d{7,14}$/.test(telephone.trim())) {
    return { ok: false, message: 'A telephone number in the international format is required.' };
  }

  const rawEmail = fields[AUSEMIO_FIELDS.email];
  if (!rawEmail || rawEmail.trim().length > MAX_EMAIL_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail.trim())) {
    return { ok: false, message: 'A valid local email value is required.' };
  }

  const locale = fields[AUSEMIO_FIELDS.locale];
  if (!locale || !isValidSubmitLocale(locale)) {
    return { ok: false, message: 'Select a supported form locale.' };
  }

  const rawFaultType = fields[AUSEMIO_FIELDS.faultType];
  if (rawFaultType && !isValidFaultType(rawFaultType)) {
    return { ok: false, message: 'Select a valid VO fault type code.' };
  }

  const rawOtherFault = fields[AUSEMIO_FIELDS.otherFault];
  if (rawOtherFault !== undefined && rawFaultType !== AUSEMIO_FAULT_TYPE_OTHER) {
    return { ok: false, message: 'Other-fault text is only valid for Q99.' };
  }

  for (const attachment of attachments) {
    if (typeof attachment.originalName !== 'string' ||
      !Number.isSafeInteger(attachment.sizeBytes) || attachment.sizeBytes < 0 ||
      typeof attachment.mediaType !== 'string') {
      return { ok: false, message: 'Attachment metadata is invalid.' };
    }
  }

  const draft: CanonicalVoReportDraft = {
    service: AUSEMIO_SERVICE_VO,
    lightPointId,
    telephone,
    email: rawEmail.trim(),
    locale,
    attachments: attachments.map((attachment) => ({ ...attachment })),
  };
  const detailDescription = fields[AUSEMIO_FIELDS.detailDescription];
  if (detailDescription) draft.detailDescription = detailDescription;
  if (rawFaultType) draft.faultType = rawFaultType as VoFaultType;
  if (rawOtherFault) draft.otherFaultText = rawOtherFault;
  return { ok: true, draft };
}

export type VoTransportFailureKind = 'transport_rejected' | 'timed_out' | 'ambiguous';

/** A transport observation, deliberately independent of AUSEMIO response semantics. */
export type VoSubmissionObservation =
  | { kind: 'returned'; externalAcceptance: 'unknown' }
  | { kind: VoTransportFailureKind; externalAcceptance: 'unknown' };

export interface VoSubmissionTransport {
  submit(draft: CanonicalVoReportDraft): Promise<void>;
}

/** Typed classification for a future transport port; no HTTP/AUSEMIO response meaning is assigned. */
export class VoSubmissionTransportError extends Error {
  constructor(readonly kind: VoTransportFailureKind) {
    super('VO submission transport outcome is unknown.');
    this.name = 'VoSubmissionTransportError';
  }
}

/**
 * Observes an injected port. It is not wired into the application or local test sink.
 * Unknown errors are conservatively ambiguous because the write may have happened.
 */
export async function observeVoSubmissionAttempt(
  transport: VoSubmissionTransport,
  draft: CanonicalVoReportDraft
): Promise<VoSubmissionObservation> {
  try {
    await transport.submit(draft);
    return { kind: 'returned', externalAcceptance: 'unknown' };
  } catch (error) {
    const kind = error instanceof VoSubmissionTransportError ? error.kind : 'ambiguous';
    return { kind, externalAcceptance: 'unknown' };
  }
}
