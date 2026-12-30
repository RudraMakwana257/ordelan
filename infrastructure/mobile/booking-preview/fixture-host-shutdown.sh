# Sourced only by the disposable runner. Never signal a PID that isn't
# an active child job of this shell.
fixture_host_active() {
  local snapshot
  # A stopped child can resume between separate running and stopped lists.
  snapshot=$(LC_ALL=C jobs -l)
  awk -v pid="$1" '
    $1 ~ /^\[[0-9]+\][+-]?$/ && $2 == pid &&
      ($3 == "Running" || $3 == "Stopped") { active = 1 }
    END { exit !active }
  ' <<< "$snapshot"
}

stop_fixture_host() {
  local pid=$1 grace_polls=${2:-100} kill_polls=${3:-20} attempt
  if fixture_host_active "$pid"; then
    kill -TERM "$pid" 2>/dev/null || true
    # A stopped host can only handle the pending TERM after it resumes.
    if fixture_host_active "$pid"; then
      kill -CONT "$pid" 2>/dev/null || true
    fi
  fi
  for ((attempt=0; attempt<grace_polls; attempt++)); do
    if ! fixture_host_active "$pid"; then
      wait "$pid" 2>/dev/null
      return "$?"
    fi
    sleep 0.1
  done
  if ! fixture_host_active "$pid"; then
    wait "$pid" 2>/dev/null
    return "$?"
  fi
  # Mark the run failed even if all test assertions passed. Host teardown must
  # not indefinitely prevent the disposable database and simulator cleanup.
  printf '%s\n' 'Disposable fixture host exceeded its shutdown grace period.' >&2
  kill -KILL "$pid" 2>/dev/null || true
  for ((attempt=0; attempt<kill_polls; attempt++)); do
    if ! fixture_host_active "$pid"; then
      wait "$pid" 2>/dev/null || true
      return 1
    fi
    sleep 0.1
  done
  # An OS-stalled child may not yet be reapable. A pending SIGKILL and the
  # enclosing disposable runner's cleanup are preferable to an unbounded wait.
  return 1
}
