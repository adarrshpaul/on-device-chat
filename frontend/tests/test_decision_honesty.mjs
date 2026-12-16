// The decision card and the decision builders say only what was measured. Checks:
//   1 decisionFacts gives plain facts and says the goal result was not checked
//   2 source scan: no fake labels or hard-coded probabilities come back (hallucinationShield, "Zero Hallucination Shield",
//     "Logical navigation path verified", "Calibrated Confidence", probability: <number>, "Empirical success rate")
// The card itself is checked in a browser: benchmarks/local_agent_tasks/test_decision_card_honesty.mjs
// Usage: node --experimental-strip-types tests/test_decision_honesty.mjs
import { stepsFact, executionFacts, executionExplanation, targetFact, countFact } from "../src/lib/decisionFacts.ts";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : "  " + extra}`); };

check("steps: all ok", stepsFact(5, 5).value === "5 of 5 ran without an error" && stepsFact(5, 5).ok === true, JSON.stringify(stepsFact(5, 5)));
check("steps: some failed", stepsFact(5, 3).value === "3 of 5 ran without an error" && stepsFact(5, 3).ok === false, JSON.stringify(stepsFact(5, 3)));
const ef = executionFacts(5, 5);
check("execution facts say the goal result was not checked", ef.some((f) => /checked against your goal/i.test(f.label) && f.value === "no"), JSON.stringify(ef));
check("execution explanation is plain", executionExplanation(5, 5) === "5 of 5 steps ran without an error. I did not check that this reached your goal.", executionExplanation(5, 5));
check("target fact: found and on screen", targetFact(true, true, "#a").ok === true && /^yes, on screen/.test(targetFact(true, true, "#a").value));
check("target fact: not found", targetFact(false, false).value === "no" && targetFact(false, false).ok === false);
check("count fact", countFact("Form fields found on the page", 3).value === "3");
const noWords = [...ef.map((f) => f.value + f.label), executionExplanation(5, 5)].join(" ");
check("no verified/probability words in the facts", !/verified|probab|P\(true\)|margin|shield/i.test(noWords), noWords);

const root = join(dirname(fileURLToPath(import.meta.url)), "../src");
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "assets") walk(p); } else if (/\.(ts|tsx)$/.test(n)) files.push(p); } })(root);
const bad = [
  [/hallucinationShield/, "hallucinationShield"],
  [/Zero Hallucination Shield/, "Zero Hallucination Shield"],
  [/Logical navigation path verified/, "Logical navigation path verified"],
  [/Calibrated Confidence/, "Calibrated Confidence"],
  [/probability:\s*\d/, "probability: <number>"],
  [/Empirical success rate/, "Empirical success rate"],
  [/% conf\b|% confidence/, "% conf / % confidence"],
  [/% model agreement/, "% model agreement"],
  [/Ensemble Consensus:/, "Ensemble Consensus: <percent>"],
  [/Math\.round\((?:vote|opt)\.(?:confidence|score) \* 100\)/, "vote or option score shown as percent"],
];
const hits = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const [re, name] of bad) if (re.test(text)) hits.push(`${f.slice(root.length + 1)}: ${name}`);
}
check("source scan finds no fake confidence labels", hits.length === 0, hits.join("; "));
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
