/* ==========================================================================
 * speech.js - Voice input (Web Speech API) + voice output (SpeechSynthesis).
 *
 * Graceful degradation is a first-class feature here:
 *   - Browser without SpeechRecognition  -> supported=false, UI disables mic
 *   - Microphone permission denied       -> friendly message + text fallback
 *   - Speech service network failure     -> friendly message + text fallback
 * Text commands and keyboard controls never depend on this module.
 * ========================================================================== */
"use strict";

(function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;

  class SpeechController {
    constructor(handlers = {}) {
      this.handlers = handlers; // {onInterim, onFinal, onState, onError}
      this.supported = !!SR;
      this.recognition = null;
      this.listening = false;
      this._intendedStop = false;

      if (this.supported) {
        try {
          this.recognition = new SR();
          this.recognition.lang = "en-US";
          this.recognition.continuous = false;
          this.recognition.interimResults = true;
          this.recognition.maxAlternatives = 1;
          this._bind();
        } catch (err) {
          this.supported = false;
          this.recognition = null;
        }
      }
    }

    _bind() {
      const rec = this.recognition;
      rec.onstart = () => {
        this.listening = true;
        this._emitState("listening");
      };
      rec.onend = () => {
        this.listening = false;
        this._emitState("idle");
      };
      rec.onerror = (ev) => {
        this.listening = false;
        this._emitState("idle");
        const MESSAGES = {
          "not-allowed": "Microphone access denied. Allow the mic in your browser, or type commands below.",
          "service-not-allowed": "Speech service blocked by the browser. Text commands still work.",
          "network": "Speech recognition needs an internet connection. Use text commands instead.",
          "no-speech": "Didn't hear anything - tap the mic and try again.",
          "audio-capture": "No microphone found on this device. Use text commands.",
          "aborted": null, // user stopped it on purpose
        };
        const msg = MESSAGES[ev.error] !== undefined
          ? MESSAGES[ev.error]
          : "Voice input error (" + ev.error + "). Text commands still work.";
        if (msg) this._emitError(msg);
      };
      rec.onresult = (ev) => {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const transcript = res[0].transcript.trim();
          if (res.isFinal) {
            if (transcript) this._emitFinal(transcript);
          } else {
            interim += transcript + " ";
          }
        }
        if (interim.trim()) this._emitInterim(interim.trim());
      };
    }

    toggle() {
      if (!this.supported) {
        this._emitError("Voice recognition is not available in this browser. Chrome or Edge on Windows works best - text commands work everywhere.");
        return;
      }
      if (this.listening) {
        this._intendedStop = true;
        try { this.recognition.stop(); } catch (_e) { /* noop */ }
        return;
      }
      this._intendedStop = false;
      try {
        this.recognition.start();
      } catch (err) {
        // start() throws InvalidStateError if already running - safe to ignore
        if (err && err.name !== "InvalidStateError") {
          this._emitError("Could not start the microphone (" + err.message + "). Use text commands.");
        }
      }
    }

    stop() {
      if (this.listening) {
        this._intendedStop = true;
        try { this.recognition.stop(); } catch (_e) { /* noop */ }
      }
    }

    /* ------------------- voice output ------------------- */
    speak(text, enabled) {
      if (!enabled || !("speechSynthesis" in window) || !text) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1.05;
        u.pitch = 1.05;
        u.lang = "en-US";
        window.speechSynthesis.speak(u);
      } catch (_e) { /* speech output is best-effort */ }
    }

    stopSpeaking() {
      if ("speechSynthesis" in window) {
        try { window.speechSynthesis.cancel(); } catch (_e) { /* noop */ }
      }
    }

    /* ------------------- plumbing ------------------- */
    _emitState(s) { if (this.handlers.onState) this.handlers.onState(s); }
    _emitInterim(t) { if (this.handlers.onInterim) this.handlers.onInterim(t); }
    _emitFinal(t) { if (this.handlers.onFinal) this.handlers.onFinal(t); }
    _emitError(m) { if (this.handlers.onError) this.handlers.onError(m); }
  }

  window.VRB = window.VRB || {};
  window.VRB.SpeechController = SpeechController;
})();
