import { Link } from 'react-router-dom';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import styles from '@/pages/ResultPage/ResultPage.module.css';

export function NotFoundPage() {
  const {
    messages: { page, result },
  } = useReportFormLocale();
  return (
    <section className={styles.section}>
      <h1 className={styles.heading}>{page.notFoundTitle}</h1>
      <p className={styles.fallbackHint}>{page.notFoundHint}</p>
      <div className={styles.actions}>
        <Link to="/map">{result.backToMap}</Link>
      </div>
    </section>
  );
}
