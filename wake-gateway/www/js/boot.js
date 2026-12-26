// Wake: shows a clear message instead of a blank page if the app can't start.
// Kept in its own file so the page can forbid inline scripts (Content-Security-Policy).
// If the page's code can't start (a missing or mismatched file after an update),
    // show what to do instead of a blank screen.
    (function () {
      // Usually this happens right after an update (some files are new, some old) or while the
      // hub restarts. Say so calmly and try again by itself.
      var tries = Number(sessionStorage.getItem("wakeBootTries") || 0);
      function fail(detail) {
        if (window.__wakeStarted) return;
        var app = document.getElementById("app");
        if (!app || app.getAttribute("data-failed")) return;
        app.setAttribute("data-failed", "1");
        if (detail && window.console) console.warn("Wake couldn't start:", detail);
        var wait = Math.min(30, 4 + tries * 4);
        app.innerHTML =
          '<div class="status-screen" role="status"><div class="status-glow" aria-hidden="true"></div><div class="status-body">' +
          '<div class="status-logo"><img src="img/wake.svg" alt=""></div>' +
          '<h1 class="status-title">Wake is updating</h1>' +
          '<p class="status-text">This only takes a moment. Wake opens again by itself.</p>' +
          '<div class="dots" aria-hidden="true"><i></i><i></i><i></i></div></div></div>';
        sessionStorage.setItem("wakeBootTries", String(tries + 1));
        setTimeout(function () { location.reload(); }, wait * 1000);
      }
      window.addEventListener("error", function (e) { if (e.target && e.target.tagName === "IMG") return; fail(e.message || (e.target && e.target.src ? "Couldn't load " + e.target.src : "")); }, true);
      window.addEventListener("unhandledrejection", function (e) { fail(e.reason && e.reason.message); });
      setTimeout(function () { if (!window.__wakeStarted) fail("Timed out while starting"); }, 20000);
      window.addEventListener("wake-started", function () { sessionStorage.removeItem("wakeBootTries"); });
    })();
