# Pelican Data Loader for Salesforce

An open-source Chrome extension that loads, deletes and exports Salesforce data, using the
login you already have in your browser.

- **Load:** insert, update, upsert, delete and hard delete from a CSV file with Bulk API 2.0.
  Columns are matched to fields, and failed rows are summed up by reason.
- **Export:** SOQL with highlighting and suggestions, a preview with Cmd/Ctrl+Enter, and a CSV
  file written through the Bulk API or the Query API.
- **Jobs:** follow, abort and download the results of Bulk API 2.0 jobs. Bulk API 1.0 jobs are
  listed too.
- **Settings:** four colour palettes, text size, how subquery results become rows, which columns
  the job list shows, and whether running jobs update by themselves.

**Status:** early development, not in the Chrome Web Store yet.

## Build and install

Needs Node.js 24 and Chrome 133 or later.

```sh
npm install
npm run build
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**
and pick `.output/chrome-mv3`. Then open a Salesforce page and click the Pelican toolbar icon.

## Permissions

| Permission | Why |
|---|---|
| `cookies` and `https://*.salesforce.com/*` | Read your org's session cookie and call its API |
| `activeTab` | See which org you are on when you click the icon |

The session is never stored, and data moves only between your browser and your Salesforce org.

## Development

```sh
npm run dev        # reloads on change
npm test
npm run typecheck
```

## Credits

The Bulk API 2.0 design follows [aiosalesforce](https://github.com/georgebv/aiosalesforce)
by Georgii Bocharov (MIT).

Salesforce is a trademark of Salesforce, Inc. This project is not affiliated with or
endorsed by Salesforce.
