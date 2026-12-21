import type { ReportFormValues } from '@/schemas/reportSchema';

export const INITIAL_REPORT_FORM_VALUES: ReportFormValues = {
  detailDescription: '',
  faultType: '',
  otherFaultText: '',
  phone: '',
  email: '',
  consent: false,
};

export function getReportTargetIdentity(lightPointId: number | null): string | null {
  return lightPointId != null ? `lightPoint:${lightPointId}` : null;
}

export function transitionReportTarget(
  previousIdentity: string | null,
  nextIdentity: string | null,
  resetForm: (values: ReportFormValues) => void
): boolean {
  if (previousIdentity === nextIdentity) return false;

  resetForm({ ...INITIAL_REPORT_FORM_VALUES });
  return true;
}

export function shouldClearOtherFaultOnTypeChange(previous: string | undefined, next: string): boolean {
  return previous === 'Q99' && next !== 'Q99';
}
