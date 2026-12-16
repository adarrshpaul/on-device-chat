/**
 * Multi-Model Ensemble Decision (MMED) Engine
 *
 * Implements Jev-style non-autoregressive decision making powered by a multi-model ensemble:
 * 1. Laya System 1: Non-autoregressive RLCD decision head for fast reflex probabilities.
 * 2. MiniLM-L6-v2: Dense neural sentence embeddings for semantic similarity alignment.
 * 3. System 2 (Gemini Nano / SmolLM2): Logical verification and precondition checking.
 * 4. A live lookup of the chosen target. It reports found or not found, and does not say the action is right.
 */

import { targetFact } from "./decisionFacts.ts";
import { DecisionTrace, DecisionAlternative, EnsembleConsensus, EnsembleModelVote } from "./types";
import { layaDecisionEngine } from "./layaEngine";
import { CompactEngine } from "./compactEngine";
import { GeminiNanoEngine } from "./geminiNanoEngine";
import { smartQuerySelector } from "./domUtils";

const compactEngine = new CompactEngine();
const nanoEngine = new GeminiNanoEngine();

export interface CandidateAction {
  id: string;
  label: string;
  description: string;
  actionPayload?: { tool: string; args: Record<string, unknown> };
  targetSelector?: string;
}

export class EnsembleDecisionEngine {
  /**
   * Evaluate a user goal against candidate options using all available on-device models
   */
  async evaluateEnsemble(
    userGoal: string,
    candidates: CandidateAction[],
    domContext: string = ""
  ): Promise<DecisionTrace> {
    const t0 = performance.now();
    const modelsUsed: string[] = [];
    const modelVotes: EnsembleModelVote[] = [];

    if (!candidates || candidates.length === 0) {
      return this.createEmptyTrace(userGoal);
    }

    // 1. Model A: Laya System 1 (Non-autoregressive Choice)
    modelsUsed.push("Laya System 1");
    const layaCriteria: Record<string, string> = {};
    candidates.forEach((c) => {
      layaCriteria[c.id] = `${c.label}: ${c.description}`;
    });

    const layaResult = await layaDecisionEngine.evaluateChoice(userGoal, layaCriteria, domContext);
    const layaChoiceWinner = candidates.find((c) => c.id === layaResult.choice) || candidates[0];

    modelVotes.push({
      modelName: "Laya System 1",
      role: "fast_reflex",
      selectedChoice: layaChoiceWinner.label,
      confidence: Math.round(layaResult.confidence * 100) / 100,
      rationale: `Non-autoregressive decision head evaluated ${candidates.length} options with margin +${Math.round(layaResult.margin * 100)}%`,
    });

    // 2. Model B: MiniLM-L6-v2 Semantic Router (Embedding Cosine Similarity)
    let minilmWinner = candidates[0];
    let minilmMaxSim = 0.5;
    let minilmVoted = false;

    try {
      const textsToEmbed = [userGoal, ...candidates.map((c) => `${c.label} ${c.description}`)];
      const embeddings = await compactEngine.embed(textsToEmbed);
      const goalVec = embeddings[0];

      let bestScore = -1;
      let bestIdx = 0;

      for (let i = 1; i < embeddings.length; i++) {
        const sim = this.cosineSimilarity(goalVec, embeddings[i]);
        if (sim > bestScore) {
          bestScore = sim;
          bestIdx = i - 1;
        }
      }

      minilmWinner = candidates[bestIdx] || candidates[0];
      minilmMaxSim = Math.max(0.1, Math.min(0.99, bestScore));

      modelVotes.push({
        modelName: "MiniLM-L6-v2 Router",
        role: "semantic_vector",
        selectedChoice: minilmWinner.label,
        confidence: Math.round(minilmMaxSim * 100) / 100,
        rationale: `Semantic vector alignment cosine similarity: ${(minilmMaxSim * 100).toFixed(1)}%`,
      });
      modelsUsed.push("MiniLM-L6-v2 Router");
      minilmVoted = true;
    } catch {
      // The embedding model is not loaded: no vote from it. (An earlier version voted for the first candidate here.)
    }

    // 3. Model C: Gemini Nano, only if it is ready and gives a valid pick. Without it there is no third vote.
    // (An earlier version added a "System 2 Verifier" vote that copied Laya's pick, so the models seemed to agree.)
    let system2Winner = candidates[0];
    const system2Conf = 0.88;
    let system2Voted = false;
    const nanoAvail = await GeminiNanoEngine.checkAvailability();
    if (nanoAvail.status === "readily") {
      try {
        const candidateSummary = candidates.map((c, i) => `[${i + 1}] ${c.label} (${c.description})`).join("\n");
        const prompt = `User Goal: "${userGoal}"\nOptions:\n${candidateSummary}\nWhich single number [1..${candidates.length}] best accomplishes this goal? Output only the number.`;
        const res = await nanoEngine.promptRaw(prompt);
        const match = res.match(/\d+/);
        if (match) {
          const pickedIdx = parseInt(match[0], 10) - 1;
          if (pickedIdx >= 0 && pickedIdx < candidates.length) {
            system2Winner = candidates[pickedIdx];
            system2Voted = true;
          }
        }
      } catch {
        // No vote from Nano this time.
      }
    }
    if (system2Voted) {
      modelsUsed.push("Gemini Nano (System 2)");
      modelVotes.push({
        modelName: "Gemini Nano",
        role: "system2_verifier",
        selectedChoice: system2Winner.label,
        confidence: system2Conf,
        rationale: `Gemini Nano picked "${system2Winner.label}" from ${candidates.length} options`,
      });
    }

    // 4. Compute Ensemble Consensus & Distribution
    const candidateScoreMap: Map<string, { totalWeight: number; candidate: CandidateAction }> = new Map();
    candidates.forEach((c) => candidateScoreMap.set(c.label, { totalWeight: 0, candidate: c }));

    // Weights: Laya (0.45) + MiniLM (0.35) + System2 (0.20)
    const layaEntry = candidateScoreMap.get(layaChoiceWinner.label);
    if (layaEntry) layaEntry.totalWeight += layaResult.confidence * 0.45;

    if (minilmVoted) {
      const minilmEntry = candidateScoreMap.get(minilmWinner.label);
      if (minilmEntry) minilmEntry.totalWeight += minilmMaxSim * 0.35;
    }

    if (system2Voted) {
      const sys2Entry = candidateScoreMap.get(system2Winner.label);
      if (sys2Entry) sys2Entry.totalWeight += system2Conf * 0.2;
    }

    const alternatives: DecisionAlternative[] = Array.from(candidateScoreMap.entries())
      .map(([label, val]) => ({
        label,
        score: Math.min(0.99, Math.max(0.05, Math.round(val.totalWeight * 100) / 100)),
        actionPayload: val.candidate.actionPayload,
      }))
      .sort((a, b) => b.score - a.score);

    const winner = alternatives[0];
    if (winner) winner.isWinner = true;

    const runnerUp = alternatives[1];
    const margin = runnerUp ? Math.round((winner.score - runnerUp.score) * 100) / 100 : winner.score;

    // Agreement ratio across models
    const agreementCount = modelVotes.filter((v) => v.selectedChoice === winner.label).length;
    const agreementRatio = Math.round((agreementCount / modelVotes.length) * 100) / 100;

    const consensus: EnsembleConsensus = {
      modelsUsed,
      votes: modelVotes,
      consensusWinner: winner.label,
      consensusConfidence: winner.score,
      agreementRatio,
      margin,
    };

    // 5. Live lookup of the chosen target. It reports what was found and nothing else.
    const winningCandidate = candidates.find((c) => c.label === winner.label);
    let measured: DecisionTrace["measured"] = undefined;
    if (winningCandidate?.targetSelector && typeof document !== "undefined") {
      const el = smartQuerySelector(winningCandidate.targetSelector);
      const isFound = Boolean(el);
      let isVisible = false;
      if (el) {
        const rect = el.getBoundingClientRect();
        isVisible = rect.width > 0 && rect.height > 0;
      }
      measured = [targetFact(isFound, isVisible, winningCandidate.targetSelector)];
    }

    const durationMs = Math.round(performance.now() - t0);

    return {
      type: "ensemble_consensus",
      title: `Ensemble of ${modelVotes.length} models (${agreementCount} agreed on the pick)`,
      selectedOption: winner.label,
      confidence: winner.score,
      margin,
      latencyMs: durationMs,
      engineUsed: `Ensemble: ${modelsUsed.length} on-device models`,
      distribution: alternatives,
      needsClarification: winner.score < 0.65 || margin < 0.12,
      primitive: "choice",
      measured,
      ensemble: consensus,
      executableAction: winningCandidate?.actionPayload,
      explanation: `Pool consensus across ${modelsUsed.join(", ")}. Winner "${winner.label}" got an agreement score of ${(winner.score * 100).toFixed(0)}% (a ranking score, not a probability). Took ${durationMs}ms.`,
    };
  }

  private cosineSimilarity(a: Float32Array, b: Float32Array): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
  }

  private createEmptyTrace(goal: string): DecisionTrace {
    return {
      type: "ensemble_consensus",
      title: "Decision Gate",
      selectedOption: goal,
      confidence: 0.75,
      explanation: "Single intent passed to execution loop.",
    };
  }
}

export const ensembleDecisionEngine = new EnsembleDecisionEngine();
