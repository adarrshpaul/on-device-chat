// Static server for the test page. Counts bytes sent per path. No cross-origin isolation headers (like a normal embed).
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const ROOT = path.resolve("."); const sent = new Map(); const stored = new Map();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png", ".onnx": "application/octet-stream", ".txt": "text/plain", ".gz": "application/octet-stream" };
export function startServer(port = 4399) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"); if (u.pathname === "/__bytes") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify([...sent])); return; }
    if (u.pathname === "/__stored") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify([...stored])); return; }
    if (u.pathname === "/__reset") { sent.clear(); stored.clear(); res.end("ok"); return; }
    const p = path.join(ROOT, decodeURIComponent(u.pathname === "/" ? "/run.html" : u.pathname));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; res.end("nf"); return; }
    const buf = fs.readFileSync(p); const ext = path.extname(p); res.setHeader("content-type", TYPES[ext] || "application/octet-stream");
    res.setHeader("cache-control", "no-store");
    // Compress text-like files and wasm the way a CDN would (gzip level 6). Models (.onnx) and .gz files are sent as stored. Both sizes are counted.
    const compress = [".js", ".mjs", ".html", ".json", ".txt", ".wasm"].includes(ext) && /gzip/.test(req.headers["accept-encoding"] || "");
    const out = compress ? zlib.gzipSync(buf, { level: 6 }) : buf; if (compress) res.setHeader("content-encoding", "gzip");
    sent.set(u.pathname, (sent.get(u.pathname) || 0) + out.length); stored.set(u.pathname, (stored.get(u.pathname) || 0) + buf.length); res.end(out);
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
if (process.argv[1] && process.argv[1].endsWith("server.mjs")) { await startServer(); console.log("listening 4399"); }
