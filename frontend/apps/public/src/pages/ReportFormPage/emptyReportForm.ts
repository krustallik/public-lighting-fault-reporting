import type { ReportFormValues } from '@/schemas/reportSchema';

export const EMPTY_REPORT_FORM: ReportFormValues = {
  detailDescription: '',
  faultType: '',
  otherFaultText: '',
  phone: '',
  email: '',
  consent: false,
};
