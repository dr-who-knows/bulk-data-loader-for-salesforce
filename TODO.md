# To do

## Check Bulk API 1.0 on a real org

Counts, abort and downloads are built from the 1.0 documentation and tested only against made-up
responses.

- [ ] Counts and statuses show, so the browser session is accepted by `/services/async`.
- [ ] A Closed job turns Done only once all its batches are.
- [ ] Abort an open job and a running one.
- [ ] Joined files pair every row with its own result, for a job of several batches.
- [ ] Separate files line up.
- [ ] An export has every record and no count warning, also with no records and with PK chunking.

## Chrome Web Store release

- [ ] Privacy policy (`PRIVACY.md`), linked from the listing.
- [ ] Permission justifications.
- [ ] Store listing. "for Salesforce" is only a descriptor, so show it smaller than the name in
      graphics ([trademark rules](https://www.salesforce.com/company/legal/tmcusageguidelines/)).
- [ ] Build the store ZIP with `npm run zip`.

## Later

- OAuth with PKCE, for orgs with API Access Control
- Government and China Salesforce domains
- Saved mappings and query history
- Picklist value suggestions in the editor
- An option to mark CSV files as UTF-8 for Excel
- Value transformations, scheduling
- Firefox and Edge store listings
