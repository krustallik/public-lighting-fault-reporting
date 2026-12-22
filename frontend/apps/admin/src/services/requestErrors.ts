/**
 * What the operator reads when a request fails: whose problem it is and what to do next.
 * Status codes and technical texts stay in the error object, never on the screen.
 */

const SERVER_FAULT =
  'Chyba je na strane servera, nie u vás. Skúste to znova o chvíľu. Ak sa zopakuje, dajte vedieť správcovi systému.';
const SERVER_DOWN = 'Server je dočasne nedostupný. Počkajte minútu a skúste to znova.';

export const SESSION_EXPIRED = 'Vaše prihlásenie vypršalo. Prihláste sa znova.';

/** The browser got no answer at all. */
export function connectionErrorMessage(): string {
  return typeof navigator !== 'undefined' && navigator.onLine === false
    ? 'Nie ste pripojení na internet. Skontrolujte Wi-Fi alebo kábel a skúste to znova.'
    : 'Nepodarilo sa spojiť so serverom. Skontrolujte internet a skúste to znova. Ak iné stránky fungujú, server je vypnutý.';
}

/** `serverMessage` is written for the operator only when the request itself was wrong (400, 404, 409, 413). */
export function refusedRequestMessage(status: number, serverMessage?: string): string {
  if (status === 502 || status === 503 || status === 504) return SERVER_DOWN;
  if (status >= 500) return SERVER_FAULT;
  if (status === 401) return SESSION_EXPIRED;
  if (status === 403) return 'Túto akciu server nepovolil. Obnovte stránku a prihláste sa znova.';
  if (status === 429) return 'Priveľa požiadaviek za krátky čas. Počkajte niekoľko minút a skúste to znova.';
  if (serverMessage) return serverMessage;
  if (status === 413) return 'Súbor je príliš veľký.';
  if (status === 404) return 'Požadovaný záznam sa nenašiel. Možno ho medzitým niekto odstránil.';
  return 'Server požiadavku neprijal. Skontrolujte zadané údaje a skúste to znova.';
}

/** An answer that is not what the application expects, usually a proxy page or a half-finished update. */
export const UNREADABLE_ANSWER = SERVER_DOWN;
