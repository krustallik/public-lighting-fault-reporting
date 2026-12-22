import { useState, type FormEvent } from 'react';
import { useAusemioForwarding } from '@admin/hooks/useAusemioForwarding';
import styles from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import cardStyles from './AusemioForwardingCard.module.css';

const CONFIRMATION = 'ODOSLAT';
type Step = 'idle' | 'explain' | 'type';

/** Switch for sending residents' reports to the city. Turning it on takes two confirmations, turning it off one click. */
export function AusemioForwardingCard() {
  const { setting, loadFailed, change } = useAusemioForwarding();
  const [step, setStep] = useState<Step>('idle');
  const [typed, setTyped] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setStep('idle');
    setTyped('');
    setError(null);
  };
  const save = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await change(enabled, enabled ? typed : undefined);
      close();
    } catch (err) {
      setError(errorMessage(err, 'Zmenu sa nepodarilo uložiť'));
    } finally {
      setSaving(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed === CONFIRMATION && !saving) void save(true);
  };

  return (
    <section className={`${styles.card} ${cardStyles.card}`} aria-labelledby="ausemio-forwarding-heading">
      <div className={cardStyles.title}>
        <h2 id="ausemio-forwarding-heading">Odosielanie do AUSEMIO</h2>
        {setting && (
          <span className={setting.enabled ? cardStyles.on : cardStyles.off}>
            {setting.enabled ? 'Zapnuté' : 'Vypnuté'}
          </span>
        )}
      </div>
      {!setting && !loadFailed && <p>Načítavam…</p>}
      {loadFailed && !setting && (
        <p className={styles.error} role="alert">
          Nastavenie odosielania sa nepodarilo načítať
        </p>
      )}

      {setting?.enabled && (
        <>
          <p>Nové hlásenia sa posielajú do systému mesta.</p>
          <button type="button" className={styles.buttonDanger} disabled={saving} onClick={() => void save(false)}>
            Vypnúť odosielanie
          </button>
        </>
      )}
      {setting && !setting.enabled && step === 'idle' && (
        <>
          <p>Hlásenia zostávajú iba na tomto serveri.</p>
          {!setting.allowed && <p className={styles.muted}>Zapnúť sa dá až vtedy, keď to povolí správca servera.</p>}
          <button
            type="button"
            className={styles.buttonSecondary}
            disabled={!setting.allowed}
            onClick={() => setStep('explain')}
          >
            Zapnúť odosielanie…
          </button>
        </>
      )}
      {setting && !setting.enabled && step === 'explain' && (
        <div className={cardStyles.confirm} role="group" aria-label="Prvé potvrdenie">
          <p>
            <strong>Skutočné hlásenia pôjdu mestu.</strong>
          </p>
          <ul>
            <li>
              Popis, telefón, e-mail a prílohy sa odošlú na <span className={cardStyles.target}>{setting.target}</span>.
            </li>
            <li>Odoslané hlásenie sa odtiaľto nedá vziať späť.</li>
          </ul>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} autoFocus onClick={close}>
              Zrušiť
            </button>
            <button type="button" className={styles.buttonDanger} onClick={() => setStep('type')}>
              Rozumiem, pokračovať
            </button>
          </div>
        </div>
      )}
      {setting && !setting.enabled && step === 'type' && (
        <form className={cardStyles.confirm} onSubmit={submit} aria-label="Druhé potvrdenie">
          <label className={styles.field}>
            <span>
              Na zapnutie napíšte <strong>{CONFIRMATION}</strong>
            </span>
            <input
              value={typed}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.buttonSecondary} disabled={saving} onClick={close}>
              Zrušiť
            </button>
            <button type="submit" className={styles.buttonDanger} disabled={saving || typed !== CONFIRMATION}>
              Zapnúť odosielanie
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
