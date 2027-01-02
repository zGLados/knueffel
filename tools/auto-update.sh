#!/usr/bin/env bash
# Updates a running copy from GitHub, but never while somebody is playing. For cron on the server:
#   */5 * * * * $HOME/path/to/knueffel/tools/auto-update.sh >> $HOME/.local/state/knueffel/update.log 2>&1
# Also builds again when the version is older than REBUILD_DAYS, for security fixes in the Node image.
# Prints only when something happens. A version that does not start is taken back and not tried again.
set -euo pipefail

QUIET_SECONDS=${QUIET_SECONDS:-300} # a game without a move for this long counts as left
HEALTH_SECONDS=${HEALTH_SECONDS:-60}
REBUILD_DAYS=${REBUILD_DAYS:-7}
STATE=${KNUEFFEL_STATE:-$HOME/.local/state/knueffel}
SERVICE=knueffel

say() { echo "$(date '+%F %T') $*"; }

healthy() {
  local end=$((SECONDS + HEALTH_SECONDS)) id
  while ((SECONDS < end)); do
    id=$(docker compose ps -q "$SERVICE" || true)
    [[ -n $id && $(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null) == healthy ]] && return 0
    sleep 2
  done
  return 1
}

# All in one function, because the update also replaces this file while it runs.
main() {
  cd "$(dirname "$(readlink -f "$0")")/.."
  mkdir -p "$STATE"
  exec 9> "$STATE/lock"
  flock -n 9 || exit 0

  git fetch -q origin main
  local new old report name
  new=$(git rev-parse origin/main)
  [[ $new == "$(cat "$STATE/failed" 2>/dev/null)" ]] && exit 0
  [[ $new == "$(cat "$STATE/deployed" 2>/dev/null)" && -z $(find "$STATE/deployed" -mmin +$((REBUILD_DAYS * 1440))) ]] && exit 0

  if [[ -n $(docker compose ps -q "$SERVICE") ]]; then
    # If the report does not work, nobody knows whether there is a game: better wait.
    report=$(docker compose exec -T "$SERVICE" node server/games-report.js) || { say 'cannot see whether somebody is playing, trying again later'; exit 1; }
    awk -v quiet="$QUIET_SECONDS" '/^game/ { for (i = 1; i < NF; i++) if ($i == "move" && $(i + 1) < quiet) busy = 1 } END { exit !busy }' <<< "$report" && exit 0
  fi

  say "updating to ${new:0:7}"
  git merge -q --ff-only origin/main
  old=$(docker compose images -q "$SERVICE" | head -1)
  name=$(docker compose config --images "$SERVICE" | head -1)
  # Without Docker Hub the image that is already here has to do.
  if { docker compose build -q --pull "$SERVICE" || docker compose build -q "$SERVICE"; } && docker compose up -d --no-build "$SERVICE" 2>&1 | tail -1 && healthy; then
    echo "$new" > "$STATE/deployed"
    rm -f "$STATE/failed"
    say "done: $(git log -1 --format='%h %s')"
    return
  fi
  echo "$new" > "$STATE/failed"
  say "ERROR: ${new:0:7} does not start"
  [[ -n $old ]] || exit 1
  docker tag "$old" "$name"
  docker compose up -d --no-build --force-recreate "$SERVICE" 2>&1 | tail -1
  healthy && say 'the version before is running again' || say 'ERROR: the version before does not start either'
  exit 1
}
main "$@"
exit
