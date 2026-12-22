import type { ReportFormLocale } from './reportFormLocale';
import {
  REPORT_FILE_MAX_COUNT,
  REPORT_FILE_MAX_MIB,
  REPORT_FILES_MAX_TOTAL_MIB,
} from '@/config/ausemioForm';

/** Why a report was not sent, in words a resident can act on. */
export type ReportFailureReason = 'connection' | 'tooMany' | 'tooLarge' | 'lampGone' | 'refused' | 'server';

export interface ReportFormMessages {
  page: { title: string; notFoundTitle: string; notFoundHint: string };
  locale: {
    label: string;
    sk: string;
    en: string;
  };
  validation: {
    invalidEmail: string;
    invalidPhone: string;
    consentRequired: string;
    invalidFile: string;
    invalidOption: string;
    faultTypeRequired: string;
    maxFileSize: (maxMiB: number) => string;
    maxFiles: (max: number) => string;
    maxTotalFileSize: (maxMiB: number) => string;
  };
  form: {
    title: string;
    step: (current: number, total: number) => string;
    testModeHint: string;
    detailLabel: string;
    selectedLampLabel: string;
    selectedLampLoading: string;
    selectedLampLookupFailed: string;
    selectedLampHint: string;
    faultTypeLabel: string;
    otherFaultLabel: string;
    attachmentsLabel: string;
    attachmentsHint: string;
    attachmentsSaving: string;
    attachmentsRestoring: string;
    attachmentsRestoreFailed: string;
    attachmentsSaveFailed: string;
    draftStorageNotice: string;
    draftStorageFailed: string;
    contactLegend: string;
    phoneLabel: string;
    phoneHint: string;
    emailLabel: string;
    emailVerificationLegend: string;
    emailVerificationChecking: string;
    emailVerificationHint: string;
    emailVerificationSend: string;
    emailVerificationResend: string;
    emailVerificationRequestCountdown: (seconds: number) => string;
    emailVerificationResendCountdown: (seconds: number) => string;
    emailVerificationCodeLabel: string;
    emailVerificationVerify: string;
    emailVerificationVerified: string;
    emailVerificationContinue: string;
    emailVerificationSent: string;
    emailVerificationExpired: string;
    emailVerificationStatusUnavailable: string;
    emailVerificationCodeInvalid: string;
    emailVerificationRateLimited: string;
    emailVerificationGenericError: string;
    reviewTitle: string;
    reviewEmail: string;
    reviewLocation: string;
    reviewPhone: string;
    reviewFinalHint: string;
    reviewFaultType: string;
    reviewDescription: string;
    reviewAttachments: string;
    reviewEmpty: string;
    reviewNoAttachments: string;
    reviewCheckHint: string;
    reviewEdit: string;
    unconfirmedTitle: string;
    unconfirmedWaiting: (email: string) => string;
    unconfirmedRepeat: (email: string) => string;
    unconfirmedRetryIn: (time: string) => string;
    unconfirmedRetry: string;
    unconfirmedArrived: string;
    consentCheckbox: string;
    consentPrivacyLink: string;
    consentDataNoticeBefore: string;
    consentDataNoticeLinkLabel: string;
    consentDataNoticeAfter: string;
    back: string;
    backToMap: string;
    next: string;
    submit: string;
    submitting: string;
    submitFailed: string;
    forwardingFailed: string;
    forwardingConsentNeeded: string;
    submissionRetryPending: string;
    submissionRetryUnavailable: string;
    retrySubmission: string;
    inventoryPrefix: string;
    languageFieldLabel: string;
    errorSummary: string;
  };
  faultTypes: Record<
    'Q' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q6' | 'Q10' | 'Q61' | 'Q99',
    string
  >;
  map: {
    regionLabel: string;
    hint: string;
    languageControlLabel: string;
    slovakLanguageLabel: string;
    englishLanguageLabel: string;
    lightThemeLabel: string;
    darkThemeLabel: string;
    toggleThemeLabel: string;
    recenterLabel: string;
    recenterShortLabel: string;
    recenterBlocked: string;
    recenterRetryLabel: string;
    recenterStatus: string;
    locationFailure: string;
    locationMessages: Record<'requesting' | 'denied' | 'timeout' | 'unsupported' | 'unavailable', string>;
    targetRequiredNotice: string;
    pointsFailure: string;
    liveTilesLoading: string;
    liveTilesUnavailable: string;
    liveTilesMisconfigured: string;
    zoomIn: string;
    zoomOut: string;
    fallbackPointsTitle: string;
    fallbackPointsHint: string;
    fallbackPointsSearch: string;
    fallbackPointsCount: (count: number) => string;
    mapUnavailableTitle: string;
    mapUnavailableDescription: string;
    choosePoint: string;
    geolocationStatus: string;
  };
  result: {
    fallbackTitle: string;
    fallbackEmpty: string;
    fallbackHint: string;
    successTitle: string;
    failureTitle: string;
    failureReasons: Record<ReportFailureReason, string>;
    returnToReport: string;
    statusAccessibleLabel: string;
    localTestBadge: string;
    successMessage: string;
    alreadyRecordedMessage: string;
    attachmentCleanupRetryNotice: string;
    attachmentCleanupManualNotice: string;
    endpointResult: string;
    statusLocalTestReceived: string;
    explanation: string;
    backToMap: string;
    newTest: string;
  };
}

const sk: ReportFormMessages = {
  page: {
    title: 'Oznamovanie porúch verejného osvetlenia',
    notFoundTitle: 'Stránka neexistuje',
    notFoundHint: 'Skontrolujte adresu alebo pokračujte na mapu.',
  },
  locale: {
    label: 'Jazyk formulára',
    sk: 'SK',
    en: 'EN',
  },
  validation: {
    invalidEmail: 'Neplatný e-mail',
    invalidPhone: 'Zadajte číslo v medzinárodnom formáte, napr. +421901234567 (8 až 15 číslic).',
    consentRequired: 'Musíte súhlasiť so spracovaním osobných údajov',
    invalidFile: 'Neplatný súbor',
    invalidOption: 'Vyberte platnú možnosť VO',
    faultTypeRequired: 'Vyberte typ poruchy',
    maxFileSize: (maxMiB) => `Súbor môže mať najviac ${maxMiB} MiB`,
    maxFiles: (max) => `Môžete priložiť najviac ${max} súborov`,
    maxTotalFileSize: (maxMiB) => `Všetky súbory spolu môžu mať najviac ${maxMiB} MiB`,
  },
  form: {
    title: 'Formulár nahlásenia poruchy',
    step: (current, total) => `Krok ${current} z ${total}`,
    testModeHint:
      'Testovací režim — údaje sa odosielajú len na lokálny backend, nie priamo do AUSEMIO.',
    detailLabel: 'Bližší popis poruchy (nepovinné)',
    selectedLampLabel: 'Vybraný svetelný bod',
    selectedLampLoading: 'Načítava sa svetelný bod…',
    selectedLampLookupFailed: 'Číslo svetelného bodu sa teraz nepodarilo načítať. Hlásenie môžete aj tak odoslať.',
    selectedLampHint: 'Číslo svetelného bodu a jeho súradnice sa k hláseniu pridajú automaticky.',
    faultTypeLabel: 'Typ poruchy',
    otherFaultLabel: 'Iný druh poruchy',
    attachmentsLabel: 'Prílohy',
    attachmentsHint:
      `Môžete priložiť najviac ${REPORT_FILE_MAX_COUNT} súborov: každý do ${REPORT_FILE_MAX_MIB} MiB, spolu do ${REPORT_FILES_MAX_TOTAL_MIB} MiB.`,
    attachmentsSaving: 'Ukladajú sa prílohy do tohto prehliadača…',
    attachmentsRestoring: 'Obnovujú sa prílohy rozpracovanej žiadosti…',
    attachmentsRestoreFailed: 'Prílohy sa nepodarilo obnoviť. Pred pokračovaním ich vyberte znova.',
    attachmentsSaveFailed: 'Prílohy sa nepodarilo bezpečne uložiť do tohto prehliadača. Po obnovení stránky ich budete musieť vybrať znova.',
    draftStorageNotice: 'Rozpracovaná žiadosť sa uchováva v tomto prehliadači. Po 30 dňoch nečinnosti vyprší a jej lokálne údaje sa vyčistia pri ďalšom otvorení aplikácie; po odoslaní sa odstráni.',
    draftStorageFailed: 'Rozpracovanú žiadosť sa nepodarilo uložiť do tohto prehliadača. Obnovenie stránky môže vymazať zadané údaje.',
    contactLegend: 'Kontakt',
    phoneLabel: 'Tel. kontakt na Vás',
    phoneHint: 'Zadajte medzinárodné číslo s + a kódom krajiny, napr. +421901234567. Povolených je 8 až 15 číslic; krajina sa nedoplní automaticky.',
    emailLabel: 'E-mail',
    emailVerificationLegend: 'Overenie e-mailu',
    emailVerificationChecking: 'Načítavam nastavenie overenia e-mailu…',
    emailVerificationHint: 'Na túto adresu pošleme jednorazový kód. Kód platí 10 minút.',
    emailVerificationSend: 'Poslať kód',
    emailVerificationResend: 'Poslať kód znova',
    emailVerificationRequestCountdown: (seconds) => `Kód si môžete vyžiadať o ${seconds} s.`,
    emailVerificationResendCountdown: (seconds) => `Ďalší kód môžete vyžiadať o ${seconds} s.`,
    emailVerificationCodeLabel: 'Jednorazový kód',
    emailVerificationVerify: 'Overiť e-mail',
    emailVerificationVerified: 'E-mail je overený.',
    emailVerificationContinue: 'Pokračovať na kontrolu',
    emailVerificationSent: 'Kód bol odoslaný. Skontrolujte poštu a zadajte ho nižšie.',
    emailVerificationExpired: 'Platnosť kódu vypršala. Vyžiadajte si nový kód.',
    emailVerificationStatusUnavailable: 'Nastavenie overenia sa nepodarilo načítať. Obnovte stránku a skúste znova.',
    emailVerificationCodeInvalid: 'Kód je nesprávny alebo už použitý. Skontrolujte ho a skúste znova.',
    emailVerificationRateLimited: 'Príliš veľa požiadaviek. Počkajte a skúste neskôr.',
    emailVerificationGenericError: 'Overenie e-mailu je dočasne nedostupné.',
    reviewTitle: 'Zhrnutie hlásenia',
    reviewEmail: 'Overený e-mail',
    reviewLocation: 'Svetelný bod',
    reviewPhone: 'Telefón',
    reviewFaultType: 'Typ poruchy',
    reviewDescription: 'Popis poruchy',
    reviewAttachments: 'Prílohy',
    reviewEmpty: 'Nevyplnené',
    reviewNoAttachments: 'Žiadne',
    reviewCheckHint: 'Prečítajte si údaje ešte raz, najmä e-mail a telefón. Po odoslaní ich už nezmeníte.',
    reviewEdit: 'Späť upraviť',
    unconfirmedTitle: 'Čakáme na potvrdenie od mesta',
    unconfirmedWaiting: (email) => `Hlásenie sme odoslali, ale systém mesta nám jeho prijatie zatiaľ nepotvrdil. Skontrolujte poštu ${email} aj priečinok so spamom. Ak do 10 minút nič nepríde, odošlite hlásenie znova.`,
    unconfirmedRepeat: (email) => `Ak na ${email} stále neprišlo potvrdenie od mesta, odošlite hlásenie znova. Vyplnené údaje zostali uložené.`,
    unconfirmedRetryIn: (time) => `Odoslať znova o ${time}`,
    unconfirmedRetry: 'Odoslať znova',
    unconfirmedArrived: 'Potvrdenie mi prišlo',
    reviewFinalHint: 'V lokálnej histórii sa uchová iba čas, typ a poloha poruchy. Váš popis, telefón a prílohy sa do tejto histórie neukladajú. Pri zapnutom overení e-mailu server dočasne uchováva chránené technické odtlačky na overenie a obmedzenie požiadaviek. Hlásenie sa do AUSEMIO neodosiela.',
    consentCheckbox: 'Rozumiem spracovaniu údajov iba na účely lokálneho testu.',
    consentPrivacyLink: 'Podmienky ochrany osobných údajov',
    consentDataNoticeBefore:
      'Testovací formulár sa odosiela iba lokálnemu testovaciemu endpointu; neodosiela sa systému ',
    consentDataNoticeLinkLabel: 'AUSEMIO',
    consentDataNoticeAfter: '; lokálna história uchová iba čas, typ a polohu poruchy, nie váš popis, telefón ani prílohy. Pri zapnutom overení e-mailu sa technické odtlačky uchovávajú dočasne.',
    back: 'Späť',
    backToMap: 'Späť na mapu',
    next: 'Ďalej',
    submit: 'Odoslať na lokálny testovací endpoint',
    submitting: 'Odosiela sa…',
    submitFailed: 'Odoslanie zlyhalo',
    forwardingFailed: 'Systém mesta hlásenie neprijal. Vyplnené údaje zostali, skúste ho odoslať znova o chvíľu.',
    forwardingConsentNeeded: 'Hlásenia sa odteraz odosielajú do systému mesta. Prečítajte si upravené upozornenie a potvrďte súhlas znova.',
    submissionRetryPending: 'Výsledok predchádzajúceho pokusu nie je potvrdený. Údaje zostávajú uzamknuté; zopakujte odoslanie toho istého hlásenia.',
    submissionRetryUnavailable: 'Toto hlásenie nemožno bezpečne zopakovať, pretože uložený pokus vypršal alebo sa nedá obnoviť. Pred vytvorením nového hlásenia si overte, či predchádzajúce už nebolo prijaté.',
    retrySubmission: 'Zopakovať odoslanie hlásenia',
    inventoryPrefix: 'Inventárne číslo',
    languageFieldLabel: 'Jazyk odoslaného formulára: slovenčina (sk)',
    errorSummary: 'Skontrolujte označené polia a opravte chyby.',
  },
  faultTypes: {
    Q: 'Svietidlo vôbec nesvieti',
    Q1: 'Svietidlo sa rozsvieti a po určitom čase / niekoľkých minútach zhasne',
    Q2: 'Nesvieti celá skupina svietidiel',
    Q3: 'Poškodený stožiar',
    Q4: 'Odkryté elektrické zariadenie / kabeláž',
    Q6: 'Poškodená pätica / pätka / betónový základ',
    Q10: 'Krivý alebo nahnutý stožiar / výložník / svietidlo',
    Q61: 'Potrebný orez drevín - zarastený stožiar / rozvádzač',
    Q99: 'Iný druh poruchy',
  },
  map: {
    regionLabel: 'Mapa Košíc a evidovaných svetelných bodov',
    hint: 'Vyberte svetelný bod na mape a nahláste jeho poruchu.',
    languageControlLabel: 'Jazyk rozhrania',
    slovakLanguageLabel: 'Slovenčina',
    englishLanguageLabel: 'Angličtina',
    lightThemeLabel: 'Svetlá mapa',
    darkThemeLabel: 'Tmavá mapa',
    toggleThemeLabel: 'Prepnúť tému mapy',
    recenterLabel: 'Vycentrovať mapu na polohu zariadenia',
    recenterShortLabel: 'Moja poloha',
    recenterBlocked: 'Vycentrovanie podľa polohy zariadenia momentálne nie je dostupné.',
    recenterRetryLabel: 'Znova získať polohu zariadenia a vycentrovať mapu',
    recenterStatus: 'Mapa bola vycentrovaná. Poloha nie je vybraná ako cieľ hlásenia.',
    locationFailure: 'Poloha zariadenia nie je dostupná.',
    locationMessages: {
      requesting: 'Zisťuje sa poloha zariadenia…',
      denied: 'Poloha nie je povolená.',
      timeout: 'Poloha sa nepodarila zistiť.',
      unsupported: 'Poloha nie je podporovaná.',
      unavailable: 'Poloha zariadenia nie je dostupná.',
    },
    targetRequiredNotice: 'Výber miesta sa po obnovení stránky stratil. Vyberte miesto znova.',
    pointsFailure: 'Svetelné body sa teraz nepodarilo načítať. Skúste to prosím neskôr.',
    liveTilesLoading: 'Načítavajú sa živé dlaždice CARTO…',
    liveTilesUnavailable: 'Živé dlaždice CARTO sa nenačítali. Skontrolujte lokálny kľúč a jeho obmedzenia.',
    liveTilesMisconfigured: 'LIVE_PROVIDER_UAT očakáva živý podklad CARTO, ale ten nie je nakonfigurovaný.',
    zoomIn: 'Priblížiť mapu',
    zoomOut: 'Oddialiť mapu',
    fallbackPointsTitle: 'Vybrať evidovaný svetelný bod',
    fallbackPointsHint: 'Mapa nie je dostupná. Vyhľadajte svetelný bod podľa jeho čísla.',
    fallbackPointsSearch: 'Hľadať podľa čísla svetelného bodu',
    fallbackPointsCount: (count) => `Počet nájdených bodov: ${count}`,
    mapUnavailableTitle: 'Mapa momentálne nie je dostupná',
    mapUnavailableDescription: 'Svetelný bod môžete vybrať zo zoznamu podľa jeho čísla.',
    choosePoint: 'Vybrať tento svetelný bod',
    geolocationStatus: 'Stav polohy zariadenia',
  },
  result: {
    fallbackTitle: 'Výsledok lokálneho testu',
    fallbackEmpty: 'Nie sú dostupné údaje lokálneho testu.',
    fallbackHint: 'Vyberte miesto na mape a pokračujte do formulára. Odoslanie je určené iba pre lokálny testovací endpoint.',
    successTitle: 'LOCAL TEST / SIMULATED',
    failureTitle: 'Hlásenie sa nepodarilo odoslať',
    failureReasons: {
      connection: 'Nepodarilo sa spojiť so serverom. Skontrolujte pripojenie na internet a skúste to znova. Vyplnené údaje zostali uložené v tomto prehliadači.',
      tooMany: 'Z tejto siete prišlo priveľa hlásení za krátky čas. Skúste to znova o niekoľko minút, vyplnené údaje zostali uložené.',
      tooLarge: 'Text alebo prílohy sú príliš veľké. Vráťte sa k hláseniu a zmenšite ich.',
      lampGone: 'Vybraný svetelný bod už nie je v evidencii alebo sa naň nedá nahlásiť porucha. Vyberte na mape iný.',
      refused: 'Server hlásenie neprijal. Vráťte sa k nemu a skontrolujte vyplnené údaje.',
      server: 'Chyba je na našej strane. Skúste to znova o chvíľu, vyplnené údaje zostali uložené.',
    },
    returnToReport: 'Vrátiť sa k hláseniu a skúsiť znova',
    statusAccessibleLabel: 'Stav lokálneho testu',
    localTestBadge: 'LOCAL TEST',
    successMessage: 'Lokálny test uložil iba metadáta o čase, type a polohe poruchy; žiadne hlásenie sa do AUSEMIO neodoslalo.',
    alreadyRecordedMessage: 'Tento koncept už bol uložený. Ďalší záznam sa nevytvoril.',
    attachmentCleanupRetryNotice: 'Hlásenie je uložené iba v lokálnej histórii, ale odstránenie príloh z tohto prehliadača sa nepodarilo. Aplikácia sa ich pokúsi odstrániť pri ďalšom otvorení.',
    attachmentCleanupManualNotice: 'Prehliadač nepotvrdil odstránenie príloh ani uloženie požiadavky na opakovanie. Súbory alebo lokálny koncept môžu zostať v tomto prehliadači; na ich odstránenie vymažte lokálne údaje tejto stránky v nastaveniach prehliadača.',
    endpointResult: 'Výsledok lokálneho endpointu: ',
    statusLocalTestReceived: 'uložené iba v lokálnej histórii metadát',
    explanation: 'Lokálny test uchováva iba čas, poruchu a polohu potrebné na lokálne overenie. Opis, kontaktné údaje a súbory sa neuchovávajú. Nič sa neposlalo do AUSEMIO/DPMK a nejde o potvrdenie prijatia externým systémom.',
    backToMap: 'Späť na mapu',
    newTest: 'Nový lokálny test',
  },
};

const en: ReportFormMessages = {
  page: {
    title: 'Public lighting fault reporting',
    notFoundTitle: 'Page not found',
    notFoundHint: 'Check the address or continue to the map.',
  },
  locale: {
    label: 'Form language',
    sk: 'SK',
    en: 'EN',
  },
  validation: {
    invalidEmail: 'Invalid email address',
    invalidPhone: 'Enter an international number such as +421901234567 (8–15 digits).',
    consentRequired: 'You must agree to personal data processing',
    invalidFile: 'Invalid file',
    invalidOption: 'Select a valid VO option',
    faultTypeRequired: 'Select a fault type',
    maxFileSize: (maxMiB) => `Each file must be no larger than ${maxMiB} MiB`,
    maxFiles: (max) => `You can attach at most ${max} files`,
    maxTotalFileSize: (maxMiB) => `All files together must be no larger than ${maxMiB} MiB`,
  },
  form: {
    title: 'Public lighting fault report form',
    step: (current, total) => `Step ${current} of ${total}`,
    testModeHint:
      'Test mode — data is sent to the local backend only, not directly to AUSEMIO.',
    detailLabel: 'Fault description (optional)',
    selectedLampLabel: 'Selected street light',
    selectedLampLoading: 'Loading the street light…',
    selectedLampLookupFailed: 'The street light number could not be loaded right now. You can still send the report.',
    selectedLampHint: 'The street light number and its coordinates are added to the report automatically.',
    faultTypeLabel: 'Fault type',
    otherFaultLabel: 'Other type of fault',
    attachmentsLabel: 'Attachments',
    attachmentsHint:
      `You can attach up to ${REPORT_FILE_MAX_COUNT} files: each up to ${REPORT_FILE_MAX_MIB} MiB, ${REPORT_FILES_MAX_TOTAL_MIB} MiB in total.`,
    attachmentsSaving: 'Saving attachments in this browser…',
    attachmentsRestoring: 'Restoring attachments for this unfinished report…',
    attachmentsRestoreFailed: 'Attachments could not be restored. Select them again before continuing.',
    attachmentsSaveFailed: 'Attachments could not be safely saved in this browser. Select them again if you reload the page.',
    draftStorageNotice: 'This unfinished report is stored in this browser. After 30 days without activity, it expires and its local data is cleared the next time you open the app; it is removed after submission.',
    draftStorageFailed: 'This unfinished report could not be saved in this browser. Reloading may clear the entered data.',
    contactLegend: 'Contact',
    phoneLabel: 'Phone number',
    phoneHint: 'Enter an international number with + and its country code, e.g. +421901234567. Use 8–15 digits; a country code is never added automatically.',
    emailLabel: 'Email',
    emailVerificationLegend: 'Email verification',
    emailVerificationChecking: 'Checking the email verification setting…',
    emailVerificationHint: 'We will send a one-time code to this address. The code is valid for 10 minutes.',
    emailVerificationSend: 'Send code',
    emailVerificationResend: 'Resend code',
    emailVerificationRequestCountdown: (seconds) => `You can request a code in ${seconds}s.`,
    emailVerificationResendCountdown: (seconds) => `You can request another code in ${seconds}s.`,
    emailVerificationCodeLabel: 'One-time code',
    emailVerificationVerify: 'Verify email',
    emailVerificationVerified: 'Email verified.',
    emailVerificationContinue: 'Continue to review',
    emailVerificationSent: 'Code sent. Check your inbox and enter it below.',
    emailVerificationExpired: 'The code expired. Request a new code.',
    emailVerificationStatusUnavailable: 'Could not check the verification setting. Refresh the page and try again.',
    emailVerificationCodeInvalid: 'The code is invalid or already used. Check it and try again.',
    emailVerificationRateLimited: 'Too many requests. Wait and try again later.',
    emailVerificationGenericError: 'Email verification is temporarily unavailable.',
    reviewTitle: 'Report summary',
    reviewEmail: 'Verified email',
    reviewLocation: 'Street light',
    reviewPhone: 'Phone',
    reviewFaultType: 'Fault type',
    reviewDescription: 'Fault description',
    reviewAttachments: 'Attachments',
    reviewEmpty: 'Not filled in',
    reviewNoAttachments: 'None',
    reviewCheckHint: 'Read everything once more, above all the email and the phone number. You cannot change them after sending.',
    reviewEdit: 'Back to edit',
    unconfirmedTitle: 'Waiting for the city to confirm',
    unconfirmedWaiting: (email) => `We sent the report, but the city system has not confirmed it yet. Check the mailbox ${email}, including the spam folder. If nothing arrives within 10 minutes, send the report again.`,
    unconfirmedRepeat: (email) => `If the city has still not sent a confirmation to ${email}, send the report again. Everything you filled in is still here.`,
    unconfirmedRetryIn: (time) => `Send again in ${time}`,
    unconfirmedRetry: 'Send again',
    unconfirmedArrived: 'I got the confirmation',
    reviewFinalHint: 'Local fault history retains only the fault time, type and location. Your description, phone number and attachments are not stored in that history. When email verification is enabled, the server temporarily keeps protected technical digests for verification and rate limiting. No report is sent to AUSEMIO.',
    consentCheckbox: 'I understand the data is processed only for this local test.',
    consentPrivacyLink: 'Privacy policy',
    consentDataNoticeBefore:
      'The test form is sent only to the local test endpoint and is not sent to ',
    consentDataNoticeLinkLabel: 'AUSEMIO',
    consentDataNoticeAfter: '; local history retains only the fault time, type and location, not your description, phone number or attachments. When email verification is enabled, technical digests are kept temporarily.',
    back: 'Back',
    backToMap: 'Back to map',
    next: 'Next',
    submit: 'Send to local test endpoint',
    submitting: 'Submitting…',
    submitFailed: 'Submission failed',
    forwardingFailed: 'The city system did not accept the report. Everything you filled in is still here; please try again in a moment.',
    forwardingConsentNeeded: 'Reports are now sent to the city system. Please read the updated notice and confirm your consent again.',
    submissionRetryPending: 'The previous attempt has no confirmed result. Your report stays locked; retry this same report to resolve it.',
    submissionRetryUnavailable: 'This report cannot be retried safely because its saved attempt expired or could not be restored. Check whether the previous report was accepted before creating a new one.',
    retrySubmission: 'Retry this report',
    inventoryPrefix: 'Inventory number',
    languageFieldLabel: 'Form submission language: English (en)',
    errorSummary: 'Check the highlighted fields and correct the errors.',
  },
  faultTypes: {
    Q: 'Street light does not turn on',
    Q1: 'Street light turns on and goes out after some time or a few minutes',
    Q2: 'An entire group of street lights is out',
    Q3: 'Damaged pole',
    Q4: 'Exposed electrical equipment or wiring',
    Q6: 'Damaged socket, pole base or concrete foundation',
    Q10: 'Bent or leaning pole, bracket or luminaire',
    Q61: 'Trees need trimming; pole or cabinet is overgrown',
    Q99: 'Other type of fault',
  },
  map: {
    regionLabel: 'Map of Košice and recorded street lights',
    hint: 'Select a street light on the map to report its fault.',
    languageControlLabel: 'Interface language',
    slovakLanguageLabel: 'Slovak',
    englishLanguageLabel: 'English',
    lightThemeLabel: 'Light map',
    darkThemeLabel: 'Dark map',
    toggleThemeLabel: 'Switch map theme',
    recenterLabel: 'Center map on device location',
    recenterShortLabel: 'My location',
    recenterBlocked: 'Centering the map on the device location is currently unavailable.',
    recenterRetryLabel: 'Retry device location and center the map',
    recenterStatus: 'Map centered. The location has not been selected as a report target.',
    locationFailure: 'Device location is unavailable.',
    locationMessages: {
      requesting: 'Getting device location…',
      denied: 'Location access was denied.',
      timeout: 'Could not get the location in time.',
      unsupported: 'Device location is not supported.',
      unavailable: 'Device location is unavailable.',
    },
    targetRequiredNotice: 'The selected location was lost after the page was reloaded. Select it again.',
    pointsFailure: 'The street lights could not be loaded right now. Please try again later.',
    liveTilesLoading: 'Live CARTO tiles are loading…',
    liveTilesUnavailable: 'Live CARTO tiles did not load. Check the local key and its restrictions.',
    liveTilesMisconfigured: 'LIVE_PROVIDER_UAT expects live CARTO tiles, but the map is not configured for them.',
    zoomIn: 'Zoom in on map',
    zoomOut: 'Zoom out on map',
    fallbackPointsTitle: 'Choose a recorded street light',
    fallbackPointsHint: 'The map is unavailable. Search for a street light by its number.',
    fallbackPointsSearch: 'Search by street light number',
    fallbackPointsCount: (count) => `Matching points: ${count}`,
    mapUnavailableTitle: 'The map is currently unavailable',
    mapUnavailableDescription: 'You can choose the street light from a list by its number.',
    choosePoint: 'Select this light point',
    geolocationStatus: 'Device location status',
  },
  result: {
    fallbackTitle: 'Local test result',
    fallbackEmpty: 'Local test information is unavailable.',
    fallbackHint: 'Choose a location on the map and continue to the form. Submission is only for the local test endpoint.',
    successTitle: 'LOCAL TEST / SIMULATED',
    failureTitle: 'The report could not be sent',
    failureReasons: {
      connection: 'Could not reach the server. Check your internet connection and try again. What you filled in is kept in this browser.',
      tooMany: 'Too many reports came from this network in a short time. Try again in a few minutes; what you filled in is kept.',
      tooLarge: 'The text or the attachments are too large. Return to the report and make them smaller.',
      lampGone: 'The selected street light is no longer in the inventory or cannot be reported. Choose another one on the map.',
      refused: 'The server did not accept the report. Return to it and check what you filled in.',
      server: 'The fault is on our side. Try again in a moment; what you filled in is kept.',
    },
    returnToReport: 'Return to the report and try again',
    statusAccessibleLabel: 'Local test status',
    localTestBadge: 'LOCAL TEST',
    successMessage: 'The local test saved only the fault time, type and location metadata; no report was sent to AUSEMIO.',
    alreadyRecordedMessage: 'This draft was already stored locally. No additional report was created.',
    attachmentCleanupRetryNotice: 'The report is saved in local history only, but this browser could not remove its attachments. The app will retry when it is opened again.',
    attachmentCleanupManualNotice: 'The browser could not confirm attachment removal or save a retry request. Files or the local draft may remain in this browser; clear this site’s local browser data to remove them.',
    endpointResult: 'Local endpoint result: ',
    statusLocalTestReceived: 'saved in local metadata history only',
    explanation: 'The local test keeps only the time, fault and location metadata needed for local review. The description, contact details and files are not retained. Nothing was sent to AUSEMIO/DPMK, and this does not establish acceptance by an external system.',
    backToMap: 'Back to map',
    newTest: 'New local test',
  },
};

const MESSAGES: Record<ReportFormLocale, ReportFormMessages> = { sk, en };

/** Texts for the time when reports really go to the city system. */
const FORWARDING: Record<ReportFormLocale, { form: Partial<ReportFormMessages['form']>; result: Partial<ReportFormMessages['result']> }> = {
  sk: {
    form: {
      testModeHint: 'Hlásenie sa odošle do systému mesta AUSEMIO.',
      reviewFinalHint: 'Popis, telefón, e-mail a prílohy sa odošlú do systému AUSEMIO. V našej histórii zostane iba čas, typ a poloha poruchy.',
      consentCheckbox: 'Súhlasím s odoslaním hlásenia a mojich kontaktných údajov do systému mesta AUSEMIO.',
      consentDataNoticeBefore: 'Popis, telefón, e-mail a prílohy sa odošlú do systému ',
      consentDataNoticeAfter: '. V našej histórii zostane iba čas, typ a poloha poruchy.',
      submit: 'Odoslať hlásenie',
      submitFailed: 'Hlásenie sa nepodarilo odoslať',
    },
    result: {
      successTitle: 'Hlásenie bolo odoslané',
      statusAccessibleLabel: 'Stav hlásenia',
      localTestBadge: 'ODOSLANÉ',
      successMessage: 'Vaše hlásenie sme odoslali do systému mesta AUSEMIO.',
      endpointResult: 'Stav: ',
      statusLocalTestReceived: 'odoslané do AUSEMIO',
      explanation: 'Ďalšie spracovanie je na meste. V našej histórii zostal iba čas, typ a poloha poruchy.',
      newTest: 'Nové hlásenie',
    },
  },
  en: {
    form: {
      testModeHint: 'The report will be sent to the city system AUSEMIO.',
      reviewFinalHint: 'Your description, phone, e-mail and attachments are sent to AUSEMIO. Our history keeps only the time, type and location of the fault.',
      consentCheckbox: 'I agree that the report and my contact details are sent to the city system AUSEMIO.',
      consentDataNoticeBefore: 'Your description, phone, e-mail and attachments are sent to ',
      consentDataNoticeAfter: '. Our history keeps only the time, type and location of the fault.',
      submit: 'Send report',
      submitFailed: 'The report could not be sent',
    },
    result: {
      successTitle: 'The report was sent',
      statusAccessibleLabel: 'Report status',
      localTestBadge: 'SENT',
      successMessage: 'We sent your report to the city system AUSEMIO.',
      endpointResult: 'Status: ',
      statusLocalTestReceived: 'sent to AUSEMIO',
      explanation: 'The city handles it from here. Our history keeps only the time, type and location of the fault.',
      newTest: 'New report',
    },
  },
};

/** A repeat of an attempt we already have: we cannot say here whether the first one reached the city. */
const REPEATED: Record<ReportFormLocale, Partial<ReportFormMessages['result']>> = {
  sk: {
    successTitle: 'Toto hlásenie sme už prijali',
    localTestBadge: 'PRIJATÉ',
    alreadyRecordedMessage: 'Hlásenie už máme uložené z predchádzajúceho pokusu. Druhýkrát sme ho neodoslali.',
    statusLocalTestReceived: 'prijaté skôr',
    explanation: 'V našej histórii zostal iba čas, typ a poloha poruchy.',
  },
  en: {
    successTitle: 'We already have this report',
    localTestBadge: 'RECEIVED',
    alreadyRecordedMessage: 'The report is already stored from your earlier attempt. We did not send it a second time.',
    statusLocalTestReceived: 'received earlier',
    explanation: 'Our history keeps only the time, type and location of the fault.',
  },
};

export function getForwardedResultMessages(locale: ReportFormLocale, outcome: 'sent' | 'repeat'): ReportFormMessages['result'] {
  const { result } = getReportFormMessages(locale, true);
  return outcome === 'repeat' ? { ...result, ...REPEATED[locale] } : result;
}

export function getReportFormMessages(locale: ReportFormLocale, forwarding = false): ReportFormMessages {
  const messages = getStoredOnlyMessages(locale);
  if (!forwarding) return messages;
  return {
    ...messages,
    form: { ...messages.form, ...FORWARDING[locale].form },
    result: { ...messages.result, ...FORWARDING[locale].result },
  };
}

function getStoredOnlyMessages(locale: ReportFormLocale): ReportFormMessages {
  const messages = MESSAGES[locale];
  if (import.meta.env.VITE_REPORT_SUBMISSION_MODE !== 'local-persistence') return messages;

  if (locale === 'sk') {
    return {
      ...messages,
      form: {
        ...messages.form,
        testModeHint: 'Produkčný webový režim — hlásenie sa uloží iba do lokálnej databázy; neposiela sa do AUSEMIO ani oficiálne mestu.',
        consentCheckbox: 'Rozumiem, že hlásenie sa uloží lokálne a nepovažuje sa za oficiálne prijaté mestom.',
        consentDataNoticeBefore: 'Hlásenie sa odošle do lokálnej databázy prevádzkovateľa; neodošle sa do systému ',
        consentDataNoticeAfter: '; toto nie je oficiálne prijatie mestom. Trvalá história obsahuje iba čas, typ a miesto poruchy, nie váš popis, telefón ani prílohy.',
        submit: 'Uložiť hlásenie lokálne',
        submitFailed: 'Hlásenie sa nepodarilo uložiť lokálne',
      },
      result: {
        ...messages.result,
        fallbackTitle: 'Výsledok hlásenia',
        fallbackEmpty: 'Nie je tu žiadne odoslané hlásenie.',
        fallbackHint: 'Vyberte svetelný bod na mape a vyplňte formulár.',
        successTitle: 'Hlásenie uložené lokálne — nie je oficiálne prijaté',
        statusAccessibleLabel: 'Stav hlásenia',
        localTestBadge: 'LOKÁLNE ULOŽENÉ',
        successMessage: 'Uložili sme čas, typ a miesto poruchy. Popis, kontaktné údaje a prílohy sa neuchovávajú.',
        alreadyRecordedMessage: 'Toto hlásenie už máme uložené. Druhýkrát sa nezapísalo.',
        endpointResult: 'Stav: ',
        statusLocalTestReceived: 'uložené v tejto aplikácii',
        explanation: 'Hlásenie zostáva iba v tejto aplikácii. Neodoslalo sa do systému mesta AUSEMIO a mesto ho neprijalo.',
        newTest: 'Nové hlásenie',
      },
    };
  }

  return {
    ...messages,
    form: {
      ...messages.form,
      testModeHint: 'Production-like website mode — the report is stored only in the local database; it is not sent to AUSEMIO or officially submitted to the city.',
      consentCheckbox: 'I understand that this report is stored locally and is not officially accepted by the city.',
      consentDataNoticeBefore: 'The report is sent to the operator’s local database and is not sent to ',
      consentDataNoticeAfter: '; this is not an official city receipt. Persistent history stores only the fault time, type and location, not your description, phone number or attachments.',
      submit: 'Save report locally',
      submitFailed: 'Report could not be saved locally',
    },
    result: {
      ...messages.result,
      fallbackTitle: 'Report result',
      fallbackEmpty: 'There is no sent report here.',
      fallbackHint: 'Choose a street light on the map and fill in the form.',
      successTitle: 'Report stored locally — not officially accepted',
      statusAccessibleLabel: 'Report status',
      localTestBadge: 'STORED LOCALLY',
      successMessage: 'We saved the time, type and location of the fault. The description, contact details and attachments are not kept.',
      alreadyRecordedMessage: 'We already have this report. It was not recorded a second time.',
      endpointResult: 'Status: ',
      statusLocalTestReceived: 'stored in this application',
      explanation: 'The report stays in this application only. It was not sent to the city system AUSEMIO, and the city has not accepted it.',
      newTest: 'New report',
    },
  };
}
