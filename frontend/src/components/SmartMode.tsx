import React, { useEffect, useState } from "react";
import { Sparkles, Zap } from "lucide-react";
import { smartMode, type SmartStatus } from "../lib/smart/smartMode";
import { disableReader, getReaderState, onReaderState } from "../lib/llm/pageReader";
import { isPhone } from "../lib/deviceCheck";
import { dismissLiquid, enableLiquid, liquidDismissed, liquidOn, webgpuAvailable } from "../lib/smart/liquidHelper";
import { onPermissionsChange } from "../lib/permissions";
import { MODEL_REGISTRY, formatSize } from "../lib/modelRegistry";

function useSmart(): SmartStatus {
  const [s, setS] = useState<SmartStatus>(smartMode.status);
  useEffect(() => smartMode.onStatus(setS), []);
  return s;
}

/** One small status pill in the header. There is no model menu: the mode is chosen automatically. */
export const SmartChip: React.FC = () => {
  const s = useSmart();
  if (s.state === "checking") return null;
  const label =
    s.state === "ready" ? "Smart" : s.state === "downloading" ? `${Math.round(s.progress * 100)}%` : s.state === "offer" ? "Smart off" : "Fast";
  const Icon = s.state === "ready" || s.state === "downloading" ? Sparkles : Zap;
  return (
    <span
      role="status"
      data-testid="smart-chip"
      data-state={s.state}
      title={`${s.engine}. ${s.detail}`}
      aria-label={`Mode: ${label}. ${s.detail}`}
      className="shrink-0 h-7 px-2.5 rounded-full border border-white/15 bg-white/5 flex max-[389px]:hidden items-center gap-1.5 text-[11.5px] font-semibold text-gray-100 whitespace-nowrap"
    >
      <Icon size={12} className={s.state === "ready" ? "text-emerald-300" : "text-gray-300"} />
      <span>{label}</span>
    </span>
  );
};

/** Offer, progress and error line. The button is the consent for Chrome's one-time download. */
export const SmartBanner: React.FC = () => {
  const s = useSmart();
  const [, force] = useState(0);
  if (s.state === "offer" && !smartMode.dismissed()) {
    return (
      <div data-testid="smart-banner" className="p-3 rounded-xl bg-[var(--eo-bg-raised,#121a2b)] border border-white/10 text-gray-200 space-y-2">
        <p className="text-[12.5px] leading-snug">
          <b className="text-white">Smart mode.</b> {s.detail} It understands more ways of saying things. Everything stays on this device.
        </p>
        <div className="flex items-center gap-2">
          <button type="button" className="neo-btn-run text-[13px] min-h-[44px] px-3" onClick={() => { smartMode.enable(); }}>
            {s.availability === "downloading" ? "Continue download" : "Turn on Smart mode"}
          </button>
          <button type="button" className="text-[13px] text-gray-300 hover:text-white px-3 min-h-[44px] cursor-pointer" onClick={() => { smartMode.dismiss(); force((n) => n + 1); }}>
            Not now
          </button>
        </div>
      </div>
    );
  }
  if (s.state === "downloading") {
    const pct = Math.round(s.progress * 100);
    return (
      <div data-testid="smart-banner" className="p-3 rounded-xl bg-[var(--eo-bg-raised,#121a2b)] border border-white/10 text-gray-200 space-y-2">
        <p role="status" className="text-[12.5px]">Downloading Chrome's on-device AI: {pct}%. Fast rules work meanwhile.</p>
        <div className="w-full bg-gray-900/90 rounded-full h-1.5 overflow-hidden border border-white/10" aria-hidden="true">
          <div className="bg-[var(--eo-accent,#a5b4fc)] h-full rounded-full transition-all duration-300" style={{ width: `${Math.max(3, pct)}%` }} />
        </div>
      </div>
    );
  }
  if (s.state === "error") {
    return (<>
      <p data-testid="smart-banner" role="status" className="text-[12px] text-amber-200 px-1">{s.detail}</p>
      <LiquidOffer />
    </>);
  }
  if (s.state === "unavailable") return <LiquidOffer />;
  return null;
};

/** Says what the page reader does in the background after a question without an answer. It asks nothing; Stop turns it off for good. */
export const ReaderNotice: React.FC = () => {
  const [st, setSt] = useState(getReaderState());
  useEffect(() => onReaderState(setSt), []);
  const m = MODEL_REGISTRY["qwen35-reader"];
  if (st.status === "error") return <p data-testid="reader-status" role="status" className="text-[12px] text-amber-200 px-1">{m.name} could not start: {st.error}. Fast rules still work.</p>;
  if (st.status === "ready" && st.askAgain) return <p data-testid="reader-status" role="status" className="text-[12px] text-gray-300 px-1">I can now read this page more closely. Ask me again.</p>;
  if (st.status !== "loading") return null;
  return (
    <div data-testid="reader-status" className="flex items-center justify-between gap-2 px-1 text-[12px] leading-snug text-gray-300">
      <p>
        {st.progress > 0
          ? <>I'm downloading {m.name} ({formatSize(m.sizeMB)}) in the background, to answer more questions on this device. <span className="tabular-nums">{Math.round(st.progress * 100)}%</span></>
          : <>Starting {m.name} on this device.</>}
      </p>
      <button type="button" aria-label={`Stop ${m.name}`} className="shrink-0 min-h-[44px] px-3 text-gray-300 hover:text-white cursor-pointer" onClick={() => { disableReader().catch(() => undefined); }}>Stop</button>
    </div>
  );
};

/**
 * Shown only when Chrome's built-in AI cannot run here and the device has WebGPU: offers the Liquid LFM3 model
 * as the helper that matches free wording to a control. The button is the consent for the download.
 */
export const LiquidOffer: React.FC = () => {
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [, force] = useState(0);
  useEffect(() => { webgpuAvailable().then(setGpu); return onPermissionsChange(() => force((n) => n + 1)); }, []);
  if (!gpu || liquidOn() || liquidDismissed() || isPhone()) return null;
  const m = MODEL_REGISTRY["liquid-lfm3"];
  return (
    <div data-testid="liquid-offer" className="p-3 rounded-xl bg-[var(--eo-bg-raised,#121a2b)] border border-white/10 text-gray-200 space-y-2">
      <p className="text-[12.5px] leading-snug">
        <b className="text-white">Smarter clicks.</b> Chrome's built-in AI is not available here. {m.name} can match your words to
        buttons and links instead: a {formatSize(m.sizeMB)} download, runs on this device's GPU, nothing leaves it.
        It only acts when it is clearly sure. Licence: {m.license}.
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className="neo-btn-run text-[13px] min-h-[44px] px-3" onClick={() => { enableLiquid().catch(() => undefined); force((n) => n + 1); }}>
          Turn on ({formatSize(m.sizeMB)})
        </button>
        <button type="button" className="text-[13px] text-gray-300 hover:text-white px-3 min-h-[44px] cursor-pointer" onClick={() => { dismissLiquid(); force((n) => n + 1); }}>
          Not now
        </button>
      </div>
    </div>
  );
};
