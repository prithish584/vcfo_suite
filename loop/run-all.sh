#!/usr/bin/env bash
# Runs the whole build unattended: plan once, then build -> evaluator review -> next milestone,
# until every milestone is reviewed, a breaker trips, or the budget is spent. The owner delegated
# milestone review to the evaluator (DECISIONS #5) and reviews once at the end.
set -uo pipefail
cd "$(dirname "$0")/.."
export GATE="${GATE:-npm run check}"
export MAX_BUDGET_USD="${MAX_BUDGET_USD:-8}"
export TOTAL_BUDGET_USD="${TOTAL_BUDGET_USD:-150}"
export TURN_TIMEOUT="${TURN_TIMEOUT:-60m}"
mkdir -p loop/logs; STATE=loop/logs/run-all.state; : > "$STATE"
say() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$STATE"; }
commit_loop() { git add loop/fix_plan.json loop/PROGRESS.md loop/DECISIONS.md loop/LEARNINGS.md 2>/dev/null; git diff --cached --quiet || git commit -qm "loop: $1

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"; }
py() { python3 - "$@"; }
current_ms() { py <<'PY'
import json; p=json.load(open('loop/fix_plan.json'))
for m in p['milestones']:
    if not m.get('reviewed'): print(m['id'], sum(1 for i in m['items'] if not i.get('passes'))); break
else: print('ALL 0')
PY
}
mark_reviewed() { py "$1" <<'PY'
import json,sys; f='loop/fix_plan.json'; p=json.load(open(f))
for m in p['milestones']:
    if m['id']==sys.argv[1]: m['reviewed']=True
json.dump(p,open(f,'w'),indent=2)
PY
}

if ! grep -q '"passes": true' loop/fix_plan.json && grep -q 'Short description of one small change' loop/fix_plan.json; then
  say "PLAN turn"; MODE=plan ./loop/loop.sh 2>&1 | tee -a "$STATE"; commit_loop "fix plan written"
fi
declare -A reviews
for cycle in $(seq 1 30); do
  [ -f loop/STOP ] && { say "STOP file"; exit 0; }
  read -r ms open < <(current_ms)
  [ "$ms" = "ALL" ] && { say "FINISHED: every milestone built and reviewed"; exit 0; }
  if [ "$open" -gt 0 ]; then
    say "BUILD $ms ($open open)"
    MODE=build MAX_TURNS=40 ./loop/loop.sh 2>&1 | tee -a "$STATE"; rc=${PIPESTATUS[0]}
    commit_loop "progress"
    last=$(tail -5 "$STATE")
    if echo "$last" | grep -qE "Two red turns|Stuck|budget reached|Turn limit|BLOCKED"; then say "BREAKER: stopped in $ms"; exit 1; fi
    read -r ms2 open2 < <(current_ms)
    [ "$open2" -gt 0 ] && [ "$ms2" = "$ms" ] && echo "$last" | grep -q NEEDS_OWNER && { say "NEEDS_OWNER in $ms with $open2 open"; exit 1; }
    continue
  fi
  n=${reviews[$ms]:-0}
  if [ "$n" -ge 2 ]; then say "$ms reviewed twice; marking reviewed"; mark_reviewed "$ms"; commit_loop "$ms reviewed"; continue; fi
  say "REVIEW $ms (round $((n+1)))"; reviews[$ms]=$((n+1))
  MODE=review ./loop/loop.sh 2>&1 | tee -a "$STATE"
  read -r ms3 open3 < <(current_ms)
  if [ "$open3" -eq 0 ]; then mark_reviewed "$ms"; say "$ms passed review"; fi
  commit_loop "$ms evaluator review"
  # The evaluator may leave screenshots or notes; keep them out of the build tree.
  mkdir -p loop/logs/review-files; git ls-files --others --exclude-standard | while read -r f; do mkdir -p "loop/logs/review-files/$(dirname "$f")"; mv "$f" "loop/logs/review-files/$f"; done
  git diff --quiet || { git stash push -q -m "review leftovers $ms" && say "stashed review edits to tracked files"; }
done
say "cycle limit"
