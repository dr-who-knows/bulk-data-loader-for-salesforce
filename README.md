# Pelican Data Loader for Salesforce

An open-source Chrome extension that loads, deletes and exports Salesforce data, using the
login you already have in your browser.

![Matching the columns of a CSV file to Contact fields](docs/store-screenshots/1-load-mapping.png)

- **Load:** insert, update, upsert, delete and hard delete from a CSV file with Bulk API 2.0.
  Columns are matched to fields, and failed rows are summed up by reason.
- **Export:** SOQL with highlighting and suggestions, a preview with Cmd/Ctrl+Enter, and a CSV
  file written through the Bulk API or the Query API.
- **Jobs:** follow, abort and download the results of Bulk API 2.0 and 1.0 jobs, whichever tool
  started them.
- **Settings:** four colour palettes, text size, how subquery results become rows, which columns
  the job list shows, and whether running jobs update by themselves.

## Install

[Install it from the Chrome Web Store](https://chromewebstore.google.com/detail/pelican-data-loader-for-s/jcbgibpflhkbfemfdckbkoamfngkickc),
then open a Salesforce page and click the Pelican toolbar icon. Needs Chrome 133 or later.

### Build from source

Needs Node.js 24.

```sh
npm install
npm run build
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**
and pick `.output/chrome-mv3`. Then open a Salesforce page and click the Pelican toolbar icon.

## Documentation

- [User guide](docs/user-guide.md): every screen, what it does and what can go wrong
- [Architecture](docs/architecture.md): how the code is put together and why
- [Development](docs/development.md): building, testing and releasing

## Permissions

| Permission | Why |
|---|---|
| `cookies` and `https://*.salesforce.com/*` | Read your org's session cookie and call its API |
| `activeTab` | See which org you are on when you click the icon |

The session is never stored, and data moves only between your browser and your Salesforce org.
See the [privacy policy](PRIVACY.md).

## License

[MIT](LICENSE).

## Credits

The Bulk API 2.0 design follows [aiosalesforce](https://github.com/georgebv/aiosalesforce)
by Georgii Bocharov (MIT).

Salesforce is a trademark of Salesforce, Inc. This project is not affiliated with or
endorsed by Salesforce.
