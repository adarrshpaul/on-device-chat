import React, { useEffect, useState } from "react";
import { Sparkles, Zap } from "lucide-react";
import { smartMode, type SmartStatus } from "../lib/smart/smartMode";
import { enableReader, getReaderState, onReaderState, readerOn } from "../lib/llm/pageReader";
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

/** A phone visitor should not meet a download of hundreds of MB first. The settings still offer the models. */
const isPhone = () => window.matchMedia("(max-width: 640px), (max-height: 500px) and (pointer: coarse)").matches;

/** Offered once a page question got no answer. The button is the consent for the download. */
export const ReaderOffer: React.FC = () => {
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [st, setSt] = useState(getReaderState());
  const [hidden, setHidden] = useState(false);
  useEffect(() => { webgpuAvailable().then(setGpu); return onReaderState(setSt); }, []);
  const m = MODEL_REGISTRY["qwen35-reader"];
  if (st.status === "loading") return <p data-testid="reader-status" role="status" className="text-[12px] text-gray-300 px-1">Downloading {m.name}: {Math.round(st.progress * 100)}%. Fast rules work meanwhile.</p>;
  if (st.status === "error") return <p data-testid="reader-status" role="status" className="text-[12px] text-amber-200 px-1">{m.name} could not start: {st.error}. Fast rules still work.</p>;
  if (!gpu || !st.missed || hidden || readerOn() || isPhone()) return null;
  return (
    <div data-testid="reader-offer" className="p-3 rounded-xl bg-[var(--eo-bg-raised,#121a2b)] border border-white/10 text-gray-200 space-y-2">
      <p className="text-[12.5px] leading-snug">
        <b className="text-white">Answer more questions.</b> {m.name} can read this page and answer in its own words. It is a {formatSize(m.sizeMB)} download,
        runs on this device's GPU, and nothing leaves it. Answers without support in the page text are not shown. Licence: {m.license}.
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className="neo-btn-run text-[13px] min-h-[44px] px-3" onClick={() => { enableReader().catch(() => undefined); }}>Turn on ({formatSize(m.sizeMB)})</button>
        <button type="button" className="text-[13px] text-gray-300 hover:text-white px-3 min-h-[44px] cursor-pointer" onClick={() => setHidden(true)}>Not now</button>
      </div>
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
