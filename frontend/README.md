# EdgeOperator (`on-device-chat`)

[![npm version](https://img.shields.io/npm/v/on-device-chat.svg?style=flat-square&color=blue)](https://www.npmjs.com/package/on-device-chat)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=flat-square)](https://opensource.org/licenses/Apache-2.0)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-agent.paulcreates.online-emerald?style=flat-square)](https://agent.paulcreates.online)

**A chat, voice and page agent that you add to a website. It runs in the visitor's browser.**

EdgeOperator and `on-device-chat` are the same product: EdgeOperator is the name, `on-device-chat` is the npm package.
It answers questions about the page, finds things, fills and clicks, and repeats routines. Fixed rules do the acting.
AI models are optional and can only suggest.

This README describes version 0.5.0. The npm badge above shows the version that `npm install` gives you.

**[Try the demo](https://agent.paulcreates.online)**

## Quick start

### Script tag

```html
<script src="https://cdn.jsdelivr.net/npm/on-device-chat@0/dist/edge-operator.min.js" data-auto-init></script>
```

`@0` follows new 0.x versions. In production, pin the exact version that you tested, for example `@0.3.0`.

To start it yourself, leave out `data-auto-init`:

```html
<script src="https://cdn.jsdelivr.net/npm/on-device-chat@0/dist/edge-operator.min.js"></script>
<script>
  EdgeOperator.init({ mode: 'auto', defaultOpen: true });
</script>
```

### Web component

```html
<script src="https://cdn.jsdelivr.net/npm/on-device-chat@0/dist/edge-operator.min.js"></script>
<edge-operator default-open="true" tier="auto"></edge-operator>
```

### React

```bash
npm install on-device-chat
```

```tsx
import { ChatWidget, EdgeOperator } from 'on-device-chat';
import 'on-device-chat/style.css';

export default function App() {
  return (
    <>
      <ChatWidget config={{ defaultOpen: false, mode: 'auto' }} />
      <button onClick={() => EdgeOperator.open({ panel: 'workflows' })}>Open automations</button>
    </>
  );
}
```

React 18 or later is the only peer dependency.

## What it does

| Feature | What happens |
|---|---|
| **Page answers** | Answers from the text of the page and shows the line it used. If it finds nothing, it says so. |
| **Page tasks** | Search, filter, navigate, type, click and add to cart by request. |
| **Voice** | Hands-free conversation or dictation, with speech recognition on the device or by the browser. |
| **Safety gate** | Asks before actions such as delete, checkout or placing an order. |
| **Teach once, repeat** | Record one row or card, then repeat it on similar items after you approve. |
| **Form steps and element picker** | Turns the fields on the page into editable steps. |
| **Table export** | Saves a table or list as CSV or JSON. |
| **Playwright export** | Turns a recorded routine into a `@playwright/test` script. |

## Models

Rules work with no download. Each model below needs WebGPU or a recent browser, and the widget asks the visitor before it downloads one.

| Model | Used for | Download |
|---|---|---|
| Chrome Gemini Nano | Free wording, if Chrome has it | managed by Chrome |
| MiniLM | Search by meaning | 23 MB |
| SmolLM2-135M | Small chat model | 182 MB |
| Whisper base and Silero | Speech recognition | 293 MB |
| KittenTTS 2 nano / Kokoro-82M | Natural voices | 27 MB / 335 MB |
| Qwen3.5-0.8B | Page questions that the rules cannot answer | 489 MB |
| Liquid LFM3-1.7B | Optional decision helper | 1,088 MB |
| Gemma 2 2B (WebLLM) | Larger chat model | 1,493 MB |

"Reflex", "Vega" and "Laya" in the interface and the API are names of small scorers in this package, not of language models.

### Model licences

The on-device decision model, [Liquid LFM3-1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B) (ONNX export [onnx-community/LFM3-1.7B-ONNX](https://huggingface.co/onnx-community/LFM3-1.7B-ONNX), q4f16, about 1.09 GB), is downloaded from Hugging Face at runtime, only after the user clicks **Enable**. It is not bundled in this package. It is under the **LFM Open License v1.0**: commercial use is licensed only for organisations below US$10M annual revenue. Check that this fits your use before enabling it in a product.

## Where data goes

By default the widget sends no chat text, page text or form input to a server. These are the requests it can make:

- **Libraries and models:** from jsDelivr and Hugging Face, when a feature needs them. Those hosts see a normal file request.
- **Chrome speech recognition:** if the user picks it, Chrome sends the audio to Google. "On this device" uses Whisper and does not.
- **Gemini API:** if you give a `geminiConfig.apiKey`, chat goes to Google. This is also true for `mode: 'auto'`.
- **Guide hints:** off, unless the site owner calls `vegaEdgeBridge.setEndpoint(url)`. Then activity on the page goes to that address.
- **Price comparison (Chrome extension only):** sends the search words, country and limits to Shopify, after it asks.

### Hosting the AI libraries yourself

The AI libraries are not npm dependencies. They load from jsDelivr at a fixed version when a model is about to start.
For a strict content policy, or to put them in your own bundle, install them and pass an import function:

```ts
import { configureModelLoader } from 'on-device-chat';

configureModelLoader({
  transformers: () => import('@huggingface/transformers'),
  webllm: () => import('@mlc-ai/web-llm'),
  ort: '/assets/ort.all.bundle.min.mjs',
});
```

Model files still come from Hugging Face.

## Graph memory and profiles (GrafeoDB)

Profiles, the site map and saved routines stay in the browser (IndexedDB of the site that embeds the widget).
The graph engine is [GrafeoDB](https://github.com/GrafeoDB/grafeo) lite 0.6.2 (Apache-2.0, WebAssembly,
4.1 MB, about 1.4 MB gzip). It is **not** in the widget bundle: it loads from a `grafeo/` folder on first use.

- Script tag / CDN: ship `dist/grafeo/` next to `edge-operator.min.js`. The widget finds it from its own
  script URL and copies the script's `?v=` cache buster onto the engine URLs.
- npm / ESM: set the folder before the widget starts, e.g.
  `window.EO_GRAFEO_BASE = "/assets/grafeo/";` and serve `node_modules/on-device-chat/dist/grafeo/` there.
- A strict Content-Security-Policy needs `script-src 'wasm-unsafe-eval'`. If the engine cannot load, the
  Profiles panel shows "Graph memory unavailable" with the reason; nothing falls back silently.

## API

```ts
import { EdgeOperator } from 'on-device-chat';

EdgeOperator.version;                       // the installed version
EdgeOperator.open({ panel: 'workflows' }); // or 'chat', 'navigator', 'evals'
EdgeOperator.close();
EdgeOperator.destroy();
```

## Limits

- Models make mistakes. Answers from Qwen are checked against the page text, but a checked answer can still be wrong.
- Most tests use pages that were made for them, and computer voices. Phones, signed-in sites and frames are not well tested.
- On a website, the widget works on that website only. Other sites need the Chrome extension in this repository.
- Test plans and results, with the failures, are in [`benchmarks/`](https://github.com/adarrshpaul/on-device-chat/tree/main/benchmarks).

## Development

```bash
cd frontend
npm ci
npm run lint
npm run build   # some tests read dist/
npm test        # Node 22.7 or later; the UI tests need Google Chrome
```

## License

[Apache License 2.0](LICENSE) © 2026 Adarrsh Paul. Licences of bundled code: [THIRD_PARTY_NOTICES.md](https://github.com/adarrshpaul/on-device-chat/blob/main/frontend/THIRD_PARTY_NOTICES.md).
