# Decisions and limits

| Question | Chosen | Instead of | Why |
|---|---|---|---|
| What a lamp is | Number and position | Also address, type, state | The city export has nothing more, and the rest would grow old |
| Choosing a place | A lamp from the list | Any point or an address | A pole number is exact for the repair crew |
| Two sites | Two applications on two addresses | One with a hidden part | Residents do not get the code or the cookie of the administration |
| Oldest browsers | From the autumn of 2022 | The choice of the build tool | The tool leaves out more of them with every big version, and an older iPhone would get the page of a computer |
| Personal data | Only passed on | Stored here | What is not stored cannot leak. The price: without sending to the city nobody can contact the resident |
| Sending to AUSEMIO | Off until switched on in two places | On from the start | A report cannot be taken back, and the interface is not confirmed |
| When it is sent | While the resident waits | Later from a queue | Contacts would have to be stored for later |
| No answer from the city | "Unconfirmed", repeat after 10 minutes | A failure, or an automatic repeat | A failure loses the report, an automatic repeat doubles it |
| Telephone | Any country; without the code it is Slovak, and the form shows the result | Only the form +421… | Most people write 0901…, and a refused number is a lost report |
| Attachments | Photos and PDF, recognised by their content | Any file, as the form of the city | They go on to people who open them |
| Import | Recognises the format, asks only when unsure | A fixed template | An official should not have to rewrite a file |
| Database access | SQL by hand | ORM | Spatial queries, locks and the import in one statement |
| Rights in the database | A role for each job | One owner | A mistake in the server cannot change tables or rewrite logs |
| Outside services | Replaceable by settings: map, mail, address of AUSEMIO | Written in the code | The city chooses its own suppliers |
| Server | Docker Compose, all differences in one `.env` | Kubernetes, a hosting service | One server is enough, and moving is simple |

## Limits

- No report has been sent to the real AUSEMIO, no code through a real mail provider.
- While sending is off, the application only counts reports. Somebody has to look into the administration.
- The map loads all lamps at once. With 50,000 of them a computer slowed down to the speed of a phone showed the map in a second; a
  real phone was not tried.
- The browser tests run in Chromium only. Safari and Firefox are not tested.
- The administration is only in Slovak. The boundary of Košice is part of the code
  ([another city](development.md#how-to)).
- The copies of the database and of the lamps are on the same server. Copying them elsewhere is up to its owner.
