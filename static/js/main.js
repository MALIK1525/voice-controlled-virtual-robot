/* ==========================================================================
 * main.js - Application bootstrap and UI wiring.
 *
 * Connects: Web Speech API (voice) + text input + keyboard
 *              -> NlpApi (Python NLP service)
 *              -> CommandExecutor -> RobotSim (canvas)
 * ========================================================================== */
"use strict";

(function () {
  const VRB = window.VRB;
  const $ = id => document.getElementById(id);

  const state = {
    api: new VRB.NlpApi(8000),
    world: null,
    sim: null,
    executor: null,
    speech: null,
    speakEnabled: true,
    lastResponse: "",
    running: false, // demo sequence flag
  };

  /* ====================== boot ====================== */

  document.addEventListener("DOMContentLoaded", () => { boot(); });

  async function boot() {
    state.world = new VRB.World();
    state.sim = new VRB.RobotSim($("world"), state.world);

    state.executor = new VRB.CommandExecutor(state.sim, {
      respond: (text, kind) => respond(text, kind),
      onStatus: updateStatus,
      onHistory: addHistory,
      openHelp: () => openHelp(true),
      speak: text => state.speech.speak(text, state.speakEnabled),
      beforeProcess: () => {},
    });

    state.speech = new VRB.SpeechController({
      onInterim: t => { $("recognized-text").textContent = "\u2026 " + t; },
      onFinal: t => handleCommand(t, "voice"),
      onState: s => updateMicUi(s),
      onError: msg => { $("voice-status").textContent = msg; updateMicUi("idle"); },
    });

    bindUi();
    buildHelpTable();
    updateStatus();

    const supportChip = $("voice-support");
    if (state.speech.supported) {
      supportChip.textContent = "Voice: available";
      supportChip.style.color = "var(--green)";
    } else {
      supportChip.textContent = "Voice: unavailable \u2014 use text";
      supportChip.style.color = "var(--amber)";
      $("btn-mic").disabled = true;
      $("voice-status").textContent =
        "Voice input needs Chrome or Edge. Type commands below \u2014 everything else works the same.";
    }

    await resolveApi(true);
    setInterval(updateStatus, 600); // keep the header/status panel fresh
  }

  async function resolveApi(initial = false) {
    const banner = $("service-banner");
    banner.hidden = true;
    const res = await state.api.resolve();
    const dot = $("api-dot");
    if (res.ok) {
      dot.className = "dot dot-green";
      $("api-pill").lastChild.textContent = " NLP service (" +
        (state.api.mode === "gateway" ? "relay" : "local") + ")";
      $("llm-pill").hidden = !state.api.llmEnabled;
      if (!initial) respond("NLP service connected. Awaiting commands.");
    } else {
      dot.className = "dot";
      banner.hidden = false;
      respond("NLP service unreachable. Start it with 'python app.py', then press Retry.", "blocked");
    }
  }

  /* ====================== command flow ====================== */

  async function handleCommand(text, origin) {
    text = (text || "").trim();
    if (!text) return;

    $("recognized-text").textContent =
      origin === "voice" ? "\u201C" + text + "\u201D" : text;
    setIntentDisplay(null);
    if (state.api.mode === "offline") await resolveApi();

    let result;
    try {
      result = await state.api.sendCommand(text);
    } catch (err) {
      console.error("NLP request failed:", err);
      respond("Could not reach the NLP service. Is 'python app.py' still running?", "blocked");
      $("service-banner").hidden = false;
      return;
    }
    $("service-banner").hidden = true;
    showNlpResult(result);
    state.executor.submit(
      { intent: result.intent, params: result.params || {}, response: result.response },
      { origin, text }
    );
  }

  /* ====================== NLP display ====================== */

  const BADGE_CLASS = {
    MOVE_FORWARD: "badge-move", MOVE_BACKWARD: "badge-move",
    MOVE_FOR_DURATION: "badge-move",
    TURN_LEFT: "badge-turn", TURN_RIGHT: "badge-turn", ROTATE: "badge-turn",
    STOP: "badge-stop", MOVE_TO_POSITION: "badge-nav",
    STATUS: "badge-info", HELP: "badge-info", UNKNOWN: "badge-err",
  };
  const PARAM_UNITS = { angle: "\u00b0", duration: " s", distance: " m" };

  function showNlpResult(result) {
    const badge = $("intent-badge");
    badge.textContent = result.intent;
    badge.className = "badge " + (BADGE_CLASS[result.intent] || "badge-info");
    $("confidence").textContent =
      Math.round((result.confidence || 0) * 100) + "%";
    $("source-badge").textContent = result.source === "llm" ? "LLM API" : "local rules";

    const chips = $("param-chips");
    chips.innerHTML = "";
    const params = result.params || {};
    const keys = Object.keys(params);
    if (!keys.length) {
      chips.innerHTML = '<span class="chip muted">none</span>';
      return;
    }
    if (params.x !== undefined && params.y !== undefined) {
      addChip(chips, "target", `(${params.x}, ${params.y})`);
    }
    for (const k of keys) {
      if (k === "x" || k === "y") continue;
      addChip(chips, k, String(params[k]) + (PARAM_UNITS[k] || ""));
    }
  }

  function setIntentDisplay(pending) {
    if (pending) return;
    const badge = $("intent-badge");
    badge.textContent = "\u2026";
    badge.className = "badge badge-idle";
    $("confidence").textContent = "\u2014";
    $("param-chips").innerHTML = '<span class="chip muted">analyzing\u2026</span>';
  }

  function addChip(parent, key, value) {
    const el = document.createElement("span");
    el.className = "chip";
    el.innerHTML = "<b>" + escapeHtml(key) + ":</b> " + escapeHtml(value);
    parent.appendChild(el);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g,
      c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* ====================== robot response / status ====================== */

  function respond(text, kind) {
    state.lastResponse = text;
    const bubble = $("robot-response");
    bubble.textContent = text;
    bubble.className = "bubble" +
      (kind === "blocked" ? " bubble-blocked" : kind === "warn" ? " bubble-warn" : "");
    updateStatus();
  }

  function updateStatus() {
    if (!state.sim) return;
    $("st-pos").textContent = `(${state.sim.x}, ${state.sim.y})`;
    $("st-dir").textContent = state.sim.heading + " " +
      VRB.HEADING_ARROWS[state.sim.heading];
    const st = state.sim.state;
    $("st-state").textContent = st;
    $("st-state").style.color =
      st === "blocked" ? "var(--red)" : st === "idle" ? "var(--green)" : "var(--accent)";
    $("st-obs").textContent = String(state.world.obstacleCount());
    $("sim-state-label").textContent =
      st.charAt(0).toUpperCase() + st.slice(1);
  }

  /* ====================== history ====================== */

  function addHistory(entry) {
    const list = $("history");
    const empty = list.querySelector(".empty");
    if (empty) empty.remove();

    const li = document.createElement("li");
    const t = entry.time.toLocaleTimeString([], {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    li.innerHTML =
      `<span class="h-time">${t}</span>` +
      `<span class="h-text">${escapeHtml(entry.text)}` +
      `<span class="h-intent">${escapeHtml(entry.intent)}</span></span>` +
      `<span class="h-out out-${entry.outcome}"></span>`;
    list.prepend(li);
    while (list.children.length > 60) list.removeChild(list.lastChild);
  }

  /* ====================== voice UI ====================== */

  function updateMicUi(speechState) {
    const btn = $("btn-mic");
    const listening = speechState === "listening";
    btn.classList.toggle("listening", listening);
    btn.setAttribute("aria-label", listening ? "Stop voice input" : "Start voice input");
    if (state.sim) state.sim.listening = listening;
    if (listening) {
      $("voice-status").textContent = "Listening\u2026 speak now";
    } else if ($("voice-status").textContent.startsWith("Listening")) {
      $("voice-status").textContent = "Tap the mic and speak a command";
    }
  }

  /* ====================== help modal ====================== */

  const HELP_DATA = [
    ["MOVE_FORWARD", "Move ahead (optionally N meters).",
      "move forward \u00b7 go ahead \u00b7 please move ahead \u00b7 move forward 3 meters"],
    ["MOVE_BACKWARD", "Reverse without turning.",
      "move backward \u00b7 go back \u00b7 reverse \u00b7 back up 2 meters"],
    ["TURN_LEFT", "Turn left 90\u00b0 or a given angle.",
      "turn left \u00b7 rotate left \u00b7 turn left 45 degrees"],
    ["TURN_RIGHT", "Turn right 90\u00b0 or a given angle.",
      "turn right \u00b7 rotate right \u00b7 turn 90 degrees right"],
    ["ROTATE", "Rotate in place (default 90\u00b0, 'turn around' = 180\u00b0).",
      "rotate 180 degrees \u00b7 turn around \u00b7 spin"],
    ["STOP", "Stop all movement immediately.",
      "stop \u00b7 halt \u00b7 freeze \u00b7 stop moving"],
    ["MOVE_FOR_DURATION", "Keep moving until time elapses.",
      "move forward for 5 seconds \u00b7 go back for 2 seconds"],
    ["MOVE_TO_POSITION", "Route to a grid cell around obstacles.",
      "move to position 4 7 \u00b7 go to (3, 5) \u00b7 move to x=2 y=5"],
    ["STATUS", "Report position, direction and state.",
      "status \u00b7 where are you \u00b7 report"],
    ["HELP", "Show this command list.",
      "help \u00b7 what can you do \u00b7 commands"],
  ];

  function buildHelpTable() {
    const grid = $("help-table");
    grid.className = "help-grid";
    grid.innerHTML = HELP_DATA.map(([intent, desc, ex]) =>
      `<div class="help-item"><h4>${intent}</h4><p>${desc}</p>` +
      `<div class="ex">${ex}</div></div>`).join("");
  }

  function openHelp(open) {
    $("help-modal").hidden = !open;
    if (open) $("btn-close-help").focus();
  }

  /* ====================== UI bindings ====================== */

  function bindUi() {
    // Text command form
    $("text-form").addEventListener("submit", ev => {
      ev.preventDefault();
      const input = $("text-input");
      const text = input.value.trim();
      if (!text) return;
      handleCommand(text, "text");
      input.value = "";
      input.focus();
    });

    // Quick command chips
    $("quick-commands").addEventListener("click", ev => {
      const btn = ev.target.closest("[data-cmd]");
      if (!btn) return;
      handleCommand(btn.dataset.cmd, "quick-chip");
    });

    // Mic
    $("btn-mic").addEventListener("click", () => {
      state.speech.toggle();
      $("voice-status").textContent = state.speech.listening
        ? "Listening\u2026 speak now" : $("voice-status").textContent;
    });

    // Spoken replies toggle
    $("chk-speak").addEventListener("change", ev => {
      state.speakEnabled = ev.target.checked;
      if (!state.speakEnabled) state.speech.stopSpeaking();
    });

    // Simulation controls
    $("btn-start").addEventListener("click", ev => {
      ev.currentTarget.blur();
      state.sim.stopRequested = false;
      respond("Simulation started. Awaiting your commands.");
    });
    $("btn-reset").addEventListener("click", ev => {
      ev.currentTarget.blur();
      state.executor.queue = [];
      state.sim.place(VRB.START_CELL.x, VRB.START_CELL.y, VRB.START_HEADING);
      respond(`Robot reset to start position (${VRB.START_CELL.x}, ${VRB.START_CELL.y}), facing ${VRB.HEADING_NAMES[VRB.START_HEADING]}.`);
    });
    $("btn-random").addEventListener("click", ev => {
      ev.currentTarget.blur();
      const safe = [{ x: state.sim.x, y: state.sim.y }];
      const front = VRB.HEADING_VECTORS[state.sim.heading];
      safe.push({ x: state.sim.x + front.x, y: state.sim.y + front.y });
      state.world.randomize(safe);
      state.sim.goalCell = null;
      respond(`New obstacle layout generated (${state.world.obstacleCount()} obstacles).`);
    });
    $("btn-demo").addEventListener("click", ev => {
      ev.currentTarget.blur();
      runDemo();
    });

    // Help modal
    $("btn-help").addEventListener("click", () => openHelp(true));
    $("btn-close-help").addEventListener("click", () => openHelp(false));
    $("help-modal").addEventListener("click", ev => {
      if (ev.target === $("help-modal")) openHelp(false);
    });

    // History clear
    $("btn-clear-history").addEventListener("click", () => {
      $("history").innerHTML =
        '<li class="empty">No commands yet - try "move forward".</li>';
    });

    // Service banner retry
    $("btn-retry-api").addEventListener("click", () => resolveApi());

    // Keyboard control
    document.addEventListener("keydown", onKeydown);
  }

  const KEY_ACTIONS = {
    w: { intent: "MOVE_FORWARD", label: "W (forward)" },
    arrowup: { intent: "MOVE_FORWARD", label: "\u2191 (forward)" },
    s: { intent: "MOVE_BACKWARD", label: "S (backward)" },
    arrowdown: { intent: "MOVE_BACKWARD", label: "\u2193 (backward)" },
    a: { intent: "TURN_LEFT", label: "A (left)" },
    arrowleft: { intent: "TURN_LEFT", label: "\u2190 (left)" },
    d: { intent: "TURN_RIGHT", label: "D (right)" },
    arrowright: { intent: "TURN_RIGHT", label: "\u2192 (right)" },
  };

  function onKeydown(ev) {
    const typing = ev.target &&
      (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA");
    if (ev.key === "Escape") { openHelp(false); return; }
    if (typing) return;

    const key = ev.key.toLowerCase();
    if (key === " " || ev.code === "Space") {
      ev.preventDefault();
      state.executor.stopAll();
      return;
    }
    if (key === "?" || (ev.shiftKey && key === "/")) {
      openHelp($("help-modal").hidden);
      return;
    }
    const action = KEY_ACTIONS[key];
    if (!action) return;
    ev.preventDefault();
    state.executor.submit({ intent: action.intent, params: {} },
                           { origin: "keyboard", text: action.label });
  }

  /* ====================== demo sequence ====================== */

  async function runDemo() {
    if (state.running) return;
    state.running = true;
    respond("Running demo sequence: move, turn, timed move, navigate, status.");
    const script = [
      "move forward",
      "turn right",
      "move forward for 3 seconds",
      "move to position 8 0",
      "status",
    ];
    for (const cmd of script) {
      handleCommand(cmd, "demo");
      await new Promise(r => setTimeout(r, 400));
    }
    // The executor queue serializes the actual work.
    setTimeout(() => { state.running = false; }, 1000);
  }

  /* ====================== debug / test hook ====================== */

  window.__robotDebug = function () {
    return {
      pos: { x: state.sim ? state.sim.x : null, y: state.sim ? state.sim.y : null },
      heading: state.sim ? state.sim.heading : null,
      robotState: state.sim ? state.sim.state : null,
      queueLen: state.executor ? state.executor.queue.length : null,
      busy: state.executor ? state.executor.busy : null,
      historyCount: state.executor ? state.executor.historyCount : null,
      apiMode: state.api.mode,
      llmEnabled: state.api.llmEnabled,
      lastResponse: state.lastResponse,
      voiceSupported: state.speech ? state.speech.supported : null,
    };
  };
})();
