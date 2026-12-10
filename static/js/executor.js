/* ==========================================================================
 * executor.js - Command processing layer between NLP and the virtual robot.
 *
 * Pipeline position:  NLP result (intent + params) -> THIS -> RobotSim
 *
 * Owns:
 *   - the command queue (sequential execution, Space clears it)
 *   - state-aware response generation ("Moving forward.",
 *     "Obstacle detected. Movement stopped.", "Current position: X=4, Y=7.")
 *   - command history records
 * Keyboard shortcuts enqueue intents here directly (no NLP round-trip).
 * ========================================================================== */
"use strict";

(function () {
  const VRB = window.VRB;
  const { HEADING_NAMES, HEADING_ARROWS, GRID_SIZE } = VRB;

  const MAX_QUEUE = 10;

  class CommandExecutor {
    constructor(sim, hooks) {
      this.sim = sim;   // RobotSim
      this.hooks = hooks; // {respond(text,kind), onStatus(), onHistory(entry),
                          //  openHelp(), speak(text), beforeProcess(item)}
      this.queue = [];
      this.busy = false;
      this.historyCount = 0;
    }

    /* -------------------- public API -------------------- */

    /* Enqueue an NLP-style result: {intent, params, response?} */
    submit(result, meta = {}) {
      if (!result || !result.intent) return;
      if (this.queue.length >= MAX_QUEUE) {
        this.hooks.respond("Command queue is full - slow down a little.", "warn");
        return;
      }
      this.queue.push({ intent: result.intent, params: result.params || {},
                        response: result.response || null, meta });
      this._drain();
    }

    /* Emergency stop: abort pending motion and drop queued commands. */
    stopAll() {
      this.queue = [];
      this.sim.requestStop();
      this.hooks.respond("Movement stopped.", "blocked");
      this.hooks.speak("Stopping");
      this.hooks.onStatus();
      this._record({ time: new Date(), text: "stop (spacebar)", intent: "STOP",
                     outcome: "ok" });
    }

    /* -------------------- queue processing -------------------- */

    async _drain() {
      if (this.busy) return;
      this.busy = true;
      while (this.queue.length) {
        const item = this.queue.shift();
        if (this.sim.stopRequested && item.intent !== "STOP") {
          // A stop was requested mid-queue; drop stale motion commands.
          continue;
        }
        try {
          await this._execute(item);
        } catch (err) {
          console.error("Executor error:", err);
          this.hooks.respond("Something went wrong while executing that command.", "blocked");
        }
        this.hooks.onStatus();
      }
      this.busy = false;
    }

    async _execute(item) {
      const { intent, params } = item;
      if (this.hooks.beforeProcess) this.hooks.beforeProcess(item);
      const sim = this.sim;
      let outcome = "ok";

      switch (intent) {
        case "MOVE_FORWARD":
        case "MOVE_BACKWARD": {
          const dirWord = intent === "MOVE_FORWARD" ? "forward" : "backward";
          const distance = params.distance;
          const steps = distance ? Math.max(1, Math.round(distance)) : 1;
          this.hooks.respond(distance
            ? `Moving ${dirWord} ${fmt(distance)} meters.`
            : `Moving ${dirWord}.`);
          this.hooks.speak(`Moving ${dirWord}`);
          const res = await sim.moveSteps(dirWord, steps);
          outcome = this._moveOutcome(res, steps, dirWord, distance);
          break;
        }

        case "TURN_LEFT":
        case "TURN_RIGHT": {
          const dirWord = intent === "TURN_LEFT" ? "left" : "right";
          const angle = params.angle || 90;
          this.hooks.respond(angle === 90 ? `Turning ${dirWord}.`
            : `Turning ${dirWord} ${fmt(angle)} degrees.`);
          this.hooks.speak(`Turning ${dirWord}`);
          await sim.turnBy(angle, dirWord);
          this.hooks.respond(
            `Turned ${dirWord} ${fmt(angle)} degrees. Now facing ${this._facing()}.`);
          break;
        }

        case "ROTATE": {
          const angle = params.angle || 90;
          const dirWord = params.direction === "counterclockwise" ? "left" : "right";
          this.hooks.respond(`Rotating ${fmt(angle)} degrees.`);
          this.hooks.speak(`Rotating ${fmt(angle)} degrees`);
          await sim.turnBy(angle, dirWord);
          this.hooks.respond(
            `Rotated ${fmt(angle)} degrees. Now facing ${this._facing()}.`);
          break;
        }

        case "MOVE_FOR_DURATION": {
          const dirWord = params.direction === "backward" ? "backward" : "forward";
          const secs = params.duration || 3;
          this.hooks.respond(`Moving ${dirWord} for ${fmt(secs)} seconds.`);
          this.hooks.speak(`Moving ${dirWord} for ${fmt(secs)} seconds`);
          const res = await sim.moveForDuration(dirWord, secs);
          if (res.blocked) {
            outcome = "blocked";
            this.hooks.respond(
              `Moved ${dirWord} ${res.moved} meter${res.moved === 1 ? "" : "s"} ` +
              `before ${res.reason === "boundary" ? "reaching the boundary" : "detecting an obstacle"}. Movement stopped.`,
              "blocked");
            this.hooks.speak("Obstacle detected. Movement stopped");
          } else if (res.reason === "stopped") {
            this.hooks.respond(`Movement stopped after ${res.moved} meter${res.moved === 1 ? "" : "s"}.`);
          } else {
            this.hooks.respond(
              `Moved ${dirWord} for ${fmt(secs)} seconds ` +
              `(${res.moved} meter${res.moved === 1 ? "" : "s"}). Now at ${this._pos()}.`);
          }
          break;
        }

        case "MOVE_TO_POSITION": {
          const x = params.x, y = params.y;
          if (!Number.isInteger(x) || !Number.isInteger(y)) {
            outcome = "unknown";
            this.hooks.respond("I need both X and Y coordinates, like 'move to position 4 7'.", "warn");
            break;
          }
          if (!sim.world.inBounds(x, y)) {
            outcome = "blocked";
            this.hooks.respond(
              `Position (${x}, ${y}) is outside the ${GRID_SIZE}\u00d7${GRID_SIZE} grid. Coordinates run 0 to ${GRID_SIZE - 1}.`, "blocked");
            break;
          }
          if (sim.x === x && sim.y === y) {
            this.hooks.respond(`Already at position (${x}, ${y}).`);
            break;
          }
          this.hooks.respond(`Navigating to position (${x}, ${y}).`);
          this.hooks.speak(`Navigating to position ${x} ${y}`);
          const res = await sim.navigateTo(x, y);
          if (res.ok) {
            this.hooks.respond(`Arrived at position (${x}, ${y}). Facing ${this._facing()}.`);
          } else if (res.reason === "no-path") {
            outcome = "blocked";
            this.hooks.respond(`No clear path to (${x}, ${y}) - obstacles are in the way.`, "blocked");
          } else if (res.reason === "stopped") {
            this.hooks.respond(`Navigation stopped partway. Currently at ${this._pos()}.`);
          } else {
            outcome = "blocked";
            this.hooks.respond(`Could not reach (${x}, ${y}): ${res.reason === "boundary" ? "boundary reached" : "obstacle detected"}.`, "blocked");
          }
          break;
        }

        case "STOP": {
          this.queue = [];
          sim.requestStop();
          this.hooks.respond("Stopping. Waiting for your next command.");
          this.hooks.speak("Stopping");
          break;
        }

        case "STATUS": {
          this.hooks.respond(this._statusText());
          this.hooks.speak(this._statusText(true));
          break;
        }

        case "HELP": {
          const text = item.response ||
            "I can move, turn, rotate, navigate, stop and report status.";
          this.hooks.respond(text + " Opening the command list.");
          this.hooks.speak("Here is what I can do");
          this.hooks.openHelp();
          break;
        }

        case "UNKNOWN": {
          outcome = "unknown";
          this.hooks.respond(item.response ||
            "I didn't understand that command. Say 'help' to see what I can do.", "warn");
          break;
        }

        default: {
          outcome = "unknown";
          this.hooks.respond(`Intent "${intent}" is not implemented yet.`, "warn");
        }
      }

      this._record({
        time: new Date(),
        text: (item.meta && item.meta.text) || intent,
        intent,
        outcome,
      });
    }

    /* -------------------- helpers -------------------- */

    _moveOutcome(res, steps, dirWord, distance) {
      if (res.blocked) {
        const why = res.reason === "boundary"
          ? "Boundary reached. Movement stopped."
          : "Obstacle detected. Movement stopped.";
        this.hooks.respond(
          (res.moved > 0 && distance
            ? `Moved ${res.moved} of ${steps} meters. `
            : "") + why,
          "blocked");
        this.hooks.speak("Obstacle detected. Movement stopped");
        return "blocked";
      }
      if (res.reason === "stopped") {
        this.hooks.respond(`Movement stopped after ${res.moved} meter${res.moved === 1 ? "" : "s"}.`);
        return "blocked";
      }
      this.hooks.respond(
        `Moved ${dirWord} ${steps} meter${steps === 1 ? "" : "s"}. Now at ${this._pos()}.`);
      return "ok";
    }

    _pos() { return `X=${this.sim.x}, Y=${this.sim.y}`; }

    _facing() {
      const h = this.sim.heading;
      return `${HEADING_NAMES[h]} ${HEADING_ARROWS[h]}`;
    }

    _statusText(spoken = false) {
      const st = this.sim.state;
      const pos = `Current position: ${this._pos()}.`;
      const dir = `Facing ${HEADING_NAMES[this.sim.heading]}.`;
      const state = `Status: ${st}.`;
      if (spoken) return `${pos} ${dir}`;
      return `${pos} ${dir} ${state} ` +
             `Grid is ${GRID_SIZE}\u00d7${GRID_SIZE} with ${this.sim.world.obstacleCount()} obstacles.`;
    }

    _record(entry) {
      this.historyCount++;
      this.hooks.onHistory(entry);
    }
  }

  function fmt(n) {
    const f = parseFloat(n);
    if (isNaN(f)) return String(n);
    return Number.isInteger(f) ? String(f) : f.toFixed(1);
  }

  window.VRB = VRB;
  window.VRB.CommandExecutor = CommandExecutor;
})();
