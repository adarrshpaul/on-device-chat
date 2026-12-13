// Writes tests/fixtures/old_lessons.snap with the lesson schema BEFORE Phase 1 (no evidence, no streak fields).
// Run once, on the code of commit 9e326c2 or older. The snapshot is then frozen. Do not run it again after Phase 1.
// Key: 32 bytes, every byte 7. Usage: node --experimental-wasm-modules --experimental-strip-types tests/fixtures/make_old_lessons_snapshot.mjs
import { Database } from "@grafeo-db/wasm-lite";
import { GraphCore } from "../../src/lib/memory/graphCore.ts";
import { writeFileSync } from "node:fs";
const g = new GraphCore(new Database());
g.recordPage({ key: "/shop/index.html", title: "FixtureMart — Home", links: [{ label: "Cart", key: "/shop/cart.html" }] });
g.recordPage({ key: "/shop/cart.html", title: "FixtureMart — Cart", links: [] });
for (let i = 0; i < 4; i++) g.recordLesson("/shop/index.html", "reveal-menu", "Links are behind the menu button", true, 1000 + i);
g.recordLesson("/shop/index.html", "reveal-search", "The search box is behind a Search button", true, 2000);
g.recordLesson("/shop/index.html", "reveal-search", "The search box is behind a Search button", false, 2001);
g.recordLesson("/shop/index.html", "reveal-search", "The search box is behind a Search button", false, 2002);
for (let i = 0; i < 2; i++) g.recordLesson("/shop/cart.html", "open-product", "Add to cart is on the product page, not on the list", true, 3000 + i);
g.saveRoutine({ id: "r1", name: "Buy buds", goal: "add buds to cart", steps: ["search for buds", "add buds to cart"], startKey: "/shop/index.html", createdAt: 500 });
const bytes = g.db.exportSnapshotSigned(new Uint8Array(32).fill(7));
writeFileSync(new URL("./old_lessons.snap", import.meta.url), bytes);
console.log("wrote", bytes.length, "bytes; lessons", JSON.stringify(g.listLessons().map((l) => [l.kind, l.wins, l.fails, l.lastSeen])));
