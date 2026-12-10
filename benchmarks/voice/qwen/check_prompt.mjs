// Checks that Qwen3's chat template with enable_thinking:false ends with an empty think block,
// so the first generated token is the answer letter. Tokenizer only (no model weights).
import { AutoTokenizer } from "@huggingface/transformers";
const tok = await AutoTokenizer.from_pretrained("onnx-community/Qwen3-0.6B-ONNX");
const prompt = 'Goal: "add keyboard"\nHistory: start\n\nWhich shortlisted element should be targeted?\nA. <button> "Add to cart"\nB. None of the above\n\nAnswer with the label only.';
const ids = tok.apply_chat_template([{ role: "user", content: prompt }], { add_generation_prompt: true, enable_thinking: false, return_dict: true, tokenize: true });
const text = tok.decode(ids.input_ids.tolist ? ids.input_ids.tolist()[0] : ids.input_ids.data, { skip_special_tokens: false });
console.log(JSON.stringify(text.slice(-120)));
console.log("letters single-token:", "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").every((l) => tok.encode(l, { add_special_tokens: false }).length === 1));
console.log("ends with empty think:", /<think>\s*<\/think>\s*$/.test(text));
