# E-mail codes

An optional step of the form: the resident gets a six-digit code by e-mail and types it in before sending the report. It makes
false reports with somebody else's address harder.

**Switching on.** Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` in `/srv/lighting/.env`, run
`release.sh`, then tick *Overenie e-mailu* on the first page of the administration. Any mail server will do. Port 465 is encrypted
from the start, on any other the server refuses to send the password before encryption begins. So that the messages do not end in
spam, the domain in `MAIL_FROM` needs SPF and DKIM records; the provider of the mail tells which.

| Rule | Value |
|---|---|
| A code is valid | 10 minutes, 5 attempts |
| Sending again | after 60 seconds, 3 times for one report |
| Codes for one e-mail | 3 an hour |
| Codes for one network address | 15 an hour |
| Attempts for one e-mail / address | 15 / 30 an hour |

- The database never holds an e-mail, an address or a code, only their digests keyed with `JWT_SECRET`. Codes are deleted an hour
  after they expire, counters after two days.
- After a correct code the browser gets a token for one report. The server uses it up in the same transaction that stores the
  report, so it cannot be used twice.
- If the mail server refuses the message, the code is deleted and the resident is told to try again.

The code is in `backend/src/services/emailVerification`. Sending through a real provider has not been tried; send one code to
yourself before you rely on it.
