import { describe, expect, it, vi } from 'vitest';
import type { ReportFormValues } from '@/schemas/reportSchema';
import {
  INITIAL_REPORT_FORM_VALUES,
  getReportTargetIdentity,
  shouldClearOtherFaultOnTypeChange,
  transitionReportTarget,
} from '@/utils/reportTargetSession';

describe('report target state', () => {
  it('starts with empty values that carry no locality or block', () => {
    expect(INITIAL_REPORT_FORM_VALUES).toEqual({
      detailDescription: '', faultType: '', otherFaultText: '', phone: '', email: '', consent: false,
    });
  });

  it('resets user-entered data when the selected lamp changes', () => {
    let values: ReportFormValues = { ...INITIAL_REPORT_FORM_VALUES, detailDescription: 'Detail A', phone: 'Phone A', email: 'a@example.test', consent: true };
    const reset = vi.fn((nextValues: ReportFormValues) => { values = { ...nextValues }; });

    expect(transitionReportTarget('lightPoint:1', 'lightPoint:2', reset)).toBe(true);
    expect(values).toEqual(INITIAL_REPORT_FORM_VALUES);
    expect(reset).toHaveBeenCalledWith(INITIAL_REPORT_FORM_VALUES);
  });

  it('keeps edits for the same lamp (locale changes, refetches)', () => {
    const reset = vi.fn();
    expect(transitionReportTarget('lightPoint:1', 'lightPoint:1', reset)).toBe(false);
    expect(reset).not.toHaveBeenCalled();
  });

  it('identifies a target by the lamp id only', () => {
    expect(getReportTargetIdentity(7)).toBe('lightPoint:7');
    expect(getReportTargetIdentity(null)).toBeNull();
  });

  it('clears conditional other-fault text only when selection leaves Q99', () => {
    expect(shouldClearOtherFaultOnTypeChange('Q99', 'Q1')).toBe(true);
    expect(shouldClearOtherFaultOnTypeChange('Q99', 'Q99')).toBe(false);
    expect(shouldClearOtherFaultOnTypeChange('Q1', 'Q99')).toBe(false);
  });
});
