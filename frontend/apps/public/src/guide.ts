import './guide.css';
import { readStoredReportFormLocale, storeReportFormLocale } from '@/i18n/reportFormLocale';
import { applyScheme, getSystemScheme, readStoredScheme, storeScheme, type ColorScheme } from '@/utils/colorScheme';

// The guide is plain HTML in two languages. This adds what it shares with the map: the chosen language and the theme.
const button = document.querySelector<HTMLButtonElement>('#theme')!;
let scheme: ColorScheme;

function show(next: ColorScheme) {
  scheme = next;
  applyScheme(scheme);
  const label = `${button.dataset.label}: ${scheme === 'light' ? button.dataset.dark : button.dataset.light}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = scheme === 'light' ? '☾' : '☀';
  button.hidden = false;
}

function start() {
  const language = document.documentElement.lang === 'en' ? 'en' : 'sk';
  if (readStoredReportFormLocale() !== language) storeReportFormLocale(language);
  show(readStoredScheme() ?? getSystemScheme());
}

button.addEventListener('click', () => {
  show(scheme === 'light' ? 'dark' : 'light');
  storeScheme(scheme);
});
start();
// "Back" in the browser may show the page as it was before a change made on the map.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) start();
});
