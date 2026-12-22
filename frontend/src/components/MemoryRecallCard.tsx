import { useState } from "react";
import { Brain, ChevronDown, ChevronRight } from "lucide-react";
import type { RecalledMemory } from "../lib/vectorMemory";

interface MemoryRecallCardProps {
  recalled: RecalledMemory[];
}

/**
 * Shows which earlier turns local vector memory recalled for an answer.
 * Rendered as plain text nodes: stored answers may come from untrusted pages, so no HTML is injected.
 */
export function MemoryRecallCard({ recalled }: MemoryRecallCardProps) {
  const [open, setOpen] = useState(false);
  if (!recalled || recalled.length === 0) return null;

  return (
    <div className="mt-2 w-full" data-eo-memory-recall="true">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-[12px] text-gray-300 hover:text-white bg-white/4 hover:bg-white/8 px-2.5 py-1.5 rounded-[6px] border border-white/8 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        aria-expanded={open}
        title="Recalled by embedding similarity from earlier chats stored on this device (EntityDB, IndexedDB)"
      >
        <Brain size={12} className="text-emerald-400 shrink-0" />
        <span>
          Recalled {recalled.length} earlier {recalled.length === 1 ? "turn" : "turns"} from local vector memory
        </span>
        {open ? <ChevronDown size={12} className="text-gray-400" /> : <ChevronRight size={12} className="text-gray-400" />}
      </button>

      {open && (
        <div className="mt-1.5 p-2 space-y-1.5 text-[11px] bg-black/40 border border-white/6 rounded-[6px]">
          {recalled.map((m, i) => (
            <div key={`${m.key}_${i}`} className="border-b border-white/5 last:border-0 pb-1.5 last:pb-0">
              <div className="text-gray-400 text-[10px] mb-0.5">
                {m.at ? new Date(m.at).toLocaleString() : "unknown date"} · similarity {m.similarity.toFixed(2)}
              </div>
              <div className="text-gray-200 break-words">
                <span className="text-gray-400">You asked: </span>
                {m.question}
              </div>
              <div className="text-gray-300 break-words">
                <span className="text-gray-400">Answer then: </span>
                {m.answer}
              </div>
            </div>
          ))}
          <div className="text-[10px] text-gray-500">
            Matched by MiniLM embeddings, stored on this device only. A match can be unrelated or out of date.
          </div>
        </div>
      )}
    </div>
  );
}

export default MemoryRecallCard;
