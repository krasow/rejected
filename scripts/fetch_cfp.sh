#!/usr/bin/env bash
# Weekly CFP check: once a week, Claude Code checks every conference against its
# official call for papers (scripts/cfp_check_prompt.md) and edits the YAML files
# in a separate worktree. Then each changed conference file gets its own branch
# and pull request, described by Claude in .cfp-prs/. Run it in tmux:
#   scripts/fetch_cfp.sh
set -euo pipefail
# GH_TOKEN for gh
[[ -f ~/.config/rejected-cfp.env ]] && source ~/.config/rejected-cfp.env
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WT="$HOME/.cache/rejected-cfp"
mkdir -p "$REPO/logs"

check() {
  git -C "$REPO" fetch --quiet origin
  [[ -d "$WT" ]] || git -C "$REPO" worktree add --quiet -B cfp-main "$WT" origin/main
  cd "$WT"
  git reset --quiet --hard && git checkout --quiet -B cfp-main origin/main && git clean --quiet -fd
  npm ci --silent

  claude -p "$(cat "$REPO/scripts/cfp_check_prompt.md")" \
    --max-budget-usd 15 \
    --permission-mode dontAsk \
    --allowedTools "Read" "Edit" "Write" "WebSearch" "WebFetch" "Agent" "Bash(date)" "Bash(npm run build)"

  npm run build --silent > /dev/null || { echo "build fails; no PRs opened"; return; }
  local open_prs
  open_prs="$(timeout 60 gh pr list --state open --json headRefName --jq '.[].headRefName')" \
    || { echo "gh pr list failed; no PRs opened"; return 1; }

  # One branch and PR per changed conference file.
  for file in $(git status --porcelain --untracked-files=all conferences | awk '{print $NF}'); do
    local key="${file#conferences/}"; key="${key%.yaml}"; key="${key//\//-}"
    if grep -q "^cfp/$key-" <<< "$open_prs"; then
      echo "$file: already has an open PR, skipped"; continue
    fi
    local branch="cfp/$key-$(date +%F)" desc=".cfp-prs/$key.md" title="Update $file from its call for papers"
    [[ -f "$desc" ]] && title="$(head -1 "$desc" | sed 's/^# *//')"
    git checkout --quiet -b "$branch" cfp-main
    git add "$file"
    git commit --quiet -m "$title"
    git push --quiet -u origin "$branch" || { echo "$file: push failed"; return 1; }
    local body
    body="$(tail -n +2 "$desc" 2>/dev/null || echo "Changed by the weekly CFP check; please check it against the official CFP.")"
    body+=$'\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)'
    timeout 60 gh pr create --base main --head "$branch" --title "$title" --body "$body" \
      || { echo "$file: gh pr create failed; branch $branch is pushed"; return 1; }
    git checkout --quiet cfp-main
  done
}

while true; do
  (check) 2>&1 | tee -a "$REPO/logs/cfp-$(date +%F).log" || true
  sleep 7d
done
