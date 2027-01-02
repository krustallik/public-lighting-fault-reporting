import {
  AUSEMIO_FAULT_TYPE_OTHER,
  AUSEMIO_FIELDS,
  AUSEMIO_SERVICE_VO,
  isValidFaultType,
  isValidSubmitLocale,
  type AusemioSubmitLocale,
} from '../../config/ausemioForm.js';
import { normalizePhone } from '../../utils/phone.js';
import { isUuid, parseRecordId } from '../../utils/requestNumbers.js';

/** The longest address e-mail can deliver to. */
const MAX_EMAIL_LENGTH = 254;
/** The public form promises the same. */
const MAX_TEXT_LENGTH = 2000;

/** Fields of our own form that the city never receives. */
const OWN_FIELDS = {
  lightPointId: 'lightPointId',
  submissionAttemptId: 'submissionAttemptId',
  forwardingConsent: 'forwardingConsent',
  verificationIntent: 'emailVerificationIntentId',
  verificationToken: 'emailVerificationToken',
  phoneVerificationIntent: 'phoneVerificationIntentId',
  phoneVerificationToken: 'phoneVerificationToken',
} as const;

const { files: _files, ...CITY_TEXT_FIELDS } = AUSEMIO_FIELDS;
const ALLOWED_FIELDS = new Set<string>([...Object.values(CITY_TEXT_FIELDS), ...Object.values(OWN_FIELDS)]);

/** A validated report about one lamp of the inventory. */
export interface ReportDraft {
  lightPointId: number;
  submissionAttemptId: string;
  forwardingConsent: boolean;
  detailDescription?: string;
  faultType?: string;
  otherFaultText?: string;
  telephone: string;
  email: string;
  locale: AusemioSubmitLocale;
  verificationIntentId?: string;
  verificationToken?: string;
  phoneVerificationIntentId?: string;
  phoneVerificationToken?: string;
}

export type ReportDraftResult = { ok: true; draft: ReportDraft } | { ok: false; message: string };

const invalid = (message: string): ReportDraftResult => ({ ok: false, message });

/** The multipart parser turns `properties[x]` into a nested object; this restores the names of the form. */
function flatten(body: Record<string, unknown>): Map<string, unknown> {
  const flat = new Map<string, unknown>();
  for (const [key, value] of Object.entries(body)) {
    if (key === 'properties' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [name, nested] of Object.entries(value)) flat.set(`properties[${name}]`, nested);
    } else {
      flat.set(key, value);
    }
  }
  return flat;
}

/** Turns the submitted text fields into a report, or says what is wrong with them. */
export function readReportDraft(body: Record<string, unknown>): ReportDraftResult {
  const fields = new Map<string, string>();
  for (const [key, value] of flatten(body)) {
    // A repeated field arrives as an array.
    if (!ALLOWED_FIELDS.has(key) || typeof value !== 'string')
      return invalid('The report contains an unexpected field.');
    // A browser sends every line break of a text as two characters.
    fields.set(key, value.replace(/\r\n?/g, '\n'));
  }
  const text = (name: string) => fields.get(name) || undefined;

  if (text(AUSEMIO_FIELDS.service) !== AUSEMIO_SERVICE_VO) return invalid('Only public lighting reports are accepted.');

  const submissionAttemptId = text(OWN_FIELDS.submissionAttemptId);
  if (!isUuid(submissionAttemptId)) return invalid('The identifier of the attempt is missing or invalid.');

  const lightPointId = parseRecordId(text(OWN_FIELDS.lightPointId));
  if (lightPointId === null) return invalid('Select a lamp on the map.');

  const telephone = normalizePhone(text(AUSEMIO_FIELDS.phone) ?? '');
  if (!telephone) return invalid('A telephone number is required.');

  const email = text(AUSEMIO_FIELDS.email)?.trim();
  if (!email || email.length > MAX_EMAIL_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return invalid('A valid e-mail address is required.');
  }

  const locale = text(AUSEMIO_FIELDS.locale);
  if (!locale || !isValidSubmitLocale(locale)) return invalid('Select a supported language.');

  const faultType = text(AUSEMIO_FIELDS.faultType);
  if (faultType && !isValidFaultType(faultType)) return invalid('Select a valid fault type.');
  if (fields.has(AUSEMIO_FIELDS.otherFault) && faultType !== AUSEMIO_FAULT_TYPE_OTHER) {
    return invalid('The other-fault text belongs only to the fault type "other".');
  }

  const otherFaultText = text(AUSEMIO_FIELDS.otherFault);
  if (faultType === AUSEMIO_FAULT_TYPE_OTHER && !otherFaultText?.trim()) return invalid('Describe the other fault.');
  const detailDescription = text(AUSEMIO_FIELDS.detailDescription);
  if ([detailDescription, otherFaultText].some((words) => words && words.length > MAX_TEXT_LENGTH)) {
    return invalid('The description is too long.');
  }

  return {
    ok: true,
    draft: {
      lightPointId,
      submissionAttemptId,
      forwardingConsent: text(OWN_FIELDS.forwardingConsent) === 'true',
      detailDescription,
      faultType,
      otherFaultText,
      telephone,
      email,
      locale,
      verificationIntentId: text(OWN_FIELDS.verificationIntent),
      verificationToken: text(OWN_FIELDS.verificationToken),
      phoneVerificationIntentId: text(OWN_FIELDS.phoneVerificationIntent),
      phoneVerificationToken: text(OWN_FIELDS.phoneVerificationToken),
    },
  };
}
