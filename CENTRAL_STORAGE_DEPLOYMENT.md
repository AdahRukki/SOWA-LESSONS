# Central storage staging

Do not replace production until staging passes. Use a dedicated PostgreSQL database and non-superuser role, a separate staging origin and an unused loopback port. Never reuse the school portal database.

## Configuration
Set DATABASE_URL, STUDIO_ORIGIN (exact HTTPS origin), PORT (default 3103) in a private environment file outside the web root. Use HTTPS only. Proxy /api/ to the loopback backend and serve dist for the frontend. Never expose the backend port publicly.

## Administrator provisioning
Load the private staging environment in the shell. Use a separate checkout and HTTPS staging origin, not the production directory.
```bash
read -rs -p 'Administrator password (8+ characters): ' ADMIN_PASSWORD
echo
printf '%s' "$ADMIN_PASSWORD" | node server/create-admin.mjs admin
unset ADMIN_PASSWORD
```
The account creation command refuses duplicate usernames. Do not log or share passwords.

## Migration
Export existing curriculum and lesson backups from every device with records before changing production. Preserve originals. Review and reconcile conflicting backups manually. The import utility expects raw AcademicLibrary and StoredData JSON, not arbitrary export wrappers. Start the backend to initialise the table, then run:
```sh
node server/import.mjs curriculum reviewed-curriculum.json
node server/import.mjs workspace reviewed-workspace.json
```
A new installation can open an empty lesson workspace and create its first project without importing a backup. No workspace record is created until the administrator saves the first project. If existing projects need to be migrated, import the reviewed workspace before creating new projects. The importer refuses to overwrite existing records; legacy browser records are not deleted or silently imported. Verify all classes, subjects, schemes and lesson projects against source backups. For a fresh installation, npm run build merges and validates the 282 primary and 145 secondary schemes. An administrator can select Install curriculum on the setup screen; the server inserts the bundled library only when no curriculum record exists. If migrating a modified curriculum, import the reviewed backup first instead. The installer never overwrites an existing record.

## Backups
Set BACKUP_DIR to a private directory outside the web root. Run bash tools/backup-db.sh using the dedicated database credentials. Schedule daily only after verifying a successful backup and test restoration to a disposable database. Keep an encrypted offsite copy. No automatic deletion is configured.

## Release gates
Build succeeds; authentication, logout, password changes, role restrictions and origin checks pass; both documents load; saves survive reload and another device; conflicting revisions return 409; failed reads never trigger writes; old service worker retires; migration counts match; backup restoration succeeds. Check existing school portal and timetable remain healthy.

## Rollback
Keep the previous frontend build and Nginx configuration. Export any new central edits before rolling back. Do not delete either database or browser records.

## Role and lesson-saving rules
Administrators manage the full workspace and curriculum. Editors update the content of individual existing lesson weeks through the lesson PATCH API; they cannot replace workspace documents or change curriculum. Teachers read lessons and schemes. Concurrent edits to distinct weeks are merged; conflicting edits to the same week are rejected. The administrator's full-workspace saves still use document revisions and must resolve conflicts by exporting and reloading.

If migrating a pre-role user table, accounts without a role default to teacher. Provision an explicit administrator using the documented command; existing assigned roles remain unchanged. The API also defaults new accounts to teacher. If Nginx is the trusted local reverse proxy and its forwarded address headers are configured correctly, set TRUST_LOCAL_PROXY=1 to enable per-client login rate limits.

## On-demand Studio rollout

The on-demand branch includes the recovery changes. It uses the existing PostgreSQL documents and revision numbers. An existing installation needs no new tables, administrator provisioning or data import.

1. Check for local commits and uncommitted work before updating the checkout. Preserve the previous build, its server code and any local changes.
2. Build with `node tools/check-source.mjs` and run `node --test tools/*.test.mjs`. The browser and database checks in the build workflow use disposable data.
3. Start the matching API before serving the new frontend. Keep the old hashed assets available while people finish open editing sessions. The older document endpoints remain compatible.
4. Sign in and check the Network panel. The dashboard should load the two catalogue endpoints without any lesson bodies or images. The lesson list should show week titles, then the weekly endpoint should return only the selected lesson. Open History to request saved versions.
5. Check an edit, reopening the same week from the other view, and a selected export. If rollback is necessary, restore the earlier frontend and API together. Preserve the current database and recovery drafts.

The API caches only the two latest directory responses, checking the database revision before reuse. The database still stores one workspace document. Large project reads and writes can still require processing substantial portions of that document.
