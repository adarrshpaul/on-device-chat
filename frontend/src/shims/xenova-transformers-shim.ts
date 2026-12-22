/**
 * Inert stand-in for `@xenova/transformers`, used ONLY as a build-time alias.
 *
 * Why this exists: `@babycommando/entity-db` (the vector store behind local vector memory) runs
 *   const pipePromise = pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
 * at module top level, so merely importing it starts a ~23 MB model download through its own copy
 * of transformers.js v2 (second ONNX runtime, `env.localModelPath = "/huggingface"`). That breaks two
 * rules of this library: no model download without the user's permission
 * (`eo_ondevice_model_permission`), and no second ML runtime in the bundle.
 *
 * The vite configs alias `@xenova/transformers` to this file, so the bundle contains none of the real
 * package and the import-time call does nothing. We only call EntityDB's `*ManualVectors` methods
 * with embeddings from this library's own MiniLM pipeline (compactEngine.ts). If anything calls
 * EntityDB's text methods (`insert`, `query`, ...) the pipeline function below throws on purpose —
 * there is no silent fallback.
 */

export const __ON_DEVICE_CHAT_XENOVA_SHIM__ = true;

export const env: Record<string, unknown> = {};

export async function pipeline(task?: string, model?: string): Promise<(...args: unknown[]) => never> {
  return () => {
    throw new Error(
      `[on-device-chat] EntityDB tried to embed text itself (task="${task}", model="${model}"). ` +
        `This build ships EntityDB as a vector store only. Pass vectors to insertManualVectors/queryManualVectors.`
    );
  };
}
