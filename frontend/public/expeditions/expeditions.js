/* Expeditions shared script.
 * - window.Expedition.solve(id): marks the goal reached (progress counter, toast, sessionStorage, window.__expeditions)
 * - prompt cards copy their prompt into the EdgeOperator chat input when the widget is open
 * - "Show me how" highlights the path one element at a time (data-path="sel1|sel2|...")
 * The benchmark reads window.__expeditions[id] === true, so every success is machine-checkable.
 */
(function () {
  var solved = {};
  try { solved = JSON.parse(sessionStorage.getItem("expeditions") || "{}"); } catch (e) {}
  window.__expeditions = solved;

  function save() {
    try { sessionStorage.setItem("expeditions", JSON.stringify(solved)); } catch (e) {}
  }

  function render() {
    document.querySelectorAll("[data-progress]").forEach(function (el) {
      var id = el.getAttribute("data-progress");
      var ok = solved[id] === true;
      el.setAttribute("data-solved", String(ok));
      var n = el.querySelector("strong");
      if (n) n.textContent = ok ? "1 / 1" : "0 / 1";
    });
    document.querySelectorAll("[data-hub-status]").forEach(function (el) {
      var ok = solved[el.getAttribute("data-hub-status")] === true;
      el.hidden = !ok;
    });
  }

  function toast(text) {
    var t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  window.Expedition = {
    solve: function (id, label) {
      if (solved[id] === true) return;
      solved[id] = true;
      window.__expeditions = solved;
      save();
      render();
      toast("Goal reached: " + (label || id));
    },
    reset: function () {
      solved = {};
      window.__expeditions = solved;
      save();
      render();
    },
  };

  function fillChat(text) {
    // The widget's composer is a plain input; set it the React-safe way so the widget sees the change.
    var input = Array.prototype.find.call(document.querySelectorAll("input"), function (i) {
      return (i.placeholder || "").indexOf("Ask about anything") === 0;
    });
    if (!input) {
      var launcher = document.getElementById("g4-floating-launcher");
      if (launcher) launcher.click();
      setTimeout(function () { fillChat(text); }, 600);
      return;
    }
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  }

  document.addEventListener("click", function (e) {
    var card = e.target.closest && e.target.closest("[data-prompt]");
    if (card) {
      fillChat(card.getAttribute("data-prompt"));
      return;
    }
    var show = e.target.closest && e.target.closest("[data-show-path]");
    if (show) {
      var path = (show.getAttribute("data-show-path") || "").split("|").filter(Boolean);
      var i = 0;
      (function step() {
        document.querySelectorAll(".hl-path").forEach(function (n) { n.classList.remove("hl-path"); });
        if (i >= path.length) return;
        var el = document.querySelector(path[i]);
        if (el) {
          el.classList.add("hl-path");
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        i++;
        setTimeout(step, 1400);
      })();
      return;
    }
    if (e.target.closest && e.target.closest("[data-reset]")) {
      window.Expedition.reset();
    }
  });

  document.addEventListener("DOMContentLoaded", render);
  render();
})();
