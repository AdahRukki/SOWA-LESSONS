#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${DATABASE_URL:?Set dedicated SOWA Lessons database URL}"
: "${BACKUP_DIR:?Set private backup directory outside web root}"
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
target="$BACKUP_DIR/sowa-lessons-$stamp.dump"
tmp=$(mktemp "$BACKUP_DIR/.backup.XXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --format=custom --dbname="$DATABASE_URL" --file="$tmp"
pg_restore --list "$tmp" >/dev/null
mv "$tmp" "$target"
printf 'Backup created: %s\n' "$target"
