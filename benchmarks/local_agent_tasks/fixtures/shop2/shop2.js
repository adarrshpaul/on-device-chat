// Fixture shop2: a harder shop. Nav is behind a menu button, search behind a search button, the results list has
// NO add-to-cart buttons (only product pages do). Catalog + cart in localStorage. Not a real store.
const CATALOG = [
  { id: "acme-pro-headphones", name: "Acme Pro Headphones", cat: "headphones", price: 89 },
  { id: "nova-studio-headphones", name: "Nova Studio Headphones", cat: "headphones", price: 149 },
  { id: "nova-air-headphones", name: "Nova Air Headphones", cat: "headphones", price: 129 },
  { id: "zen-buds", name: "Zen Wireless Buds", cat: "headphones", price: 59 },
  { id: "acme-mech-keyboard", name: "Acme Mechanical Keyboard", cat: "keyboards", price: 120 },
  { id: "nova-slim-keyboard", name: "Nova Slim Keyboard", cat: "keyboards", price: 45 },
  { id: "zen-ergo-keyboard", name: "Zen Ergo Keyboard", cat: "keyboards", price: 99 },
];
const cart = {
  get() { try { return JSON.parse(localStorage.getItem("fx_cart") || "[]"); } catch { return []; } },
  add(id) { const c = cart.get(); const r = c.find((x) => x.id === id); if (r) r.qty++; else c.push({ id, qty: 1 }); localStorage.setItem("fx_cart", JSON.stringify(c)); },
};
document.addEventListener("DOMContentLoaded", () => {
  const h = document.createElement("header");
  h.innerHTML = `<a href="index.html" class="logo">FixtureMart 2</a>
  <button type="button" id="menu-btn" aria-label="Open menu" aria-expanded="false">☰</button>
  <button type="button" id="search-btn" aria-label="Search" aria-expanded="false">🔍</button>
  <nav id="nav" aria-label="Main" hidden><a href="index.html">Home</a><a href="deals.html">Deals</a><a href="cart.html">Cart</a></nav>
  <form id="search-form" role="search" action="results.html" method="get" hidden><label for="q" class="sr">Search products</label><input id="q" name="q" type="search" placeholder="Search"><button type="submit">Go</button></form>`;
  document.body.prepend(h);
  const toggle = (btn, el) => btn.addEventListener("click", () => { const open = el.hidden; el.hidden = !open; btn.setAttribute("aria-expanded", String(open)); if (open && el.querySelector("input")) el.querySelector("input").focus(); });
  toggle(h.querySelector("#menu-btn"), h.querySelector("#nav")); toggle(h.querySelector("#search-btn"), h.querySelector("#search-form"));
});
