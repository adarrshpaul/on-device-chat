// The frozen trip requests (benchmarks/trips/cases.json) must stay right. Usage: node --experimental-strip-types tests/test_trip_requests.mjs
import assert from "node:assert/strict"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const out = execFileSync(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("../../benchmarks/trips/run.mjs", import.meta.url))], { encoding: "utf8" });
assert.match(out, /48\/48 right, wrong dates 0, wrong cities 0, false starts 0/, out); console.log("48/48 trip requests");
