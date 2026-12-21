#!/usr/bin/env bash
# Weekly call-for-papers check.
#
# Runs Claude Code headless with scripts/cfp_check_prompt.md: it checks every
# conference in conferences/ against the official calls for papers, updates the
# YAML files, and adds next editions whose CFP is out. This script then opens one
# pull request per changed conference file (branch cfp/<year>-<name>), with the
# description Claude wrote following .github/pull_request_template.md. If that
# conference already has an open PR from an earlier week, it is updated instead.
#
# It works in its own git worktree, so your checkout is never touched.
#
# Usage (e.g. inside tmux):
#   scripts/fetch_cfp.sh                 # run now, then every 7 days, forever
#   scripts/fetch_cfp.sh --once          # run once and exit
#   scripts/fetch_cfp.sh --no-pr         # commit on local branches only (no push, no PR)
#   scripts/fetch_cfp.sh --every 3d      # another interval (s, m, h or d)
#
# Environment:
#   CFP_BUDGET_USD   spending cap for one run (default 15)
#   CFP_MODEL        Claude model to use (default: Claude Code's default)
#   CFP_WORKTREE     where the worktree lives (default ~/.cache/rejected-cfp-worktree;
#                    PR descriptions go next to it, in <worktree>.reports)
#
# Needs: claude (logged in), git, node/npm, and gh (logged in) unless --no-pr.

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROMPT_TEMPLATE="$REPO/scripts/cfp_check_prompt.md"
WORKTREE="${CFP_WORKTREE:-$HOME/.cache/rejected-cfp-worktree}"
REPORT_DIR="$WORKTREE.reports"
LOG_DIR="$REPO/logs"
BUDGET="${CFP_BUDGET_USD:-15}"

ONCE=false
OPEN_PR=true
INTERVAL_SECONDS=$((7 * 24 * 3600))

to_seconds() {
  local value="${1%[smhd]}" unit="${1: -1}"
  case "$unit" in
    s) echo "$value" ;;
    m) echo $((value * 60)) ;;
    h) echo $((value * 3600)) ;;
    d) echo $((value * 86400)) ;;
    *) echo "$1" ;;
  esac
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --once) ONCE=true ;;
    --no-pr) OPEN_PR=false ;;
    --every) INTERVAL_SECONDS="$(to_seconds "$2")"; shift ;;
    -h|--help) sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# Put the worktree back to a clean origin/main (detached).
reset_worktree() {
  git -C "$WORKTREE" checkout --quiet --detach origin/main
  git -C "$WORKTREE" reset --quiet --hard origin/main
  git -C "$WORKTREE" clean --quiet -fd   # keeps ignored files such as node_modules
}

prepare_worktree() {
  git -C "$REPO" fetch --quiet origin main
  if [[ ! -d "$WORKTREE" ]]; then
    git -C "$REPO" worktree add --quiet --detach "$WORKTREE" origin/main
  fi
  reset_worktree
  (cd "$WORKTREE" && npm ci --silent --no-audit --no-fund)
  rm -rf "$REPORT_DIR"
  mkdir -p "$REPORT_DIR"
}

run_claude() {
  local today="$1" prompt
  prompt="$(sed -e "s|{{TODAY}}|$today|g" -e "s|{{REPORT_DIR}}|$REPORT_DIR|g" "$PROMPT_TEMPLATE")"
  local model_args=()
  if [[ -n "${CFP_MODEL:-}" ]]; then
    model_args=(--model "$CFP_MODEL")
  fi
  # dontAsk: anything not in --allowedTools is refused instead of waiting for a prompt.
  (cd "$WORKTREE" && claude -p "$prompt" \
    "${model_args[@]}" \
    --add-dir "$REPORT_DIR" \
    --permission-mode dontAsk \
    --allowedTools "Read" "Edit" "Write" "Glob" "Grep" "WebSearch" "WebFetch" "Agent" \
      "Bash(npm run build)" "Bash(git diff *)" "Bash(git status *)" "Bash(ls *)" \
    --max-budget-usd "$BUDGET" \
    --no-session-persistence)
}

# "conferences/2027/sc.yaml" -> "SC '27"
edition_name() {
  local file="$1" name year
  name="$(sed -n 's/^name: *//p' "$file" | head -1 | tr -d "\"'")"
  year="$(sed -n 's/^year: *//p' "$file" | head -1 | tr -d "\"'")"
  echo "$name '${year: -2}"
}

# One branch, commit and pull request for one changed conference file.
# The edited file was saved under $saved; the worktree is on clean origin/main.
open_pr_for() {
  local file="$1" saved="$2" today="$3"
  local key="${file#conferences/}"; key="${key%.yaml}"; key="${key//\//-}"
  local branch="cfp/$key" report="$REPORT_DIR/$key.md"
  local is_new=false
  git -C "$WORKTREE" cat-file -e "origin/main:$file" 2>/dev/null || is_new=true

  git -C "$WORKTREE" checkout --quiet -B "$branch" origin/main
  mkdir -p "$WORKTREE/$(dirname "$file")"
  cp "$saved/$file" "$WORKTREE/$file"

  if ! (cd "$WORKTREE" && npm run build --silent >/dev/null 2>&1); then
    log "  $file: the build fails with this change on its own; skipped."
    reset_worktree
    return 0
  fi

  local edition title
  edition="$(edition_name "$WORKTREE/$file")"
  if $is_new; then title="Add $edition"; else title="Update $edition from its call for papers"; fi
  git -C "$WORKTREE" add "$file"
  git -C "$WORKTREE" commit --quiet -m "$title" \
    -m "Found by the weekly CFP check on $today (scripts/fetch_cfp.sh); see the pull request for sources."

  if ! $OPEN_PR; then
    log "  $file: committed on local branch $branch."
    reset_worktree
    return 0
  fi

  local body
  if [[ -s "$report" ]]; then
    body="$(cat "$report")"
  else
    body="Weekly CFP check $today changed \`$file\`, but the checker wrote no description. Check it against the official call for papers before merging."
  fi
  body+=$'\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)'

  # The branch is reused week to week for the same conference, so replace it.
  git -C "$WORKTREE" push --quiet --force -u origin "$branch"
  local state
  state="$(cd "$WORKTREE" && gh pr view "$branch" --json state --jq .state 2>/dev/null || true)"
  if [[ "$state" == "OPEN" ]]; then
    (cd "$WORKTREE" && gh pr edit "$branch" --title "$title" --body "$body" >/dev/null)
    log "  $file: updated the open pull request on $branch."
  else
    local url
    url="$(cd "$WORKTREE" && gh pr create --base main --head "$branch" --title "$title" --body "$body")"
    log "  $file: opened $url"
  fi
  reset_worktree
}

run_once() {
  local today
  today="$(date +%F)"
  log "CFP check for $today"
  prepare_worktree

  if ! run_claude "$today"; then
    log "claude exited with an error; see above. Nothing committed."
    return 1
  fi
  [[ -f "$REPORT_DIR/summary.md" ]] && cat "$REPORT_DIR/summary.md"

  # Changed or new conference files. Anything outside conferences/ is ignored
  # and wiped by the next reset.
  local changed=()
  mapfile -t changed < <(git -C "$WORKTREE" status --porcelain --untracked-files=all -- conferences \
    | awk '{print $NF}' | grep '\.yaml$' || true)
  if [[ ${#changed[@]} -eq 0 ]]; then
    log "No conference changes this week."
    reset_worktree
    return 0
  fi
  log "${#changed[@]} conference file(s) changed: ${changed[*]}"

  # Save the edited files, then make one branch and PR per file from clean origin/main.
  local saved
  saved="$(mktemp -d)"
  for file in "${changed[@]}"; do
    mkdir -p "$saved/$(dirname "$file")"
    cp "$WORKTREE/$file" "$saved/$file"
  done
  reset_worktree
  for file in "${changed[@]}"; do
    open_pr_for "$file" "$saved" "$today"
  done
  rm -rf "$saved"
}

mkdir -p "$LOG_DIR"
while true; do
  logfile="$LOG_DIR/cfp-check-$(date +%F).log"
  run_once 2>&1 | tee -a "$logfile" || true
  $ONCE && break
  log "Next check in $((INTERVAL_SECONDS / 86400)) day(s), at $(date -d "+$INTERVAL_SECONDS seconds" '+%Y-%m-%d %H:%M')." | tee -a "$logfile"
  sleep "$INTERVAL_SECONDS"
done
