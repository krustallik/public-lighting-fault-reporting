# Reports and AUSEMIO

The browser sends only the id of the lamp; its number and coordinates are read from the database, so they cannot be made up.

| Kept here | Never stored here |
|---|---|
| time, kind of fault, lamp, its position, notes about earlier reports | description, telephone, e-mail, photos |

**While sending to AUSEMIO is off, the description, the contact and the photos are checked and then dropped. Nobody can read them
later.** In return there is no store of residents' personal data to protect.

![The second step of the form](images/public-report-contact-demo.png)

## The path of a report

`backend/src/routes/reports.routes.ts` and `services/faultHistory/recordSubmission.ts`:

1. At most 20 reports from one address in 10 minutes.
2. Files are counted while they arrive: 5 files, 10 MiB each, 16 MiB together. Each has to begin like a photo or a PDF; its name
   and the type from the browser prove nothing. They stay only in memory.
3. Only known fields are allowed. Telephone, e-mail, language and the kind of fault are checked again on the server.
4. If sending is on, the form must carry the resident's consent. This catches a form opened before the switch was turned on.
5. In one transaction: the lamp is locked, the e-mail code is used up if it is required, notes about earlier reports are written,
   the report is stored and, if sending is on, sent.

The browser gives every report an id and keeps it with the draft. If the answer gets lost and the resident sends the report
again, the server recognises it for 30 days and stores nothing twice.

**Notes about earlier reports** are shown in the administration. The first rule that fits is used: 5 or more reports of the lamp in
30 days; 2 or more in 3 days; the last one in 7 days.

## Sending to AUSEMIO

Nothing leaves the server unless all of this is true:

1. the server has `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`;
2. an administrator switched sending on, which needs two confirmations and the word `ODOSLAT`;
3. the resident agreed in the form.

### The request

It imitates the public form of the city, `POST https://kosice.ausem.io/public_issues`, `multipart/form-data`
(`integrations/ausemio/buildReportMultipart.ts`). The address is the setting `AUSEMIO_SUBMIT_URL`.

| Field | Value |
|---|---|
| `properties[vyber_sluzby]` | `2`, public lighting |
| `properties[detail_decription]` | text of the resident, then the pole number, coordinates and code of the report (the city spells it this way) |
| `properties[typ_poruchy]` | `Q`, `Q1`, `Q2`, `Q3`, `Q4`, `Q6`, `Q10`, `Q61`, `Q99` |
| `properties[iny_druh_poruchy]` | text, only with `Q99` |
| `properties[tel_cislo]`, `email`, `locale` | contact and language |
| `files[]` | photos |

Before that the site is opened once, to get its `XSRF-TOKEN` cookie. At most four reports are sent at the same time, each waits
for an answer for 20 seconds.

### When the city does not answer

A broken connection does not say whether the city has the report. Sending it again could create a second one, calling it a failure
could lose it. There are therefore three results:

| Result | When | What happens |
|---|---|---|
| accepted | 2xx | Stored as sent |
| refused | 4xx except 408, or no connection was made | Nothing is stored; the resident may try again at once |
| unknown | no answer, broken connection, 408, 5xx, redirect | Stored as unconfirmed; the resident is asked to check their e-mail and may repeat it after 10 minutes |

- A trace of the delivery is written before sending and survives a crash of the server.
- Every delivery has a short code such as `7F3A-21`. It is in the text for the city and in the administration, so a person can look
  the report up. A repeat has the same code.
- This makes a double unlikely, not impossible: after 10 minutes a resident may repeat a report the city already has.

## Not confirmed yet

No real report has been sent. Try the first one under supervision, agreed with the city, and find out:

- whether the city accepts a report without the locality, which its own form marks as required;
- whether 2xx always means a stored report, and what the refusals look like;
- whether the city sends the resident a confirmation. If not, change the advice to check the e-mail.
