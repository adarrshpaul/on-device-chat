import { useState, useRef } from "react";
import { marked } from "marked";
import ToolCallCard from "./ToolCallCard";
import { DecisionCard } from "./DecisionCard";
import { ActionOutputCard } from "./ActionOutputCard";
import { BatchConfirmationCard } from "./BatchConfirmationCard";
import { GameAutopilotCard } from "./GameAutopilotCard";
import { ThinkingAccordion } from "./ThinkingAccordion";
import UISpecRenderer from "./UISpecRenderer";
import type { DisplayMessage } from "../hooks/useChat";
import type { BatchProposal } from "../lib/types";
import {
  ThumbsUp,
  ThumbsDown,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  Terminal,
  Copy,
  Check,
  Pencil,
  RotateCcw,
} from "lucide-react";
import type { AgentStepTrace } from "../lib/expertJudge";

interface MessageBubbleProps {
  message: DisplayMessage;
  onFeedback?: (messageId: string, feedback: "up" | "down") => void;
  onEscalate?: () => void;
  onSelectOption?: (optionLabel: string) => void;
  onExecuteAction?: (actionName: string, payload?: Record<string, unknown>) => void;
  onSaveToWorkflow?: (title: string, actionName: string, target?: string) => void;
  onApproveBatch?: (proposal: BatchProposal) => void;
  onCancelBatch?: (proposalId: string) => void;
  /** Edit a user message and answer again from there */
  onEdit?: (messageId: string, text: string) => void;
  /** Ask the question again (text-only answers) */
  onRetry?: (messageId: string) => void;
  isLoading?: boolean;
  /** The answer to this user message clicked or typed on the page */
  causedActions?: boolean;
}

/** Copy text, falling back to a hidden textarea where the async clipboard is blocked (insecure origin, policy). */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Wrap rendered code blocks so each gets a copy button (handled by delegation in handleProseClick). */
function withCodeCopy(html: string): string {
  return html
    .replace(/<pre>/g, '<div class="g4-code"><button type="button" class="g4-code-copy" data-g4-copy="1">Copy</button><pre>')
    .replace(/<\/pre>/g, "</pre></div>");
}

function formatToolSummary(trace: AgentStepTrace[]): string {
  if (!trace || trace.length === 0) return "";
  const inspectStep = trace.find(
    (s) =>
      s.tool === "browse" &&
      (s.args?.action === "inspect" || s.args?.action === "see")
  );
  if (inspectStep) {
    return "inspected page elements";
  }
  const clickStep = trace.find(
    (s) => s.tool === "browse" && s.args?.action === "click"
  );
  if (clickStep) {
    const sel = (clickStep.args?.selector as string) || "element";
    return `clicked ${sel}`;
  }
  if (trace.length === 1) {
    return `executed ${trace[0].tool}`;
  }
  return `executed ${trace.length} harness steps`;
}

// Steps that only look at the page. Anything not listed counts as acting (deny by default), so Retry stays
// hidden on answers that clicked, typed, navigated or ran code: retrying those would do it again.
const READ_ONLY_TOOLS = new Set(["read", "final", "search", "ask", "note", "update_task", "update_todo"]);
const READ_ONLY_BROWSE = new Set([
  "inspect", "see", "look", "find", "read", "extract", "extract_data", "scrape", "map", "overview", "sitemap",
  "snapshot", "som", "ocr", "visual", "list_tabs", "hover", "scroll", "wait", "sleep", "pause", "jump", "teleport",
  "tour", "guide", "explore", "badge", "badges",
]);
export function stepActsOnPage(st: AgentStepTrace): boolean {
  if (st.tool === "browse") return !READ_ONLY_BROWSE.has(String(st.args?.action ?? ""));
  return !READ_ONLY_TOOLS.has(st.tool);
}

const stripEmoji = (t: string) => t.replace(/^[\p{Emoji}\p{Symbol}\s]+/u, "").trim();

export function sanitizeMarkdownHtml(html: string): string {
  if (!html || typeof html !== "string") return "";
  let clean = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "");
  clean = clean.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
  clean = clean.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "");
  clean = clean.replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, "");
  clean = clean.replace(/<embed\b[^>]*>/gi, "");
  clean = clean.replace(/\son\w+\s*=\s*["'][^"']*["']/gi, "");
  clean = clean.replace(/\son\w+\s*=\s*[^\s>]+/gi, "");
  clean = clean.replace(/href\s*=\s*["']\s*(?:javascript|data|vbscript):[^"']*["']/gi, 'href="#"');
  return clean;
}

const ALLOWED_PROSE_ACTIONS = new Set([
  "run_workflow",
  "view_trace",
  "toggle_theme",
  "explain_step",
  "view_evals",
  "select_option",
  "copy_code",
]);

export default function MessageBubble({
  message,
  onFeedback,
  onEscalate,
  onSelectOption,
  onExecuteAction,
  onSaveToWorkflow,
  onApproveBatch,
  onCancelBatch,
  onEdit,
  onRetry,
  isLoading,
  causedActions,
}: MessageBubbleProps) {
  const [showSteps, setShowSteps] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "fail">("idle");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const editRef = useRef<HTMLTextAreaElement>(null);

  const copyMessage = async () => {
    const ok = await copyText(message.content || "");
    setCopyState(ok ? "ok" : "fail");
    setTimeout(() => setCopyState("idle"), 1500);
  };

  const handleProseClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const copyBtn = (e.target as HTMLElement).closest("[data-g4-copy]") as HTMLButtonElement | null;
    if (copyBtn) {
      e.preventDefault();
      e.stopPropagation();
      const code = copyBtn.parentElement?.querySelector("pre")?.textContent || "";
      copyText(code).then((ok) => {
        copyBtn.textContent = ok ? "Copied" : "Couldn't copy";
        setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
      });
      return;
    }
    const target = (e.target as HTMLElement).closest("a");
    if (!target) return;
    const href = target.getAttribute("href") || "";
    if (href.startsWith("action:")) {
      e.preventDefault();
      e.stopPropagation();
      const raw = href.slice(7).trim();
      const [act, search] = raw.split("?");
      if (!ALLOWED_PROSE_ACTIONS.has(act)) {
        console.warn(`[MessageBubble] Blocked unauthorized action link from prose: "${act}"`);
        return;
      }
      const payload: Record<string, unknown> = {};
      if (search) {
        try {
          const params = new URLSearchParams(search);
          params.forEach((v, k) => {
            payload[k] = v;
          });
        } catch {}
      }
      if (onExecuteAction) {
        onExecuteAction(act, payload);
      } else if (onSelectOption) {
        onSelectOption(act);
      }
    } else if (href.startsWith("workflow:")) {
      e.preventDefault();
      e.stopPropagation();
      const wfId = href.slice(9).trim();
      if (onExecuteAction) {
        onExecuteAction("run_workflow", { workflowId: wfId });
      }
    }
  };

  // System or escalation alert notice
  if (message.isEscalationNotice || message.role === "system") {
    return (
      <div className="my-2.5 px-3 py-2 rounded-[6px] bg-purple-950/30 border border-purple-500/30 text-purple-200 text-[12px] flex items-start gap-2">
        <ShieldAlert size={14} className="text-purple-400 mt-0.5 shrink-0" />
        <div className="flex-1">
          <div className="font-medium text-purple-300 text-[11px] mb-0.5">
            Model Escalation Triggered
          </div>
          <div
            className="g4-prose text-[12px]"
            onClick={handleProseClick}
            dangerouslySetInnerHTML={{ __html: sanitizeMarkdownHtml(marked(message.content || "") as string) }}
          />
        </div>
      </div>
    );
  }

  // User message: right-aligned rounded bubble with Edit and Copy (HuggingChat pattern)
  if (message.role === "user") {
    if (editing) {
      const submit = () => {
        const text = draft.trim();
        if (!text || !message.id) return;
        setEditing(false);
        onEdit?.(message.id, text);
      };
      return (
        <div className="flex flex-col items-end mb-4 gap-2">
          <textarea
            ref={editRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              } else if (e.key === "Escape") {
                setEditing(false);
              }
            }}
            rows={Math.min(6, Math.max(2, draft.split("\n").length))}
            className="g4-msg-edit"
            aria-label="Edit your message"
          />
          {causedActions && (
            <p className="text-[12px] text-amber-300 self-stretch">
              The first answer already acted on the page. Sending again won't undo that.
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className="g4-msg-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="button" className="g4-msg-btn g4-msg-btn-primary" onClick={submit} disabled={!draft.trim()}>
              Send
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="group flex flex-col items-end mb-4">
        <div className="g4-msg-user select-text">{message.content}</div>
        <div className="g4-msg-actions">
          {onEdit && message.id && (
            <button
              type="button"
              className="g4-msg-action"
              disabled={isLoading}
              onClick={() => {
                setDraft(message.content || "");
                setEditing(true);
                requestAnimationFrame(() => editRef.current?.focus());
              }}
              title="Edit"
              aria-label="Edit message"
            >
              <Pencil size={13} />
            </button>
          )}
          <button type="button" className="g4-msg-action" onClick={copyMessage} title="Copy" aria-label="Copy message">
            {copyState === "ok" ? <Check size={13} /> : <Copy size={13} />}
          </button>
          {copyState === "fail" && <span className="text-[12px] text-amber-300">Couldn't copy</span>}
        </div>
      </div>
    );
  }

  // Assistant message: full-width, NO bubble, 16px body floor, with small model label and monospace tool row
  if (message.role === "assistant") {
    const toolSummary = message.stepTrace ? formatToolSummary(message.stepTrace) : "";

    return (
      <div className="flex flex-col mb-4 items-start w-full">
        {/* Action Output Card (if direct 1-click button or workflow step was run) */}
        {message.actionOutput && (
          <div className="mb-2 w-full">
            <ActionOutputCard
              output={message.actionOutput}
              onRepeat={
                onExecuteAction
                  ? () => onExecuteAction(message.actionOutput!.action, { target: message.actionOutput!.target })
                  : undefined
              }
              onSaveToWorkflow={
                onSaveToWorkflow
                  ? () =>
                      onSaveToWorkflow(
                        `${message.actionOutput!.action} action`,
                        message.actionOutput!.action,
                        message.actionOutput!.target
                      )
                  : undefined
              }
            />
          </div>
        )}

        {/* Who answered: the engine that actually ran (decision trace), else the tier recorded on the message.
            No hardcoded fallback: an unknown engine gets no label. */}
        {(message.decision?.engineUsed || message.tierInfo?.name) && (
        <div className="text-[12px] font-medium text-gray-400 mb-1.5 flex items-center gap-1.5 select-none">
          <span>{message.decision?.engineUsed || stripEmoji(message.tierInfo?.name || "")}</span>
          {message.durationMs && (
            <span className="text-[12px] text-gray-400 tabular-nums">
              · {message.durationMs}ms
            </span>
          )}
        </div>
        )}

        {/* Claude Mobile App Style: Thinking Accordion Pill & Summary Modal */}
        {(message.plan || (message.stepTrace && message.stepTrace.length > 0) || message.thinking) && (
          <div className="mb-2">
            <ThinkingAccordion
              plan={message.plan}
              stepTrace={message.stepTrace}
              durationMs={message.durationMs}
              tokensSavedPct={message.tokensSavedPct}
              thinking={message.thinking}
            />
          </div>
        )}

        {/* Monospace Tool Row when tools execute */}
        {message.stepTrace && message.stepTrace.length > 0 && (
          <div className="mb-2 w-full">
            <button
              onClick={() => setShowSteps(!showSteps)}
              className="text-[12px] font-mono text-gray-300 hover:text-white bg-white/4 hover:bg-white/8 px-2.5 py-1.5 rounded-[6px] border border-white/8 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Terminal size={12} className="text-purple-400 shrink-0" />
              <span>{toolSummary}</span>
              {showSteps ? (
                <ChevronDown size={12} className="text-gray-400 ml-1" />
              ) : (
                <ChevronRight size={12} className="text-gray-400 ml-1" />
              )}
            </button>

            {showSteps && (
              <div className="mt-1.5 p-2 space-y-1 font-mono text-[11px] bg-black/40 border border-white/6 rounded-[6px]">
                {message.stepTrace.map((st) => (
                  <div key={st.step} className="text-gray-400 text-[11px] py-0.5 border-b border-white/5 last:border-0">
                    <span className="text-purple-300 font-semibold">Step {st.step}: {st.tool}</span>
                    {st.observationSummary && (
                      <span className="text-gray-300 ml-1.5 truncate inline-block max-w-[280px] align-bottom">
                        • {st.observationSummary}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Decision Card (if candidate choice alternatives exist) */}
        {message.decision && (
          <div className="mb-2 w-full">
            <DecisionCard
              decision={message.decision}
              onSelectOption={onSelectOption}
              onExecuteAction={onExecuteAction}
              onSaveToWorkflow={onSaveToWorkflow}
            />
          </div>
        )}

        {/* Batch Confirmation Gate Card */}
        {message.batchProposal && (
          <div className="mb-2 w-full">
            <BatchConfirmationCard
              proposal={message.batchProposal}
              onApprove={onApproveBatch || ((p) => onExecuteAction?.("approve_batch", { proposal: p }))}
              onCancel={onCancelBatch || ((id) => onExecuteAction?.("cancel_batch", { proposalId: id }))}
            />
          </div>
        )}

        {/* Game Autopilot Progress Card */}
        {message.gameProgress && (
          <div className="mb-2 w-full">
            <GameAutopilotCard
              progress={message.gameProgress}
              onStop={() => onExecuteAction?.("stop_game")}
            />
          </div>
        )}

        {/* Typed UI Spec Cards (OpenUI / DIL Component Stream) */}
        {message.ui && message.ui.length > 0 && (
          <div className="mb-2 w-full">
            <UISpecRenderer
              specs={message.ui}
              onSelectChoice={onSelectOption}
              onExecuteAction={onExecuteAction}
            />
          </div>
        )}

        {/* Flat Text Content (No card bubble, blends into thread, 16px body floor) */}
        {message.content && (
          <div
            className="g4-prose g4-msg-assistant text-[15px] leading-[1.6] text-gray-100 w-full select-text"
            onClick={handleProseClick}
            dangerouslySetInnerHTML={{ __html: withCodeCopy(sanitizeMarkdownHtml(marked(message.content) as string)) }}
          />
        )}

        {/* Legacy Tool Calls Cards */}
        {message.tool_calls && message.tool_calls.length > 0 && (
          <div className="flex flex-col gap-1.5 mt-2 w-full">
            {message.tool_calls.map((call) => (
              <ToolCallCard key={call.id} toolCall={call} />
            ))}
          </div>
        )}

        {/* Actions: Copy, Retry (text-only answers: retrying an answer that acted on the page would act again), feedback */}
        <div className="flex items-center gap-1 mt-1.5 text-gray-400 select-none">
          <button type="button" onClick={copyMessage} className="g4-msg-action" title="Copy" aria-label="Copy response">
            {copyState === "ok" ? <Check size={13} /> : <Copy size={13} />}
          </button>
          {onRetry && message.id && (!message.actionOutput && !message.batchProposal && !message.gameProgress && !message.isMacro &&
          !(message.tool_calls && message.tool_calls.length > 0) &&
          !(message.stepTrace || []).some(stepActsOnPage)) && (
            <button
              type="button"
              onClick={() => onRetry(message.id!)}
              disabled={isLoading}
              className="g4-msg-action"
              title="Retry"
              aria-label="Retry this answer"
            >
              <RotateCcw size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={() => message.id && onFeedback?.(message.id, "up")}
            className={`g4-msg-action ${message.feedback === "up" ? "g4-msg-action-on" : ""}`}
            title="Helpful"
            aria-label="Helpful"
            aria-pressed={message.feedback === "up"}
          >
            <ThumbsUp size={13} />
          </button>
          <button
            type="button"
            onClick={() => message.id && onFeedback?.(message.id, "down")}
            className={`g4-msg-action ${message.feedback === "down" ? "g4-msg-action-on" : ""}`}
            title="Not helpful"
            aria-label="Not helpful"
            aria-pressed={message.feedback === "down"}
          >
            <ThumbsDown size={13} />
          </button>
          {copyState === "fail" && <span className="text-[12px] text-amber-300">Couldn't copy</span>}
          {message.feedback === "down" && onEscalate && (
            <button
              onClick={onEscalate}
              className="ml-auto text-[12px] text-[var(--eo-accent,#a5b4fc)] hover:text-white font-medium px-2 py-1 rounded cursor-pointer"
              title="Escalate model tier"
            >
              Try stronger model
            </button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
