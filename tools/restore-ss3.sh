#!/usr/bin/env bash
# Run from the SOWA Lessons checkout. Only the import files are unpacked.
# No checkout, merge, process restart or replacement of local application files.
set -euo pipefail
umask 077
revision=${1:?Supply a tested git commit}
mode=${2:---dry-run}
[[ "$revision" =~ ^[0-9a-f]{7,40}$ && ( "$mode" == --dry-run || "$mode" == --apply ) ]] || exit 2
commit=$(git rev-parse --verify "$revision^{commit}")
app=$(git rev-parse --show-toplevel)
cd "$app"
node -e "if (require('./package.json').name !== 'sowa-lessons') throw Error('Run this inside SOWA Lessons')"
if [[ -r "$HOME/.sowa-lessons.env" ]]; then
  set -a
  source "$HOME/.sowa-lessons.env"
  set +a
fi
: "${DATABASE_URL:?Load the SOWA Lessons database environment}"
export SOWA_APP_DIR="$app"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
git archive "$commit" server/lessonPackageImport.mjs server/importLimits.mjs server/ss3Package.mjs \
  shared/ss3Subjects.mjs tools/import-ss3.mjs tools/ss3-install.mjs \
  lesson-packages/ss3-three-subjects-second-term.json | tar -x -C "$work"
node "$work/tools/import-ss3.mjs" "$mode"
