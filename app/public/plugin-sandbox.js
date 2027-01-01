"use strict";
(function () {
  var hash = String(window.location.hash || "").replace(/^#/, "");
  var params = new URLSearchParams(hash);
  var NONCE = String(params.get("nonce") || "");
  if (!NONCE) {
    try {
      window.parent.postMessage(
        { type: "v2-sandbox-error", error: "Plugin sandbox missing nonce in URL hash" },
        "*",
      );
    } catch (_) {}
    return;
  }

  var worker = null;
  var workerUrl = "";
  var userUrl = "";
  var workerNonce = "";
  var finished = false;

  function postPhase(phase) {
    try {
      window.parent.postMessage({ type: "v2-phase", nonce: NONCE, phase: String(phase) }, "*");
    } catch (_) {}
  }

  function finish(payload) {
    if (finished) return;
    finished = true;
    if (worker) { try { worker.terminate(); } catch (_) {} }
    if (workerUrl) { try { URL.revokeObjectURL(workerUrl); } catch (_) {} }
    if (userUrl) { try { URL.revokeObjectURL(userUrl); } catch (_) {} }
    window.parent.postMessage(Object.assign({ type: "v2-done", nonce: NONCE }, payload), "*");
  }

  window.addEventListener("securitypolicyviolation", function (ev) {
    var directive = (ev && (ev.violatedDirective || ev.effectiveDirective)) || "policy";
    var blocked = (ev && ev.blockedURI) ? ": " + ev.blockedURI : "";
    finish({ ok: false, error: "Plugin sandbox CSP blocked " + directive + blocked });
  });

  window.addEventListener("error", function (ev) {
    finish({ ok: false, error: String((ev && ev.message) || "Plugin sandbox runtime error") });
  });

  window.addEventListener("message", function (ev) {
    if (ev.source !== window.parent) return;
    var msg = ev.data;
    if (!msg || msg.nonce !== NONCE) return;
    if (msg.type === "v2-rpc-reply" && worker) {
      worker.postMessage({
        nonce: workerNonce,
        type: "rpc-reply",
        id: msg.id,
        ok: msg.ok,
        result: msg.result,
        error: msg.error,
      });
      return;
    }
    if (msg.type === "v2-start" && !worker) {
      try {
        postPhase("creating-worker");
        workerNonce = String(msg.workerNonce || NONCE);
        var wrappedUser =
          '"use strict";\n' +
          '__solomd_register_entry(async function (solomd, window, document, globalThis, self, fetch, XMLHttpRequest, WebSocket, localStorage, sessionStorage, indexedDB, process, require, importScripts, postMessage, caches, navigator) {\n' +
          '"use strict";\n' +
          String(msg.userScript || "") +
          "\n});\n";
        userUrl = URL.createObjectURL(new Blob([wrappedUser], { type: "application/javascript" }));
        var finalWorkerSrc = String(msg.workerBootstrapPrefix || "").replace(
          "__SOLOMD_USER_BLOB_URL__",
          JSON.stringify(userUrl),
        );
        workerUrl = URL.createObjectURL(new Blob([finalWorkerSrc], { type: "application/javascript" }));
        worker = new Worker(workerUrl);
        postPhase("worker-started");
        worker.onmessage = function (we) {
          var wd = we && we.data;
          if (!wd || wd.nonce !== workerNonce) return;
          if (wd.type === "rpc-call") {
            window.parent.postMessage(
              { type: "v2-rpc-call", nonce: NONCE, id: wd.id, method: wd.method, args: wd.args },
              "*",
            );
          } else if (wd.type === "progress") {
            window.parent.postMessage(
              { type: "v2-progress", nonce: NONCE, percent: wd.percent, message: wd.message },
              "*",
            );
          } else if (wd.type === "toast") {
            window.parent.postMessage(
              { type: "v2-toast", nonce: NONCE, message: wd.message },
              "*",
            );
          } else if (wd.type === "done") {
            finish({ ok: !!wd.ok, result: wd.result, error: wd.error });
          }
        };
        worker.onerror = function (we) {
          finish({ ok: false, error: String((we && we.message) || "Plugin worker error") });
        };
        worker.onmessageerror = function () {
          finish({ ok: false, error: "Plugin worker message serialization error" });
        };
      } catch (err) {
        finish({ ok: false, error: String(err && err.message ? err.message : err) });
      }
    }
  });

  window.parent.postMessage({ type: "v2-ready", nonce: NONCE }, "*");
})();
