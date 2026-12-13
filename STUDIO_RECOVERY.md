# SOWA Lessons recovery release

## SS3 and curriculum saves

- Before updating, use **Download curriculum draft** in any tab with a save warning. Retry the save while that tab is open. Keep a copy of the file until you verify the changes on the server.
- From **Settings & Tools → Backups & Recovery**, compare a draft saved on this device or open the downloaded file. Check the class, subject, term and week. Restore only the week you reviewed. A draft can be older than the server copy. The comparison covers topics and notes for matching weeks. A complete backup can separately add missing records.
- Curriculum saves send only the changed records. A timeout or lost connection triggers one automatic retry with the same revision and changes. The last confirmed request has a private receipt in the existing documents table. A different request using a stale revision is rejected. The existing PUT endpoint remains available for earlier tabs.
- **Import Lesson Notes → Install SS3 lessons** checks the 2026/2027 Second Term package for Agricultural Science, Civic Education and Christian Religious Studies. Repeating this after a successful installation preserves teacher edits and skips unchanged records. Livestock Farming and Citizenship and Heritage Studies remain separate. The file upload cap is 12 MiB. The import budget per document is 60 MiB. Authenticated save requests allow up to 64 MiB in Express. A reverse proxy can enforce its own lower limit.
- Run `git show "$revision:tools/deploy-ss3-saves.sh" | bash -s -- "$revision" --check` from the running checkout with the tested commit in `revision`. Use `--apply` for the staged rollout and import. This checks the build, tests the merge with local commits, backs up the old build, restarts the matching lessons API and checks the new save route before applying the package. Keep the printed private backups off the web root. If the import fails, the API update remains installed and the database transaction rolls back.

## Earlier recovery release

The reported asset `index-nBykfy3E.js` matched a local build of `151d89e`. The recovery branch starts at `153b4af`, which already contains the paginated editor. The filename match identifies a reproducible build of the incident asset. Confirm the active deployment separately. There is no verified cause for the original delay yet.

## Using recovery

- When a section fails, use **Retry curriculum**, **Retry lesson notes** or **Retry both**. The Studio keeps any loaded section and its selections in place. **View schemes** works when lesson storage is unavailable. Opening and exporting lesson notes requires a successful workspace read.
- After an expired session, keep the draft tab open. Use **Sign in again** and sign in with the same account and role in the new tab. Return to the draft and retry the failed action. A teacher account can read lessons only.
- **Saved on this device** confirms an IndexedDB transaction. **Saved** on a lesson refers to the server copy. If browser storage fails, download the draft immediately. Clearing site data removes browser drafts.
- New local drafts are separated by account, role and tab. Editors can reopen a matching week and review its draft before saving. Admins can explicitly restore compatible lesson changes from the dashboard. A version mismatch leaves the server copy intact and the draft available to download. Older admin drafts without an owner and curriculum backups are download-only in this panel.
- A failed load never starts a save. A missing workspace is valid only when the server returns a null value and revision zero. A missing curriculum or an invalid document displays an error. Administrators can expand **Records to check** where validation identified specific records.

## Tracing a failed load

1. Record the time, role, network and device. Open **Request details** and copy the request ID. The browser console also records `studio.request` for the session check, document reads and saves. The build filename, HTTP status, time to first byte, transfer duration, parsing and validation time, and browser-reported sizes help locate the delay. An interrupted request can lack a status or size.
2. Match the same UUID and timestamp in Node logs. The server echoes `X-Request-Id` and generates an ID for clients without a valid UUID. The `Server-Timing` header separates session lookup and document retrieval, including waits for a database connection. The logged database backend PID helps identify a connection in PostgreSQL at that time. For cancelled reads, a query still in progress can lack its final duration.
3. If Nginx access timing is available, compare request time, upstream time, response size and the upstream request ID. Log only timing metadata and IDs. Keep cookies, bodies, account headers and passwords out of diagnostics. Check process restarts, memory pressure and database locks in the same time window.
4. Check the response encoding at the browser. The API streams gzip for large document reads when negotiated. The proxy may also affect the final transfer size. The dashboard still requests whole documents. Fetching lesson bodies on demand and storing weeks separately remain later phases.

## Reproducing the checks

From the repository root with the project dependencies installed, run the build and unit tests first.

```sh
node tools/check-source.mjs
node --test tools/*.test.mjs
```

The browser suite intercepts all requests and uses the built assets, bundled curriculum and synthetic lesson data. It needs Playwright and Chromium. Set `CHROMIUM_PATH` to use a locally installed browser. The CI workflow installs browser dependencies outside the application.

```sh
node --test tools/studio.browser.mjs
```

The database suite requires a disposable PostgreSQL database named `sowa_test` on `127.0.0.1`. Set `TEST_DATABASE_URL` for that database only. It creates a random schema, starts a loopback test server, uses synthetic accounts, tests an interrupted read under lock, and removes the schema. The suite rejects other hosts and database names.

```sh
node --test tools/studio.postgres.mjs
```

Before rollout, verify the active build, backups and local drafts. After rollout, verify sign-in, both navigation views, one authorised save and reopen, and an export. Keep failure injection on a disposable copy. If saves, permissions or draft recovery fail, pause rollout and retain the latest records and drafts.
