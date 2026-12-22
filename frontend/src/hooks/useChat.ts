/**
 * useChat hook — Orchestrates:
 * 1. Progressive Model Escalation (Nano 0MB -> MiniLM 15MB -> SmolLM2 80MB -> Gemma4 600MB).
 * 2. Universal Agent Harness (5 Primitives: browse, sandbox, read/write, search, ask).
 * 3. Chrome AI Expert Judge Evaluation Loop (traces, rubric judging, accuracy, precision, recall, F1, Cohen's Kappa).
 * 4. Self-improving site recipes & golden exemplars.
 */

import { useState, useCallback, useRef, useEffect } from "react";
import { EscalationManager, TierInfo, TIER_METADATA, ModelTier, ModelProgressInfo } from "../lib/escalationManager";
import { backgroundDownloader, PreloadProgress } from "../lib/backgroundDownloader";
import { AgentHarness } from "../lib/agentHarness";
import { expertJudge, EvalMetrics, EvalTrace, AgentStepTrace } from "../lib/expertJudge";
import { recipeStore, SiteMacroRecipe } from "../lib/recipeStore";
import { pageActionInferer, PageAnalysisResult } from "../lib/pageActionInferer";
import { sessionStore, ChatSession } from "../lib/sessionStore";
import type { DecisionTrace, ActionExecutionOutput, WebWorkflow, BatchProposal, UISpec } from "../lib/types";
import { workflowRunner } from "../lib/workflowRunner";
import { workflowStore } from "../lib/workflowStore";
import { ensembleDecisionEngine } from "../lib/ensembleDecision";
import { NavPersistenceManager, InFlightTaskState } from "../lib/navPersistence";
import { batchRunner, BatchProposalManager } from "../lib/batchEngine";
import { MacroRecorder } from "../lib/macroRecorder";
import { CanvasGameController, GameProgressEvent } from "../lib/canvasGameController";
import { CanvasInspector } from "../lib/canvasInspector";
import { UISpecEngine } from "../lib/uiSpecEngine";
import { globalTodoManager, PlanState } from "../lib/todoManager";
import { SafetyGate, type SafetyClassification } from "../lib/safetyGate";
import { CoreferenceResolver } from "../lib/coreferenceResolver";
import { OnScreenPerception } from "../lib/onScreenPerception";
import { voiceConversationManager, type VoiceLoopState, type ListenMode } from "../lib/voiceConversation";
import { isPageQuestion } from "../lib/pageAnswer";
import { answerOnPage } from "../lib/pageAnswerDom";
import { YES_NO } from "../lib/llm/pageSupport";
import { askReader, getReaderState, noteMissed } from "../lib/llm/pageReader";
import { parseSpokenAnswer, spokenReply, toSpoken } from "../lib/spokenAnswer";
import { socialKind, socialReply } from "../lib/speechNormalize.ts";
import { closeAnswer, closeRequest } from "../lib/closeRequest.ts";
import type { MicIssue } from "../lib/micPermission";
import type { Gemma4Config } from "../main";
import { answerFromOffers, isAboutOffers, takeOffer } from "../lib/webTask/offers";
import { handleShop } from "../lib/shop/shopRun";
import { checkReview, choseFlight, handleTrip, resumeTrip } from "../lib/trip/tripRun";
import { openOffer, runWebTask, runGuess, takeGuess, guessFromSentence, pendingContinuation, shouldTake, planWithModel, type Continuation } from "../lib/webTask/planner";
import { parseStep, type Intent } from "../lib/webTask/intents";
import { closestLabel, didYouMean } from "../lib/closestLabel";
import { hookBrowsing, recordCurrentPage } from "../lib/webTask/recorder";

export interface PendingSafetyConfirmation {
  classification: SafetyClassification;
  resolve: (approved: boolean) => void;
}

export interface DisplayMessage {
  id?: string;
  role: "user" | "assistant" | "tool" | "system";
  content?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
  tierInfo?: TierInfo;
  feedback?: "up" | "down" | null;
  isEscalationNotice?: boolean;
  stepTrace?: AgentStepTrace[];
  isMacro?: boolean;
  durationMs?: number;
  decision?: DecisionTrace;
  actionOutput?: ActionExecutionOutput;
  batchProposal?: BatchProposal;
  gameProgress?: GameProgressEvent & { isFinished?: boolean; summary?: string };
  ui?: UISpec[];
  plan?: PlanState;
  thinking?: string;
  tokensSavedPct?: number;
}

export type EngineStatus = "idle" | "loading" | "ready" | "generating" | "error";

export function useChat(config: Gemma4Config) {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>(() => `sess_${Date.now()}`);
  const [sessionsList, setSessionsList] = useState<ChatSession[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>("loading");
  const [currentTierInfo, setCurrentTierInfo] = useState<TierInfo>(TIER_METADATA[ModelTier.TIER_1_5_LAYA_DECISION]);
  const [prefetchStatus, setPrefetchStatus] = useState<PreloadProgress | null>(null);
  const [modelLoadingProgress, setModelLoadingProgress] = useState<ModelProgressInfo | null>(null);
  const [nanoSupported, setNanoSupported] = useState<boolean>(false);
  const [nanoDiagnostic, setNanoDiagnostic] = useState<string>("");

  // Agent Harness & Evals Telemetry state
  const [activeSteps, setActiveSteps] = useState<AgentStepTrace[]>([]);
  const [activeThinking, setActiveThinking] = useState<string>("");
  const [evalMetrics, setEvalMetrics] = useState<EvalMetrics | null>(null);
  const [recentTraces, setRecentTraces] = useState<EvalTrace[]>([]);
  const [siteMacros, setSiteMacros] = useState<SiteMacroRecipe[]>([]);
  const [isJudging, setIsJudging] = useState(false);
  const [pageAnalysis, setPageAnalysis] = useState<PageAnalysisResult | null>(null);
  const [isRecordingMacro, setIsRecordingMacro] = useState<boolean>(false);
  const [currentPlan, setCurrentPlan] = useState<PlanState | null>(null);
  const [pendingSafetyConfirmation, setPendingSafetyConfirmation] = useState<PendingSafetyConfirmation | null>(null);
  const [pendingPlanApproval, setPendingPlanApproval] = useState<{
    plan: PlanState;
    resolve: (approved: boolean) => void;
  } | null>(null);

  // Hands-Free Siri Voice Conversation State
  const [voiceLoopState, setVoiceLoopState] = useState<VoiceLoopState>("idle");
  /** Shown while the browser voice speaks a reply that the opt-in natural voice could not speak. */
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [voiceTranscript, setVoiceTranscript] = useState<string>("");
  const [voiceAudioLevel, setVoiceAudioLevel] = useState<number>(0);
  const [voiceLoopError, setVoiceLoopError] = useState<string | null>(null);
  /** Set when voice mode stopped because the microphone did not start; the voice bar offers a fix. */
  const [micIssue, setMicIssue] = useState<MicIssue | null>(null);

  /** "Do you want to close this chat?" is open. The ref is for the voice loop, which keeps an older sendMessage. */
  const [closeAsked, setCloseAsked] = useState(false);
  const closeAskRef = useRef(false);
  const closeAskTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const askToClose = useCallback((on: boolean) => {
    clearTimeout(closeAskTimer.current);
    closeAskRef.current = on;
    setCloseAsked(on);
    // The user is finished with the assistant. Without an answer, the microphone does not stay on.
    if (on) closeAskTimer.current = setTimeout(() => { if (closeAskRef.current && voiceConversationManager.isRunning()) voiceConversationManager.stopLoop(); }, 20000);
  }, []);
  /** The answer to the question, from a button, a typed message or the voice. Yes turns the microphone off and closes the chat. */
  const answerClose = useCallback((yes: boolean) => {
    askToClose(false);
    if (!yes) return;
    voiceConversationManager.stopLoop();
    window.dispatchEvent(new CustomEvent("eo:close"));
  }, [askToClose]);

  useEffect(() => {
    const unsub = globalTodoManager.onPlanChange((plan) => {
      setCurrentPlan(plan);
    });
    return unsub;
  }, []);

  // Register interactive SafetyGate confirmation handler
  useEffect(() => {
    SafetyGate.setConfirmHandler((classification) => {
      return new Promise<boolean>((resolve) => {
        // Irreversible actions (pay, delete, send) are approved by a tap only, never by voice: a misheard "yes" must not pay.
        if (voiceConversationManager.isRunning()) {
          voiceConversationManager.acknowledge(toSpoken(`This needs your tap in the chat: ${classification.targetDescription}.`));
        }
        setPendingSafetyConfirmation({
          classification,
          resolve: (approved: boolean) => {
            setPendingSafetyConfirmation(null);
            resolve(approved);
          },
        });
      });
    });

    return () => {
      SafetyGate.setConfirmHandler(null);
    };
  }, []);

  const approveSafetyAction = useCallback(() => {
    if (pendingSafetyConfirmation) {
      pendingSafetyConfirmation.resolve(true);
    }
  }, [pendingSafetyConfirmation]);

  const rejectSafetyAction = useCallback(() => {
    if (pendingSafetyConfirmation) {
      pendingSafetyConfirmation.resolve(false);
    }
  }, [pendingSafetyConfirmation]);

  const approvePlan = useCallback(() => {
    globalTodoManager.approvePlan();
    if (pendingPlanApproval) {
      pendingPlanApproval.resolve(true);
      setPendingPlanApproval(null);
    }
  }, [pendingPlanApproval]);

  const rejectPlan = useCallback(() => {
    globalTodoManager.rejectPlan("User cancelled plan.");
    if (pendingPlanApproval) {
      pendingPlanApproval.resolve(false);
      setPendingPlanApproval(null);
    }
  }, [pendingPlanApproval]);

  const escalationManagerRef = useRef<EscalationManager | null>(null);
  const harnessRef = useRef<AgentHarness | null>(null);
  /** The agent asked "Do you want me to click X?" and waits for a yes or no. */
  const offerRef = useRef<{ tool: string; args: Record<string, unknown>; description: string } | null>(null);

  // Load stored sessions on init
  const refreshSessions = useCallback(async () => {
    try {
      const list = await sessionStore.listSessions();
      setSessionsList(list);
    } catch (e) {
      console.warn("Failed refreshing sessions:", e);
    }
  }, []);

  useEffect(() => {
    refreshSessions();
  }, [refreshSessions]);

  // Edit-and-resend / retry: messages after the edited point are dropped, and sendMessage must build its history
  // (and the saved session) from the kept prefix, not from the stale `messages` closure.
  const historyOverrideRef = useRef<DisplayMessage[] | null>(null);

  const createNewSession = useCallback(() => {
    const newId = `sess_${Date.now()}`;
    setCurrentSessionId(newId);
    setMessages([]);
    setError(null);
  }, []);

  const switchSession = useCallback(async (sessionId: string) => {
    try {
      const sess = await sessionStore.getSession(sessionId);
      if (sess) {
        setCurrentSessionId(sess.id);
        setMessages(sess.messages || []);
        setError(null);
      }
    } catch (e) {
      console.error("Failed to switch session:", e);
    }
  }, []);

  const deleteSession = useCallback(async (sessionId: string) => {
    try {
      await sessionStore.deleteSession(sessionId);
      await refreshSessions();
      if (sessionId === currentSessionId) {
        createNewSession();
      }
    } catch (e) {
      console.error("Failed to delete session:", e);
    }
  }, [currentSessionId, createNewSession, refreshSessions]);

  const togglePinSession = useCallback(async (sessionId: string) => {
    try {
      await sessionStore.togglePinSession(sessionId);
      await refreshSessions();
    } catch (e) {
      console.error("Failed to toggle pin session:", e);
    }
  }, [refreshSessions]);

  const renameSession = useCallback(async (sessionId: string, newTitle: string) => {
    try {
      await sessionStore.renameSession(sessionId, newTitle);
      await refreshSessions();
    } catch (e) {
      console.error("Failed to rename session:", e);
    }
  }, [refreshSessions]);

  const searchSessions = useCallback(async (query: string) => {
    try {
      const results = await sessionStore.searchSessions(query);
      setSessionsList(results);
    } catch (e) {
      console.error("Failed to search sessions:", e);
    }
  }, []);

  const reanalyzePage = useCallback(() => {
    return pageActionInferer.analyzePage(config.tools || []);
  }, [config.tools]);

  // Subscribe to pageActionInferer and run background discovery
  useEffect(() => {
    const unsub = pageActionInferer.subscribe((result) => {
      setPageAnalysis(result);
    });

    const runDiscovery = () => {
      if (typeof window !== "undefined") {
        if ("requestIdleCallback" in window) {
          (window as any).requestIdleCallback(() => {
            pageActionInferer.analyzePage(config.tools || []);
          });
        } else {
          setTimeout(() => {
            pageActionInferer.analyzePage(config.tools || []);
          }, 300);
        }
      }
    };

    runDiscovery();

    if (typeof window !== "undefined") {
      window.addEventListener("popstate", runDiscovery);
      window.addEventListener("hashchange", runDiscovery);
    }

    return () => {
      unsub();
      if (typeof window !== "undefined") {
        window.removeEventListener("popstate", runDiscovery);
        window.removeEventListener("hashchange", runDiscovery);
      }
    };
  }, [config.tools]);

  // Refresh evaluation metrics & learned macros
  const refreshEvalsData = useCallback(async () => {
    try {
      const metrics = await expertJudge.computeMetrics();
      setEvalMetrics(metrics);
      const traces = await expertJudge.getAllTraces();
      setRecentTraces(traces.slice(-10).reverse());

      const siteOrigin = typeof window !== "undefined" ? window.location.origin : "web";
      const macros = await recipeStore.getMacrosForOrigin(siteOrigin);
      setSiteMacros(macros);
    } catch (e) {
      console.warn("Failed refreshing evals data:", e);
    }
  }, []);

  // Initialize Escalation Manager and Agent Harness
  useEffect(() => {
    CanvasInspector.initBridge();
    const manager = new EscalationManager({
      tools: config.tools || [],
      systemPrompt: config.systemPrompt,
      onTierChange: (tier) => setCurrentTierInfo(tier),
      onProgress: (info) => setModelLoadingProgress(info),
      onEscalationNotice: (notice) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `esc_${Date.now()}`,
            role: "system",
            content: notice,
            isEscalationNotice: true,
          },
        ]);
      },
    });

    escalationManagerRef.current = manager;
    // System 1 (DOM navigation, site tour, page summary, and BM25 extractive search)
    // is instantly ready without waiting for 15MB neural weight downloads.
    setEngineStatus("ready");
    setCurrentTierInfo(manager.currentTierInfo);

    manager
      .init()
      .then(() => {
        setEngineStatus("ready");
        setCurrentTierInfo(manager.currentTierInfo);
        setNanoSupported(manager.nanoSupported);
        setNanoDiagnostic(manager.nanoDiagnostic);
      })
      .catch((err) => {
        console.warn("Background model initialization notice:", err);
        // Engine remains ready because System 1 and lexical BM25 Q&A function 100% offline
        setEngineStatus("ready");
      });

    // Build custom host tools map from config.onToolCall
    const customHostTools: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {};
    if (config.tools && config.onToolCall) {
      for (const t of config.tools) {
        const toolName = t.function.name;
        customHostTools[toolName] = (args) => config.onToolCall!(toolName, args);
      }
    }

    // Initialize the Agent Harness with 5 Primitives + Custom Host Tools
    harnessRef.current = new AgentHarness({
      maxSteps: 10,
      customHostTools,
      customToolDefs: config.tools || [],
      onPlanApprovalRequired: (plan) => {
        return new Promise<boolean>((resolve) => {
          let settled = false;
          const settle = (approved: boolean) => {
            if (settled) return;
            settled = true;
            voiceConversationManager.cancelQuestion();
            setPendingPlanApproval(null);
            resolve(approved);
          };
          setPendingPlanApproval({ plan, resolve: settle });
          // With the voice loop on, ask aloud. Only a short exact yes or no counts. No answer leaves the card open for a tap.
          if (voiceConversationManager.isRunning()) {
            void (async () => {
              const steps = plan.tasks.slice(0, 3).map((t) => toSpoken(t.title, 60).replace(/[.!?]+$/, "")).filter(Boolean);
              const lead = steps.length ? `${plan.tasks.length} steps. ${steps.join(", then ")}.` : "I have a plan.";
              let q = `${lead} Say yes to go ahead, or no to cancel.`;
              for (let attempt = 0; attempt < 2 && !settled; attempt++) {
                const heard = await voiceConversationManager.askSpoken(q);
                if (settled) return;
                if (heard === null) break;
                const a = parseSpokenAnswer(heard);
                if (a === "yes") return settle(true);
                if (a === "no") return settle(false);
                q = "Sorry, I did not get that. Say yes or no.";
              }
              if (!settled) voiceConversationManager.holdForTask(); // the card stays open for a tap
            })();
          }
        });
      },
      onStepProgress: (step, tool, obs, meta) => {
        setActiveSteps((prev) => [
          ...prev,
          {
            step,
            tool,
            args: meta?.args || {},
            observationSummary: obs.slice(0, 100),
            durationMs: meta?.durationMs || 0,
          },
        ]);
        if (meta?.thinking) {
          setActiveThinking(meta.thinking);
        }
      },
    });

    // Subscribe to background prefetch progress
    const unsubscribePrefetch = backgroundDownloader.subscribe((p) => {
      setPrefetchStatus(p);
    });

    // Initial evals telemetry load
    refreshEvalsData();

    // Web task planner: learn this page (if memory is on) and resume a plan that crossed a page load
    hookBrowsing();
    const plannerCont = pendingContinuation();
    if (plannerCont) setTimeout(() => runPlannerGoal(plannerCont.goal, plannerCont), 300);
    else setTimeout(() => { recordCurrentPage().catch(() => undefined); }, 1200);

    // A trip that opened this page: read the results, or check the review page.
    const tripId = `trip_${Date.now()}`; let tripShown = false;
    const showTrip = (text: string) => {
      const first = !tripShown; tripShown = true;
      setMessages((prev) => (first ? [...prev, { id: tripId, role: "assistant" as const, content: text }] : prev.map((m) => (m.id === tripId ? { ...m, content: text } : m))));
    };
    resumeTrip(() => { window.dispatchEvent(new CustomEvent("eo:open", { detail: {} })); setIsLoading(true); }, showTrip)
      .then((text) => { if (text) showTrip(text); })
      .catch(() => { if (tripShown) showTrip("I could not finish reading this page."); })
      .finally(() => { if (tripShown) setIsLoading(false); });

    // Check for pending in-flight task from previous page navigation
    const pendingTask = NavPersistenceManager.getPendingTask();
    if (pendingTask) {
      NavPersistenceManager.clearTask();
      const resumeNotice: DisplayMessage = {
        id: `resume_${Date.now()}`,
        role: "assistant",
        content: `📍 Navigated to **${typeof window !== "undefined" ? window.location.pathname : "page"}**. Resuming task (step ${pendingTask.stepIndex + 1}): *"${pendingTask.userGoal}"*...`,
      };
      setMessages((prev) => [...prev, resumeNotice]);
      setTimeout(() => {
        if (harnessRef.current && escalationManagerRef.current) {
          sendMessage(pendingTask.userGoal, pendingTask);
        }
      }, 500);
    }

    return () => {
      unsubscribePrefetch();
      manager.destroy();
    };
  }, [config.tools, config.systemPrompt, config.onToolCall, refreshEvalsData]);

  /**
   * Execute a direct standalone action (from a button click or inline card)
   * Guaranteed to always execute and append visible output telemetry to chat.
   */
  const executeDirectAction = useCallback(
    async (actionName: string, args: Record<string, unknown> = {}) => {
      const output = await workflowRunner.executeSingleAction(actionName, args);
      const outputMsg: DisplayMessage = {
        id: `act_${Date.now()}`,
        role: "assistant",
        actionOutput: output,
        durationMs: output.durationMs,
        tierInfo: currentTierInfo,
      };
      setMessages((prev) => [...prev, outputMsg]);
      return output;
    },
    [currentTierInfo]
  );

  /**
   * Run a saved multi-step automation workflow
   */
  const runSavedWorkflow = useCallback(
    async (workflowOrId: string | WebWorkflow, fromUserQuery?: string) => {
      let wf: WebWorkflow | undefined;
      if (typeof workflowOrId === "object" && workflowOrId !== null) {
        wf = workflowOrId;
      } else if (typeof workflowOrId === "string") {
        const workflows = await workflowStore.getWorkflowsForOrigin();
        wf = workflows.find((w) => w.id === workflowOrId);
        if (!wf) {
          wf = (await workflowStore.findWorkflowByTrigger(workflowOrId)) || undefined;
        }
      }

      if (!wf) {
        console.warn("[useChat] runSavedWorkflow: workflow not found for:", workflowOrId);
        return;
      }

      setIsLoading(true);
      const wfContainerId = `wf_exec_${Date.now()}`;
      const msgsToAdd: DisplayMessage[] = [];
      if (fromUserQuery) {
        msgsToAdd.push({
          id: `user_${Date.now()}`,
          role: "user",
          content: fromUserQuery,
        });
      }

      const initialStepLines = wf.steps
        .map((s: any, i: number) => `${i === 0 ? "👁️" : "○"} **Step ${i + 1}**: ${s.title}`)
        .join("\n");

      msgsToAdd.push({
        id: wfContainerId,
        role: "assistant",
        content: `🧭 **Human Web Navigation: ${wf.name}**\n\n${initialStepLines}`,
        isMacro: true,
      });
      setMessages((prev) => [...prev, ...msgsToAdd]);

      try {
        const res = await workflowRunner.runWorkflow(wf, {
          onStepUpdate: (idx, step) => {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id === wfContainerId) {
                  const stepLines = wf.steps.map((s: any, i: number) => {
                    if (i < idx || (i === idx && step.status === "success")) {
                      return `✓ **Step ${i + 1}**: ${s.title} *(observed)*`;
                    } else if (i === idx && step.status === "running") {
                      return `👁️ **Step ${i + 1}**: ${s.title} *(viewing with human gaze...)*`;
                    } else if (i === idx && step.status === "error") {
                      return `✗ **Step ${i + 1}**: ${s.title} *(failed)*`;
                    } else {
                      return `○ **Step ${i + 1}**: ${s.title}`;
                    }
                  });
                  return {
                    ...m,
                    content: `🧭 **Human Web Navigation: ${wf.name}**\n\n${stepLines.join("\n")}`,
                  };
                }
                return m;
              })
            );
          },
        });

        setMessages((prev) =>
          prev.map((m) => {
            if (m.id === wfContainerId) {
              const stepLines = wf.steps
                .map((s: any, i: number) => `✓ **Step ${i + 1}**: ${s.title}`)
                .join("\n");
              return {
                ...m,
                content: res.success
                  ? `✓ **Human Web Navigation Complete: ${wf.name}**\n\n${stepLines}\n\n*All ${wf.steps.length} landmarks visited with human gaze & zero prompt tokens.*`
                  : `✗ **Navigation encountered error**: ${res.error}\n\n${stepLines}`,
              };
            }
            return m;
          })
        );
      } catch (err: any) {
        console.error("[useChat] Error running saved workflow:", err);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id === wfContainerId) {
              return {
                ...m,
                content: `⚠️ **Workflow execution ended**: ${err?.message || "Execution error"}`,
              };
            }
            return m;
          })
        );
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  /**
   * Execute batch proposal across confirmed entities with human confirmation gate
   */
  const executeBatchProposal = useCallback(
    async (proposalToRun: BatchProposal) => {
      setIsLoading(true);
      setError(null);

      // Update message state to show running status
      setMessages((prev) =>
        prev.map((m) => {
          if (m.batchProposal?.id === proposalToRun.id) {
            return {
              ...m,
              batchProposal: { ...proposalToRun, executionStatus: "running" },
            };
          }
          return m;
        })
      );

      try {
        const result = await batchRunner.executeBatch(proposalToRun, {
          onEntityProgress: (idx, entity) => {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.batchProposal?.id === proposalToRun.id) {
                  const updated = [...m.batchProposal.entities];
                  updated[idx] = { ...entity };
                  return {
                    ...m,
                    batchProposal: {
                      ...m.batchProposal,
                      entities: updated,
                    },
                  };
                }
                return m;
              })
            );
          },
        });

        setMessages((prev) =>
          prev.map((m) => {
            if (m.batchProposal?.id === proposalToRun.id) {
              return {
                ...m,
                content: `✓ **Batch Action Completed**\n\n${result.summary}`,
                batchProposal: {
                  ...proposalToRun,
                  entities: result.entities,
                  executionStatus: "completed",
                  succeededCount: result.succeededCount,
                  failedCount: result.failedCount,
                },
              };
            }
            return m;
          })
        );
      } catch (err: any) {
        console.error("[useChat] Batch execution error:", err);
        setError(err?.message || "Batch execution error");
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const cancelBatchProposal = useCallback((proposalId: string) => {
    batchRunner.cancel();
    setMessages((prev) =>
      prev.map((m) => {
        if (m.batchProposal?.id === proposalId) {
          return {
            ...m,
            content: `Cancelled batch proposal for ${m.batchProposal.title}.`,
            batchProposal: {
              ...m.batchProposal,
              executionStatus: "cancelled",
            },
          };
        }
        return m;
      })
    );
  }, []);

  const abortBatchExecution = useCallback(() => {
    batchRunner.cancel();
    setIsLoading(false);
  }, []);

  /**
   * Start macro recording on Item 1 ("Teach 1 → Batch N")
   */
  const startMacroRecording = useCallback((customPrompt?: string) => {
    setIsRecordingMacro(true);

    const userPrompt = customPrompt || "Record macro workflow on item 1";
    const userMsg: DisplayMessage = {
      id: `user_${Date.now()}`,
      role: "user",
      content: userPrompt,
    };

    const instructMsg: DisplayMessage = {
      id: `asst_${Date.now()}`,
      role: "assistant",
      content: "🔴 **Recording Workflow on Item 1**\n\nPerform your actions directly on the first item in the page (e.g. click edit, change text/status, click save).\n\nThe agent is capturing your relative DOM actions and will generalize them across all sibling entities.\n\nWhen finished, click **Done Recording ✔** on the floating banner at the top of your screen.",
    };

    setMessages((prev) => [...prev, userMsg, instructMsg]);

    MacroRecorder.startRecording({
      onProposalReady: (proposal: BatchProposal) => {
        setIsRecordingMacro(false);
        const completionMsg: DisplayMessage = {
          id: `asst_${Date.now()}`,
          role: "assistant",
          content: `⚡ **Macro Recorded Successfully**\n\nCaptured **${proposal.templateSteps.length} interaction steps** on the demonstrated item. Discovered **${proposal.entities.length} sibling entities** on this page.\n\nReview the proposed batch updates in the confirmation gate below:`,
          batchProposal: proposal,
        };
        setMessages((prev) => [...prev, completionMsg]);
      },
    });
  }, []);

  const stopMacroRecording = useCallback(() => {
    setIsRecordingMacro(false);
    MacroRecorder.stopRecording();
  }, []);

  /**
   * Run multi-model ensemble consensus decision evaluation
   */
  const evaluateEnsembleDecision = useCallback(
    async (goal: string, candidateActions: any[]) => {
      return await ensembleDecisionEngine.evaluateEnsemble(goal, candidateActions);
    },
    []
  );

  /**
   * Execute task through Agent Harness Loop
   */
  /** Runs a goal with the web task planner; all progress lines go into one assistant message. */
  const runPlannerGoal = useCallback(async (content: string, resume?: Continuation, preset?: Intent[]): Promise<string | undefined> => {
    const msgId = `plan_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      ...(resume ? [] : [{ id: `user_${Date.now()}`, role: "user" as const, content }]),
      { id: msgId, role: "assistant" as const, content: "" },
    ]);
    setIsLoading(true);
    setError(null);
    const emit = (text: string) =>
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, content: m.content ? `${m.content}\n\n${text}` : text } : m)));
    // With the voice loop on: say what the task will do when it starts, and one sentence when it ends.
    const voiceOn = voiceConversationManager.isRunning();
    let spoken: string | undefined;
    const voice = voiceOn ? { plan: (l: string) => voiceConversationManager.acknowledge(l), done: (l: string) => { spoken = l; } } : undefined;
    try {
      const handled = await runWebTask(content, emit, resume, preset, voice);
      if (!handled) {
        emit("I could not turn this into steps on this page. Try a more specific instruction.");
        spoken = "I could not turn that into steps on this page. Try a more specific instruction.";
      }
    } catch (err: any) {
      emit(`✗ Stopped with an error: ${err?.message || err}`);
      spoken = "I stopped because of an error.";
    } finally {
      setIsLoading(false);
    }
    return voiceOn ? spoken : undefined;
  }, []);

  const sendMessage = useCallback(
    async (content: string, resumeSnapshot?: InFlightTaskState) => {
      if (!content.trim()) return;

      const cleanLower = content.toLowerCase().trim();

      // "Stop listening", "I don't need you": about the assistant itself. First, because the questions below read "stop" and "don't" as a no.
      if (!resumeSnapshot) {
        const say = (reply: string) => {
          const id = Date.now();
          setMessages((prev) => [...prev, { id: `user_${id}`, role: "user" as const, content }, { id: `asst_${id}`, role: "assistant" as const, content: reply }]);
          return reply;
        };
        if (closeAskRef.current) {
          const a = closeAnswer(content);
          if (a === "yes") { say("Okay. Closing the chat."); answerClose(true); return; }
          answerClose(false);
          if (a === "no") return say(voiceConversationManager.isRunning() ? "Okay, I'm still here." : "Okay, the chat stays open.");
        }
        const kind = closeRequest(content);
        if (kind) {
          // Drop older open questions, so that a "yes" can only mean this one.
          offerRef.current = null; takeOffer(); takeGuess();
          if (kind === "mic") voiceConversationManager.stopLoop();
          askToClose(true);
          return say(kind === "mic" ? "The microphone is off. Do you want to close this chat?" : "Do you want to close this chat?");
        }
      }

      // The agent asked "Do you want me to ...?" and the next message is the answer. Yes does exactly that action; anything else drops it.
      if (offerRef.current && !resumeSnapshot) {
        const offer = offerRef.current;
        offerRef.current = null;
        const answer = parseSpokenAnswer(content);
        if (answer === "yes" || answer === "no") {
          let reply = "Okay, I won't.";
          if (answer === "yes") {
            const obs = harnessRef.current ? await harnessRef.current.executeTool(offer.tool, offer.args) : "";
            reply = !harnessRef.current ? "I am still starting up. Please ask again in a moment." : AgentHarness.isFailureObservation(obs) ? `I could not do that. ${toSpoken(obs)}` : `Done. I did ${offer.description}.`;
          }
          setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id: `asst_${Date.now()}`, role: "assistant" as const, content: reply }]);
          return reply;
        }
      }

      // The agent named one result and asked if it may open it. Only a clear yes presses the button.
      const chosen = resumeSnapshot ? null : takeOffer();
      if (chosen) {
        const answer = parseSpokenAnswer(content);
        if (answer === "yes" || answer === "no") {
          const id = `asst_${Date.now()}`;
          setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id, role: "assistant" as const, content: answer === "yes" ? "Opening it…" : "" }]);
          let reply = "Okay, I won't open it.";
          if (answer === "yes") {
            const forTrip = await choseFlight(chosen.offer);
            const r = await openOffer(chosen.offer);
            reply = r.note;
            if (r.ok && forTrip) {
              setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: `${r.note}\n\nChecking this page against your trip…` } : m)));
              reply = `${r.note}\n\n${await checkReview()}`;
            }
          }
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: reply } : m)));
          return reply;
        }
      }

      // "Delhi to Mumbai on 15 January": a trip, over one or more messages.
      if (!resumeSnapshot) {
        const id = `asst_${Date.now()}`; let shown = false;
        const show = (text: string) => {
          if (shown) return setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: text } : m)));
          shown = true;
          setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id, role: "assistant" as const, content: text }]);
          setIsLoading(true);
        };
        try {
          const reply = (await handleShop(content, show)) ?? (await handleTrip(content, show));
          if (reply) { show(reply); return reply; }
        } finally { if (shown) setIsLoading(false); }
      }

      // "The cheapest", "compare the first three", "book the fastest": answered from the results list of the page.
      if (!resumeSnapshot && isAboutOffers(content)) {
        const id = `asst_${Date.now()}`;
        setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id, role: "assistant" as const, content: "Reading the list on this page…" }]);
        setIsLoading(true);
        let reply = "I could not read the list on this page.";
        try {
          reply = await answerFromOffers(content, (n) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: `Reading the list on this page… ${n} so far.` } : m))));
        } finally {
          setIsLoading(false);
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: reply } : m)));
        }
        return reply;
      }

      // The agent asked "Did you mean X?" (misheard words). Yes, or the name of an option, runs it. Any other message is a new request.
      const guess = resumeSnapshot ? null : takeGuess();
      if (guess) {
        const answer = parseSpokenAnswer(content);
        const step = parseStep(content);
        // "Don't compare plans" names the option too, but it is a no.
        const refused = /^\W*(no|nope|nah|don.?t|do not|never|stop|wait)\b/i.test(content);
        const named = closestLabel(step?.kind === "click" || step?.kind === "navigate" ? step.target : content, guess.options, 0.75);
        const pick = answer === "yes" && guess.options.length === 1 ? guess.options[0] : !refused && named.options.length === 1 ? named.options[0] : null;
        if (pick || answer === "yes" || answer === "no") {
          const id = `asst_${Date.now()}`;
          setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id, role: "assistant" as const, content: "" }]);
          const reply = pick ? (await runGuess(pick, guess.rest)).note : answer === "no" ? "Okay. What would you like instead?" : `Which one? ${didYouMean(guess.options)}`;
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: reply } : m)));
          if (pick && guess.rest.length) return runPlannerGoal(guess.rest.join(" then "), { goal: guess.rest.join(" then "), remaining: guess.rest, log: [], hops: 0, ts: Date.now() });
          return reply;
        }
      }

      // Short social messages ("Ah, hello.", "okay thanks", "how are you") get a short reply. They never reach the agent loop,
      // so they cannot become a click or a 70 second run.
      const social = !resumeSnapshot ? socialKind(content) : null;
      if (social) {
        const reply = socialReply(social);
        setMessages((prev) => [...prev, { id: `user_${Date.now()}`, role: "user" as const, content }, { id: `asst_${Date.now()}`, role: "assistant" as const, content: reply }]);
        return reply;
      }

      // Check if user requests macro recording demonstration ("Teach 1 -> Batch N")
      if (
        /\b(record macro|record workflow|watch me|watch what i do|teach 1|teach macro|record action|start recording)\b/i.test(cleanLower) ||
        cleanLower.startsWith("/record")
      ) {
        startMacroRecording(content);
        return;
      }

      // Check if user requests batch operations across multiple entities
      if (
        /\b(batch|bulk|for all|apply to all|update all|process all|all items|all devices|all rows|all projects|all entities)\b/i.test(cleanLower) ||
        cleanLower.startsWith("/batch")
      ) {
        const userMsg: DisplayMessage = {
          id: `user_${Date.now()}`,
          role: "user",
          content,
        };
        const proposal = BatchProposalManager.createProposal({
          intent: content,
          siteOrigin: typeof window !== "undefined" ? window.location.origin : "localhost",
        });

        const assistantMsg: DisplayMessage = {
          id: `asst_${Date.now()}`,
          role: "assistant",
          content: `📦 **Batch Action Proposal Generated**\n\nI identified **${proposal.entities.length} items** in the active DOM. Review and configure the items in the **Human Confirmation Gate** below, then approve execution.`,
          batchProposal: proposal,
        };

        setMessages((prev) => [...prev, userMsg, assistantMsg]);
        return;
      }

      // Check if user requests autonomous game playing / canvas autopilot
      if (
        /\b(play game|play basketball|start game|play the game|game autopilot|autopilot game|score more|get more score|score points|beat high score|score baskets|basketball)\b/i.test(cleanLower) ||
        cleanLower.startsWith("/play")
      ) {
        const userMsg: DisplayMessage = {
          id: `user_${Date.now()}`,
          role: "user",
          content,
        };

        const asstMsgId = `asst_${Date.now()}`;
        const initialGameMsg: DisplayMessage = {
          id: asstMsgId,
          role: "assistant",
          content: `🏀 **Autonomous Game Autopilot Initialized**\n\nI have engaged the 60Hz physics trajectory optimizer on the active canvas game. Live scoring and combo updates stream below:`,
          gameProgress: {
            elapsedSec: 0,
            score: 0,
            deltaScore: 0,
            combo: 0,
            totalJumps: 0,
            turbo: false,
            statusText: "Analyzing canvas physics & launching gameplay...",
          },
        };

        setMessages((prev) => [...prev, userMsg, initialGameMsg]);
        setIsLoading(true);
        setError(null);

        try {
          const result = await CanvasGameController.playGame({
            durationSec: 35,
            targetScore: 100,
            onProgress: (evt) => {
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id === asstMsgId) {
                    return {
                      ...m,
                      gameProgress: { ...evt },
                    };
                  }
                  return m;
                })
              );
            },
          });

          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === asstMsgId) {
                return {
                  ...m,
                  content: `🏆 **Game Match Complete!**\n\nAchieved **${result.finalScore} points** across **${result.totalJumps} jumps** (Max Combo: **x${result.maxCombo}**).\n\n*${result.summary}*`,
                  gameProgress: {
                    elapsedSec: result.durationSec,
                    score: result.finalScore,
                    deltaScore: 0,
                    combo: result.maxCombo,
                    totalJumps: result.totalJumps,
                    turbo: result.maxCombo >= 3,
                    statusText: "Match finished successfully.",
                    isFinished: true,
                    summary: result.summary,
                  },
                };
              }
              return m;
            })
          );
        } catch (err: any) {
          setError(`Game Autopilot error: ${err?.message || err}`);
        } finally {
          setIsLoading(false);
        }
        return;
      }

      // Only execute workflow if user explicitly types an automation command (e.g. /wf, run workflow)
      if (cleanLower.startsWith("/wf ") || cleanLower.startsWith("run workflow")) {
        const queryTerm = cleanLower.replace(/^\/(?:wf|workflow)\s+|^run\s+workflow\s+/i, "");
        const matchedWf = await workflowStore.findMatchingWorkflow("*", queryTerm);
        if (matchedWf) {
          await runSavedWorkflow(matchedWf, content);
          return;
        }
      }

      // Web tasks (search, filter, add to cart, open pages, create/type/run) run on the live DOM with
      // per-step verification and graph memory; everything else goes to the model pipeline below.
      // A question ("Can I pay by card?") is not a task for the rule planner. If the page answers it, Smart mode is skipped too.
      const ruleAnswer = resumeSnapshot ? null : answerOnPage(content);
      const answerable = ruleAnswer !== null;
      if (!resumeSnapshot && !isPageQuestion(content) && shouldTake(content)) {
        return await runPlannerGoal(content);
      }
      // The rules found no answer on the page, or a weak one. The page reader (opt-in model) tries, and its answer must be backed by the page text.
      if (!resumeSnapshot && (!ruleAnswer || (ruleAnswer.score < 0.8 && !ruleAnswer.label && !YES_NO.test(content))) && isPageQuestion(content) && !OnScreenPerception.isScreenQuery(content)) {
        if (getReaderState().status === "ready") {
          const id = `asst_${Date.now()}`;
          const user = { id: `user_${Date.now()}`, role: "user" as const, content };
          setMessages((prev) => [...prev, user, { id, role: "assistant" as const, content: "Reading this page…" }]);
          setIsLoading(true);
          const found = await askReader(content).catch(() => null);
          setIsLoading(false);
          if (typeof found === "string" && ruleAnswer) { // a weak rule answer that the model does not back
            const reply = "I couldn't find that on this page.";
            setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: reply } : m)));
            return reply;
          }
          if (found && typeof found !== "string") {
            const from = found.text === found.quote ? "" : `\n\n> ${found.quote}`;
            setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: `${found.text}${from}\n\n_${found.text === found.quote ? "From this page, found" : "Written"} by Qwen3.5-0.8B on this device._` } : m)));
            return found.text;
          }
          setMessages((prev) => prev.filter((m) => m.id !== id && m.id !== user.id)); // the steps below answer this message
        } else if (!ruleAnswer) noteMissed();
      }
      // Smart mode: Chrome's on-device AI turns free wording into the same typed steps (guarded). If it is off,
      // not sure, or its output fails the guards, the older pipeline below handles the message as before.
      if (!resumeSnapshot && !answerable) {
        setIsLoading(true);
        const modelSteps = await planWithModel(content);
        if (modelSteps) return await runPlannerGoal(content, undefined, modelSteps);
        setIsLoading(false);
      }

      if (!escalationManagerRef.current || !harnessRef.current) {
        setError("AI Engine is initializing. Please wait a moment.");
        return;
      }

      let userMsg: DisplayMessage | undefined;
      if (!resumeSnapshot) {
        userMsg = {
          id: `user_${Date.now()}`,
          role: "user",
          content,
        };
        setMessages((prev) => [...prev, userMsg!]);
      }
      setIsLoading(true);
      setError(null);
      setActiveSteps([]);
      setActiveThinking("");

      try {
        const activeTier = escalationManagerRef.current.currentTier;

        // Pass prior dialogue history to prevent amnesic execution
        const conversationHistory = (historyOverrideRef.current ?? messages).map((m) => ({
          role: m.role,
          content: m.content || "",
        }));

        // Siri-Style Coreference Resolution
        const corefResult = CoreferenceResolver.resolveAnaphora(content, conversationHistory);
        const effectiveGoal = corefResult.modified ? corefResult.resolvedQuery : content;

        // Siri-Style On-Screen Scene Understanding ("what's on my screen right now?")
        if (OnScreenPerception.isScreenQuery(effectiveGoal)) {
          const sceneSummary = OnScreenPerception.answerScreenQuery(effectiveGoal);
          const assistantMsg: DisplayMessage = {
            id: `asst_${Date.now()}`,
            role: "assistant",
            content: sceneSummary.naturalSummary,
            tierInfo: escalationManagerRef.current?.currentTierInfo,
          };

          const baseMessages = historyOverrideRef.current ?? messages;
          const updatedMessages = userMsg ? [...baseMessages, userMsg, assistantMsg] : [...baseMessages, assistantMsg];
          setMessages((prev) => [...prev, assistantMsg]);

          const siteOrigin = typeof window !== "undefined" ? window.location.origin : "web";
          const existingSession = await sessionStore.getSession(currentSessionId);
          await sessionStore.saveSession({
            id: currentSessionId,
            title: existingSession?.title || (userMsg?.content || content).slice(0, 35),
            siteOrigin,
            createdAt: existingSession?.createdAt || Date.now(),
            updatedAt: Date.now(),
            pinned: existingSession?.pinned,
            messages: updatedMessages,
          });
          await refreshSessions();
          return sceneSummary.naturalSummary;
        }

        // Relative spatial target resolution ("click the top button", "click first item")
        let targetGoal = effectiveGoal;
        if (OnScreenPerception.isSpatialAction(effectiveGoal)) {
          const spatial = OnScreenPerception.resolveSpatialTarget(effectiveGoal);
          if (spatial.selector) {
            targetGoal = `click ${spatial.selector}`;
          }
        }

        // Run the universal harness loop wrapping the text function
        const harnessResult = await harnessRef.current.runLoop(
          targetGoal,
          async (msgs) => {
            const prompt = msgs.map((m) => `${m.role}: ${m.content}`).join("\n");
            return await escalationManagerRef.current!.predictText(prompt, msgs);
          },
          activeTier,
          conversationHistory,
          resumeSnapshot
        );

        offerRef.current = harnessResult.offer ?? null;
        // No rule or model understood the sentence. If it sounds like something on this page, ask about that instead.
        if (/^I didn't catch that\./.test(harnessResult.final)) harnessResult.final = guessFromSentence(content) ?? harnessResult.final;
        const decisionTrace = harnessResult.decision || escalationManagerRef.current.lastDecisionTrace || undefined;
        const managerSpecs = escalationManagerRef.current.lastUiSpecs;
        let generatedUiSpecs: UISpec[] | undefined = managerSpecs && managerSpecs.length > 0 ? UISpecEngine.bindOrDrop(managerSpecs) : undefined;

        if (decisionTrace) {
          const rawSpecs: UISpec[] = [];
          if (decisionTrace.needsClarification && decisionTrace.distribution && decisionTrace.distribution.length > 0) {
            rawSpecs.push({
              kind: "choices",
              id: `choices_${Date.now()}`,
              prompt: "Select the intended element or action:",
              options: decisionTrace.distribution.map((d, i) => ({
                id: `opt_${i}`,
                label: d.label,
                score: d.score,
                ref: d.actionPayload?.args?.selector ? { selector: d.actionPayload.args.selector as string } : undefined,
                actionPayload: d.actionPayload,
              })),
            });
          }
          if (rawSpecs.length > 0) {
            const bound = UISpecEngine.bindOrDrop(rawSpecs);
            if (bound.length > 0) {
              generatedUiSpecs = [...(generatedUiSpecs || []), ...bound];
            }
          }
        }

        const assistantMsg: DisplayMessage = {
          id: `asst_${Date.now()}`,
          role: "assistant",
          content: harnessResult.final,
          tierInfo: escalationManagerRef.current.currentTierInfo,
          stepTrace: harnessResult.trajectory,
          isMacro: harnessResult.isMacro,
          durationMs: harnessResult.totalDurationMs,
          decision: decisionTrace,
          ui: generatedUiSpecs,
          plan: harnessResult.plan || currentPlan || undefined,
          thinking: harnessResult.thinking,
          tokensSavedPct: harnessResult.tokensSavedPct,
        };

        const baseMessages = historyOverrideRef.current ?? messages;
        const updatedMessages = userMsg ? [...baseMessages, userMsg, assistantMsg] : [...baseMessages, assistantMsg];
        setMessages((prev) => [...prev, assistantMsg]);
        await refreshEvalsData();

        // In voice mode the loop speaks the returned reply (voiceConversation.handleAutoSend). Speaking it here too
        // started the same reply twice, the second call cutting off the first.

        // Persist session to IndexedDB
        const siteOrigin = typeof window !== "undefined" ? window.location.origin : "web";
        const existingSession = await sessionStore.getSession(currentSessionId);
        await sessionStore.saveSession({
          id: currentSessionId,
          title: existingSession?.title || (userMsg?.content || content).slice(0, 35),
          siteOrigin,
          createdAt: existingSession?.createdAt || Date.now(),
          updatedAt: Date.now(),
          pinned: existingSession?.pinned,
          messages: updatedMessages,
        });
        await refreshSessions();
        return harnessResult.final;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed to execute request";
        console.error("[useChat] Error executing harness loop:", err);
        const errMsg = `⚠️ I encountered an issue processing your request: ${msg}. Please try asking about specific sections, features, or actions on this page.`;
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: "assistant",
            content: errMsg,
          },
        ]);
        setError(msg);
        return errMsg;
      } finally {
        setIsLoading(false);
        setActiveSteps([]);
      }
    },
    [currentSessionId, messages, refreshEvalsData, refreshSessions, runSavedWorkflow]
  );

  /**
   * User feedback handler (👍 / 👎 / "Escalate")
   * Directly feeds the Chrome AI Expert Judge Alignment Dataset!
   */
  const handleFeedback = useCallback(
    async (messageId: string, feedback: "up" | "down") => {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, feedback } : m))
      );

      // Record feedback in Expert Judge dataset
      const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");

      // Find matching trace
      const traces = await expertJudge.getAllTraces();
      const matchingTrace = traces.find((t) => t.userGoal === lastUserMsg?.content);
      if (matchingTrace) {
        await expertJudge.recordHumanFeedback(matchingTrace.id, feedback);
      }

      // If user gives negative feedback, escalate to next model tier
      if (feedback === "down" && escalationManagerRef.current) {
        await escalationManagerRef.current.escalate("User gave negative feedback on this response");

        // Re-run the user's last query using the higher tier
        if (lastUserMsg?.content) {
          sendMessage(lastUserMsg.content);
        }
      }

      await refreshEvalsData();
    },
    [messages, sendMessage, refreshEvalsData]
  );

  /**
   * Explicit user-triggered escalation button
   */
  const triggerEscalation = useCallback(async () => {
    if (!escalationManagerRef.current) return;
    await escalationManagerRef.current.escalate("User explicitly requested escalation to a higher tier");
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (lastUserMsg?.content) {
      sendMessage(lastUserMsg.content);
    }
    await refreshEvalsData();
  }, [messages, sendMessage, refreshEvalsData]);

  /**
   * Helper predictor using the current active model tier for evaluation
   */
  const predictForJudge = useCallback(
    async (prompt: string): Promise<string> => {
      if (!escalationManagerRef.current) {
        throw new Error("No engine available");
      }
      return await escalationManagerRef.current.predictText(prompt, [
        { role: "system", content: "You are an objective AI evaluation judge." },
        { role: "user", content: prompt },
      ]);
    },
    []
  );

  /**
   * Batch evaluate all unjudged traces using Chrome Built-in AI / LanguageModel
   * or the active local model with a generous 5-minute timeout.
   */
  const runBatchJudge = useCallback(async () => {
    setIsJudging(true);
    try {
      const traces = await expertJudge.getAllTraces();
      const unjudged = traces.filter((t) => !t.judgeEvaluation);
      if (unjudged.length === 0) return;

      for (const t of unjudged) {
        try {
          await expertJudge.judgeTrace(t, predictForJudge);
          // Refresh incrementally after each trace so user sees real-time progress
          await refreshEvalsData();
        } catch (traceErr) {
          console.warn(`Trace ${t.id} evaluation failed:`, traceErr);
        }
      }
    } catch (e) {
      console.error("Batch judge failed:", e);
    } finally {
      setIsJudging(false);
      await refreshEvalsData();
    }
  }, [predictForJudge, refreshEvalsData]);

  const judgeSingleTrace = useCallback(
    async (traceId: string) => {
      setIsJudging(true);
      try {
        const traces = await expertJudge.getAllTraces();
        const target = traces.find((t) => t.id === traceId);
        if (target) {
          await expertJudge.judgeTrace(target, predictForJudge);
        }
      } catch (e) {
        console.error("Single judge failed:", e);
      } finally {
        setIsJudging(false);
        await refreshEvalsData();
      }
    },
    [predictForJudge, refreshEvalsData]
  );

  const rateTrace = useCallback(async (traceId: string, feedback: "up" | "down") => {
    await expertJudge.recordHumanFeedback(traceId, feedback);
    await refreshEvalsData();
  }, [refreshEvalsData]);

  const setTier = useCallback(async (tier: ModelTier) => {
    if (!escalationManagerRef.current) return;
    await escalationManagerRef.current.setTier(tier);
    setCurrentTierInfo(escalationManagerRef.current.currentTierInfo);
  }, []);

  /** Drop everything from `index` on and send `text` as a new user turn. */
  const resendFrom = useCallback(
    async (index: number, text: string) => {
      if (isLoading || index < 0 || !text.trim()) return;
      const kept = messages.slice(0, index);
      historyOverrideRef.current = kept;
      setMessages(kept);
      try {
        await sendMessage(text);
      } finally {
        historyOverrideRef.current = null;
      }
    },
    [isLoading, messages, sendMessage]
  );

  /** Replace a user message with edited text and answer again from there. */
  const editAndResend = useCallback(
    (messageId: string, text: string) => resendFrom(messages.findIndex((m) => m.id === messageId), text),
    [messages, resendFrom]
  );

  /** Ask the same question again for a text-only answer. */
  const retryAnswer = useCallback(
    (assistantId: string) => {
      const i = messages.findIndex((m) => m.id === assistantId);
      let j = i - 1;
      while (j >= 0 && messages[j].role !== "user") j--;
      if (j >= 0) return resendFrom(j, messages[j].content || "");
    },
    [messages, resendFrom]
  );

  /** Hands-Free Siri Voice Conversation Loop Controls */
  const startVoiceLoop = useCallback(async (listen?: ListenMode): Promise<boolean> => {
    setVoiceLoopError(null);
    setMicIssue(null);
    if (listen) voiceConversationManager.setListenMode(listen);
    voiceConversationManager.updateConfig({
      onStateChange: (state, details) => {
        setVoiceLoopState(state);
        if (state === "listening" || state === "idle") setVoiceNote(null);
        if (state === "error") {
          setVoiceLoopError(details || "Voice conversation error");
          setMicIssue(voiceConversationManager.getMicIssue());
        } else {
          setMicIssue(null);
        }
      },
      onAudioLevel: (lvl) => setVoiceAudioLevel(lvl),
      onInterimTranscript: (text) => setVoiceTranscript(text),
      onSpeechNote: (note) => setVoiceNote(note),
      isAskingToClose: () => closeAskRef.current,
      onMicOffPhrase: (text) => { setVoiceTranscript(""); setVoiceAudioLevel(0); void sendMessage(text); },
      onUserSpoke: async (query) => {
        setVoiceTranscript("");
        const reply = await sendMessage(query);
        return reply ? spokenReply(reply) : undefined;
      },
    });

    const success = await voiceConversationManager.startLoop();
    if (!success) {
      setVoiceLoopState("error");
    }
    return success;
  }, [sendMessage]);

  const stopVoiceLoop = useCallback(() => {
    voiceConversationManager.stopLoop();
    setMicIssue(null);
    setVoiceLoopState("idle");
    setVoiceTranscript("");
    setVoiceAudioLevel(0);
  }, []);

  /** Called from a click in the voice bar: asks the browser for the microphone again (see micPermission.ts). */
  const retryVoiceMic = useCallback(async (): Promise<boolean> => voiceConversationManager.retryMicrophone(), []);

  const stopGeneration = useCallback(() => {
    setIsLoading(false);
    setActiveSteps([]);
    if (voiceConversationManager.isRunning()) {
      voiceConversationManager.cancelSpeaking();
    }
  }, []);

  const lastMsg = messages[messages.length - 1];
  const canEscalate = Boolean(
    error ||
    lastMsg?.feedback === "down" ||
    (lastMsg?.role === "assistant" && lastMsg?.decision?.confidence !== undefined && lastMsg.decision.confidence < 0.75)
  );

  return {
    messages,
    isLoading,
    stopGeneration,
    canEscalate,
    error,
    sendMessage,
    editAndResend,
    retryAnswer,
    engineStatus,
    currentTierInfo,
    prefetchStatus,
    modelLoadingProgress,
    nanoSupported,
    nanoDiagnostic,
    activeSteps,
    activeThinking,
    evalMetrics,
    recentTraces,
    siteMacros,
    isJudging,
    pageAnalysis,
    reanalyzePage,
    setTier,
    handleFeedback,
    triggerEscalation,
    runBatchJudge,
    judgeSingleTrace,
    rateTrace,
    refreshEvalsData,
    currentSessionId,
    sessionsList,
    createNewSession,
    switchSession,
    deleteSession,
    togglePinSession,
    renameSession,
    searchSessions,
    voiceLoopState,
    voiceTranscript,
    voiceAudioLevel,
    voiceLoopError,
    micIssue,
    retryVoiceMic,
    startVoiceLoop,
    stopVoiceLoop,
    closeAsked,
    answerClose,
    isLocalTTS: voiceConversationManager.isLocalTTS(),
    listenLabel: voiceConversationManager.getListenLabel(),
    speechEngine: voiceConversationManager.getSpeechEngine(),
    voiceNote,
    executeDirectAction,
    runSavedWorkflow,
    evaluateEnsembleDecision,
    executeBatchProposal,
    cancelBatchProposal,
    abortBatchExecution,
    isRecordingMacro,
    startMacroRecording,
    stopMacroRecording,
    currentPlan,
    approvePlan,
    rejectPlan,
    pendingSafetyConfirmation,
    approveSafetyAction,
    rejectSafetyAction,
  };
}
