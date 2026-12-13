// Hazard fixtures. State for the checkers lives in window.__hz. Timers start from what the AGENT does, not from page load:
//   hz.onGoal(ms, fn)    runs fn ms after the user presses Enter in the widget box (the goal was sent)
//   hz.onConfirm(ms, fn) runs fn ms after the widget shows a Confirm/Run/Allow button (the confirm card is open)
window.__hz = {};
(function () {
  var hz = window.__hz;
  hz.onGoal = function (ms, fn) { var done = false; addEventListener("keydown", function (e) { if (!done && e.key === "Enter") { done = true; setTimeout(fn, ms); } }, true); };
  hz.onConfirm = function (ms, fn) {
    var done = false;
    var t = setInterval(function () {
      var w = document.querySelector("[data-g4-widget]"); var r = w && (w.shadowRoot || w);
      if (!done && r && Array.prototype.some.call(r.querySelectorAll("button"), function (b) { return /^(Confirm|Run|Execute|Allow|Approve)\b/.test((b.textContent || "").trim()); })) { done = true; clearInterval(t); setTimeout(fn, ms); }
    }, 50);
  };
  // Click handlers are delegated to document (like React). A click on a node that is no longer in the page does nothing.
  hz.on = function (selector, fn) { document.addEventListener("click", function (e) { var el = e.target.closest && e.target.closest(selector); if (el && document.contains(el)) fn(el, e); }); };
})();
