#!/usr/bin/env bash
# From the existing SOWA Lessons checkout, run this script from a pinned commit.
# Default is a staged check. --apply also rolls out code and installs SS3 lessons.
set -euo pipefail
fail(){ echo "Stopped. $*" >&2; exit 1; }
revision=${1:?Provide the tested Git commit}
mode=${2:---check}
[[ "$revision" =~ ^[0-9a-f]{7,40}$ && ( "$mode" == --check || "$mode" == --apply ) ]] || fail "Use COMMIT [--check|--apply]."
app=$(git rev-parse --show-toplevel)
cd "$app"
release=$(git rev-parse --verify "$revision^{commit}")
before=$(git rev-parse HEAD)
node -e "if (require('./package.json').name !== 'sowa-lessons') process.exit(1)" || fail "Run this in SOWA Lessons."
[[ -f dist/index.html && -d node_modules && ! -L dist ]] || fail "Expected an existing build and installation."
git diff --quiet && git diff --cached --quiet || fail "Local tracked edits found. Preserve them before deploying."
[[ ! -f "$(git rev-parse --git-path MERGE_HEAD)" ]] || fail "Finish the current merge first."
if [[ -r "$HOME/.sowa-lessons.env" ]]; then
 set -a
 source "$HOME/.sowa-lessons.env"
 set +a
fi
: "${DATABASE_URL:?Load the SOWA Lessons database environment}"
export SOWA_APP_DIR="$app"
# Read only the process ID and port. Keep the rest of the PM2 environment private.
runtime=$(pm2 jlist | node -e '
 const root=process.cwd();
 const matches=JSON.parse(require("fs").readFileSync(0,"utf8")).filter(({pm2_env:p,name})=>
  p.pm_exec_path===root+"/server/index.mjs" || (p.pm_cwd===root && ["sowa-lessons","sowa-lessons-api"].includes(name)));
 if(matches.length!==1)process.exit(1);
 const {pm_id,pm2_env:p}=matches[0];
 if(p.status!=="online" || (p.DATABASE_URL && p.DATABASE_URL!==process.env.DATABASE_URL))process.exit(1);
 console.log(pm_id,p.PORT||process.env.PORT||3103);
') || fail "Could not identify one running SOWA Lessons API with the matching database."
read -r process_id port <<<"$runtime"
[[ "$process_id" =~ ^[0-9]+$ && "$port" =~ ^[0-9]+$ ]] || fail "Invalid process or port."
healthy(){
 [[ "$(curl -s --max-time 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/me")" == 401 ]]
}
updated(){
 healthy && curl -s --max-time 3 -D - -o /dev/null "http://127.0.0.1:$port/api/me" | grep -iq '^X-Studio-Curriculum-Save: patch-v1'
}
healthy || fail "The existing API did not answer its sign-in check."
tmp=$(mktemp -d "$app/../.sowa-release.XXXXXXXX")
stage="$tmp/studio"
cleanup(){
 cd "$app"
 git worktree remove --force "$stage" 2>/dev/null || true
 rm -rf -- "$tmp"
}
trap cleanup EXIT
git worktree add --detach --quiet "$stage" "$before"
cd "$stage"
git_local(){ git -c user.name='SOWA Lessons deployment' -c user.email='deploy@localhost' "$@"; }
if git merge-base --is-ancestor "$release" "$before"; then
 target="$before"
elif git merge-base --is-ancestor "$before" "$release"; then
 git merge --ff-only --quiet "$release"
 target="$release"
else
 # Resolve only the old local parser-size override. Keep all other local commits
 # and abort in the disposable checkout on any unrecognized merge conflict.
 if ! git_local merge --no-commit --no-ff "$release" >"$tmp/merge.log" 2>&1; then
  [[ "$(git diff --name-only --diff-filter=U)" == server/index.mjs ]] || { cat "$tmp/merge.log"; fail "Review the conflicting files above. Live checkout unchanged."; }
  echo "Checking the previous local request limit in the staging checkout."
  git show :2:server/index.mjs | sed -E "s/express[.]json[(][{]limit:'(40|48|50|64)mb'[}][)]/express.json({limit:'20mb'})/" > "$tmp/local"
  git show :1:server/index.mjs > "$tmp/base"
  git show :3:server/index.mjs > "$tmp/incoming"
  git merge-file -p "$tmp/local" "$tmp/base" "$tmp/incoming" > server/index.mjs || fail "Review server/index.mjs. Live checkout unchanged."
  git add server/index.mjs
 fi
 git_local commit --quiet -m "Integrate tested curriculum saves and SS3 lesson fixes"
 target=$(git rev-parse HEAD)
fi
grep -Fq 'installCurriculumSave(app,pool)' server/index.mjs && grep -Fq 'limit:SAVE_REQUEST_MIB*MiB' server/index.mjs || fail "Missing protected save routes."
ln -s "$app/node_modules" node_modules
umask 022
node tools/check-source.mjs
node --test tools/curriculum-changes.test.mjs tools/lesson-package-import.test.mjs tools/recovery.test.mjs
node tools/import-ss3.mjs --dry-run
if [[ "$mode" == --check ]]; then
 echo "Checks passed. Live files and data unchanged."
 exit 0
fi
cd "$app"
[[ "$(git rev-parse HEAD)" == "$before" ]] && git diff --quiet && git diff --cached --quiet || fail "The live checkout changed during verification."
if [[ "$before" != "$target" ]]; then
 # Retain hashed bundles for open tabs. A previous build and a Git rollback
 # reference remain available even after the temporary worktree is removed.
 stamp="$(date -u +%Y%m%d-%H%M%S)-$$"
 backup_dir="$HOME/backups/sowa-lessons-$stamp"
 mkdir -m 700 -p "$backup_dir"
 cp -a dist "$backup_dir/"
 cp -an dist/assets/. "$stage/dist/assets/"
 git branch "backup/pre-ss3-saves-$stamp" "$before"
 echo "Previous build in $backup_dir, previous commit $before"
 git merge --ff-only --quiet "$target"
 rollback(){
  trap - ERR
  echo "Restoring the previous application. Lesson import has not run." >&2
  if [[ -d "$tmp/old-dist" ]]; then
   if [[ -d dist ]]; then mv dist "$tmp/failed-dist"; fi
   mv "$tmp/old-dist" dist
  fi
  if [[ "$(git rev-parse HEAD)" == "$target" ]]; then git reset --keep "$before"; fi
  pm2 restart "$process_id" >/dev/null
  exit 1
 }
 trap rollback ERR
 pm2 restart "$process_id" >/dev/null
 for attempt in {1..25}; do if updated; then break; fi; sleep 1; done
 updated || rollback
 mv dist "$tmp/old-dist"
 mv "$stage/dist" dist
 trap - ERR
fi
updated || fail "The running API has not loaded the new save route. Check the lessons process."
echo "Lessons API ready at $(git rev-parse --short HEAD). Applying the verified SS3 package."
node tools/import-ss3.mjs --apply
