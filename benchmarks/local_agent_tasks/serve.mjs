// Static server for the fixtures. Usage: node serve.mjs <port> <widgetDir>
// /widget/* is served from <widgetDir> (deployed dist = baseline, new dist = after).
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 4321); const widgetDir = path.resolve(process.argv[3] || path.join(here, "../../frontend/dist"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = u.startsWith("/widget/") ? path.join(widgetDir, u.slice(8)) : path.join(here, "fixtures", u.endsWith("/") ? u + "index.html" : u);
  const root = u.startsWith("/widget/") ? widgetDir : path.join(here, "fixtures");
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "cache-control": "no-store", "access-control-allow-origin": "*" }); res.end(buf); });
}).listen(port, "127.0.0.1", () => console.log(`fixtures on http://127.0.0.1:${port} widget=${widgetDir}`));
