// Runs the tests (`npm test`, or `npm test -- test/cards.test.ts`) in a temporary folder of their own. However the run
// ends, also when it is killed, its processes (a test's browser among them) are stopped and the folder is deleted.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { globSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = mkdtempSync(join(tmpdir(), "plugin-tests-"));
const files = process.argv.slice(2);
const flags = ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"];
const tests = spawn(
	process.execPath,
	[...flags, "--test", "--test-timeout=120000", ...(files.length > 0 ? files : globSync("test/*.test.ts"))],
	// A process group of its own, so that all of it can be stopped at once.
	{ detached: true, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, TMPDIR: folder } },
);
// Waits for its input to close, which the system does when this process ends in any way.
const CLEAN = 'read -r _; kill -TERM -- "-$1"; sleep 1; kill -KILL -- "-$1"; rm -rf -- "$2"';
const cleaner = spawn("sh", ["-c", CLEAN, "sh", String(tests.pid), folder], {
	detached: true,
	stdio: ["pipe", "ignore", "ignore"],
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(1));

const [code] = await once(tests, "exit");
cleaner.stdin.end();
await once(cleaner, "exit");
process.exitCode = code ?? 1;
