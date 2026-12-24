#!/usr/bin/env bash
# Run a command for as long as this script's stdin stays open. run-split.sh uses it on the remote
# hosts: when the ssh connection closes (Ctrl-C, lost network), the command gets SIGTERM, so
# run-shards.sh's cleanup trap still removes the stacks.
#
# Usage: e2e/run-attached.sh <command> [args]
set -euo pipefail

exec 3<&0
# Job control gives each background job its own process group. The signal has to reach the whole
# group: bash runs a trap only after its current foreground command (docker) has ended.
set -m
"$@" </dev/null 3<&- &
command_pid=$!
{
  cat <&3 || true
  kill -TERM -- "-$command_pid"
} >/dev/null 2>&1 &
watcher_pid=$!
exec 3<&-

status=0
wait "$command_pid" || status=$?
kill -TERM -- "-$watcher_pid" 2>/dev/null || true
exit "$status"
