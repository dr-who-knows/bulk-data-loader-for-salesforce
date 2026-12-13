# Architecture

A Manifest V3 Chrome extension built with [WXT](https://wxt.dev), React and TypeScript. There is
no server: the extension page calls the Salesforce APIs itself.

## Layout

```
entrypoints/
  background.ts   opens the app for the org of the clicked tab
  app/            the app page: shell, navigation, styles
src/
  connection/     which org, and its session
  salesforce/     one module per API area; no UI
  load/           CSV reading, mapping, uploading; the Load screen
  export/         SOQL, rows, saving; the Export screen
  jobs/           job history, both Bulk API versions; the Jobs screen
  settings/       preferences and palettes; the Settings screen
  ui/             shared pieces: picker, spinner, saving CSV
tests/            unit tests of the logic
docs/             these pages; ui-mockup.html is an early design sketch
```

Logic lives in plain `.ts` modules that take what they need as arguments, so it is tested without
a browser. `.tsx` files hold the screens.

## Connecting

```
toolbar click -> background.ts -> app.html?host=<org>.my.salesforce.com -> Salesforce APIs
```

- `connection/host.ts` turns a Lightning or Setup address into the org's API host, and accepts
  only `*.my.salesforce.com`. The app checks the `host` parameter the same way.
- A `Connection` is the host plus `getSessionId()`, which reads the `sid` cookie **on every
  call**. Nothing is stored, and a new login is picked up without reloading.
- The app asks for the newest REST API version once and uses it for everything except the cases
  noted below.

## HTTP

Every call goes through `request()` in `salesforce/http.ts`:

- `GET` is retried three times after network and server errors. Writes are sent once, because
  repeating one could duplicate records.
- After a 401, the call is repeated once if the cookie holds a newer session.
- The session goes in `Authorization: Bearer`, except for `/services/async/` (Bulk API 1.0),
  which wants `X-SFDC-Session`.
- Errors become a `SalesforceError` with Salesforce's code and message, from the REST shape or
  either 1.0 shape (XML or JSON), with a hint for common ones.

## APIs used

| Module | Endpoints (under the org's host) | Used for |
|---|---|---|
| `org.ts` | `/services/data/`, SOQL on `Organization` | API version, org card |
| `user.ts` | `/services/data/vN/`, SOQL on `User` | Your name, job creators |
| `describe.ts` | `…/sobjects`, `…/sobjects/{name}/describe` | Objects and fields |
| `ingest.ts` | `…/jobs/ingest` | 2.0 loads |
| `query.ts` | `…/jobs/query`, `…/query`, `…/queryAll` | 2.0 exports, Query API |
| `bulkV1.ts` | `/services/async/N/job/…` | 1.0 jobs |
| `list.ts` | pages of a job list | Jobs screen |

`schema.ts` caches describes for as long as the tab is open.

## Load

```
inspectCsv -> autoMap / planColumns -> buildUploads -> runLoad -> RunPanel
```

- `load/csv.ts` is a streaming CSV reader and writer of its own. Papa Parse was not used because
  it decodes a file in slices, which corrupts characters that straddle two. Anything ambiguous is
  refused rather than guessed.
- The file is read once completely before anything is sent.
- `chunks.ts` rewrites it with the mapped columns as comma-separated, LF-ended uploads of at
  most 100 MB, holding one at a time in memory.
- `run.ts` runs one job per upload, in order, and stops at the first that does not complete. An
  upload that fails half way has its job aborted if it is still open. An upload is never resent.

## Export

- Bulk: `runQuery` creates the job and polls, less and less often; `resultPages` follows
  `Sforce-Locator`. Results are read with the API version that ran the query, the only one
  Salesforce serves them to.
- Query API: `queryPages` turns JSON batches into CSV. Numbers keep the digits Salesforce wrote
  (`JSON.rawJSON`), and `rows.ts` flattens lookups and subqueries.
- `ui/saveCsv.ts` joins pieces of CSV into one file, keeping only the first header. Every
  producer of pieces relies on this. The file is collected as a Blob and then handed to Chrome's
  downloads, so a failure leaves no file behind, and no `downloads` permission is needed.
- `soql.ts` understands just enough SOQL to colour, suggest, name the columns and tell what the
  Bulk API cannot run. Salesforce remains the judge of whether a query is right.
- `SoqlEditor.tsx` puts CodeMirror in a shadow root, where its run-time styles are allowed by
  the content security policy.

## Jobs

`jobs/history.ts` merges the 2.0 ingest and query job lists, which also hold 1.0 (`Classic`)
jobs. Counts are read only for the rows on screen, and once for a finished job. A job that
cannot be read is still listed, with the reason in `problem`.

Both versions fit one interface, `BulkApi` in `jobs/bulk.ts`: get, abort, load results, export
results. Only 1.0 adds `separateFile`.

### Bulk API 1.0

A 1.0 job holds batches, and answers in XML unless it is a JSON job. `salesforce/xml.ts` reads
the flat XML it sends; a full parser is not needed.

Its states are translated to those of 2.0 (`bulkV1State`):

| 1.0 job | Batches queued or in progress | Shown as |
|---|---|---|
| Open | any | Open |
| Failed | any | Failed |
| Closed or Aborted | some | InProgress |
| Aborted | none | Aborted |
| Closed | none, some failed | Failed |
| Closed | none, none failed | JobComplete |

Calls use the job's own API version.

### Joining 1.0 load results

For each batch, `/batch/{id}/request` is what was uploaded and `/batch/{id}/result` what became
of it, in the same order ([Salesforce's guide](https://resources.docs.salesforce.com/latest/latest/en-us/sfdc/pdf/api_asynch.pdf),
"Handle Failed Records in Batches"). `jobs/bulkV1Results.ts` pairs them by position, one batch at
a time:

- A completed batch must have as many results as rows, or the download is refused. Pairing by
  position with a wrong count would attach errors to the wrong records.
- A batch that was not processed, and the rows a failed batch did not reach, are *unprocessed*.
- All batches must have the same header, since the file keeps only the first.
- The successful and failed files have the columns of the 2.0 ones.

Each download is one entry in `LAYOUTS`: a header and what to write for a row.

Exports have no join: a batch lists result files, which are concatenated. A result saying
`Records not found for this query` is skipped, and so is the unprocessed original batch of PK
chunking.

## Security

- The production build has a strict content security policy that lets the page connect only to
  `*.salesforce.com` (`wxt.config.ts`). The development build has none, since it loads code from
  localhost.
- Permissions: `cookies`, `activeTab`, and `https://*.salesforce.com/*`.
- Only preferences are stored, in `localStorage`.
- Incognito runs separately (`"incognito": "split"`).
- Deletes, and any load into production, need the object's name typed.
