// Test page for tests: renders DecisionCard with three traces so a browser test can read the text.
// BENCH CODE. Not part of the package.
import React from "react";
import { createRoot } from "react-dom/client";
import { DecisionCard } from "../../src/components/DecisionCard";
import { executionFacts, executionExplanation } from "../../src/lib/decisionFacts";
import type { DecisionTrace } from "../../src/lib/types";

const harnessRun: DecisionTrace = {
  type: "system1_gate", title: "Agent Execution (5 steps)", selectedOption: "Ran 5 steps in 73307ms", confidence: 1, primitive: "choice",
  latencyMs: 73307, engineUsed: "Agent Harness ReAct Loop", measured: executionFacts(5, 5), explanation: executionExplanation(5, 5),
};
// A trace the way old code built it: a 1.0 score and a margin, no `calibrated`. The card must not show them as numbers.
const oldStyle: DecisionTrace = {
  type: "ensemble_consensus", title: "Ensemble of 2 models (2 agreed on the pick)", selectedOption: "Go to Pricing", confidence: 0.99, margin: 0.5,
  primitive: "choice", distribution: [{ label: "Go to Pricing", score: 0.99, isWinner: true }, { label: "Go to Blog", score: 0.4, isWinner: false }],
  measured: [{ label: "Target found on the page", value: "yes, on screen", ok: true }],
  ensemble: { modelsUsed: ["Laya", "MiniLM"], votes: [{ modelName: "Laya", role: "fast_reflex", selectedChoice: "Go to Pricing", confidence: 0.97, rationale: "x" }, { modelName: "MiniLM", role: "semantic_vector", selectedChoice: "Go to Pricing", confidence: 0.81, rationale: "x" }], consensusWinner: "Go to Pricing", consensusConfidence: 0.99, agreementRatio: 1, margin: 0.5 },
};
const calibrated: DecisionTrace = { ...oldStyle, title: "Calibrated example", calibrated: true };

createRoot(document.getElementById("root")!).render(
  <div>
    <section id="harness"><DecisionCard decision={harnessRun} /></section>
    <section id="old"><DecisionCard decision={oldStyle} /></section>
    <section id="calibrated"><DecisionCard decision={calibrated} /></section>
  </div>,
);
(window as any).__ready = true;
