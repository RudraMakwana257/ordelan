import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";

const run = promisify(execFile);
const helper = fileURLToPath(
  new URL("./fixture-host-shutdown.sh", import.meta.url),
);

test("one job snapshot retains a resumed host and excludes completed jobs", async () => {
  await run("bash", [
    "-c",
    `set -euo pipefail
     source "$1"
     jobs() {
       case "$1" in
         -pr|-ps) ;; # The host resumed between the separate queries.
         -l)
           printf '%s\\n' '[1]- 123 Running node fixture' '[2]  456 Stopped node fixture' '[3]+ 789 Done node fixture'
           ;;
         *) return 1 ;;
       esac
     }
     fixture_host_active 123
     fixture_host_active 456
     if fixture_host_active 789 || fixture_host_active 999; then
       exit 1
     fi`,
    "test",
    helper,
  ]);
});

for (const [name, signalHandler, expected, stopFirst = false] of [
  ["graceful", "() => process.exit(0)", "0"],
  ["stalled", "() => {}", "1"],
  ["stopped", "() => process.exit(0)", "0", true],
]) {
  test(`disposable host shutdown returns ${name} outcome and continues cleanup`, async () => {
    const root = await mkdtemp(join(tmpdir(), "ordelan-shutdown-"));
    try {
      const program = `process.on("SIGTERM", ${signalHandler});
        require("node:fs").writeFileSync(process.argv[1], "ready");
        setInterval(() => {}, 1000);`;
      const { stdout } = await run(
        "bash",
        [
          "-c",
          `set -euo pipefail
           source "$1"
           node -e "$2" "$3/ready" &
           pid=$!
           trap 'if fixture_host_active "$pid"; then kill -KILL "$pid" 2>/dev/null || true; fi' EXIT
           for ((i=0; i<50; i++)); do
             [[ ! -f "$3/ready" ]] || break
             sleep 0.1
           done
           test -f "$3/ready"
           if [[ "$4" == true ]]; then
             kill -STOP "$pid"
             for ((i=0; i<50; i++)); do
               [[ "$(ps -o stat= -p "$pid")" != T* ]] || break
               sleep 0.1
             done
             [[ "$(ps -o stat= -p "$pid")" == T* ]]
           fi
           status=0
           stop_fixture_host "$pid" 5 20 || status=$?
           if fixture_host_active "$pid"; then
             printf '%s\\n' 'Fixture host is still active after shutdown.' >&2
             exit 1
           fi
           printf '%s\\n' "$status"
           printf '%s\\n' 'runner cleanup continued'`,
          "test",
          helper,
          program,
          root,
          String(stopFirst),
        ],
        { timeout: 10000 },
      );
      assert.equal(stdout.trim(), expected + "\nrunner cleanup continued");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
