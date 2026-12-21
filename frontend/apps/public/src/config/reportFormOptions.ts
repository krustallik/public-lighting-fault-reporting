import { AUSEMIO_FAULT_TYPES } from './ausemioForm';

export type ReportFaultTypeCode = (typeof AUSEMIO_FAULT_TYPES)[number]['value'];

export const REPORT_FAULT_TYPE_CODES: readonly ReportFaultTypeCode[] = AUSEMIO_FAULT_TYPES.map(
  ({ value }) => value
);
