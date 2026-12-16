# Development

Needs Node.js 24 and Chrome 133 or later. Read [architecture.md](architecture.md) first.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install, and generate WXT's types |
| `npm run dev` | Run in Chrome and reload on change |
| `npm run typecheck` | Check types |
| `npm test` | Run the unit tests (Vitest) |
| `npm run build` | Build into `.output/chrome-mv3` |
| `npm run zip` | Build the ZIP for the Chrome Web Store |

To try a build, open `chrome://extensions`, turn on **Developer mode**, **Load unpacked**, and
pick `.output/chrome-mv3`. Use a sandbox or a Developer Edition org.

## Conventions

- The simplest correct solution. No abstractions for things that do not exist yet.
- Logic in `.ts` modules with tests; screens in `.tsx`.
- Refuse ambiguous input rather than guess, above all where records are written.
- Never repeat a write automatically.
- Error messages say what to do next.

## Tests

One file per area in `tests/`. They need no browser or org: API tests replace `fetch` with a
function that answers by address, and record the calls made.

The unit tests do not cover the screens. Check those in Chrome.

## Checking against a real org

Tests cannot show that Salesforce behaves as expected. After changing anything that talks to it,
check the affected part on a real org:

- **Connecting:** the org card on production, sandbox and Developer Edition.
- **Load:** each operation, the confirmation step, a file large enough for several jobs, and the
  result files.
- **Export:** both APIs, an export of several pages (one header, every row), subqueries.
- **Jobs:** abort and download, for both Bulk API versions.

## Releasing

1. Raise `version` in `package.json`, commit, and tag it: `git tag v0.1.0 && git push --tags`.
   The Release workflow tests, builds the ZIP and attaches it to a GitHub release.
2. Upload that ZIP in the Chrome Web Store dashboard. The listing text and the answers to its
   privacy questions are in [store-listing.md](store-listing.md).
