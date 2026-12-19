# Privacy policy

Pelican Data Loader for Salesforce is an open-source Chrome extension. It has no server and no
account, and its author collects nothing.

## What it does with your data

- **Your Salesforce session.** To call the Salesforce APIs as you, the extension reads the `sid`
  cookie of the Salesforce org you opened it from. It reads the cookie each time it makes a
  call, uses it only for requests to that org, and never stores or copies it.
- **Your Salesforce data.** CSV files you load, query results you export and job results you
  download go directly between your browser and your Salesforce org. They do not pass through any
  other server, and the extension keeps none of them after you close its tab.
- **Your preferences.** Colour palette, text size and similar settings are saved in your
  browser's local storage and never leave it.

## What it does not do

- It sends nothing to the author or to any third party. The extension can connect only to
  `*.salesforce.com`; this is enforced by its content security policy.
- It has no analytics, tracking, advertising or remote code.
- It does not sell or share data, because it never has any.

## Permissions

| Permission | Used for |
|---|---|
| `cookies` and `https://*.salesforce.com/*` | Reading the session cookie and calling the Salesforce APIs |
| `activeTab` | Seeing which org the tab you clicked from belongs to |

## Changes and contact

Changes to this policy are made in this file, and its history is public. For questions, open an
issue in the [project's GitHub repository](https://github.com/dr-who-knows/bulk-data-loader-for-salesforce/issues).

Last updated: 2026-12-16
