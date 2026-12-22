/** Can this device take a large background model download? The settings still offer the models when the answer is no. */
import { isAirgap } from "./permissions";

/** A phone visitor should not meet a download of hundreds of MB. */
export const isPhone = () => window.matchMedia("(max-width: 640px), (max-height: 500px) and (pointer: coarse)").matches;

/**
 * True when a model of `sizeMB` can download and run here without getting in the way: a real GPU with 16-bit floats, not a phone or
 * tablet, no data saver or slow connection, 8 GB of memory where the browser says so, and free storage for three times the size.
 */
export async function canTakeModel(sizeMB: number): Promise<boolean> {
  try {
    if (isAirgap() || isPhone()) return false;
    const n = navigator as any;
    if (n.webdriver) return false; // robots: no 489 MB per page load
    if (n.connection?.saveData || /^(slow-2g|2g|3g)$/.test(n.connection?.effectiveType ?? "")) return false;
    // Safari and Firefox do not tell the memory. An iPad says that it is a Mac, but it has a touch screen.
    if (n.deviceMemory === undefined ? n.maxTouchPoints > 1 : n.deviceMemory < 8) return false;
    const adapter = await n.gpu?.requestAdapter();
    if (!adapter?.features.has("shader-f16") || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) return false;
    const e = await n.storage?.estimate?.();
    return !e?.quota || e.quota - (e.usage ?? 0) > sizeMB * 3e6;
  } catch { return false; }
}
