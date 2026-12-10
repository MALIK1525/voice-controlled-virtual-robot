/* ==========================================================================
 * api.js - Client for the Python NLP service.
 *
 * Automatically works in two environments:
 *   1. Served by the FastAPI app itself (python app.py)  -> same-origin
 *   2. Embedded in another host (sandbox preview)        -> gateway relay
 *      using the ?XTransformPort=<port> query parameter.
 * ========================================================================== */
"use strict";

(function () {
  class NlpApi {
    constructor(port = 8000) {
      this.port = port;
      this.mode = "unknown"; // "local" | "gateway" | "offline"
      this.llmEnabled = false;
    }

    _urls(path) {
      return [
        { mode: "local", url: path },
        { mode: "gateway", url: path + "?XTransformPort=" + this.port },
      ];
    }

    /* Probe the service at startup; remember which route works. */
    async resolve() {
      for (const { mode, url } of this._urls("/api/health")) {
        try {
          const res = await fetch(url, { method: "GET" });
          if (res.ok) {
            const data = await res.json();
            this.mode = mode;
            this.llmEnabled = !!data.llm_enabled;
            return { ok: true, mode: this.mode, llmEnabled: this.llmEnabled };
          }
        } catch (_e) { /* try next route */ }
      }
      this.mode = "offline";
      return { ok: false, mode: this.mode, llmEnabled: false };
    }

    /* POST the recognized text; returns the NLP result object.
     * Retries resolution once when the network route changes/fails. */
    async sendCommand(text) {
      const attempt = async (suffix) => {
        const res = await fetch("/api/command" + suffix, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!res.ok) {
          const err = new Error("Service responded with HTTP " + res.status);
          err.status = res.status;
          throw err;
        }
        return res.json();
      };

      const suffix = this.mode === "gateway" ? "?XTransformPort=" + this.port : "";
      try {
        return await attempt(suffix);
      } catch (err) {
        if (err.status) throw err;  // service reachable but rejected input
        const check = await this.resolve();
        if (!check.ok) { this.mode = "offline"; throw err; }
        return attempt(this.mode === "gateway" ? "?XTransformPort=" + this.port : "");
      }
    }
  }

  window.VRB = window.VRB || {};
  window.VRB.NlpApi = NlpApi;
})();
