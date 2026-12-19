# User guide

- [Connecting to an org](#connecting-to-an-org)
- [Load](#load)
- [Export](#export)
- [Jobs](#jobs)
- [Settings](#settings)
- [When something goes wrong](#when-something-goes-wrong)
- [Your data](#your-data)

## Connecting to an org

Log in to Salesforce, open any Lightning, Setup or My Domain page, and click the Pelican toolbar
icon. Pelican opens in a new tab next to it, using the login of that page. There is nothing else
to sign in to.

The card at the top left shows the org's name, your username and the kind of org:
**Production**, **Sandbox** or **Developer Edition**, each with its own colour. Anything that is
neither a sandbox nor Developer Edition counts as production.

To work with another org, click the icon on one of its pages. Each tab stays with its own org.

Changing between Load, Export, Jobs and Settings does not interrupt a load or a download.
Closing the tab does, and Chrome asks first.

Government and China Salesforce domains are not supported yet.

## Load

Loads run as Bulk API 2.0 jobs.

### 1. Choose what to do

| Operation | What it needs |
|---|---|
| **Insert** | Columns mapped to fields |
| **Update** | A column mapped to `Id` |
| **Upsert** | An external ID field, and a column mapped to it |
| **Delete** | A column of record IDs. Records go to the Recycle Bin |
| **Hard delete** | The same, but records skip the Recycle Bin. Needs the "Bulk API Hard Delete" permission |

Then pick the object. Only objects that allow the operation are offered.

### 2. Choose the file

Drop a file on the page or choose one. It must:

- be UTF-8 (in Excel, save it as **CSV UTF-8**)
- have a header row, and the same number of values in every row
- use commas, semicolons, tabs or `|` between values (detected from the header)
- use Windows or Unix line endings

Blank lines are skipped. The whole file is read before anything is sent, so these problems show
up first.

### 3. Match columns to fields

Columns are matched to fields by API name, then by label. A column with no match is **not
sent**; where there is a likely field, a **Use …** link offers it. Empty a box to skip a column.

![Columns of a CSV file matched to Contact fields, one column not sent](store-screenshots/1-load-mapping.png)

- **Lookups:** type `Relationship.Field` to find the parent by one of its fields, for example
  `Account.External_Id__c`. If the lookup can point to several objects, add the type:
  `Lead:Who.Email`.
- **Blank cells** are ignored. For update and upsert you can tick **Blank cells clear the field**.
- A cell holding `#N/A` always clears the field. The page says how many there are.

For a delete there is no mapping: pick the column with the IDs. Every row is checked for an ID
of the chosen object, and nothing is sent until all of them have one.

### 4. Start

The bar at the bottom says what will happen, or what is still missing. For a delete, and for any
load into production, type the object's API name to confirm.

![A hard delete waiting for the object's name to be typed](store-screenshots/5-hard-delete.png)

A large file is sent as several jobs of about 100 MB each, one after another. **Keep the tab
open until all rows are sent.** If a job does not complete, the load stops there and the page
says which rows were not sent. Nothing is ever sent twice.

### 5. Read the result

![The result of a load: counts, downloads and failures grouped by reason](store-screenshots/2-load-result.png)

- Counts of succeeded and failed rows
- Downloads of **failed**, **successful** and **unprocessed** rows. Successful and failed files
  hold your columns plus `sf__Id` and either `sf__Created` or `sf__Error`
- **Why rows failed:** errors grouped by reason, with the first example of each
- The Salesforce jobs that were used, with their IDs

## Export

### Write the query

The editor colours SOQL and suggests objects, fields, lookups, values and keywords. **Ctrl+Space**
asks for suggestions, **Tab** or **Enter** takes one. After `SELECT` it can also insert all
fields, or a subquery. Drag the handle under the editor to make it taller.

### Preview

**Cmd/Ctrl+Enter** or **Preview** shows up to the first 2,000 rows and how many records match.
It uses the Query API and one API call.

![A SOQL query and the preview of its first rows](store-screenshots/3-export-preview.png)

### Export to CSV

The file arrives in Chrome's downloads once all records are in; until then the page shows how far
it is, so keep the tab open. To be asked where to save each file, turn that on in Chrome's
download settings.

| API | Use it for | What it costs |
|---|---|---|
| **Bulk** (default) | Large exports. Runs as a job, listed under Jobs | Few calls |
| **Query** | Anything the Bulk API cannot run | One call for each 2,000 records or fewer |

The Bulk API cannot run subqueries in `SELECT`, `GROUP BY`, `OFFSET`, `TYPEOF`, aggregate
functions such as `COUNT()`, or compound fields (addresses and locations). Pelican says so and
offers the Query API. A query that is only `COUNT()` returns a number, so there is nothing to
export.

Tick **Include deleted and archived records** to include them.

With the Query API, subquery results follow the [setting](#settings): one row per child record,
or one row per parent with the children as JSON.

If Salesforce returns a different number of records from what it counted, a warning says so: check
the file before relying on it.

## Jobs

The org's Bulk API jobs of the last 7 days, newest first, from any tool: Pelican, Data Loader,
integrations and so on. Salesforce deletes jobs and their results after that.

![The Jobs table with the Download menu of a load open](store-screenshots/4-jobs.png)

- Filter by **All / Loads / Exports**, by the day or days they started, and by **Only mine**.
- 25 jobs are shown at a time; **Show more** adds more.
- **Refresh** reads the list again. Running jobs can also update by themselves
  (see [Settings](#settings)).

| Status | Meaning |
|---|---|
| Waiting for data | Open: the job has not been told all its data is there |
| Queued / Running | Salesforce has it |
| Done | Finished |
| Failed | Finished, but not everything was processed |
| Aborted | Stopped by someone |
| Closed | A 1.0 job whose details could not be read |

**Abort** stops a job that is not finished. Records already processed are not rolled back.

**Download** offers the records of an export, or the failed, successful and unprocessed rows of
a load.

### Bulk API 1.0 jobs

The **Bulk API** column says which version a job uses. Version 1.0 jobs work like 2.0 jobs, with
these differences.

**Status.** A 1.0 job is split into batches. It shows **Running** until no batch is queued or in
progress, also just after an abort, because batches already running still finish. It shows
**Failed** if any batch failed. The reason is on the job's page in Setup, under
**Bulk Data Load Jobs**.

**Joined or separate files.** Salesforce keeps what was uploaded and what happened to it apart.
**Join results with uploaded rows** under [Settings](#settings) decides what the Download menu
of a load offers:

- **Ticked** (default): the same failed, successful and unprocessed files as for 2.0.
- **Unticked:** two files. **Uploaded rows** is what was sent. **Results** has `Id`, `Success`,
  `Created` and `Error`. Line *n* of one is about line *n* of the other; a row that was never
  processed has an empty results line.

**Limits.**

- Only CSV jobs can be downloaded. XML, JSON and zip jobs show their format instead of a button.
- If the batches of one job were uploaded with different columns, they cannot be put in one file
  (the **Results** file still can).
- Downloading a load file uses up to two API calls for each batch. An export uses one for each
  batch and one for each result file.

## Settings

Settings are saved in the browser and apply at once.

| Setting | Choices |
|---|---|
| Colours | Cloud, Graphite, Pelican, Gold. Each follows the system's light or dark mode |
| Text size | Small, Medium, Large |
| Subquery results with the Query API | One row per child record, or one row per parent record |
| Table columns | Which columns the Jobs table shows |
| Update running jobs | Only on Refresh (default), every 30 seconds, every 5 seconds |
| Bulk API 1.0 load results | [Joined with the uploaded rows](#bulk-api-10-jobs) (default), or as two files |

Automatic updates use your org's daily API limit: one call for each running job on screen, each
time.

## When something goes wrong

| Message | What to do |
|---|---|
| You are not logged in to this org | Log in to Salesforce in this browser, then try again |
| Salesforce rejected your session | Log in again. If you already are, your org may block this kind of access (API Access Control) |
| `InvalidSessionId` | The same, for a Bulk API 1.0 call |
| `API_CURRENTLY_DISABLED` | Ask your admin for the "API Enabled" permission |
| Could not reach Salesforce | Check your connection, then try again |
| This file is not UTF-8 | Save it again as CSV UTF-8 |
| Could not confirm whether job … was submitted | Check **Setup > Bulk Data Load Jobs** before sending those rows again |
| The download was interrupted | Try again |
| Batch … has … uploaded rows but … results | The rows cannot be matched safely. Get that batch's two files from the job's page in Setup |
| Some jobs could not be read | The message after it says why. Those rows have no counts |

Pelican reads are retried after network and server errors. Writes are never repeated on their
own, so that records are not duplicated.

## Your data

Pelican talks only to your Salesforce org. It reads the session cookie for each call and never
stores it. The only thing it saves is your settings. Files you load or export stay on your
computer.
