# Studio integration candidate — not a production release

Based on feature/studio-on-demand at 5a8abb0. Phase 6 cross-page editor and cursor changes are wired into the shared PagedEditor. CI runs the build and browser/PostgreSQL tests on this branch. The load script requires a disposable local server and test account.

Phase 4 is a standalone save coordinator and server decision module. It is NOT wired into admin/staff saves. Integration requires durable IndexedDB state scoped per account/lesson/tab, authenticated versioned save endpoint, atomic week/history/receipt transaction, explicit conflict review and same-account recovery.

Phase 5 is an offline lossless migration converter and proposed additive shadow schema. It does NOT change production storage. A transactional import/readback adapter, all read/write paths using one authoritative store, verified backups/restore, migration reconciliation and a post-cutover rollback adapter are still required. Do not execute schema.sql against production or switch storage.

Run unit tests with Node 22: node --experimental-strip-types --test tools/*.test.mjs
Build: node tools/check-source.mjs
Do not deploy this branch with failing or missing CI. Existing production storage remains authoritative. Never commit school data, secrets or private exports to GitHub.
