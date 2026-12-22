/**
 * Progressive Escalation Architecture Manager
 *
 * Tiers:
 * - Tier 0: Chrome Gemini Nano (window.ai.languageModel) — 0 MB download
 * - Tier 1: Transformers.js Router (Xenova/all-MiniLM-L6-v2) — ~15-20 MB download
 * - Tier 2: SmolLM2-135M-Instruct (Q4 ONNX via WebGPU) — ~80 MB lazy-loaded
 * - Tier 3: Gemma 2 2B via WebLLM (q4f16) — about 1.5 GB
 */
import { stripFillers } from "./speechNormalize.ts";
import { countFact } from "./decisionFacts.ts";
import { evaluateSafeExpression } from "./safeExpression";
import { hasModelConsent } from "./permissions";
import { TIER_MODEL } from "./modelRegistry";
import { GeminiNanoEngine } from "./geminiNanoEngine";
import { CompactEngine } from "./compactEngine";
import { Gemma4Engine } from "./engine";
import { LayaDecisionEngine, layaDecisionEngine } from "./layaEngine";
import { VegaDecisionEngine, vegaDecisionEngine } from "./vegaEngine";
import { backgroundDownloader } from "./backgroundDownloader";
import { ToolDefinition, EngineChatResponse, ModelTier, TierInfo, DEFAULT_BROWSER_TOOLS, DecisionTrace, UISpec } from "./types";
import { smartQuerySelector, getCleanElementSelector, spotlightElement, smoothScrollTo, isWidgetElement } from "./domUtils";
import { ActionDispatcher } from "./actionDispatcher";
import { CoreferenceResolver } from "./coreferenceResolver";
import { OnScreenPerception } from "./onScreenPerception";
import { isPageQuestion } from "./pageAnswer";
import { answerOnPage } from "./pageAnswerDom";
export { ModelTier };
export type { TierInfo };

export const TIER_METADATA: Record<ModelTier, TierInfo> = {
  [ModelTier.TIER_1_5_LAYA_DECISION]: {
    tier: ModelTier.TIER_1_5_LAYA_DECISION,
    name: "⚡ Instant Actions & Workflows",
    size: "No download",
    description: "Keyword reflex (no model)",
    badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
    specialty: "Instant 1-click page navigation, button clicks, theme toggling, and multi-step workflow automations",
    speedProfile: "No download",
    bestFor: "Navigation, UI Clicks, Tours, Workflows",
    isRecommended: true,
  },
  [ModelTier.TIER_0_GEMINI_NANO]: {
    tier: ModelTier.TIER_0_GEMINI_NANO,
    name: "💬 On-Device Page Q&A",
    size: "Built into Chrome",
    description: "Built-in Conversational Assistant",
    badgeColor: "bg-blue-500/20 text-blue-300 border-blue-500/40",
    specialty: "Zero-download conversational questions, instant page summaries, and direct explanations",
    speedProfile: "Built into Chrome",
    bestFor: "Content Q&A, FAQ, Summaries",
  },
  [ModelTier.TIER_1_MINILM_ROUTER]: {
    tier: ModelTier.TIER_1_MINILM_ROUTER,
    name: "🔍 Semantic Search & Indexing",
    size: "23 MB",
    description: "Dense Vector Embedding Engine",
    badgeColor: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    specialty: "Deep semantic vector retrieval across extensive catalogs, documentation, and technical jargon",
    speedProfile: "23 MB",
    bestFor: "Topic Search, Jargon, Catalog Lookup",
  },
  [ModelTier.TIER_2_SMOLLM_GENERATIVE]: {
    tier: ModelTier.TIER_2_SMOLLM_GENERATIVE,
    name: "🧠 Local Reasoning & Drafting",
    size: "182 MB",
    description: "Compact Offline Generative LLM",
    badgeColor: "bg-purple-500/20 text-purple-300 border-purple-500/40",
    specialty: "Offline form completion, multi-field message drafting, and structured logical deduction",
    speedProfile: "182 MB",
    bestFor: "Drafting Inquiries, Multi-Step Logic",
  },
  [ModelTier.TIER_3_GEMMA4_E2B]: {
    tier: ModelTier.TIER_3_GEMMA4_E2B,
    name: "🚀 Deep Analysis & Complex Code",
    size: "1.5 GB",
    description: "Gemma 2 2B via WebLLM (WebGPU)",
    badgeColor: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    specialty: "Complex cross-page planning, code synthesis, mathematical analysis, and open-ended tasks",
    speedProfile: "1.5 GB",
    bestFor: "Code Generation, Math, Deep Planning",
  },
};

export interface ModelProgressInfo {
  active: boolean;
  tier: ModelTier;
  modelName: string;
  size: string;
  text: string;
  percent: number;
}

/** "x3", "3 times", "twice", "three times" -> 3/2/3; defaults to 1. Capped at 20. */
function parseRepeatCount(query: string): number {
  const digits = query.match(/(?:x|×|\btimes\b)\s*(\d+)|\b(\d+)\s*(?:x|×|times)/i);
  if (digits) return Math.min(20, parseInt(digits[1] || digits[2], 10));
  const words: Record<string, number> = { once: 1, twice: 2, thrice: 3 };
  const single = query.toLowerCase().match(/\b(once|twice|thrice)\b/);
  if (single) return words[single[1]];
  const numberWords = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const spelled = query.toLowerCase().match(/\b(two|three|four|five|six|seven|eight|nine|ten)\s+times\b/);
  if (spelled) return numberWords.indexOf(spelled[1]) + 2;
  return 1;
}

export class EscalationManager {
  public currentTier: ModelTier = ModelTier.TIER_1_5_LAYA_DECISION;
  private tools: ToolDefinition[] = [];
  private systemPrompt?: string;

  public nanoSupported: boolean = false;
  public nanoDiagnostic: string = "";
  public lastDecisionTrace: DecisionTrace | null = null;
  public lastUiSpecs: UISpec[] | null = null;

  // Active tier engines
  private nanoEngine?: GeminiNanoEngine;
  private compactEngine?: CompactEngine;
  public readonly layaEngine: LayaDecisionEngine = layaDecisionEngine;
  public readonly vegaEngine: VegaDecisionEngine = vegaDecisionEngine;
  private gemmaEngine?: Gemma4Engine;

  private onTierChange?: (newTier: TierInfo) => void;
  private onEscalationNotice?: (message: string) => void;
  private onProgress?: (info: ModelProgressInfo) => void;

  constructor(options: {
    tools: ToolDefinition[];
    systemPrompt?: string;
    onTierChange?: (newTier: TierInfo) => void;
    onEscalationNotice?: (message: string) => void;
    onProgress?: (info: ModelProgressInfo) => void;
  }) {
    this.tools = options.tools && options.tools.length > 0 ? options.tools : DEFAULT_BROWSER_TOOLS;
    this.systemPrompt = options.systemPrompt;
    this.onTierChange = options.onTierChange;
    this.onEscalationNotice = options.onEscalationNotice;
    this.onProgress = options.onProgress;

    // Start background prefetching only after 12s after page load and ONLY if explicit user consent is stored
    try {
      if (typeof window !== "undefined" && (hasModelConsent("minilm") || hasModelConsent("smollm2"))) {
        backgroundDownloader.startIdlePrefetch(12000);
      }
    } catch {}
  }

  get currentTierInfo(): TierInfo {
    return TIER_METADATA[this.currentTier];
  }

  /**
   * Initialize starting tier.
   * Checks Chrome Gemini Nano first. If not enabled in chrome://flags,
   * stores diagnostic and uses Tier 1 MiniLM Router (~15MB).
   */
  async init(): Promise<void> {
    const diag = await GeminiNanoEngine.checkAvailability();
    this.nanoSupported = diag.status === "readily" || diag.status === "downloadable" || diag.status === "downloading";
    this.nanoDiagnostic = diag.detail;

    // Only a model that is already on this device starts here. A download starts only from the Smart mode button
    // (the user's click is the consent), never from this automatic start.
    if (diag.status === "readily") {
      const nano = new GeminiNanoEngine();
      const ready = await nano.init(this.systemPrompt, this.tools);
      if (ready) {
        this.nanoEngine = nano;
        this.currentTier = ModelTier.TIER_0_GEMINI_NANO;
        this.onTierChange?.(this.currentTierInfo);
        return;
      }
    }

    // Chrome Gemini Nano flag is not enabled or hardware check failed
    const hasPermission = typeof window !== "undefined" && hasModelConsent("minilm");

    if (hasPermission) {
      console.info(`ℹ️ Gemini Nano: ${this.nanoDiagnostic}. Starting at Tier 1 MiniLM Router.`);
      await this.setTier(ModelTier.TIER_1_MINILM_ROUTER);
    } else {
      console.info(`ℹ️ Gemini Nano: ${this.nanoDiagnostic}. Starting at 0MB Reflex & In-DOM Navigation Tier.`);
      this.currentTier = ModelTier.TIER_1_5_LAYA_DECISION;
      this.onTierChange?.(this.currentTierInfo);
    }
  }

  public async setTier(tier: ModelTier): Promise<void> {
    // Each model needs its own consent (see permissions.ts); without it nothing is fetched and the tier stays put.
    const required = TIER_MODEL[tier];
    if (required && !hasModelConsent(required)) {
      throw new Error(`Permission needed to download ${required}`);
    }
    this.currentTier = tier;
    this.onTierChange?.(this.currentTierInfo);
    const meta = TIER_METADATA[tier];

    this.onProgress?.({
      active: true,
      tier,
      modelName: meta.name,
      size: meta.size,
      text: `Initializing ${meta.name} (${meta.size})...`,
      percent: 10,
    });

    try {
      if (tier === ModelTier.TIER_0_GEMINI_NANO) {
        if (!this.nanoEngine) {
          const nano = new GeminiNanoEngine();
          this.onProgress?.({
            active: true,
            tier,
            modelName: meta.name,
            size: meta.size,
            text: "Connecting to Chrome Built-in Prompt API...",
            percent: 50,
          });
          await nano.init(this.systemPrompt, this.tools);
          this.nanoEngine = nano;
        }
      } else if (tier === ModelTier.TIER_1_MINILM_ROUTER) {
        if (!this.compactEngine) {
          this.compactEngine = new CompactEngine();
        }
        await this.compactEngine.initEmbedder((info) => {
          this.onProgress?.({
            active: true,
            tier,
            modelName: meta.name,
            size: meta.size,
            text: info.text,
            percent: Math.round(info.progress * 100),
          });
        });
      } else if (tier === ModelTier.TIER_1_5_LAYA_DECISION) {
        if (!this.compactEngine) {
          this.compactEngine = new CompactEngine();
        }
        await this.compactEngine.initEmbedder((info) => {
          const ratio = info.progress > 1 ? info.progress / 100 : info.progress;
          const pct = Math.min(50, Math.max(0, Math.round(ratio * 50)));
          this.onProgress?.({
            active: true,
            tier,
            modelName: meta.name,
            size: meta.size,
            text: `[1/2] ${info.text}`,
            percent: pct,
          });
        });
        // Vega Heuristic Scorer is primary decision engine; Laya is kept as secondary load
        this.onProgress?.({
          active: true,
          tier,
          modelName: meta.name,
          size: meta.size,
          text: `[2/2] Vega Keyword Scorer ready ⚡ (Laya kept as secondary load)`,
          percent: 95,
        });
      } else if (tier === ModelTier.TIER_2_SMOLLM_GENERATIVE) {
        if (!this.compactEngine) {
          this.compactEngine = new CompactEngine();
        }
        await this.compactEngine.initEmbedder();
        await this.compactEngine.loadGenerator((info) => {
          const ratio = info.progress > 1 ? info.progress / 100 : info.progress;
          const pct = Math.min(100, Math.max(0, Math.round(ratio * 100)));
          this.onProgress?.({
            active: true,
            tier,
            modelName: meta.name,
            size: meta.size,
            text: info.text,
            percent: pct,
          });
        });
      } else if (tier === ModelTier.TIER_3_GEMMA4_E2B) {
        if (!this.gemmaEngine) {
          this.gemmaEngine = new Gemma4Engine(undefined, {
            onLoadProgress: (p) => {
              const pRaw = p.progress || 0;
              const ratio = pRaw > 1 ? pRaw / 100 : pRaw;
              const pct = Math.min(100, Math.max(0, Math.round(ratio * 100)));
              this.onProgress?.({
                active: true,
                tier,
                modelName: meta.name,
                size: meta.size,
                text: p.text || "Downloading WebGPU shader weights...",
                percent: pct,
              });
            },
          });
          await this.gemmaEngine.load();
        }
      }

      this.onProgress?.({
        active: false,
        tier,
        modelName: meta.name,
        size: meta.size,
        text: `${meta.name} ready ⚡`,
        percent: 100,
      });
    } catch (err) {
      this.onProgress?.({
        active: false,
        tier,
        modelName: meta.name,
        size: meta.size,
        text: err instanceof Error ? err.message : "Error loading model",
        percent: 0,
      });
      throw err;
    }
  }

  /**
   * Explicit Escalation triggered by user negative feedback or tool failure.
   */
  async escalate(reason: string = "User requested a more capable model"): Promise<string> {
    const nextTier = Math.min(this.currentTier + 1, ModelTier.TIER_3_GEMMA4_E2B) as ModelTier;

    if (nextTier === this.currentTier) {
      return "Already at the highest local model tier (Gemma 2 2B).";
    }

    const nextInfo = TIER_METADATA[nextTier];
    const needed = TIER_MODEL[nextTier];
    if (needed && !hasModelConsent(needed)) {
      const ask = `A more capable model (**${nextInfo.name}**, ${nextInfo.size} download) could help here. Pick it from the model menu to download it; nothing is downloaded without your OK.`;
      this.onEscalationNotice?.(ask);
      return ask;
    }
    const notice = `I understand this didn't meet your expectations (${reason}). I am escalating this conversation to **${nextInfo.name}** (${nextInfo.size})...`;
    this.onEscalationNotice?.(notice);

    await this.setTier(nextTier);
    return notice;
  }

  /**
   * Run chat through currently active tier.
   */
  async chat(messages: Array<{ role: string; content?: string }>): Promise<EngineChatResponse> {
    const lastUserQuery = [...messages].reverse().find(m => m.role === "user")?.content || "";

    // Tier 0: Gemini Nano
    if (this.currentTier === ModelTier.TIER_0_GEMINI_NANO && this.nanoEngine) {
      try {
        const res = await this.nanoEngine.chat(lastUserQuery);
        if (!res.content && (!res.tool_calls || res.tool_calls.length === 0)) {
          await this.escalate("Gemini Nano returned empty response");
          return await this.chat(messages);
        }
        return res;
      } catch (err: any) {
        console.warn("Tier 0 error, auto-escalating to Tier 1:", err);
        await this.escalate("Gemini Nano execution failed");
        return await this.chat(messages);
      }
    }

    // Tier 1: MiniLM Router (15 MB) - Grounded Extractive Retrieval over DOM
    if (this.currentTier === ModelTier.TIER_1_MINILM_ROUTER && this.compactEngine) {
      try {
        const { answerFromPage } = await import("./pageQA");
        const res = await answerFromPage(lastUserQuery, this.compactEngine);
        return { content: res.text };
      } catch (err: any) {
        console.warn("Tier 1 error, auto-escalating to Tier 1.5:", err);
        await this.escalate("Tier 1 tool routing uncertain");
        return await this.chat(messages);
      }
    }

    // Tier 1.5: Laya System 1 Decision Head + System 2 Chat Pair
    if (this.currentTier === ModelTier.TIER_1_5_LAYA_DECISION) {
      try {
        const { answerFromPage } = await import("./pageQA");
        const res = await answerFromPage(lastUserQuery, this.compactEngine);
        return {
          content: res.text
        };
      } catch (err: any) {
        console.warn("Tier 1.5 error, auto-escalating to Tier 2:", err);
        await this.escalate("Tier 1.5 Laya decision error");
        return await this.chat(messages);
      }
    }

    // Tier 2: SmolLM2-135M Generative (80 MB) - Grounded Generative Answering
    if (this.currentTier === ModelTier.TIER_2_SMOLLM_GENERATIVE && this.compactEngine) {
      try {
        const { answerWithGenerator } = await import("./pageQA");
        const res = await answerWithGenerator(lastUserQuery, this.compactEngine);
        return { content: res.text };
      } catch (err: any) {
        console.warn("Tier 2 SmolLM2 generation error:", err);
        return { content: `[SmolLM2-135M Error]: ${err.message}` };
      }
    }

    // Tier 3: Gemma 2 2B via WebLLM (about 1.5 GB)
    if (this.currentTier === ModelTier.TIER_3_GEMMA4_E2B) {
      if (this.gemmaEngine?.isLoaded) {
        try {
          const gemmaRes = await this.gemmaEngine.chat(messages as any, this.tools as any);
          const choice = gemmaRes.choices[0];
          return {
            content: choice?.message?.content || undefined,
            tool_calls: choice?.message?.tool_calls?.map((tc: any) => ({
              id: tc.id || `call_${Date.now()}`,
              type: "function",
              function: {
                name: tc.function.name,
                arguments: typeof tc.function.arguments === "string" ? tc.function.arguments : JSON.stringify(tc.function.arguments),
              },
            })),
          };
        } catch (err: any) {
          console.warn("Tier 3 Gemma 2 execution error:", err);
          return { content: `[Gemma 2 Error]: ${err.message}` };
        }
      }
      return {
        content: `[Gemma 2 2B]: Model weights are downloading into WebGPU (about 1.5 GB). Please wait for initialization.`,
      };
    }

    return {
      content: `No model tier currently active. Please select a model tier.`,
    };
  }

  /**
   * Direct text predictor for agent harness loops
   */
  async predictText(rawPrompt: string, messages?: Array<{ role: string; content: string }>): Promise<string> {
    // Extract root user intention vs environment observations
    let cleanQuery = rawPrompt;
    let hasObservation = false;
    let lastObservation = "";

    if (messages && messages.length > 0) {
      const userMsgs = messages.filter((m) => m.role === "user");
      let rootGoal = "";
      for (const m of userMsgs) {
        const goalMatch = m.content.match(/Task Goal(?: was)?:\s*["']([^"']+)["']/i);
        if (goalMatch && goalMatch[1]) {
          rootGoal = goalMatch[1];
          break;
        }
      }
      if (!rootGoal) {
        rootGoal = userMsgs[0]?.content || rawPrompt;
      }
      cleanQuery = rootGoal;

      // Check if harness has executed at least one tool
      const latestMsg = userMsgs[userMsgs.length - 1]?.content || "";
      if (latestMsg.includes("Tool Result") || latestMsg.includes("Observation:")) {
        hasObservation = true;
        lastObservation = latestMsg
          .replace(/^(?:Tool Result \([^)]+\)|Observation):\s*/i, "")
          .split("\n")[0]
          .trim();
      }
    }

    if (!hasObservation) {
      this.lastUiSpecs = null;
    }

    // Siri-Style Multi-Turn Coreference Resolution
    if (!hasObservation && messages && messages.length > 0 && CoreferenceResolver.hasAnaphora(cleanQuery)) {
      const historyTurns = messages.map((m) => ({ role: m.role, content: m.content }));
      const resolved = CoreferenceResolver.resolveAnaphora(cleanQuery, historyTurns);
      if (resolved.modified) {
        cleanQuery = resolved.resolvedQuery;
      }
    }

    // Siri-Style On-Screen Scene Understanding ("what's on my screen?")
    if (!hasObservation && OnScreenPerception.isScreenQuery(cleanQuery)) {
      const sceneSummary = OnScreenPerception.answerScreenQuery(cleanQuery);
      return JSON.stringify({ final: sceneSummary.naturalSummary });
    }

    // 1. Interactive Guided Site Tour & Human-Like Browsing
    const isSiteTourIntent = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      return (
        /\b(site\s+tour|website\s+tour|page\s+tour|tour\s+this\s+(?:website|site|page)|give\s+(?:me\s+)?a\s+tour|take\s+me\s+on\s+a\s+tour|show\s+me\s+around|walk\s+me\s+through|guide\s+me\s+through|start\s+tour)\b/i.test(lower) ||
        /\b(navigate\s+(?:the\s+)?website\s+like\s+a\s+human|browse\s+(?:the\s+)?website\s+like\s+a\s+human|human\s+browse|human\s+tour|navigate\s+like\s+a\s+human|browse\s+like\s+a\s+human|human\s+navigation|explore\s+website)\b/i.test(lower) ||
        /^(tour|site tour|guided tour)\b/i.test(lower)
      );
    };

    if (!hasObservation && isSiteTourIntent(cleanQuery)) {
      const { executeSiteTour } = await import("./siteTour");
      const tourResult = await executeSiteTour();
      this.lastDecisionTrace = {
        type: "system1_gate",
        title: "Autonomous Site Tour",
        selectedOption: `Guided Tour (${tourResult.stops.length} landmarks)`,
        confidence: 1.0,
        margin: 1.0,
        primitive: "choice",
        engineUsed: "Site Tour Engine (DOM Grounded)",
        distribution: [
          { label: "Autonomous Guided Tour", score: 1.0, isWinner: true },
        ],
        measured: [countFact("Landmarks found on the page", tourResult.stops.length)],
        explanation: `Mapped and spotlighted ${tourResult.stops.length} physical landmarks physically present in live DOM.`,
      };
      return JSON.stringify({
        final: tourResult.guideMarkdown,
        tool: "tour",
        args: { focus: tourResult.focusedStop?.id || "overview" },
      });
    }

    // 2. Direct Theme Mode Switch & Toggle Action (Strict Grammar Gate)
    const isThemeToggleIntent = (q: string): { isTheme: boolean; mode: "dark" | "light" | "toggle" } => {
      const lower = q.toLowerCase().trim();
      // Exclude OT networking, switch ports, VLANs, and configuration queries
      if (/\b(switch|toggle|change|set)\s+(?:port|vlan|ip|interface|config|subnet|gateway|profile|rule|setting|baud|duplex)/i.test(lower)) {
        return { isTheme: false, mode: "toggle" };
      }
      if (/\b(ports?|interfaces?|switch|vlan|firmware|update|day|schedule|status|telemetry)\b/i.test(lower) && !/\b(theme|appearance|dark\s*mode|light\s*mode)\b/i.test(lower)) {
        return { isTheme: false, mode: "toggle" };
      }

      // Explicit dark mode intent
      if (/\b(dark\s+theme|dark\s+mode|enable\s+dark|set\s+dark)\b/i.test(lower) || lower === "dark mode" || lower === "dark") {
        return { isTheme: true, mode: "dark" };
      }
      // Explicit light mode intent
      if (/\b(light\s+theme|light\s+mode|enable\s+light|set\s+light)\b/i.test(lower) || lower === "light mode" || lower === "light") {
        return { isTheme: true, mode: "light" };
      }
      // Explicit toggle intent
      if (
        /\b(?:toggle|switch|change|flip)\s+(?:the\s+)?(?:theme|mode|appearance|dark\/light)\b/i.test(lower) ||
        /\b(?:toggle\s+theme|switch\s+theme|change\s+theme)\b/i.test(lower) ||
        lower === "theme" ||
        lower === "toggle theme"
      ) {
        return { isTheme: true, mode: "toggle" };
      }
      return { isTheme: false, mode: "toggle" };
    };

    const themeCheck = isThemeToggleIntent(cleanQuery);
    if (!hasObservation && themeCheck.isTheme) {
      const currentTheme =
        document.documentElement.getAttribute("data-theme") ||
        (document.body.classList.contains("dark") ? "dark" : "light");

      const targetTheme: "dark" | "light" =
        themeCheck.mode === "dark"
          ? "dark"
          : themeCheck.mode === "light"
          ? "light"
          : currentTheme === "dark"
          ? "light"
          : "dark";

      let resolvedTheme: "dark" | "light" = targetTheme;
      const themeBtn = smartQuerySelector(
        "button[aria-label*='theme' i], [aria-label*='theme' i], [aria-label*='dark mode' i], [aria-label*='light mode' i], [title*='theme' i], [title*='dark' i], [class*='theme-toggle' i], [class*='dark-mode' i], [id*='theme' i]"
      );

      if (themeCheck.mode === "toggle") {
        if (themeBtn) {
          spotlightElement(themeBtn, "Theme Toggle");
          try { (themeBtn as HTMLElement).click(); } catch {}
          resolvedTheme = (document.documentElement.getAttribute("data-theme") || (document.body.classList.contains("dark") ? "dark" : "light")) as "dark" | "light";
        } else if (typeof (window as any).toggleTheme === "function") {
          (window as any).toggleTheme();
          resolvedTheme = (document.documentElement.getAttribute("data-theme") || (document.body.classList.contains("dark") ? "dark" : "light")) as "dark" | "light";
        } else if (typeof (window as any).setTheme === "function") {
          (window as any).setTheme(targetTheme);
          resolvedTheme = targetTheme;
        } else {
          document.documentElement.setAttribute("data-theme", targetTheme);
          document.body.setAttribute("data-theme", targetTheme);
          document.documentElement.classList.toggle("dark", targetTheme === "dark");
          document.body.classList.toggle("dark", targetTheme === "dark");
          try { localStorage.setItem("theme", targetTheme); } catch {}
          resolvedTheme = targetTheme;
        }
      } else {
        if (typeof (window as any).setTheme === "function") {
          (window as any).setTheme(targetTheme);
          resolvedTheme = targetTheme;
        } else {
          if (currentTheme !== targetTheme && themeBtn) {
            spotlightElement(themeBtn, `Theme: ${targetTheme}`);
            try { (themeBtn as HTMLElement).click(); } catch {}
          }
          document.documentElement.setAttribute("data-theme", targetTheme);
          document.body.setAttribute("data-theme", targetTheme);
          document.documentElement.classList.toggle("dark", targetTheme === "dark");
          document.body.classList.toggle("dark", targetTheme === "dark");
          try { localStorage.setItem("theme", targetTheme); } catch {}
          resolvedTheme = targetTheme;
        }
      }

      const cleanSel = themeBtn ? getCleanElementSelector(themeBtn) : "html[data-theme]";
      this.lastDecisionTrace = {
        type: "system1_gate",
        title: "Theme Mode Switch",
        selectedOption: `Theme switched to ${resolvedTheme} mode`,
        confidence: 1.0,
        margin: 1.0,
        primitive: "choice",
        engineUsed: "Rule: theme-toggle",
        distribution: [
          { label: `Switch to ${resolvedTheme}`, score: 1.0, isWinner: true },
        ],
        measured: [{ label: "Theme set to", value: resolvedTheme }],
        explanation: `Theme switched to ${resolvedTheme} mode via deterministic theme grammar rule.`,
      };
      return JSON.stringify({
        final: `🎨 Successfully set the application theme to **${resolvedTheme}** mode!`,
        tool: "click",
        args: { selector: cleanSel, targetTheme: resolvedTheme },
      });
    }

    // 2.5 Strict Viewport Scrolling Actions
    const isScrollIntent = (q: string): { isScroll: boolean; direction: "down" | "up" | "top" | "bottom" } => {
      const lower = q.toLowerCase().trim();
      // Exclude OT queries asking about ports, status, metrics, interfaces, or tables (e.g. "top 5 ports", "down interfaces")
      if (/\b(ports?|interfaces?|switch|vlan|status|errors?|packets?|devices?|nodes?|logs?|counters?)\b/i.test(lower)) {
        return { isScroll: false, direction: "down" };
      }
      if (/^(?:(?:please\s+)?scroll\s+down|page\s+down)$/i.test(lower) || /^(?:please\s+)?scroll\s+down\b/i.test(lower)) return { isScroll: true, direction: "down" };
      if (/^(?:(?:please\s+)?scroll\s+up|page\s+up)$/i.test(lower) || /^(?:please\s+)?scroll\s+up\b/i.test(lower)) return { isScroll: true, direction: "up" };
      if (/^(?:(?:please\s+)?scroll\s+to\s+(?:the\s+)?top|scroll\s+top)$/i.test(lower) || /^(?:please\s+)?scroll\s+to\s+(?:the\s+)?top\b/i.test(lower)) return { isScroll: true, direction: "top" };
      if (/^(?:(?:please\s+)?scroll\s+to\s+(?:the\s+)?bottom|scroll\s+bottom)$/i.test(lower) || /^(?:please\s+)?scroll\s+to\s+(?:the\s+)?bottom\b/i.test(lower)) return { isScroll: true, direction: "bottom" };
      return { isScroll: false, direction: "down" };
    };

    const scrollCheck = isScrollIntent(cleanQuery);
    if (!hasObservation && scrollCheck.isScroll) {
      const currentScroll = typeof window !== "undefined" ? window.scrollY : 0;
      let targetY = currentScroll;
      let label = "";

      if (scrollCheck.direction === "down") {
        targetY = currentScroll + 550;
        label = "Scrolled viewport down (+550px)";
      } else if (scrollCheck.direction === "up") {
        targetY = Math.max(0, currentScroll - 550);
        label = "Scrolled viewport up (-550px)";
      } else if (scrollCheck.direction === "top") {
        targetY = 0;
        label = "Scrolled to top of page";
      } else if (scrollCheck.direction === "bottom") {
        targetY = typeof document !== "undefined" ? document.body.scrollHeight : 5000;
        label = "Scrolled to bottom of page";
      }

      smoothScrollTo(targetY);

      this.lastDecisionTrace = {
        type: "system1_gate",
        title: "Viewport Smooth Scroll",
        selectedOption: label,
        confidence: 1.0,
        margin: 1.0,
        primitive: "choice",
        engineUsed: "Rule: viewport-scroll",
        distribution: [{ label, score: 1.0, isWinner: true }],
        explanation: `Dispatched native smooth scroll to ${Math.round(targetY)}px via deterministic scroll grammar rule.`,
      };

      return JSON.stringify({
        final: `✓ **${label}** (scrollY: ${Math.round(currentScroll)}px ➔ ${Math.round(targetY)}px).`,
        tool: "scroll",
        args: { position: targetY },
      });
    }

    // 2.55 Safe File Download & Document Action Gate
    const isDownloadIntent = (q: string): { isDownload: boolean; target: string } => {
      const lower = q.replace(/^[\p{Emoji}\p{Symbol}\s]+/u, "").toLowerCase().trim();
      // Safety exclude: OT configurations, hardware settings, device commits, status checks
      if (/\b(?:save|get|fetch|set|export)\s+(?:config|configuration|changes|settings|nvm|flash|switch|profile|rule|port|vlan|status|telemetry|counters?)\b/i.test(lower)) {
        return { isDownload: false, target: "" };
      }
      if (/^(?:how|why|what|when|where|who)\b/i.test(lower)) {
        return { isDownload: false, target: "" };
      }
      // Require explicit download verb or file-export intent
      const match = lower.match(/^(?:download|export)\s+(?:the\s+|a\s+|an\s+|my\s+)?(.+)$/i) ||
                    lower.match(/^(.+?)\s+(?:download|pdf)$/i);
      if (match && match[1]) {
        const raw = match[1].trim();
        // Disallow configuration commands disguised as download
        if (!/\b(config|configuration|changes|switch|flash|nvm|port|status|rule|profile)\b/i.test(raw)) {
          return { isDownload: true, target: raw };
        }
      }
      if (/^(?:download|download\s+now)$/i.test(lower)) {
        return { isDownload: true, target: "file" };
      }
      if (/\b(?:download|export)\s+(?:the\s+|a\s+|an\s+|my\s+)?(resume|cv|pdf|file|paper|whitepaper|report|log|logs|audit\s+log|diagnostics|pcap|pcapng)\b/i.test(lower)) {
        const m = lower.match(/\b(?:download|export)\s+(?:the\s+|a\s+|an\s+|my\s+)?([a-z0-9_-]+)\b/i);
        return { isDownload: true, target: m ? m[1] : "document" };
      }
      return { isDownload: false, target: "" };
    };

    const downloadCheck = isDownloadIntent(cleanQuery);
    if (!hasObservation && downloadCheck.isDownload) {
      const targetLower = downloadCheck.target.toLowerCase();
      let downloadEl: HTMLElement | null = null;

      if (typeof document !== "undefined") {
        const targetClean = targetLower.replace(/[^a-z0-9_-]/g, "");

        // 1. Direct attribute matching on download or href
        if (targetClean.length >= 2) {
          downloadEl = smartQuerySelector(
            `a[download*='${targetClean}' i], a[href*='${targetClean}' i], [aria-label*='${targetClean}' i][download]`
          );
        }

        // 2. Scan dedicated download links and explicit download buttons only
        if (!downloadEl) {
          const candidates = Array.from(
            document.querySelectorAll("a[download], a[href*='.pdf' i], a[href*='resume' i], a[href*='cv' i], a[href*='download' i], button[aria-label*='download' i], button[title*='download' i], [role='button'][aria-label*='download' i]")
          ).filter((el) => !isWidgetElement(el)) as HTMLElement[];

          let bestScore = -1;
          for (const el of candidates) {
            const txt = (el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "").toLowerCase().trim();
            const href = (el.getAttribute("href") || "").toLowerCase();
            const dlAttr = (el.getAttribute("download") || "").toLowerCase();
            const hasDownloadAttr = el.hasAttribute("download");
            const isPdf = href.includes(".pdf");

            let score = 0;
            if (targetLower && (txt.includes(targetLower) || href.includes(targetLower) || dlAttr.includes(targetLower))) {
              score += 10;
            }
            if ((targetLower.includes("resume") || targetLower.includes("cv")) && (txt.includes("resume") || txt.includes("cv") || href.includes("resume") || href.includes("cv"))) {
              score += 10;
            }
            if (hasDownloadAttr) score += 5;
            if (isPdf) score += 4;
            if (txt.includes("download") || href.includes("download")) score += 3;

            if (score > bestScore && score > 0) {
              bestScore = score;
              downloadEl = el;
            }
          }
        }

        // 3. Fallback: explicit PDF or download link
        if (!downloadEl) {
          downloadEl = smartQuerySelector("a[download], a[href$='.pdf' i], a[href*='.pdf' i], a[href*='resume' i]");
        }
      }

      if (downloadEl) {
        spotlightElement(downloadEl, `Download: ${downloadCheck.target}`);

        // Dispatch human click and trigger download
        await ActionDispatcher.click(downloadEl);
        if (downloadEl instanceof HTMLAnchorElement && downloadEl.href) {
          try {
            downloadEl.click();
          } catch {}
        }

        const cleanSel = downloadEl.id ? `#${downloadEl.id}` : getCleanElementSelector(downloadEl);
        const fileName =
          downloadEl.getAttribute("download") ||
          (downloadEl as HTMLAnchorElement).href?.split("/").pop()?.split("?")[0] ||
          downloadEl.textContent?.trim() ||
          downloadCheck.target;

        this.lastDecisionTrace = {
          type: "system1_gate",
          title: `Download Action: ${fileName}`,
          selectedOption: `Trigger download for ${fileName}`,
          confidence: 1.0,
          margin: 1.0,
          primitive: "choice",
          engineUsed: "Rule: file-download",
          distribution: [
            { label: `Download ${fileName}`, score: 1.0, isWinner: true },
          ],
          measured: [{ label: "Download target found on the page", value: cleanSel, ok: true }, { label: "Click sent", value: "yes" }],
          explanation: `Dispatched direct download execution to '${cleanSel}' (${fileName}) via deterministic file download grammar.`,
        };

        return JSON.stringify({
          final: `📥 Triggered download for **${fileName}** (\`${cleanSel}\`). The file is downloading to your device or opening in a new tab.`,
          tool: "click",
          args: { selector: cleanSel, action: "download" },
        });
      } else {
        return JSON.stringify({
          final: `I searched the page for a downloadable **${downloadCheck.target || "file"}**, but could not find a matching download link or document button on this page.`,
        });
      }
    }

    // 2.55 OpenUI Dynamic Form Synthesis & Parameter Configuration
    const isFormIntent = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      return /\b(formulate\s+form|formulate|forms?|fields?|input\s+fields?|fill\s+form|configure\s+form|order\s+form|shipping\s+form)\b/i.test(lower);
    };

    if (!hasObservation && isFormIntent(cleanQuery) && typeof document !== "undefined") {
      const { scanPage } = await import("./pageFormExtractor");
      const scan = scanPage();
      if (scan.forms.length > 0) {
        const targetForm = scan.forms.find(f => cleanQuery.toLowerCase().includes(f.title.toLowerCase())) || scan.forms[0];
        if (targetForm && targetForm.fields.length > 0) {
          const formSpec: UISpec = {
            kind: "paramForm",
            id: `param_form_${Date.now()}`,
            title: `📝 Formulated: ${targetForm.title || "Page Form"}`,
            description: `Discovered ${targetForm.fields.length} interactive fields directly from the active page. You can adjust parameters below and click Apply:`,
            submitLabel: targetForm.submit ? `Submit (${targetForm.submit.label})` : "Apply to Page",
            fields: targetForm.fields.slice(0, 10).map((f) => ({
              name: f.label || f.selector,
              label: f.label || f.selector,
              type: f.kind === "select" ? "enum" : f.kind === "toggle" ? "boolean" : f.inputType === "number" ? "number" : "text",
              options: f.options ? f.options.map((o) => o.text || o.value) : undefined,
              defaultValue: f.value ?? "",
              ref: { selector: f.selector, label: f.label, role: f.kind },
              required: f.required,
            })),
          };
          this.lastUiSpecs = [formSpec];
          this.lastDecisionTrace = {
            type: "system1_gate",
            title: "OpenUI DIL: Live Form Synthesis",
            selectedOption: `Formulate ${targetForm.title}`,
            confidence: 1.0,
            margin: 1.0,
            primitive: "choice",
            engineUsed: "OpenUI DIL Engine (Live DOM)",
            distribution: [
              { label: `Formulate ${targetForm.title}`, score: 1.0, isWinner: true },
            ],
            measured: [countFact("Form fields found on the page", targetForm.fields.length)],
            explanation: `Synthesized live form into interactive OpenUI component directly from live DOM.`,
          };
          return JSON.stringify({
            final: `I dynamically scanned the page and formulated **${targetForm.title || "the page form"}** (${targetForm.fields.length} fields) into an interactive OpenUI component below. You can edit parameters directly and click **${targetForm.submit?.label || "Apply to Page"}**.`
          });
        }
      }
    }

    // 2.58 A question about the page gets the page's own words, not a jump to a section that shares a word with it.
    // Gemini Nano and Gemma answer questions themselves, so there only the jump is switched off.
    const pageQuestion = isPageQuestion(cleanQuery);
    const modelAnswers = this.currentTier === ModelTier.TIER_0_GEMINI_NANO || this.currentTier === ModelTier.TIER_3_GEMMA4_E2B;
    if (!hasObservation && pageQuestion && !modelAnswers) {
      const hit = answerOnPage(cleanQuery);
      if (hit) {
        if (hit.el instanceof HTMLElement) spotlightElement(hit.el, hit.heading || "Answer");
        this.lastDecisionTrace = {
          type: "system1_gate",
          title: "Answer from this page",
          selectedOption: hit.heading ? `Text under "${hit.heading}"` : "Text on this page",
          confidence: Math.min(1, Number(hit.score.toFixed(2))),
          primitive: "choice",
          engineUsed: "Page text (no model)",
          distribution: [{ label: hit.heading || "Page text", score: Math.min(1, Number(hit.score.toFixed(2))), isWinner: true }],
          explanation: "The answer is a quote from this page. The score is the share of your question's words that the quote or its heading covers.",
        };
        return JSON.stringify({ final: `${hit.text}${hit.heading && hit.heading !== hit.text ? `\n\n_From "${hit.heading}" on this page._` : ""}` });
      }
    }

    // 2.6 Universal Section Landmark Navigation (<15ms, 0 tokens)
    const isSectionNavIntent = (q: string): { isNav: boolean; sectionId: string; sectionName: string; directElement?: HTMLElement } => {
      // Clean leading emojis and symbols (📍, 💼, ⚡, 📬, 🛒, 💳, 📖, etc.)
      const cleaned = q.replace(/^[\p{Emoji}\p{Symbol}\s]+/u, "").toLowerCase().trim();
      const lower = cleaned;

      // Disqualify action verbs and multipliers from landmark section navigation
      if (/^(?:download|save|get|fetch|export|click|press|tap|submit|buy|add|put|insert|formulate|form|fields?|fill)\b/i.test(lower) || /(?:x|×|\btimes\b)\s*\d+|\b\d+\s*(?:x|×|times)/i.test(lower)) {
        return { isNav: false, sectionId: "", sectionName: "" };
      }

      const navPrefix = /^(?:go\s+to|goto|navigate(?:\s+to)?|scroll(?:\s+to)?|show(?:\s+me)?|take\s+me\s+to|view|visit|open|look\s+at|check(?:\s+out)?|see|explore|browse|jump\s+to)\s+(.+)$/i;
      const matchPrefix = lower.match(navPrefix);
      const targetQuery = (matchPrefix ? matchPrefix[1].trim() : lower).replace(/^(?:the|a|an)\s+/i, "");

      // 1. Universal Dynamic DOM Discovery (Primary Strategy: Adapts to ANY website)
      if (typeof document !== "undefined" && targetQuery.length >= 2) {
        // A. Direct ID match (e.g. #playground, #pricing, #benchmarks, #roi-calculator)
        const idEl = smartQuerySelector(`#${targetQuery}`) ||
                     (matchPrefix ? smartQuerySelector(`[id*='${targetQuery}' i]:not([data-g4-widget] *)`) : null) ||
                     smartQuerySelector(`section[id*='${targetQuery}' i], article[id*='${targetQuery}' i]`);
        const hText = !idEl ? "" : (/^H[1-6]$/.test(idEl.tagName) ? idEl : idEl.querySelector("h1, h2, h3, h4"))?.textContent?.trim() || idEl.getAttribute("aria-label") || idEl.id;
        // The lookup is fuzzy. Without a request to go somewhere, an element with no name is not a section.
        if (idEl && (hText || matchPrefix)) {
          return { isNav: true, sectionId: idEl.id || targetQuery, sectionName: hText || targetQuery, directElement: idEl };
        }

        // B. Navigation link search across nav / header (e.g. "Harness & Model", "Playground", "Pricing")
        const links = Array.from(document.querySelectorAll("nav a, header a, a[href*='#'], nav button, header button"))
          .filter(a => !isWidgetElement(a)) as HTMLElement[];
        for (const l of links) {
          const txt = (l.textContent || l.getAttribute("aria-label") || "").toLowerCase().trim();
          if (txt === targetQuery || (matchPrefix && txt && (txt.includes(targetQuery) || targetQuery.includes(txt)))) {
            const href = (l as HTMLAnchorElement).getAttribute("href") || "";
            if (href.startsWith("#") && href.length > 1) {
              const anchorEl = document.querySelector(href) as HTMLElement | null;
              if (anchorEl) {
                return { isNav: true, sectionId: anchorEl.id || href.slice(1), sectionName: l.textContent?.trim() || targetQuery, directElement: anchorEl };
              }
            }
            return { isNav: true, sectionId: l.id || `link_${targetQuery}`, sectionName: l.textContent?.trim() || targetQuery, directElement: l };
          }
        }

        // C. Heading search across document
        const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, [role='heading']"))
          .filter(h => !isWidgetElement(h)) as HTMLElement[];
        for (const h of headings) {
          const txt = (h.textContent || "").toLowerCase().trim();
          if (txt && (txt.includes(targetQuery) || targetQuery.includes(txt))) {
            const container = (h.closest("section, article, div[id], main > div") as HTMLElement) || h;
            return {
              isNav: true,
              sectionId: container.id || `heading_${targetQuery}`,
              sectionName: h.textContent?.trim() || targetQuery,
              directElement: container,
            };
          }
        }

        // D. Dynamic container heading & attribute match (Universal for ANY website)
        const containers = Array.from(document.querySelectorAll("section[id], article[id], div[id], [role='region'][id]"))
          .filter(c => !isWidgetElement(c)) as HTMLElement[];
        for (const c of containers) {
          const cId = c.id.toLowerCase();
          const aria = (c.getAttribute("aria-label") || "").toLowerCase();
          const heading = (c.querySelector("h1, h2, h3, h4")?.textContent || "").toLowerCase();
          if (cId.includes(targetQuery) || targetQuery.includes(cId) || aria.includes(targetQuery) || heading.includes(targetQuery)) {
            const hText = c.querySelector("h1, h2, h3, h4")?.textContent?.trim() || c.getAttribute("aria-label") || c.id;
            return { isNav: true, sectionId: c.id, sectionName: hText, directElement: c };
          }
        }
      }

      return { isNav: false, sectionId: "", sectionName: "" };
    };

    const navCheck = pageQuestion ? { isNav: false, sectionId: "", sectionName: "" } as ReturnType<typeof isSectionNavIntent> : isSectionNavIntent(cleanQuery);
    if (!hasObservation && navCheck.isNav && (navCheck.sectionId || navCheck.directElement)) {
      const el = navCheck.directElement || smartQuerySelector(`#${navCheck.sectionId}`) || smartQuerySelector(`[id*='${navCheck.sectionId}']`);
      if (el) {
        spotlightElement(el, navCheck.sectionName);
        const cleanSel = el.id ? `#${el.id}` : getCleanElementSelector(el);

        this.lastDecisionTrace = {
          type: "system1_gate",
          title: `Universal Navigation: ${navCheck.sectionName}`,
          selectedOption: `Navigate to ${navCheck.sectionName}`,
          confidence: 1.0,
          margin: 1.0,
          primitive: "choice",
          engineUsed: "DOM Motor Action (0 Tokens)",
          distribution: [
            { label: navCheck.sectionName, score: 1.0, isWinner: true },
          ],
          measured: [{ label: "Target found on the page", value: cleanSel, ok: true }],
          explanation: `Dispatched human-paced navigation to physical element '${cleanSel}' with 0 token overhead.`,
        };

        return JSON.stringify({
          final: `Here is **${navCheck.sectionName}**.`,
          tool: "scroll",
          args: { selector: cleanSel },
        });
      }
    }

    // 2.7 Universal Search Action (<15ms, 0 tokens)
    const isSearchIntent = (q: string): { isSearch: boolean; searchTerm: string } => {
      const match = q.match(/^(?:search(?:\s+for)?|find|look(?:\s+up)?|type(?:\s+.+)?\s+in(?:\s+to)?\s+search)\s+["']?([^"']+)["']?$/i);
      if (match && match[1]) {
        return { isSearch: true, searchTerm: match[1].trim() };
      }
      return { isSearch: false, searchTerm: "" };
    };

    const searchAction = isSearchIntent(cleanQuery);
    if (!hasObservation && searchAction.isSearch && searchAction.searchTerm) {
      const searchInput = smartQuerySelector(
        "input[type='search'], input[name*='search' i], input[placeholder*='search' i], input[aria-label*='search' i], input[id*='search' i], input[class*='search' i]"
      ) as HTMLInputElement | null;

      if (searchInput) {
        spotlightElement(searchInput, `Search: "${searchAction.searchTerm}"`);
        await ActionDispatcher.type(searchInput, searchAction.searchTerm, { clearFirst: true, pressEnter: true });
        const cleanSel = getCleanElementSelector(searchInput);

        return JSON.stringify({
          final: `🔍 Typed **"${searchAction.searchTerm}"** into search (\`${cleanSel}\`) and dispatched query.`,
          tool: "type",
          args: { selector: cleanSel, value: searchAction.searchTerm },
        });
      }
    }

    // 3. Site Overview & Deep Exploration (Universal across all tiers, 0 token cost, instant execution)
    const isSiteOverviewIntent = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      return (
        /\b(what\s+is\s+this\s+(?:website|page|site|app)|tell\s+me\s+about\s+this\s+(?:website|page|site|app)|summarize\s+(?:this\s+)?(?:website|page|site|app)|overview\s+of\s+(?:this\s+)?(?:website|page|site|app)|explore\s+(?:this\s+)?(?:website|page|site|app)|what\s+can\s+i\s+do\s+here|site\s*map|sitemap)\b/i.test(lower) ||
        /^(what\s+is\s+this|what's\s+this\s+site|about\s+this\s+site|site\s+overview|explore\s+site|explore\s+page)\b/i.test(lower)
      );
    };

    if (!hasObservation && isSiteOverviewIntent(cleanQuery)) {
      const { generateSiteOverview } = await import("./pageContext");
      return JSON.stringify({ final: generateSiteOverview() });
    }

    // 2. Engram-Based Associative Pattern Recall (Pattern completion from partial cues)
    const isRecallIntent = (q: string): { isMatch: boolean; cue: string } => {
      const lower = q.trim();
      const match = lower.match(
        /^(?:help\s+me\s+remember|remember|recall|where\s+is|where's|find|locate|take\s+me\s+to|jump\s+to|navigate\s+to)\s+["']?([^"']+)["']?\??$/i
      );
      if (match && match[1]) {
        return { isMatch: true, cue: match[1].trim() };
      }
      return { isMatch: false, cue: "" };
    };

    const recall = isRecallIntent(cleanQuery);
    if (!hasObservation && recall.isMatch && recall.cue) {
      const { associativeRecall, teleportToEngram } = await import("./engramNavigator");
      const recallResult = await associativeRecall(recall.cue, this.compactEngine);
      if (recallResult.matchedNode) {
        teleportToEngram(recallResult.matchedNode);
        this.lastDecisionTrace = {
          type: "semantic_route",
          title: "Engram Associative Recall",
          selectedOption: `Reactivate: ${recallResult.matchedNode.title}`,
          confidence: Math.round(recallResult.confidence * 100) / 100,
          engineUsed: "Engram Memory Fabric",
          distribution: [
            { label: recallResult.matchedNode.title, score: recallResult.confidence, isWinner: true },
            { label: "Generic Site Navigation", score: 0.28, isWinner: false },
          ],
        };
        let response = `${recallResult.narrative}\n\n`;
        response += `📍 **Location Focused**: Scrolled and highlighted \`${recallResult.matchedNode.selector}\`.\n`;
        if (recallResult.matchedNode.description) {
          response += `> *${recallResult.matchedNode.description}*\n`;
        }
        if (recallResult.rankedNodes.length > 1) {
          const related = recallResult.rankedNodes
            .slice(1, 4)
            .map((n) => `• **${n.title}** (${n.category})`)
            .join("\n");
          response += `\n🔗 **Connected Engrams**:\n${related}`;
        }
        return JSON.stringify({ final: response });
      } else {
        return JSON.stringify({
          final:
            `🧠 **Associative Recall**: No active engrams responded to cue \`"${recall.cue}"\` on this page.\n\n` +
            `Even if this website lacks a navigation menu, you can open the **Nav Hub** tab in this widget to view all automatically mapped landmark sections, interactive controls, and 3D canvases.`,
        });
      }
    }

    // 3. Pure Arithmetic & Calculation Handling
    const mathMatch = cleanQuery.match(/(?:what\s+is\s+|calculate\s+|solve\s+)?([0-9.\s+\-*/()^%]+)(?:\?)?$/i);
    if (!hasObservation && mathMatch && mathMatch[1] && /[0-9]/.test(mathMatch[1]) && /[+\-*/%]/.test(mathMatch[1])) {
      try {
        const expr = mathMatch[1].replace(/\^/g, "**").trim();
        if (/^[\d\s+\-*/().%]+$/.test(expr)) {
          const result = evaluateSafeExpression(expr);
          return JSON.stringify({
            final: `${expr} = **${result}**`
          });
        }
      } catch {}
    }

    // 3. Conversational Intent Handling: Greetings & Capabilities
    const lowerQuery = cleanQuery.toLowerCase().trim();
    if (!hasObservation && /^(hi|hello|hey|greetings|good\s+(morning|afternoon|evening))\b/i.test(stripFillers(lowerQuery))) {
      return JSON.stringify({
        final: `Hello! I am EdgeOperator, your autonomous on-device web operator running locally in your browser. I can navigate this website, inspect page elements, answer questions about its content, calculate math formulas, and execute browser actions.`
      });
    }
    const isActionsInquiry = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      return (
        /\b(what\s+actions\s+can\s+you\s+perform|what\s+actions\s+can\s+i\s+(?:take|do)|what\s+actions\s+are\s+available|available\s+actions|what\s+can\s+you\s+do\s+(?:here|on\s+this\s+page)|what\s+can\s+i\s+do\s+(?:here|on\s+this\s+page)|what\s+features\s+can\s+i\s+use)\b/i.test(lower) ||
        /^(what\s+actions|actions\s+on\s+this\s+page|list\s+actions|what\s+can\s+you\s+do|what\s+can\s+i\s+do)\b/i.test(lower)
      );
    };

    if (!hasObservation && isActionsInquiry(cleanQuery)) {
      // Dynamically discover navigation links and sections on THIS website
      const pageSections: string[] = [];
      const hasTheme = typeof document !== "undefined" && Boolean(
        smartQuerySelector(
          "button[aria-label*='theme' i], [aria-label*='theme' i], [aria-label*='dark mode' i], [aria-label*='light mode' i], [title*='theme' i], [title*='dark' i], [class*='theme-toggle' i], [class*='dark-mode' i], [id*='theme' i]"
        )
      );
      if (typeof document !== "undefined") {
        const links = Array.from(document.querySelectorAll("nav a, header a, main section[id] h2, article[id] h2"))
          .map((el) => (el.textContent || el.getAttribute("aria-label") || "").trim())
          .filter((t) => t.length > 2 && t.length < 30);
        pageSections.push(...Array.from(new Set(links)).slice(0, 4));
      }

      const alternatives = [
        { label: "Site Tour", score: 0.98, isWinner: true },
        ...(hasTheme ? [{ label: "Toggle Theme", score: 0.88, isWinner: false }] : []),
        ...(pageSections[0] ? [{ label: `Go to ${pageSections[0]}`, score: 0.78, isWinner: false }] : []),
        { label: "Site Overview", score: 0.65, isWinner: false },
      ];

      this.lastDecisionTrace = {
        type: "system1_gate",
        title: "Capabilities Inventory",
        selectedOption: "Interactive Capabilities",
        confidence: 0.98,
        margin: 0.10,
        primitive: "choice",
        engineUsed: "Intent rules (no model)",
        distribution: alternatives.slice(0, 4),
        needsClarification: true, // Enables direct clickable steering pills!
        explanation: "Discovered active interactive capabilities and page anchors. Tap an option to steer the operator immediately.",
      };

      let actionsMarkdown = `Here are the interactive actions I can perform on this website:\n\n`;
      if (hasTheme) {
        actionsMarkdown += `• 🎨 **Theme Control**: Say *"toggle theme"* to switch between dark and light modes.\n`;
      }
      actionsMarkdown += `• 🗺️ **Guided Site Tour**: Say *"site tour"* to have me smoothly scroll and spotlight all key sections across the website.\n`;
      if (pageSections.length > 0) {
        actionsMarkdown += `• 🚀 **Instant Navigation**: Jump directly to page sections (e.g. ${pageSections.map(s => `*"go to ${s}"*`).join(", ")}).\n`;
      } else {
        actionsMarkdown += `• 🚀 **Instant Navigation**: Say *"scroll down"* or *"go to [section name]"* to navigate.\n`;
      }
      actionsMarkdown += `• 🎯 **DOM Element Control**: Click buttons, follow links, or fill form fields on screen.\n`;
      actionsMarkdown += `• 🧠 **Memory & Engrams**: Say *"where is [topic]"* or *"help me remember [feature]"* for associative pattern recall.\n`;
      actionsMarkdown += `• 🧮 **Math & Logic**: Compute arithmetic expressions locally (numbers, operators and Math functions; not arbitrary code).`;

      return JSON.stringify({ final: actionsMarkdown });
    }

    if (!hasObservation && /what\s+(can|do)\s+you\s+do|how\s+can\s+you\s+help|what\s+are\s+your\s+capabilities/i.test(lowerQuery)) {
      return JSON.stringify({
        final: `Here is what I can do locally in your browser:\n• **Page Navigation**: Say *"site tour"* or *"go to [section]"* to scroll and navigate.\n• **Content & Knowledge Q&A**: Ask questions about any topic, documentation, product, or data on this page.\n• **Element Inspection**: Inspect, click, or type into form fields on screen.\n• **Math & Logic**: Compute math expressions and algorithms.\n• **Privacy Guarantee**: 100% on-device execution with zero server data exfiltration.`
      });
    }


    // Helper to detect informational Q&A and knowledge queries
    const isQuestionOrInfoIntent = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      if (/^(click|press|tap|type|scroll|switch|toggle)\b/i.test(lower)) return false;
      if (/^(open|goto|go to|navigate to|visit)\b/i.test(lower) && !lower.includes("?")) return false;

      return (
        lower.includes("?") ||
        /^(who|what|where|when|why|how|which|whose|whom)\b/i.test(lower) ||
        /^(is|are|was|were|can|could|would|will|do|does|did|tell|explain|describe)\b/i.test(lower) ||
        /\b(who is|what is|where is|tell me about|explain|describe|what does|how does|what are|info on|details about|about)\b/i.test(lower)
      );
    };

    // Helper to detect action/navigation vs informational Q&A intent
    const isActionIntent = (q: string): boolean => {
      const lower = q.toLowerCase().trim();
      if (/(?:x|×|\btimes\b)\s*\d+|\b\d+\s*(?:x|×|times)/i.test(lower)) {
        return true;
      }
      if (isQuestionOrInfoIntent(q) && !/^(click|press|tap|scroll|type|switch|toggle|download|add|buy)\b/i.test(lower)) {
        return false;
      }
      return (
        /\b(open|click|go to|goto|navigate|visit|view|show|scroll|scroll to|press|switch to|select|take me to|find and click|tap|toggle|download|save|get|fetch|export|add|buy|put|insert|checkout)\b/i.test(lower)
      );
    };

    // Tier 0: Gemini Nano
    if (this.currentTier === ModelTier.TIER_0_GEMINI_NANO && this.nanoEngine) {
      try {
        const nanoStart = performance.now();
        const nanoRes = await this.nanoEngine.promptRaw(rawPrompt);
        const nanoMs = Math.round(performance.now() - nanoStart);
        const isAction = isActionIntent(cleanQuery);
        this.lastDecisionTrace = {
          type: "model_decision",
          title: "Gemini Nano Decision",
          selectedOption: isAction ? `Action: ${cleanQuery.slice(0, 30)}` : "Direct Response",
          confidence: 1.0,
          margin: 1.0,
          latencyMs: nanoMs,
          engineUsed: "Gemini Nano (0 MB On-Device)",
          distribution: [
            { label: cleanQuery.slice(0, 30), score: 1.0, isWinner: true },
          ],
        };
        return nanoRes;
      } catch (err) {
        console.warn("Gemini Nano harness prediction failed, cascading to Tier 1 MiniLM Router:", err);
        // Without MiniLM consent this throws; stay on the no-download reflex instead of fetching anything.
        await this.setTier(ModelTier.TIER_1_MINILM_ROUTER).catch(() => {});
      }
    }

    // Universal Map-Then-Navigate: extracts candidate interactive elements from ANY website
    const mapPageCandidates = (): Array<{ selector: string; role: string; text: string }> => {
      if (typeof document === "undefined") return [];

      // Query primary actionable interactive elements first
      const primaryQuery = "button, a, input, select, textarea, [role='button'], [tabindex='0']";
      const secondaryQuery = "nav li, header li, [onclick]";
      
      const elements = Array.from(
        document.querySelectorAll(`${primaryQuery}, ${secondaryQuery}`)
      ).filter(el => !el.closest?.("[data-g4-widget], .g4-widget-container, #gemma4-widget-root, #chat-widget, #g4-agent-spotlight")) as HTMLElement[];

      const candidates: Array<{ selector: string; role: string; text: string }> = [];
      const seenSelectors = new Set<string>();

      for (const el of elements) {
        if (candidates.length >= 24) break;
        const rect = el.getBoundingClientRect();
        // Skip hidden elements
        if (rect.width === 0 && rect.height === 0) continue;

        const tagName = el.tagName.toLowerCase();
        // If this is a container (like LI or generic element) that contains an interactive child, skip the container
        if ((tagName === "li" || tagName === "div" || tagName === "span") && el.querySelector("a, button, input, select")) {
          continue;
        }

        const isField = tagName === "input" || tagName === "select" || tagName === "textarea";
        const inputType = tagName === "input" ? ((el as HTMLInputElement).type || "text") : "";
        const role = el.getAttribute("role") || (inputType === "checkbox" || inputType === "radio" ? inputType : tagName);
        const squash = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();

        let text: string;
        if (isField) {
          // Fields are described by their own label, never by the section they sit in.
          const labelEl = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest("label");
          text = squash(
            labelEl?.textContent ||
              el.getAttribute("aria-label") ||
              (el as HTMLInputElement).placeholder ||
              el.getAttribute("name") ||
              el.id.replace(/[-_]/g, " ")
          ).slice(0, 60);
        } else {
          const rawText = squash(el.textContent || el.getAttribute("aria-label")).slice(0, 40);
          if (!rawText) continue;
          // Identical buttons ("Add to Cart" x3) differ only by their row, so use the nearest
          // ancestor that adds a short piece of text (e.g. "Mechanical Keyboard $129.99").
          let contextStr = "";
          let ancestor = el.parentElement;
          for (let depth = 0; ancestor && depth < 4; depth++, ancestor = ancestor.parentElement) {
            const extra = squash((ancestor.innerText || "").replace(el.innerText || "", " "));
            if (extra) {
              if (extra.length <= 80) contextStr = extra;
              break;
            }
          }
          if (!contextStr && el.id) contextStr = el.id.replace(/^btn[-_]|[-_]btn$/i, "").replace(/[-_]/g, " ");
          text = contextStr && !rawText.toLowerCase().includes(contextStr.toLowerCase())
            ? `${rawText} (${contextStr})`.slice(0, 90)
            : rawText;
        }
        if (!text && tagName !== "input") continue;

        const sel = getCleanElementSelector(el);

        if (!seenSelectors.has(sel)) {
          seenSelectors.add(sel);
          candidates.push({ selector: sel, role, text });
        }
      }
      return candidates;
    };


    // Tier 1: MiniLM Router (15 MB ONNX)
    if (this.currentTier === ModelTier.TIER_1_MINILM_ROUTER && this.compactEngine) {
      if (hasObservation) {
        // Multi-Step continuity: If previous step was a search observation and user wanted an action/navigation,
        // extract the first matching selector and click it
        if (isActionIntent(cleanQuery) && (lastObservation.includes('selector="') || lastObservation.includes("Found "))) {
          const selMatch = lastObservation.match(/selector="([^"]+)"/);
          if (selMatch && selMatch[1]) {
            return JSON.stringify({
              tool: "browse",
              args: { action: "click", selector: selMatch[1] },
            });
          }
        }
        // Check if primary action has already completed
        const hasCompletedPrimaryAction =
          lastObservation.includes("Successfully clicked") ||
          lastObservation.includes("Triggered download") ||
          lastObservation.includes("Successfully typed") ||
          lastObservation.startsWith("Here is **") ||
          lastObservation.includes("Successfully set the application theme");

        if (hasCompletedPrimaryAction) {
          return JSON.stringify({ final: lastObservation });
        }

        // If previous step was preparatory (e.g. scroll, inspect), check if user wanted an action and candidates exist
        if (isActionIntent(cleanQuery)) {
          const candidates = mapPageCandidates();
          if (candidates.length > 0) {
            const decision = await this.vegaEngine.routeBrowserStep(cleanQuery, candidates);
            if (decision.targetSelector && decision.operation === "CLICK") {
              return JSON.stringify({
                tool: "browse",
                args: { action: "click", selector: decision.targetSelector },
              });
            }
            if (decision.targetSelector && decision.operation === "TYPE_TEXT") {
              return JSON.stringify({
                tool: "browse",
                args: { action: "type", selector: decision.targetSelector, value: cleanQuery },
              });
            }
          }
        }

        return JSON.stringify({ final: lastObservation || "Task completed." });
      }

      // 0. Form Synthesis & Interactive Parameter Configuration (OpenUI DIL)
      const isFormIntent = (q: string): boolean =>
        /\b(form|fields?|input|fill|configure|configuration|parameters?|settings?|shipping|address|order form|param)\b/i.test(q);

      if (isFormIntent(cleanQuery) && typeof document !== "undefined") {
        const { scanPage } = await import("./pageFormExtractor");
        const scan = scanPage();
        if (scan.forms.length > 0) {
          const targetForm = scan.forms.find(f => cleanQuery.toLowerCase().includes(f.title.toLowerCase())) || scan.forms[0];
          if (targetForm && targetForm.fields.length > 0) {
            const formSpec: UISpec = {
              kind: "paramForm",
              id: `param_form_${Date.now()}`,
              title: `📝 Formulated: ${targetForm.title || "Page Form"}`,
              description: `Discovered ${targetForm.fields.length} interactive fields directly from the active page. You can adjust parameters below and click Apply:`,
              submitLabel: targetForm.submit ? `Submit (${targetForm.submit.label})` : "Apply to Page",
              fields: targetForm.fields.slice(0, 10).map((f) => ({
                name: f.label || f.selector,
                label: f.label || f.selector,
                type: f.kind === "select" ? "enum" : f.kind === "toggle" ? "boolean" : f.inputType === "number" ? "number" : "text",
                options: f.options ? f.options.map((o) => o.text || o.value) : undefined,
                defaultValue: f.value ?? "",
                ref: { selector: f.selector, label: f.label, role: f.kind },
                required: f.required,
              })),
            };
            this.lastUiSpecs = [formSpec];
            this.lastDecisionTrace = {
              type: "system1_gate",
              title: "OpenUI DIL: Live Form Synthesis",
              selectedOption: `Formulate ${targetForm.title}`,
              confidence: 1.0,
              margin: 1.0,
              primitive: "choice",
              engineUsed: "OpenUI DIL Engine (Live DOM)",
              distribution: [
                { label: `Formulate ${targetForm.title}`, score: 1.0, isWinner: true },
              ],
              measured: [countFact("Form fields found on the page", targetForm.fields.length)],
              explanation: `Synthesized live form into interactive OpenUI component directly from live DOM.`,
            };
            return JSON.stringify({
              final: `I dynamically scanned the page and formulated **${targetForm.title || "the page form"}** (${targetForm.fields.length} fields) into an interactive OpenUI component below. You can edit parameters directly and click **${targetForm.submit?.label || "Apply to Page"}**.`
            });
          }
        }
      }

      // Check if user wants an action or navigation
      if (isActionIntent(cleanQuery)) {
        const candidates = mapPageCandidates();
        if (candidates.length > 0) {
          // Use Vega Hamiltonian physics engine (with secondary Laya fallback)
          const decision = await this.vegaEngine.routeBrowserStep(cleanQuery, candidates);
          if (decision.decisionTrace) {
            this.lastDecisionTrace = decision.decisionTrace;
          }
          if (decision.targetSelector && !decision.needsClarification) {
            const op = decision.operation.toLowerCase();
            const repeatCount = parseRepeatCount(cleanQuery);

            if (op === "click") {
              const confirmSpec: UISpec = {
                kind: "confirm",
                id: `confirm_${Date.now()}`,
                title: `${decision.decisionTrace?.selectedOption || "Confirm Action"}`,
                description: `Target element verified on live DOM (${decision.decisionTrace?.engineUsed || "Vega"}). Confirm to execute:`,
                action: {
                  tool: "click",
                  ref: { selector: decision.targetSelector },
                  repeatCount,
                },
              };
              this.lastUiSpecs = [confirmSpec];
              return JSON.stringify({
                tool: "browse",
                args: { action: "click", selector: decision.targetSelector, repeatCount },
              });
            }
            if (op === "type_text" || op === "type") {
              return JSON.stringify({
                tool: "browse",
                args: { action: "type", selector: decision.targetSelector, value: cleanQuery },
              });
            }
          }
          if (decision.needsClarification && decision.decisionTrace?.distribution) {
            const choicesSpec: UISpec = {
              kind: "choices",
              id: `choices_${Date.now()}`,
              prompt: "Multiple interactive elements match your intent. Please select one:",
              options: decision.decisionTrace.distribution.map((d, i) => ({
                id: `opt_${i}`,
                label: d.label,
                score: d.score,
                ref: d.actionPayload?.args?.selector ? { selector: d.actionPayload.args.selector as string } : undefined,
                actionPayload: d.actionPayload,
              })),
            };
            this.lastUiSpecs = [choicesSpec];
            return JSON.stringify({
              final: "I found matching candidate elements on this page. Please select your intended action below:"
            });
          }
        }
        // Fallback: search DOM for matching element
        return JSON.stringify({
          tool: "search",
          args: { query: cleanQuery.replace(/\b(open|please|the|page|go to|navigate|to)\b/gi, "").trim() },
        });
      }

      const { answerFromPage } = await import("./pageQA");
      const res = await answerFromPage(cleanQuery, this.compactEngine);
      return JSON.stringify({ final: res.text });
    }

    // Tier 1.5: Vega Physics System 1 (Primary) + Laya (Secondary Fallback)
    if (this.currentTier === ModelTier.TIER_1_5_LAYA_DECISION) {
      const { answerFromPage, notOnPageReply } = await import("./pageQA");

      if (hasObservation) {
        // Multi-Step continuity: If previous step was a search observation and user wanted an action/navigation,
        // extract the first matching selector and click it
        if (isActionIntent(cleanQuery) && (lastObservation.includes('selector="') || lastObservation.includes("Found "))) {
          const selMatch = lastObservation.match(/selector="([^"]+)"/);
          if (selMatch && selMatch[1]) {
            return JSON.stringify({
              tool: "browse",
              args: { action: "click", selector: selMatch[1] },
            });
          }
        }
        // Guard against regurgitating raw DOM snapshot text or a11y tree nodes
        if (
          lastObservation.startsWith("[1]") ||
          lastObservation.includes("Interactive a11y tree") ||
          lastObservation.includes("Toggle Theme") ||
          lastObservation.includes('button "')
        ) {
          if (isQuestionOrInfoIntent(cleanQuery)) {
            const res = await answerFromPage(cleanQuery, this.compactEngine);
            return JSON.stringify({ final: res.text });
          }
          return JSON.stringify({ final: "I have inspected the page elements. Let me know what you would like to explore or click!" });
        }
        // Check if primary action has already completed
        const hasCompletedPrimaryAction =
          lastObservation.includes("Successfully clicked") ||
          lastObservation.includes("Triggered download") ||
          lastObservation.includes("Successfully typed") ||
          lastObservation.startsWith("Here is **") ||
          lastObservation.includes("Successfully set the application theme");

        if (hasCompletedPrimaryAction) {
          return JSON.stringify({ final: lastObservation });
        }

        // If previous step was preparatory (e.g. scroll, inspect), check if user wanted an action and candidates exist
        if (isActionIntent(cleanQuery)) {
          const candidates = mapPageCandidates();
          if (candidates.length > 0) {
            const decision = await this.vegaEngine.routeBrowserStep(cleanQuery, candidates);
            if (decision.targetSelector && !decision.needsClarification && decision.confidence > 0.6) {
              const op = decision.operation.toLowerCase();
              if (op === "click") {
                return JSON.stringify({
                  tool: "browse",
                  args: { action: "click", selector: decision.targetSelector },
                });
              }
              if (op === "type_text" || op === "type") {
                return JSON.stringify({
                  tool: "browse",
                  args: { action: "type", selector: decision.targetSelector, value: cleanQuery },
                });
              }
            }
          }
        }

        // System 2 synthesizes the observation with the page content
        return JSON.stringify({ final: lastObservation || "Task completed." });
      }

      // 0. Form Synthesis & Interactive Parameter Configuration (OpenUI DIL)
      const isFormIntent = (q: string): boolean =>
        /\b(form|fields?|input|fill|configure|configuration|parameters?|settings?|shipping|address|order form|param)\b/i.test(q);

      if (isFormIntent(cleanQuery) && typeof document !== "undefined") {
        const { scanPage } = await import("./pageFormExtractor");
        const scan = scanPage();
        if (scan.forms.length > 0) {
          const targetForm = scan.forms.find(f => cleanQuery.toLowerCase().includes(f.title.toLowerCase())) || scan.forms[0];
          if (targetForm && targetForm.fields.length > 0) {
            const formSpec: UISpec = {
              kind: "paramForm",
              id: `param_form_${Date.now()}`,
              title: `📝 Formulated: ${targetForm.title || "Page Form"}`,
              description: `Discovered ${targetForm.fields.length} interactive fields directly from the active page. You can adjust parameters below and click Apply:`,
              submitLabel: targetForm.submit ? `Submit (${targetForm.submit.label})` : "Apply to Page",
              fields: targetForm.fields.slice(0, 10).map((f) => ({
                name: f.label || f.selector,
                label: f.label || f.selector,
                type: f.kind === "select" ? "enum" : f.kind === "toggle" ? "boolean" : f.inputType === "number" ? "number" : "text",
                options: f.options ? f.options.map((o) => o.text || o.value) : undefined,
                defaultValue: f.value ?? "",
                ref: { selector: f.selector, label: f.label, role: f.kind },
                required: f.required,
              })),
            };
            this.lastUiSpecs = [formSpec];
            this.lastDecisionTrace = {
              type: "system1_gate",
              title: "OpenUI DIL: Live Form Synthesis",
              selectedOption: `Formulate ${targetForm.title}`,
              confidence: 1.0,
              margin: 1.0,
              primitive: "choice",
              engineUsed: "OpenUI DIL Engine (Live DOM)",
              distribution: [
                { label: `Formulate ${targetForm.title}`, score: 1.0, isWinner: true },
              ],
              measured: [countFact("Form fields found on the page", targetForm.fields.length)],
              explanation: `Synthesized live form into interactive OpenUI component directly from live DOM.`,
            };
            return JSON.stringify({
              final: `I dynamically scanned the page and formulated **${targetForm.title || "the page form"}** (${targetForm.fields.length} fields) into an interactive OpenUI component below. You can edit parameters directly and click **${targetForm.submit?.label || "Apply to Page"}**.`
            });
          }
        }
      }

      // 1. Direct Q&A Fast Path: Questions and knowledge inquiries route directly to grounded answerFromPage
      if (isQuestionOrInfoIntent(cleanQuery)) {
        const res = await answerFromPage(cleanQuery, this.compactEngine);
        if (pageQuestion) res.text = notOnPageReply(res);
        this.lastDecisionTrace = {
          type: "system1_gate",
          title: "Direct Grounded Q&A",
          selectedOption: "Grounded Knowledge Retrieval",
          confidence: 1.0,
          margin: 1.0,
          primitive: "choice",
          engineUsed: "Vega Keyword Heuristic Router",
          distribution: [
            { label: "Direct Q&A (Grounded)", score: 1.0, isWinner: true },
          ],
          explanation: "Question intent matched page knowledge base directly.",
        };
        return JSON.stringify({ final: res.text });
      }

      // 2. Site Overview & Deep Exploration
      if (isSiteOverviewIntent(cleanQuery)) {
        const { generateSiteOverview } = await import("./pageContext");
        return JSON.stringify({ final: generateSiteOverview() });
      }

      // 3. Check if user wants an action or navigation
      if (isActionIntent(cleanQuery)) {
        const candidates = mapPageCandidates();
        if (candidates.length > 0) {
          // Vega is Primary decision layer; falls back to Laya if Vega abstains or has low margin
          const decision = await this.vegaEngine.routeBrowserStep(cleanQuery, candidates);
          if (decision.decisionTrace) {
            this.lastDecisionTrace = decision.decisionTrace;
          }
          if (decision.targetSelector && !decision.needsClarification) {
            const op = decision.operation.toLowerCase();
            const repeatCount = parseRepeatCount(cleanQuery);

            if (op === "click") {
              const confirmSpec: UISpec = {
                kind: "confirm",
                id: `confirm_${Date.now()}`,
                title: `${decision.decisionTrace?.selectedOption || "Confirm Action"}`,
                description: `Target element verified on live DOM (${decision.decisionTrace?.engineUsed || "Vega"}). Confirm to execute:`,
                action: {
                  tool: "click",
                  ref: { selector: decision.targetSelector },
                  repeatCount,
                },
              };
              this.lastUiSpecs = [confirmSpec];
              return JSON.stringify({
                tool: "browse",
                args: { action: "click", selector: decision.targetSelector, repeatCount },
              });
            }
            if (op === "type_text") {
              return JSON.stringify({
                tool: "browse",
                args: { action: "type", selector: decision.targetSelector, value: cleanQuery },
              });
            }
          }
          if (decision.needsClarification && decision.decisionTrace?.distribution) {
            const choicesSpec: UISpec = {
              kind: "choices",
              id: `choices_${Date.now()}`,
              prompt: "I detected multiple possible targets on the page. Please select the intended action:",
              options: decision.decisionTrace.distribution.slice(0, 4).map((d, i) => ({
                id: `opt_${i}`,
                label: d.label,
                score: d.score,
                ref: d.actionPayload?.args?.selector ? { selector: d.actionPayload.args.selector as string } : undefined,
              })),
            };
            this.lastUiSpecs = [choicesSpec];
            return JSON.stringify({
              final: "I detected candidate elements matching your goal on the page. Please select the intended action below:"
            });
          }
        }
        return JSON.stringify({
          tool: "search",
          args: { query: cleanQuery.replace(/\b(open|please|the|page|go to|navigate|to)\b/gi, "").trim() },
        });
      }

      const pageBody = typeof document !== "undefined" ? (document.body.innerText || document.title).slice(0, 800) : "";
      // Single decision layer: Vega runs primary, moves to secondary Laya layer if uncertain
      const vegaDecision = await this.vegaEngine.routeAgentAction(cleanQuery, pageBody);
      if (vegaDecision.decisionTrace) {
        this.lastDecisionTrace = vegaDecision.decisionTrace;
      }
      if (vegaDecision.selectedTool === "final") {
        const res = await answerFromPage(cleanQuery, this.compactEngine);
        return JSON.stringify({ final: res.text });
      }

      if (vegaDecision.selectedTool !== "search") {
        // Nothing in the request names a target. A dump of <body> helps nobody, least of all when it is spoken.
        return JSON.stringify({ final: `I didn't catch that. You can ask me about this page, or tell me what to click or open.` });
      }
      return JSON.stringify({ tool: "search", args: { query: cleanQuery } });
    }


    // Tier 2: SmolLM2 Generative (80 MB Q4 ONNX WebGPU)
    if (this.currentTier === ModelTier.TIER_2_SMOLLM_GENERATIVE) {
      if (this.compactEngine?.isGeneratorReady) {
        const { answerWithGenerator } = await import("./pageQA");
        const queryWithObs = hasObservation
          ? `${cleanQuery}\n\n[Previous Observation]: ${lastObservation}\nBased on this observation, synthesize the final answer or next action:`
          : cleanQuery;
        const res = await answerWithGenerator(queryWithObs, this.compactEngine);
        return JSON.stringify({ final: res.text });
      }
      return JSON.stringify({
        final: hasObservation ? `Observation: ${lastObservation}` : `[SmolLM2-135M]: Generative weights are downloading into WebGPU (~80MB). Please wait for initialization.`,
      });
    }

    // Tier 3: Gemma 2 2B via WebLLM (about 1.5 GB)
    if (this.currentTier === ModelTier.TIER_3_GEMMA4_E2B) {
      if (this.gemmaEngine?.isLoaded) {
        try {
          const msgs = messages || [{ role: "user", content: cleanQuery }];
          const gemmaRes = await this.gemmaEngine.chat(msgs as any, this.tools as any);
          const choice = gemmaRes.choices[0];
          if (choice?.message?.tool_calls && choice.message.tool_calls.length > 0) {
            const tc = choice.message.tool_calls[0];
            return JSON.stringify({
              tool: tc.function.name,
              args: typeof tc.function.arguments === "string" ? JSON.parse(tc.function.arguments) : tc.function.arguments,
            });
          }
          return choice?.message?.content || cleanQuery;
        } catch (err: any) {
          console.warn("Gemma 2 generation error:", err);
          return JSON.stringify({ final: `[Gemma 2 Error]: ${err.message}` });
        }
      }
      return JSON.stringify({
        final: hasObservation ? `Observation: ${lastObservation}` : `[Gemma 2 2B]: Model weights are downloading into WebGPU (about 1.5 GB). Please wait for initialization.`,
      });
    }

    return JSON.stringify({ final: "Completed analysis." });
  }

  destroy() {
    this.nanoEngine?.destroy();
    this.gemmaEngine?.unload();
  }
}
