# shellcheck shell=bash
# Phase 10.1.4 — process-group state detection and work-directory scanning for backup-mongo.sh.
# Sourced (functions and constants only; no side effects). Fail-closed by construction:
#   group_state  prints ALIVE | DEAD | UNKNOWN  (only DEAD authorises cleanup)
#   scan_workdir prints UNUSED | IN_USE | INCONCLUSIVE (only UNUSED authorises recovery)
# Anything that is not a positive, complete, parseable answer is UNKNOWN / INCONCLUSIVE.

TERM_GRACE_TICKS=50   # x 0.1 s between SIGTERM and SIGKILL
KILL_GRACE_TICKS=30   # x 0.1 s after SIGKILL
GROUP_LAST_STATE=UNKNOWN

# proc_pgrp <pid>: process-group id from /proc/<pid>/stat (fails if unreadable/unparseable).
proc_pgrp() {
  local s rest ppid pgrp
  { s="$(<"/proc/$1/stat")"; } 2>/dev/null || return 1
  rest="${s##*) }"
  read -r _ ppid pgrp _ <<<"$rest"
  [[ "$ppid" =~ ^[0-9]+$ && "$pgrp" =~ ^[0-9]+$ ]] || return 1
  printf '%s' "$pgrp"
}

# verify_group_leader <pid>: <pid> must be the leader of its OWN process group, and that group must not be ours.
verify_group_leader() {
  local pid="$1" pg own
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1
  pg="$(proc_pgrp "$pid")" || return 1
  own="$(proc_pgrp "$$")" || return 1
  [[ "$pg" == "$pid" && "$pg" != "$own" ]]
}

# group_state <pgid>: ALIVE if a non-zombie member is positively seen; DEAD only after a complete, valid scan
# found none; UNKNOWN for everything else (bad pgid, ps missing/failing/denied, empty, malformed or incomplete
# output). Completeness canary: the table must contain this very shell's PID.
# Zombies: a zombie has exited and released every file descriptor; it cannot write, so it does not count as alive.
group_state() {
  local pg="$1" out rc=0 pid pgid stat extra n=0 canary=0 alive=0
  [[ "$pg" =~ ^[1-9][0-9]*$ ]] || { echo UNKNOWN; return 0; }
  out="$(LC_ALL=C ps -eo pid=,pgid=,stat= 2>/dev/null)" || rc=$?
  (( rc == 0 )) || { echo UNKNOWN; return 0; }
  [[ -n "$out" ]] || { echo UNKNOWN; return 0; }
  while read -r pid pgid stat extra; do
    [[ -z "$pid" && -z "$pgid" && -z "$stat" ]] && continue
    if [[ ! "$pid" =~ ^[0-9]+$ || ! "$pgid" =~ ^[0-9]+$ || ! "$stat" =~ ^[A-Za-z] || -n "$extra" ]]; then echo UNKNOWN; return 0; fi
    n=$((n + 1))
    [[ "$pid" == "$$" ]] && canary=1
    if [[ "$pgid" == "$pg" && "$stat" != Z* ]]; then alive=1; fi
  done <<<"$out"
  (( n > 0 && canary == 1 )) || { echo UNKNOWN; return 0; }
  if (( alive == 1 )); then echo ALIVE; else echo DEAD; fi
}

# terminate_group <pgid>: SIGTERM, then SIGKILL; returns 0 ONLY when group_state reports DEAD.
# Never signals our own group. GROUP_LAST_STATE keeps the last observed state for diagnostics.
# PGID reuse is not possible while the (unreaped) group leader is still our child: the caller reaps it afterwards.
terminate_group() {
  local pg="$1" i own
  GROUP_LAST_STATE=UNKNOWN
  [[ "$pg" =~ ^[1-9][0-9]*$ ]] || return 1
  own="$(proc_pgrp "$$")" || return 1
  [[ "$pg" != "$own" ]] || return 1
  GROUP_LAST_STATE="$(group_state "$pg")"
  [[ "$GROUP_LAST_STATE" == DEAD ]] && return 0
  kill -TERM -- "-$pg" 2>/dev/null || true
  for ((i = 0; i < TERM_GRACE_TICKS; i++)); do
    GROUP_LAST_STATE="$(group_state "$pg")"; [[ "$GROUP_LAST_STATE" == DEAD ]] && return 0; sleep 0.1
  done
  kill -KILL -- "-$pg" 2>/dev/null || true
  for ((i = 0; i < KILL_GRACE_TICKS; i++)); do
    GROUP_LAST_STATE="$(group_state "$pg")"; [[ "$GROUP_LAST_STATE" == DEAD ]] && return 0; sleep 0.1
  done
  return 1
}

# scan_workdir <dir>: runs the /proc scanner (lib/scan-workdir.py). Exit codes: 0 UNUSED, 10 IN_USE,
# 11 INCONCLUSIVE; any other result (crash, signal, missing interpreter, unexpected code) is INCONCLUSIVE.
scan_workdir() {
  local rc=0
  "$PYTHON_BIN" "$LIB_DIR/scan-workdir.py" "$1" || rc=$?
  case "$rc" in 0) echo UNUSED ;; 10) echo IN_USE ;; *) echo INCONCLUSIVE ;; esac
}
