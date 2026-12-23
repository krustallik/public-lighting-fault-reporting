# Príručka administrátora

Administrácia je na vlastnej adrese, inej ako mapa pre obyvateľov. Prihlásite sa menom a heslom, ktoré vám vytvoril iný
administrátor. Prihlásenie platí 30 dní; na cudzom počítači sa preto vždy odhláste.

## Prehľad

Úvodná stránka ukazuje počet lámp a počet hlásení za posledný deň, týždeň a mesiac. Pod nimi je import lámp, dve nastavenia a
posledných 8 hlásení.

![Prehľad](images/admin-dashboard-demo.png)

## Svetelné body

Svetelný bod je lampa: číslo stožiara a súradnice. Čo nie je v zozname, nie je na mape a nedá sa nahlásiť.

- **Hľadať** môžete podľa ktorejkoľvek časti čísla.
- **Pridať** jednu lampu: *Nový svetelný bod*. Súradnice zapíšte v stupňoch, napríklad 48,7205 a 21,2580.
- **Upraviť** lampu môžete priamo v zozname, **zmazať** na jej stránke *Detail*. Zmazanie sa nedá vrátiť, staré hlásenia lampy však zostanú.
- **Exportovať** zoznam: *Export* a formát CSV, JSON alebo GeoJSON. Ak ste niečo vyhľadali, v súbore bude len to.

## Import lámp

1. Na stránke *Prehľad* vyberte súbor CSV, JSON alebo GeoJSON. Z Excelu ho uložte ako *CSV UTF-8*.
2. Ak program nespozná stĺpce, ukáže vám ich a vyberiete číslo stožiara, šírku a dĺžku.
3. Skontrolujte náhľad. Zatiaľ sa nič nezmenilo.
4. Potvrďte. Import beží na serveri, stránku môžete zavrieť. Výsledok nájdete v *Záznamy → Importy*.

| V náhľade | Znamená |
|---|---|
| Nové | lampa sa pridá |
| Na aktualizáciu | lampa už existuje na inom mieste. Presunie sa, len ak zapnete aktualizáciu |
| Nezmenené | lampa už existuje na tom istom mieste |
| Preskočené | riadok sa opakuje alebo nemá skutočné číslo |
| Chyby | riadok sa nedá použiť, dôvod je pri ňom. Ostatné riadky to neovplyvní |

Import nikdy nič nemaže. Súbor môže mať najviac 16 MB a 50 000 riadkov.

**Excel a dlhé čísla.** Excel mení dlhé čísla na tvar `1,23E+11`. Pred uložením nastavte stĺpec s číslami ako *Text*.

## Hlásenia porúch

Hore sú lampy zoradené podľa počtu hlásení za zvolené obdobie, pod nimi všetky hlásenia. Pri hlásení je čas, lampa, typ poruchy a
poznámka, ak ju ľudia nahlásili opakovane.

Meno, telefón, e-mail, popis ani fotografie tu nenájdete. Program ich neukladá, iba ich pošle mestu, ak je odosielanie zapnuté.

**Mesto nepotvrdilo prijatie.** Spojenie so systémom mesta sa prerušilo a nie je isté, či hlásenie dostalo. Vyhľadajte ho v AUSEMIO
podľa kódu, napríklad `7F3A-21`. Ak tam nie je, obyvateľ ho môže poslať znova.

## Nastavenia na stránke Prehľad

**Odosielanie do AUSEMIO.** Kým je vypnuté, hlásenia zostávajú iba tu a mesto sa o nich nedozvie. Po zapnutí sa každé nové hlásenie
pošle mestu aj s kontaktom a fotografiami a späť sa už nedá vziať. Preto treba dve potvrdenia a slovo `ODOSLAT`. Vypnúť sa dá
jedným kliknutím a platí to hneď.

**Overenie e-mailu.** Obyvateľ dostane e-mailom kód a zadá ho pred odoslaním. Pomáha proti falošným hláseniam.

Ak sa niektoré nastavenie nedá zapnúť, musí ho najprv povoliť správca servera.

## Administrátori

Každý administrátor môže pridať ďalšieho. Heslo má aspoň 12 znakov; odovzdajte ho osobne alebo telefonicky, nie e-mailom.

Iba **prvý administrátor** vidí zoznam účtov, mení heslá a maže účty. Kto odíde zo zamestnania, toho účet hneď zmažte. Zmena hesla aj
zmazanie človeka ihneď odhlásia. Zabudnuté heslo prvého administrátora obnoví správca servera.

## Záznamy

| Záložka | Čo v nej je |
|---|---|
| Admin aktivity | prihlásenia, zmeny účtov, zapnutie a vypnutie odosielania |
| Zmeny inventára | kto pridal, upravil alebo zmazal lampu |
| Importy | nahraté súbory a výsledok každého riadku |
| Odoslané do AUSEMIO | či mesto hlásenie prijalo, a ak nie, prečo |

## Keď niečo nejde

| Čo vidíte | Čo urobiť |
|---|---|
| Priveľa pokusov o prihlásenie | Počkajte 15 minút |
| Lampa nie je na mape | Skontrolujte jej súradnice. Obnovte stránku s mapou |
| Poloha je mimo územia Košíc | Najčastejšie preklep v súradniciach. Ak sú správne, zvoľte *Uložiť aj tak* |
| Svetelný bod medzitým zmenil niekto iný | Zvoľte *Načítať aktuálne údaje* a zmenu zopakujte. Nič sa neprepísalo |
| Lampa sa nedá nahlásiť | Leží mimo územia Košíc |
| Stránka sa neotvorí vôbec | Zavolajte správcu servera, postup má v [Problems and care](maintenance.md) |
