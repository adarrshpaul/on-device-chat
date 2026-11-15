// Loads the widget build under test from /widget/ (the server maps it to a chosen dist folder).
(function () {
  var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/widget/style.css"; document.head.appendChild(css);
  var s = document.createElement("script"); s.src = "/widget/on-device-chat.min.js";
  s.onload = function () { window.EdgeOperator && window.EdgeOperator.init({ defaultOpen: false, mode: "auto" }); window.__widgetReady = true; };
  document.head.appendChild(s);
})();
