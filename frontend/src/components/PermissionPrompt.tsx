import React, { useEffect, useRef, useState } from "react";
import { ShieldCheck, Download, Mic, Play, X } from "lucide-react";
import {
  PermissionRequest,
  answer,
  registerHost,
  listDecisions,
  resetDecision,
  resetAll,
  closePermissionManager,
  onPermissionsChange,
} from "../lib/permissions";

/**
 * The one permission prompt for the widget (model downloads, voice mode, running routines, managing choices).
 * Familiar shape: a centred dialog on desktop, a bottom sheet on phones, numbered options like Claude Code
 * (1 / 2 / 3, Enter = first option, Esc = cancel), and a Permissions list to undo "don't ask again".
 */
export const PermissionPrompt: React.FC = () => {
  const [req, setReq] = useState<PermissionRequest | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [choice, setChoice] = useState<string | undefined>(undefined);
  const [remember, setRemember] = useState(true);
  const [, forceRefresh] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => registerHost((r, m) => {
    setReq(r);
    setManagerOpen(m);
    if (r?.kind === "choose") {
      setChoice(r.defaultId ?? r.options.find((o) => !o.disabled)?.id);
      setRemember(true);
    }
  }), []);
  useEffect(() => onPermissionsChange(() => forceRefresh((n) => n + 1)), []);

  const open = Boolean(req) || managerOpen;

  // Focus the dialog on open and give focus back on close.
  useEffect(() => {
    if (open) {
      returnFocusRef.current = (document.activeElement as HTMLElement) ?? null;
      requestAnimationFrame(() => {
        dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      });
    } else {
      returnFocusRef.current?.focus?.();
    }
  }, [open, req]);

  if (!open) return null;

  const confirmOptions =
    req?.kind === "confirm"
      ? [
          { key: "1", label: req.allowLabel, run: () => answer({ decision: "once" }, false), primary: true },
          ...(req.alwaysLabel ? [{ key: "2", label: req.alwaysLabel, run: () => answer({ decision: "always" }, false), primary: false }] : []),
          { key: req.alwaysLabel ? "3" : "2", label: req.denyLabel, run: () => answer({ decision: "deny" }, false), primary: false },
        ]
      : [];

  const submitChoice = () => {
    if (req?.kind !== "choose" || !choice) return;
    answer({ decision: remember ? "always" : "once", choice }, remember);
  };
  const cancel = () => {
    if (req) answer({ decision: "deny" }, false);
    else closePermissionManager();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === "Tab") {
      // Keep focus inside the dialog.
      const items = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])") ?? []
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (req?.kind === "confirm") {
      const hit = confirmOptions.find((o) => o.key === e.key);
      if (hit) {
        e.preventDefault();
        hit.run();
      }
    } else if (req?.kind === "choose" && e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") {
      e.preventDefault();
      submitChoice();
    }
  };

  const scopeIcon = (scope: string) =>
    scope.startsWith("model:") ? Download : scope.startsWith("voice") ? Mic : scope.startsWith("run:") ? Play : ShieldCheck;
  const Icon = req ? scopeIcon(req.scope) : ShieldCheck;
  const decisions = managerOpen && !req ? listDecisions() : [];

  return (
    <div className="g4-perm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="g4-perm-title"
        className="g4-perm-dialog"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-start gap-3">
          <span className="g4-perm-icon">
            <Icon size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="g4-perm-title" className="text-[15px] font-semibold text-white leading-snug">
              {req ? req.title : "Permissions"}
            </h2>
            {req?.body && <p className="text-[13px] text-gray-300 mt-1 leading-snug">{req.body}</p>}
            {!req && (
              <p className="text-[13px] text-gray-300 mt-1 leading-snug">
                Choices you asked me to remember. Reset one and I will ask again next time.
              </p>
            )}
          </div>
          <button type="button" className="g4-perm-close" onClick={cancel} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        {req?.kind === "confirm" && req.facts && req.facts.length > 0 && (
          <dl className="g4-perm-facts">
            {req.facts.map((f) => (
              <div key={f.label} className="flex justify-between gap-3 py-1">
                <dt className="text-gray-400">{f.label}</dt>
                <dd className="text-gray-100 text-right">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {req?.kind === "confirm" && req.steps && req.steps.length > 0 && (
          <ol className="g4-perm-steps">
            {req.steps.slice(0, 5).map((s, i) => (
              <li key={i}>
                <span className="text-gray-400 tabular-nums">{i + 1}.</span> {s}
              </li>
            ))}
            {req.steps.length > 5 && <li className="text-gray-400">and {req.steps.length - 5} more steps</li>}
          </ol>
        )}

        {req?.kind === "confirm" && (
          <div className="flex flex-col gap-1.5 mt-4">
            {confirmOptions.map((o, i) => (
              <button
                key={o.key}
                type="button"
                data-autofocus={i === 0 ? true : undefined}
                onClick={o.run}
                className={o.primary ? "g4-perm-btn g4-perm-btn-primary" : "g4-perm-btn"}
              >
                <span className="g4-perm-key">{o.key}</span>
                <span className="flex-1 text-left">{o.label}</span>
              </button>
            ))}
            <p className="text-[12px] text-gray-400 mt-1">Press 1–{confirmOptions.length}, Enter for the first option, Esc to cancel.</p>
          </div>
        )}

        {req?.kind === "choose" && (
          <>
            <div role="radiogroup" aria-labelledby="g4-perm-title" className="flex flex-col gap-1.5 mt-4">
              {req.options.map((o) => {
                const selected = o.id === choice;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={o.disabled}
                    data-autofocus={selected ? true : undefined}
                    onClick={() => setChoice(o.id)}
                    className={selected ? "g4-perm-option g4-perm-option-selected" : "g4-perm-option"}
                  >
                    <span className={selected ? "g4-perm-radio g4-perm-radio-on" : "g4-perm-radio"} />
                    <span className="flex-1 min-w-0 text-left">
                      <span className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-white">{o.label}</span>
                        {o.badge && <span className="g4-perm-badge">{o.badge}</span>}
                      </span>
                      {o.description && <span className="block text-[12px] text-gray-300 mt-0.5">{o.description}</span>}
                      {o.disabled && o.disabledReason && (
                        <span className="block text-[12px] text-amber-300 mt-0.5">{o.disabledReason}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {req.rememberable && (
              <label className="flex items-center gap-2 mt-3 text-[13px] text-gray-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="g4-perm-check"
                />
                Remember my choice
              </label>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={cancel} className="g4-perm-btn g4-perm-btn-inline">
                {req.denyLabel}
              </button>
              <button
                type="button"
                onClick={submitChoice}
                disabled={!choice}
                className="g4-perm-btn g4-perm-btn-primary g4-perm-btn-inline"
              >
                {req.confirmLabel}
              </button>
            </div>
          </>
        )}

        {!req && managerOpen && (
          <div className="mt-4">
            {decisions.length === 0 ? (
              <p className="text-[13px] text-gray-400 py-3 text-center">Nothing remembered yet.</p>
            ) : (
              <ul className="g4-perm-facts">
                {decisions.map((d) => (
                  <li key={d.scope} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span className="block text-[13px] text-gray-100 truncate">{d.label || d.scope}</span>
                      <span className="block text-[12px] text-gray-400">
                        {d.decision === "always" ? (d.choice ? `Always: ${d.choice}` : "Always allowed") : "Declined"}
                      </span>
                    </span>
                    <button type="button" className="g4-perm-btn g4-perm-btn-inline" onClick={() => resetDecision(d.scope)}>
                      Reset
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-end gap-2 mt-4">
              {decisions.length > 0 && (
                <button type="button" className="g4-perm-btn g4-perm-btn-inline" onClick={() => resetAll()}>
                  Reset all
                </button>
              )}
              <button
                type="button"
                data-autofocus
                className="g4-perm-btn g4-perm-btn-primary g4-perm-btn-inline"
                onClick={() => closePermissionManager()}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
