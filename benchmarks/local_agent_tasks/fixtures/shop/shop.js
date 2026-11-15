// Fixture shop: catalog + cart in localStorage. Not a real store; no payment is processed.
const CATALOG = [
  { id: "acme-pro-headphones", name: "Acme Pro Headphones", brand: "Acme", cat: "headphones", price: 89 },
  { id: "nova-studio-headphones", name: "Nova Studio Headphones", brand: "Nova", cat: "headphones", price: 149 },
  { id: "zen-buds", name: "Zen Wireless Buds", brand: "Zen", cat: "headphones", price: 59 },
  { id: "acme-mech-keyboard", name: "Acme Mechanical Keyboard", brand: "Acme", cat: "keyboards", price: 120 },
  { id: "nova-slim-keyboard", name: "Nova Slim Keyboard", brand: "Nova", cat: "keyboards", price: 45 },
  { id: "zen-ergo-keyboard", name: "Zen Ergo Keyboard", brand: "Zen", cat: "keyboards", price: 99 },
  { id: "acme-fit-watch", name: "Acme Fit Watch", brand: "Acme", cat: "watches", price: 199 },
  { id: "nova-classic-watch", name: "Nova Classic Watch", brand: "Nova", cat: "watches", price: 249 },
];
const cart = {
  get() { try { return JSON.parse(localStorage.getItem("fx_cart") || "[]"); } catch { return []; } },
  set(v) { localStorage.setItem("fx_cart", JSON.stringify(v)); renderCount(); },
  add(id, qty = 1) { const c = cart.get(); const row = c.find((r) => r.id === id); if (row) row.qty += qty; else c.push({ id, qty }); cart.set(c); },
  count() { return cart.get().reduce((n, r) => n + r.qty, 0); },
};
function renderCount() { const el = document.getElementById("cart-count"); if (el) el.textContent = String(cart.count()); }
function header() {
  const h = document.createElement("header");
  h.innerHTML = `<a href="index.html" class="logo">FixtureMart</a>
  <nav aria-label="Main"><a href="index.html">Home</a><a href="deals.html">Deals</a><a href="cart.html">Cart (<span id="cart-count">0</span>)</a></nav>`;
  document.body.prepend(h); renderCount();
}
function card(p) {
  return `<li class="result" data-id="${p.id}"><h3><a href="product.html?id=${p.id}">${p.name}</a></h3>
  <p class="meta">${p.brand} · <span class="price">$${p.price}</span></p>
  <button type="button" class="add" aria-label="Add ${p.name} to cart" onclick="cart.add('${p.id}');this.textContent='Added'">Add to cart</button></li>`;
}
document.addEventListener("DOMContentLoaded", header);
