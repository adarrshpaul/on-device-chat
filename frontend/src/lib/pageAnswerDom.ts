/** Reads the live page into answer units (sentences, table rows, definition pairs) and answers from them. See pageAnswer.ts. */
import { getPageDigest } from "./pageContext";
import { isWidgetElement } from "./domUtils";
import { AnswerUnit, PageAnswerPick, isPageQuestion, pickAnswer, splitSentences } from "./pageAnswer";

/** One line of text, without footnote marks such as "[8]". */
const norm = (t: string | null | undefined) => (t || "").replace(/\[\s*(?:\d+|[a-z])\s*\]/g, " ").replace(/[¶]/g, "").replace(/\s+/g, " ").replace(/\s+([.,;])/g, "$1").trim();
const MAX_ROWS = 400;

function shown(el: Element): boolean {
  const h = el as HTMLElement & { checkVisibility?: (o?: object) => boolean };
  return !isWidgetElement(el) && (typeof h.checkVisibility !== "function" || h.checkVisibility({ checkVisibilityCSS: true }));
}

/** The nearest heading before `el` in the page. */
function headingBefore(el: Element): string {
  let h = "";
  for (const x of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    if (isWidgetElement(x)) continue;
    if (x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) h = norm(x.textContent);
    else break;
  }
  return h;
}

export function pageUnits(): AnswerUnit[] {
  if (typeof document === "undefined" || !document.body) return [];
  const units: AnswerUnit[] = [];
  // Rows first: "Root canal: ₹6,500" says more than its two cells apart.
  const rows = Array.from(document.querySelectorAll("table tr")).slice(0, MAX_ROWS);
  for (const tr of rows) {
    const cells = Array.from(tr.children).filter((c) => c.tagName === "TD" || c.tagName === "TH");
    if (cells.length < 2 || !cells.some((c) => c.tagName === "TD") || !shown(tr)) continue;
    const vals = cells.map((c) => norm(c.textContent)).filter(Boolean);
    if (vals.length < 2) continue;
    const heading = headingBefore(tr);
    // With a header row, one cell is the answer: "v22, Codename: Jod". Else the whole row.
    const head = tr.closest("table")?.querySelector("tr");
    const names = head && head !== tr && Array.from(head.children).every((c) => c.tagName === "TH") ? Array.from(head.children).map((c) => norm(c.textContent)) : [];
    if (cells.length > 2 && names.length === cells.length) {
      cells.slice(1).forEach((c, i) => { const v = norm(c.textContent); if (v && names[i + 1]) units.push({ text: `${vals[0]}, ${names[i + 1]}: ${v}`, heading, el: tr, label: vals[0] }); });
    } else units.push({ text: `${vals[0]}: ${vals.slice(1).join(", ")}`, heading, el: tr, label: vals[0] });
  }
  for (const dt of Array.from(document.querySelectorAll("dl dt")).slice(0, MAX_ROWS)) {
    const dd = dt.nextElementSibling;
    if (dd?.tagName === "DD" && shown(dt)) units.push({ text: `${norm(dt.textContent)}: ${norm(dd.textContent)}`, heading: headingBefore(dt), el: dt });
  }
  // A name and its amount side by side, without a table: "Total Amount" and "₹6,006".
  let pairs = 0;
  const names = new Set<string>();
  for (const el of document.querySelectorAll("div, li, p")) {
    if (el.children.length !== 2 || pairs >= MAX_ROWS) continue;
    const [name, value] = [norm(el.children[0].textContent), norm(el.children[1].textContent)];
    if (name.length < 3 || name.length > 40 || !/\p{L}{3}/u.test(name) || !/^[-+−]?\s?(?:[$€£₹¥]|USD|EUR|INR|Rs\.?)\s?\d[\d,. ]*$/i.test(value) || !shown(el)) continue;
    units.push({ text: `${name}: ${value}`, heading: headingBefore(el), el, label: name }); pairs++; names.add(name);
  }
  for (const c of getPageDigest().chunks) {
    let el: Element | undefined;
    try { el = document.querySelector(c.selector) || undefined; } catch { /* no element for this text */ }
    if (el?.closest("td, th, dt, dd, button, nav")) continue;
    for (const s of splitSentences(norm(c.text))) if (!names.has(s)) units.push({ text: s, heading: norm(c.heading), el });
  }
  return units;
}

/** The page's own words that answer this question, or null when the page does not seem to have the answer. */
export function answerOnPage(query: string): PageAnswerPick | null {
  return isPageQuestion(query) ? pickAnswer(query, pageUnits()) : null;
}
