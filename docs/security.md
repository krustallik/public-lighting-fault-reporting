# Security and personal data

## Accounts

- Passwords have at least 12 characters and are stored as bcrypt hashes.
- The session is in two cookies that scripts cannot read: one for an hour, one that renews it for 30 days. The renewal token works
  once and the database holds only its digest.
- A changed password or a deleted account ends all its sessions at once.
- Only the first administrator changes passwords and deletes accounts; any administrator may add one. A forgotten password of the
  first one is replaced [on the server](maintenance.md#a-forgotten-password).

## Protection

| Against | How |
|---|---|
| Strangers before the opening | Both sites can be [closed by a secret link](deployment.md#4-first-release) |
| Administration through the public site | Every route checks the host |
| Another site using the administrator's cookie | `SameSite`, and a changing request must come from the administration itself |
| Guessing passwords | 20 failed attempts in 15 minutes for one name from one address, 100 for all names; an unknown name takes as long as a wrong password |
| False reports by a script | 20 in 10 minutes per address; e-mail codes when switched on |
| Injected scripts | Content-Security-Policy allows only own files and map pictures; React escapes texts |
| SQL injection | Parameters only |
| Formulas in an exported file | A pole number cannot start with `=`, `+`, `-`, `@` |
| A false visitor address | `X-Forwarded-For` is believed only from our Nginx |
| Access to the database | No open port, a private network, [separate roles](database.md#roles) |
| A stolen key for releases | It can only release a commit that is already in `master` |
| Old packages | A check every Monday and monthly updates |

Containers run without root where possible and without extra privileges. All secrets are in `/srv/lighting/.env`, readable by root.

## Personal data

| Data | Where | How long |
|---|---|---|
| Description, telephone, e-mail, photos | The resident's own browser | Until sent, at most 30 days |
| The same | Memory of the server | Seconds. Passed to AUSEMIO only when sending is on |
| E-mail and address for codes | Database, as keyed digests | At most two days |
| Kind of fault, lamp, time | Database | No limit; not personal data |
| Address and browser of visitors | Log of Nginx | Until 50 MB are full, then the oldest is deleted |

The map pictures come straight from the map server, which therefore sees the visitor's address. The form asks for the same consent
as the form of the city and links to its notice. The city, as the controller of the data, should check whether the notice covers
this site too.

## Known limits

- The limit of reports counts by address, so many addresses together can still create false ones.
- There is no second step at login (a code from a phone).
- Copies of the database are not encrypted. They hold no contacts of residents, but they do hold names and password hashes of the
  administrators.

Report a security problem to the owner of the repository privately, not in a public issue.
