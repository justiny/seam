#!/usr/bin/env bash
# The Seam loop, end to end, on the live repository:
#
#   1. A person states an intent in one sentence.
#   2. A model drafts one requirement for it, and the bot opens a pull request.
#   3. A person signs the requirement.                       <- manual
#   4. The deployed scan finds the code does not meet it yet.
#   5. A coding agent changes the code, and the bot opens a pull request.
#   6. A person approves the fix, unless a signed rule covers it.   <- manual, unless a rule
#   7. The deployed scan passes, and the finding reads verified.
#
# Signatures are the only manual steps. Everything else is a script, a workflow or a check.
# The script merges each pull request once it is signed, as the person running it.
#
# Usage:
#   demo/run.sh                      Run the loop with the default intent
#   demo/run.sh "<one sentence>"     Run it with your own intent
#   demo/run.sh --check              Check that everything the run needs is in place, and stop
#
# It needs: git, node, npm, and gh signed in as an owner of the contract. It makes real pull
# requests and real merges. Each run changes the signed contract by one revision.

set -euo pipefail

COMPONENT="${SEAM_COMPONENT:-plan-card}"
INTENT="The choose button is at least 48 pixels wide and 48 pixels tall"
CHECK_ONLY=false
for arg in "$@"; do
  case "$arg" in
    --check) CHECK_ONLY=true ;;
    -h | --help)
      sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "demo: unknown option $arg" >&2
      exit 2
      ;;
    *) INTENT="$arg" ;;
  esac
done

cd "$(dirname "$0")/.."
STARTED=$(date +%s)
BOT="seam-bot"
SEAM_URL="http://127.0.0.1:4174"

elapsed() {
  local seconds=$(($(date +%s) - STARTED))
  printf '%02d:%02d' $((seconds / 60)) $((seconds % 60))
}
step() { printf '\n[%s] %s\n' "$(elapsed)" "$*"; }
note() { printf '        %s\n' "$*"; }
stop() {
  printf '\n[%s] Stopped: %s\n' "$(elapsed)" "$*" >&2
  exit 1
}
seam() { npx --no-install seam "$@" 2>/dev/null; }
# A minute ago, in UTC. The margin covers a clock that runs ahead of GitHub's.
now_utc() { node -e 'console.log(new Date(Date.now() - 60000).toISOString().slice(0, 19) + "Z")'; }

# Waits until a command prints something, checking every ten seconds. Prints it.
wait_for() {
  local limit="$1" out
  shift
  local tries=$((limit / 10))
  while [ "$tries" -gt 0 ]; do
    out=$("$@" || true)
    if [ -n "$out" ]; then
      printf '%s\n' "$out"
      return 0
    fi
    sleep 10
    tries=$((tries - 1))
  done
  return 1
}

# The newest run of a workflow started at or after a time, once it has finished: its conclusion.
finished_run() {
  gh run list --workflow "$1" --limit 5 --json createdAt,status,conclusion \
    --jq "[.[] | select(.createdAt >= \"$2\")] | first | select(.status == \"completed\") | .conclusion"
}

# The bot's open pull request with a label that was not open before.
new_pull() {
  gh pr list --author "$BOT" --label "$1" --state open --json number --jq '.[].number' |
    grep -vxF -e "${2:-none}" | head -n 1
}

# One check's bucket on a pull request: pass, fail, pending or nothing yet.
bucket() {
  gh pr checks "$1" --json name,bucket --jq "[.[] | select(.name == \"$2\")] | last | .bucket" 2>/dev/null
}
settled() {
  local found
  found=$(bucket "$1" "$2")
  case "$found" in pass | fail) echo "$found" ;; esac
}
signed() {
  [ "$(bucket "$1" seam/signatures)" = "pass" ] && echo yes
}
signature_says() {
  gh pr checks "$1" --json name,description \
    --jq '[.[] | select(.name == "seam/signatures")] | last | .description'
}

# Every workflow on a commit of the default branch has finished: prints "ok" or "failed".
# The general check is left out: it is red while a contract is ahead of the code.
deployed() {
  gh run list --branch "$DEFAULT" --commit "$1" --json name,status,conclusion --jq '
    [.[] | select(.name == "deploy" or .name == "seam-deploy")]
    | select(length == 2 and all(.status == "completed"))
    | if all(.conclusion == "success") then "ok" else "failed" end'
}

open_findings() {
  seam findings --json | node -e '
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => {
      const { findings } = JSON.parse(text);
      for (const finding of findings) {
        if (finding.contract === process.argv[1] && finding.state === "open") console.log(finding.key);
      }
    });' "$COMPONENT"
}
state_of() {
  seam findings --json | node -e '
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk)).on("end", () => {
      const found = JSON.parse(text).findings.find((finding) => finding.key === process.argv[1]);
      console.log(found === undefined ? "missing" : found.state);
    });' "$1"
}

# Merges a pull request, waits for the deploy and the deployed scan, and fetches the scan.
merge_and_scan() {
  gh pr merge "$1" --merge >/dev/null
  git pull --quiet
  local sha
  sha=$(git rev-parse HEAD)
  note "merged as ${sha:0:7}; waiting for the deploy and the deployed scan"
  local result
  result=$(wait_for 900 deployed "$sha") || stop "the deploy did not finish in 15 minutes"
  [ "$result" = "ok" ] || stop "the deploy or the deployed scan failed for ${sha:0:7}"
  seam pull >/dev/null
}

# --- Before anything is written -------------------------------------------------------------

step "Checking what the run needs"
for tool in git node npm gh; do
  command -v "$tool" >/dev/null || stop "$tool is not installed"
done
gh auth status >/dev/null 2>&1 || stop "gh is not signed in. Run: gh auth login"
DEFAULT=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
[ "$(git rev-parse --abbrev-ref HEAD)" = "$DEFAULT" ] || stop "check out $DEFAULT first"
[ -z "$(git status --porcelain)" ] || stop "the working tree has uncommitted changes"
[ -d node_modules ] || { note "installing packages"; npm ci --silent; }
git pull --quiet
seam pull >/dev/null || stop "the scan bundles could not be fetched"
[ -z "$(open_findings)" ] || stop "$COMPONENT already has open findings. Settle them first: npx seam findings"
[ -z "$(new_pull seam-proposal)" ] || stop "the bot already has a proposal open. Close or merge it first"
[ -z "$(new_pull seam-implement)" ] || stop "the bot already has a fix open. Close or merge it first"
ME=$(gh api user --jq .login)
note "repository $(gh repo view --json nameWithOwner --jq .nameWithOwner), branch $DEFAULT, signed in as $ME"
note "contract $COMPONENT at revision $(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).revision)' ".seam/contracts/$COMPONENT.json")"
note "intent: $INTENT"
if [ "$CHECK_ONLY" = true ]; then
  step "Everything is in place. Nothing was written."
  exit 0
fi

# --- 1 and 2. Intent to requirement ----------------------------------------------------------

step "1. Stating the intent"
since=$(now_utc)
gh workflow run seam-intent.yml -f component="$COMPONENT" -f intent="$INTENT" >/dev/null
note "a model drafts one requirement. It holds no GitHub credential"
result=$(wait_for 600 finished_run seam-intent.yml "$since") || stop "the intent workflow did not finish"
[ "$result" = "success" ] || stop "the intent workflow failed"
proposal=$(new_pull seam-proposal) || true
[ -n "$proposal" ] || stop "no requirement was proposed. No assertion kind fits that sentence, or the contract already holds it"

step "2. The bot opened pull request #$proposal with the requirement"
gh pr view "$proposal" --json title,url --jq '"        " + .title + "\n        " + .url'
for check in seam/contract seam/scan; do
  result=$(wait_for 600 settled "$proposal" "$check") || stop "$check did not finish on #$proposal"
  [ "$result" = "pass" ] || stop "$check failed on #$proposal"
done
note "seam/contract and seam/scan pass. The scan lists the requirement as ahead of the code"

# --- 3. The first signature ------------------------------------------------------------------

step "3. YOUR SIGNATURE: sign the requirement"
note "in Seam:   $SEAM_URL/contract.html?pull=$proposal   (start it with: npx seam serve)"
note "or approve it on GitHub. Waiting for seam/signatures"
wait_for 3600 signed "$proposal" >/dev/null || stop "nobody signed #$proposal within an hour"
note "signed: $(signature_says "$proposal")"
merge_and_scan "$proposal"

# --- 4. The finding --------------------------------------------------------------------------

step "4. The deployed scan checked the new requirement"
findings=$(open_findings)
[ -n "$findings" ] || stop "the scan opened no finding. The code already meets the requirement"
printf '%s\n' "$findings" | sed 's/^/        open  /'
finding=$(printf '%s\n' "$findings" | head -n 1)

# --- 5. The agent's fix ----------------------------------------------------------------------

step "5. Asking the coding agent to fix $finding"
since=$(now_utc)
gh workflow run seam-implement.yml -f finding="$finding" >/dev/null
note "it edits a copy of the code. It holds no GitHub credential and cannot touch .seam/"
result=$(wait_for 900 finished_run seam-implement.yml "$since") || stop "the implement workflow did not finish"
[ "$result" = "success" ] || stop "the implement workflow failed"
fix=$(new_pull seam-implement) || true
[ -n "$fix" ] || stop "the agent opened no pull request. It reported the cause as out of reach, or could not fix it"
note "the bot opened pull request #$fix"
gh pr diff "$fix" | grep -E '^[+-][^+-]' | sed 's/^/        /'
result=$(wait_for 600 settled "$fix" seam/scan) || stop "seam/scan did not finish on #$fix"
[ "$result" = "pass" ] || stop "the fix failed seam/scan. It is reported as failed, never as done: npx seam implement status $finding"
note "seam/scan passes on the fix"

# --- 6. The second signature, unless a rule covers it ----------------------------------------

sleep 30
if [ "$(signed "$fix")" = "yes" ] && signature_says "$fix" | grep -q "under rule"; then
  step "6. A signed rule covers this fix, so nobody signs it"
  note "$(signature_says "$fix")"
  since=$(now_utc)
  gh workflow run seam-delegate.yml -f pr="$fix" >/dev/null
  result=$(wait_for 600 finished_run seam-delegate.yml "$since") || stop "the delegate workflow did not finish"
  [ "$result" = "success" ] || stop "the bot did not merge #$fix"
  git pull --quiet
  sha=$(git rev-parse HEAD)
  note "the bot merged it as ${sha:0:7}; waiting for the deploy and the deployed scan"
  result=$(wait_for 900 deployed "$sha") || stop "the deploy did not finish in 15 minutes"
  [ "$result" = "ok" ] || stop "the deploy or the deployed scan failed for ${sha:0:7}"
  seam pull >/dev/null
else
  step "6. YOUR SIGNATURE: approve the agent's fix"
  note "no rule covers it: $(signature_says "$fix")"
  note "in Seam:   $SEAM_URL/contract.html?pull=$fix"
  note "or approve it on GitHub. Waiting for seam/signatures"
  wait_for 3600 signed "$fix" >/dev/null || stop "nobody approved #$fix within an hour"
  note "approved: $(signature_says "$fix")"
  merge_and_scan "$fix"
fi

# --- 7. Verified -----------------------------------------------------------------------------

step "7. The deployed scan checked the fix"
state=$(state_of "$finding")
note "$finding is $state"
[ "$state" = "verified" ] || stop "the finding is $state, not verified"
[ -z "$(open_findings)" ] || stop "another finding is still open: npx seam findings"

step "Done. Intent to verified finding in $(elapsed)."
note "requirement:  pull request #$proposal, signed by a person"
note "code:         pull request #$fix, written by the agent"
note "evidence:     npx seam findings, and the Activity screen at $SEAM_URL/ledger.html"
