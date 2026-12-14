// Wake: shows a clear message instead of a blank page if the app can't start.
// Kept in its own file so the page can forbid inline scripts (Content-Security-Policy).
// If the page's code can't start (a missing or mismatched file after an update),
    // show what to do instead of a blank screen.
    (function () {
      function fail(detail) {
        if (window.__wakeStarted) return;
        var app = document.getElementById("app");
        if (!app || app.getAttribute("data-failed")) return;
        app.setAttribute("data-failed", "1");
        app.innerHTML =
          '<div style="max-width:460px;margin:12vh auto;padding:28px;border-radius:24px;background:#fff;color:#1D1D1F;font:15px/1.5 -apple-system,BlinkMacSystemFont,sans-serif">' +
          '<h1 style="font-size:22px;margin:0 0 8px">Wake couldn\'t start</h1>' +
          '<p style="margin:0 0 12px">Usually this means some files are from an older version. Try these:</p>' +
          '<ol style="margin:0 0 12px;padding-left:20px"><li>Refresh without the cache: Cmd+Shift+R (Chrome) or Cmd+Option+R (Safari).</li>' +
          '<li>Copy the <b>whole</b> new <code>wake-setup</code> folder to <code>config/www/</code> again and choose Replace.</li>' +
          '<li>Check the file <code>config/www/wake-setup/js/app.js</code> exists (not <code>wake-setup/wake-setup/</code>).</li></ol>' +
          '<p style="margin:0;color:#6E6E73;font-size:13px">Details: ' + String(detail || "no response").replace(/[<>&]/g, "") + '</p></div>';
      }
      window.addEventListener("error", function (e) { fail(e.message || (e.target && e.target.src ? "Couldn't load " + e.target.src : "")); }, true);
      window.addEventListener("unhandledrejection", function (e) { fail(e.reason && e.reason.message); });
      setTimeout(function () { if (!window.__wakeStarted) fail("Timed out while starting"); }, 10000);
    })();
