# Pelican Data Loader for Salesforce

An open-source Chrome extension that loads CSV data into Salesforce with Bulk API 2.0,
using the login you already have in your browser.

**Status:** early development. Insert, update, upsert, delete and hard delete from a CSV file
work, as do export with SOQL and job history. It is not in the Chrome Web Store yet.

## Build and install

Needs Node.js 24.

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
