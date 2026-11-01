"""S1 spike: attach LiquidAI LFM2.5-1.2B-Instruct as a vega-U reader and compare it with the shipped Qwen3.5-0.8B reader.

Steps:
  1. vegaml.attach() fits a port for LFM2.5 onto the frozen vega-U engine (1,000 alignment texts), calibrated on
     the first 400 labelled examples.
  2. The shipped Qwen3.5-0.8B reader is copied locally and calibrated on the same 400 examples.
  3. Both readers answer the held-out 200 examples; accuracy, abstain rate and latency are written to results.json.

Data is vegaml's synthetic starter kit (template-generated). The numbers say whether the attach works and how the two
readers compare on that kit; they say nothing about on-device-chat decisions yet.
"""

import json
import os
import shutil
import statistics
import sys
import time
from pathlib import Path
from typing import Dict, List

import vegaml
from vegaml.hub import fetch

HERE = Path(__file__).parent
LFM_ID = "LiquidAI/LFM2.5-1.2B-Instruct"
N_CALIB = 400
N_TEXTS = int(os.environ.get("N_TEXTS", "200"))  # alignment texts; 100 is the floor, 1,000+ recommended


def evaluate(v, examples: List, questions: Dict) -> Dict:
    """Answer every held-out example and score each question against its label."""
    per_q = {q: {"n": 0, "correct": 0, "abstain": 0, "correct_when_answered": 0} for q in questions}
    latencies = []
    for state, labels in examples:
        r = v.decide(state, questions)
        latencies.append(r["latency_ms"])
        for qid, gold in labels.items():
            a = r["answers"][qid]
            q = questions[qid]
            if q["type"] == "choice":
                pred = a["choice"]
            elif q["type"] == "score":
                pred = a["score"]
            else:
                pred = a["boolean"] >= 0.5
            ok = pred == gold
            s = per_q[qid]
            s["n"] += 1
            s["correct"] += int(ok)
            s["abstain"] += int(a["abstain"])
            s["correct_when_answered"] += int(ok and not a["abstain"])
    out = {}
    for qid, s in per_q.items():
        answered = s["n"] - s["abstain"]
        out[qid] = {
            "n": s["n"],
            "accuracy": round(s["correct"] / s["n"], 3),
            "abstain_rate": round(s["abstain"] / s["n"], 3),
            "accuracy_when_answered": round(s["correct_when_answered"] / answered, 3) if answered else None,
        }
    out["latency_ms_p50"] = round(statistics.median(latencies), 1)
    out["latency_ms_p95"] = round(sorted(latencies)[int(0.95 * len(latencies)) - 1], 1)
    return out


def main() -> None:
    texts = [t for t in (HERE / "sample_attach_texts.txt").read_text().splitlines() if t.strip()][:N_TEXTS]
    kit = json.loads((HERE / "sample_calibrate.json").read_text())
    questions = kit["questions"]
    examples = [(s, l) for s, l in kit["examples"]]
    calib, test = examples[:N_CALIB], examples[N_CALIB:]
    results: Dict = {"lfm_id": LFM_ID, "n_attach_texts": len(texts), "n_calib": len(calib), "n_test": len(test)}

    lfm_dir = HERE / f"vega-u-lfm25-1.2b-t{len(texts)}"
    if not (lfm_dir / "vega_config.json").exists():
        t0 = time.time()
        report = vegaml.attach(LFM_ID, texts=texts, out_dir=str(lfm_dir), examples=calib, questions=questions,
                              batch_size=2, max_len=1024)
        results["attach_minutes"] = round((time.time() - t0) / 60, 1)
        results["attach_report"] = report
        print(json.dumps(report, indent=1, default=str)[:3000], flush=True)

    qwen_dir = HERE / "vega-u-qwen35-0.8b"
    if not (qwen_dir / "vega_config.json").exists():
        shutil.copytree(fetch(None), qwen_dir, symlinks=False)
        vegaml.calibrate(str(qwen_dir), calib, questions)

    for name, path in (("lfm25_1.2b", lfm_dir), ("qwen35_0.8b", qwen_dir)):
        v = vegaml.load(str(path))
        results[name] = evaluate(v, test, questions)
        print(name, json.dumps(results[name]), flush=True)
        del v

    (HERE / f"results-t{len(texts)}.json").write_text(json.dumps(results, indent=1, default=str))
    print("wrote", HERE / f"results-t{len(texts)}.json")


if __name__ == "__main__":
    sys.exit(main())
