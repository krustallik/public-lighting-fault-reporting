import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout/Layout';
import { MapPage } from '@/pages/MapPage/MapPage';
import { ReportFormPage } from '@/pages/ReportFormPage/ReportFormPage';
import { NotFoundPage } from '@/pages/NotFoundPage/NotFoundPage';
import { ResultPage } from '@/pages/ResultPage/ResultPage';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import { cleanupExpiredReportDraftData } from '@/utils/reportDraftStorage';

export default function App() {
  useEffect(() => {
    void cleanupExpiredReportDraftData().catch(() => undefined);
  }, []);

  return (
    <ReportFormLocaleProvider>
      <Routes>
        <Route index element={<Navigate to="/map" replace />} />
        <Route path="map" element={<MapPage />} />
        <Route element={<Layout />}>
          <Route path="report" element={<ReportFormPage />} />
          <Route path="result" element={<ResultPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ReportFormLocaleProvider>
  );
}
