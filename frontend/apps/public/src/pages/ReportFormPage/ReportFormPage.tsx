import { useEffect, useMemo, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { createReportDraftId, getReportDraftId, readReportDraft } from '@/utils/reportDraftStorage';
import { readReportTarget } from '@/utils/reportNavigationTarget';
import { forgetReport } from './discardReport';
import { ReportForm } from './ReportForm';

/** Finds out which lamp and which draft the address means, and opens a separate form for each draft. */
export function ReportFormPage() {
  const location = useLocation();
  const draftIdInAddress = getReportDraftId(location.search);
  // Without a draft in the address this is a new report; the form then writes the new id into the address.
  const draftId = useMemo(() => draftIdInAddress ?? createReportDraftId(), [draftIdInAddress]);
  const storedDraft = useMemo(() => readReportDraft(draftId), [draftId]);
  const target = readReportTarget(location.state) ?? storedDraft?.target ?? null;

  const openDraftId = useRef(draftId);
  useEffect(() => {
    if (openDraftId.current !== draftId) forgetReport(openDraftId.current);
    openDraftId.current = draftId;
  }, [draftId]);

  if (!target) return <Navigate to="/map" replace state={{ notice: 'target-required' }} />;
  return (
    <ReportForm key={draftId} draftId={draftId} lightPointId={target.lightPointId} storedDraft={storedDraft} />
  );
}
