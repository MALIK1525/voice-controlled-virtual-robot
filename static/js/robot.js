/* ==========================================================================
 * robot.js - Virtual robot: logical state, smooth canvas animation, render.
 * The robot lives on the World grid; movement is animated cell-by-cell and
 * always checks for obstacles BEFORE entering the next cell.
 * ========================================================================== */
"use strict";

(function () {
  const VRB = window.VRB;
  const { HEADING_VECTORS, HEADING_LIST, HEADING_NAMES } = VRB;

  const CELL = 56;                 // px per grid cell (logical)
  const PAD = 46;                  // px margin for axis labels
  const BOARD = CELL * VRB.GRID_SIZE + PAD * 2;

  const CELL_MOVE_MS = 190;        // time to traverse one cell
  const TURN_MS_PER90 = 260;       // time to rotate 90 degrees
  const AUTO_TURN_MS = 150;        // quick auto-turn while navigating

  const HEADING_ANGLE = { E: 0, S: 90, W: 180, N: 270 };
  const ANGLE_HEADING = { 0: "E", 90: "S", 180: "W", 270: "N" };

  const ease = t => 1 - Math.pow(1 - t, 3); // ease-out cubic
  const lerp = (a, b, t) => a + (b - a) * t;

  class RobotSim {
    constructor(canvas, world) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.world = world;

      // Logical state
      this.x = VRB.START_CELL.x;
      this.y = VRB.START_CELL.y;
      this.heading = VRB.START_HEADING;

      // Visual state
      this.px = this._cellPx(this.x);
      this.py = this._cellPx(this.y);
      this.angle = HEADING_ANGLE[this.heading];
      this.anim = null;
      this.stopRequested = false;
      this.blockedFlashUntil = 0;
      this.listening = false;
      this.trail = [];               // recent cells (keys)
      this.goalCell = null;
      this._trailPush(this.x, this.y);

      this._setupCanvas();
      this._lastFrame = performance.now();
      requestAnimationFrame(now => this._frame(now));
    }

    /* -------------------- public API -------------------- */

    get busy() { return this.anim !== null; }
    get state() {
      if (performance.now() < this.blockedFlashUntil) return "blocked";
      if (!this.anim) return "idle";
      return this.anim.type === "turn" ? "turning" : "moving";
    }

    cell() { return { x: this.x, y: this.y, heading: this.heading }; }

    /* Instantly place the robot (used by Reset). */
    place(x, y, heading) {
      this.anim = null;
      this.stopRequested = false;
      this.x = x; this.y = y; this.heading = heading;
      this.px = this._cellPx(x); this.py = this._cellPx(y);
      this.angle = HEADING_ANGLE[heading];
      this.trail = [];
      this._trailPush(x, y);
      this.goalCell = null;
    }

    /* Request cancellation; loops stop between steps. */
    requestStop() { this.stopRequested = true; }

    /* Move `count` cells forward or backward.
     * Returns { moved, blocked, reason } */
    async moveSteps(direction, count, { msPerCell = CELL_MOVE_MS } = {}) {
      this.stopRequested = false;
      let moved = 0;
      let blocked = false;
      let reason = null;
      for (let i = 0; i < count; i++) {
        if (this.stopRequested) { reason = "stopped"; break; }
        const vec = HEADING_VECTORS[this.heading];
        const sx = direction === "forward" ? vec.x : -vec.x;
        const sy = direction === "forward" ? vec.y : -vec.y;
        const nx = this.x + sx;
        const ny = this.y + sy;
        if (this.world.isBlocked(nx, ny)) {
          blocked = true;
          reason = this.world.inBounds(nx, ny) ? "obstacle" : "boundary";
          this._flashBlocked();
          break;
        }
        await this._animateMove(nx, ny, msPerCell);
        this.x = nx; this.y = ny;
        this._trailPush(nx, ny);
        moved++;
      }
      return { moved, blocked, reason };
    }

    /* Keep stepping until `seconds` elapse (or blocked/stopped).
     * Returns { moved, blocked, reason, elapsedSec } */
    async moveForDuration(direction, seconds, { msPerCell = CELL_MOVE_MS } = {}) {
      this.stopRequested = false;
      const t0 = performance.now();
      let moved = 0, blocked = false, reason = null;
      const limit = Math.max(100, seconds * 1000);
      while ((performance.now() - t0) < limit) {
        if (this.stopRequested) { reason = "stopped"; break; }
        const vec = HEADING_VECTORS[this.heading];
        const sx = direction === "forward" ? vec.x : -vec.x;
        const sy = direction === "forward" ? vec.y : -vec.y;
        const nx = this.x + sx, ny = this.y + sy;
        if (this.world.isBlocked(nx, ny)) {
          blocked = true;
          reason = this.world.inBounds(nx, ny) ? "obstacle" : "boundary";
          this._flashBlocked();
          break;
        }
        await this._animateMove(nx, ny, msPerCell);
        this.x = nx; this.y = ny;
        this._trailPush(nx, ny);
        moved++;
      }
      return { moved, blocked, reason, elapsedSec: (performance.now() - t0) / 1000 };
    }

    /* Rotate in place. direction: "left" | "right" (visual).
     * Returns { heading } after snapping to the nearest 90-degree heading. */
    async turnBy(angleDeg, direction, { msPer90 = TURN_MS_PER90 } = {}) {
      this.stopRequested = false;
      const delta = (direction === "left" ? -1 : 1) * angleDeg;
      const from = this.angle;
      const to = from + delta;
      const dur = Math.max(120, msPer90 * (Math.abs(delta) / 90));
      await this._animateTurn(from, to, dur);
      // Snap visual angle and derive logical heading (grid is 4-directional).
      const snapped = Math.round(to / 90) * 90;
      const norm = ((snapped % 360) + 360) % 360;
      this.angle = norm;
      this.heading = ANGLE_HEADING[norm];
      return { heading: this.heading };
    }

    /* BFS pathfinding to (x, y) with auto-turns. */
    async navigateTo(x, y) {
      if (!this.world.inBounds(x, y)) {
        return { ok: false, reason: "out-of-bounds" };
      }
      if (this.x === x && this.y === y) return { ok: true, path: [], same: true };
      const path = this.world.bfsPath({ x: this.x, y: this.y }, { x, y });
      if (path === null) return { ok: false, reason: "no-path" };

      this.goalCell = { x, y };
      let i = 0;
      for (const next of path) {
        if (this.stopRequested) break;
        const dx = next.x - this.x, dy = next.y - this.y;
        const required = Object.keys(HEADING_VECTORS)
          .find(h => HEADING_VECTORS[h].x === dx && HEADING_VECTORS[h].y === dy);
        if (required !== this.heading) {
          // Shortest rotation to the required heading (list order is clockwise).
          const diff = (HEADING_LIST.indexOf(required) -
                        HEADING_LIST.indexOf(this.heading) + 4) % 4;
          if (diff === 1) await this.turnBy(90, "right", { msPer90: AUTO_TURN_MS });
          else if (diff === 3) await this.turnBy(90, "left", { msPer90: AUTO_TURN_MS });
          else if (diff === 2) await this.turnBy(180, "right", { msPer90: AUTO_TURN_MS });
        }
        const res = await this.moveSteps("forward", 1, { msPerCell: CELL_MOVE_MS });
        if (res.blocked) return { ok: false, reason: res.reason, pathDone: i };
        i++;
      }
      this.goalCell = null;
      return { ok: true, path };
    }

    /* -------------------- animation internals -------------------- */

    _animateMove(nx, ny, dur) {
      return new Promise(resolve => {
        this.anim = {
          type: "move", start: performance.now(), dur,
          fromX: this.px, fromY: this.py,
          toX: this._cellPx(nx), toY: this._cellPx(ny),
          resolve,
        };
      });
    }

    _animateTurn(from, to, dur) {
      return new Promise(resolve => {
        this.anim = { type: "turn", start: performance.now(), dur, from, to, resolve };
      });
    }

    _flashBlocked() {
      this.blockedFlashUntil = performance.now() + 800;
    }

    _trailPush(x, y) {
      const k = x + "," + y;
      if (this.trail[this.trail.length - 1] !== k) this.trail.push(k);
      if (this.trail.length > 26) this.trail.shift();
    }

    /* -------------------- rendering -------------------- */

    _setupCanvas() {
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = BOARD * dpr;
      this.canvas.height = BOARD * dpr;
      this.canvas.style.maxWidth = BOARD + "px";
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    _cellPx(c) { return PAD + c * CELL + CELL / 2; }

    _frame(now) {
      // Advance animation.
      const a = this.anim;
      if (a) {
        const t = Math.min(1, (now - a.start) / a.dur);
        const k = ease(t);
        if (a.type === "move") {
          this.px = lerp(a.fromX, a.toX, k);
          this.py = lerp(a.fromY, a.toY, k);
        } else {
          this.angle = lerp(a.from, a.to, k);
        }
        if (t >= 1) { this.anim = null; a.resolve(); }
      }
      this._render(now);
      requestAnimationFrame(n => this._frame(n));
    }

    _render(now) {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, BOARD, BOARD);

      this._drawBoard(ctx);
      this._drawTrail(ctx);
      this._drawObstacles(ctx);
      this._drawGoal(ctx, now);
      this._drawRobot(ctx, now);
    }

    _drawBoard(ctx) {
      const S = VRB.GRID_SIZE;
      // subtle checker
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          if ((x + y) % 2 === 0) {
            ctx.fillStyle = "#0e1830";
            ctx.fillRect(PAD + x * CELL, PAD + y * CELL, CELL, CELL);
          }
        }
      }
      // grid lines
      ctx.strokeStyle = "#1a2947";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= S; i++) {
        ctx.moveTo(PAD + i * CELL, PAD);
        ctx.lineTo(PAD + i * CELL, PAD + S * CELL);
        ctx.moveTo(PAD, PAD + i * CELL);
        ctx.lineTo(PAD + S * CELL, PAD + i * CELL);
      }
      ctx.stroke();
      // outer border
      ctx.strokeStyle = "#24365e";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(PAD, PAD, S * CELL, S * CELL);

      // axis labels
      ctx.fillStyle = "#44557a";
      ctx.font = "11px " + getComputedStyle(document.body).getPropertyValue("--mono");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < S; i++) {
        ctx.fillText(String(i), PAD + i * CELL + CELL / 2, PAD - 16);       // X on top
        ctx.fillText(String(i), PAD - 22, PAD + i * CELL + CELL / 2);       // Y on left
      }
      ctx.fillStyle = "#5b6f96";
      ctx.font = "600 11px sans-serif";
      ctx.fillText("X \u2192", PAD + S * CELL - 24, PAD - 30);
      ctx.save();
      ctx.translate(PAD - 34, PAD + 24);
      ctx.fillText("Y \u2193", 0, 0);
      ctx.restore();
    }

    _drawObstacles(ctx) {
      for (const key of this.world.obstacles) {
        const [gx, gy] = key.split(",").map(Number);
        const x = PAD + gx * CELL, y = PAD + gy * CELL;
        const inset = 5, w = CELL - inset * 2, r = 8;
        ctx.beginPath();
        roundRect(ctx, x + inset, y + inset, w, w, r);
        const grad = ctx.createLinearGradient(x, y, x + CELL, y + CELL);
        grad.addColorStop(0, "#3b4a6b");
        grad.addColorStop(1, "#26334f");
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = "#4d5f8a";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // hazard stripes
        ctx.save();
        ctx.beginPath();
        roundRect(ctx, x + inset, y + inset, w, w, r);
        ctx.clip();
        ctx.strokeStyle = "#f8717144";
        ctx.lineWidth = 5;
        for (let d = -w; d < w * 2; d += 14) {
          ctx.beginPath();
          ctx.moveTo(x + inset + d, y + inset + w + 3);
          ctx.lineTo(x + inset + d + w + 3, y + inset - 3);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawTrail(ctx) {
      for (let i = 0; i < this.trail.length; i++) {
        const [gx, gy] = this.trail[i].split(",").map(Number);
        if (gx === this.x && gy === this.y) continue;
        const alpha = 0.028 + 0.05 * (i / this.trail.length);
        ctx.beginPath();
        ctx.arc(PAD + gx * CELL + CELL / 2, PAD + gy * CELL + CELL / 2, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(34, 211, 238, " + alpha.toFixed(3) + ")";
        ctx.fill();
      }
    }

    _drawGoal(ctx, now) {
      if (!this.goalCell) return;
      const cx = PAD + this.goalCell.x * CELL + CELL / 2;
      const cy = PAD + this.goalCell.y * CELL + CELL / 2;
      const pulse = 0.5 + 0.5 * Math.sin(now / 220);
      ctx.beginPath();
      ctx.arc(cx, cy, 16 + pulse * 4, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(52, 211, 153, " + (0.45 + pulse * 0.35).toFixed(2) + ")";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#34d399";
      ctx.fill();
    }

    _drawRobot(ctx, now) {
      const blocked = now < this.blockedFlashUntil;
      const shake = blocked ? Math.sin(now / 28) * 2.4 : 0;
      const cx = this.px + shake;
      const cy = this.py;

      // ground shadow
      ctx.beginPath();
      ctx.ellipse(cx, cy + 17, 17, 6, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#00000066";
      ctx.fill();

      // status glow
      const glowColor = blocked ? "#f87171" : this.listening ? "#fbbf24" : "#22d3ee";
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 30);
      glow.addColorStop(0, glowColor + "55");
      glow.addColorStop(1, glowColor + "00");
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((this.angle * Math.PI) / 180);

      // treads
      ctx.fillStyle = "#1b2440";
      roundRect(ctx, -15, -20, 30, 8, 4); ctx.fill();
      roundRect(ctx, -15, 12, 30, 8, 4); ctx.fill();

      // body
      const bodyGrad = ctx.createLinearGradient(0, -16, 0, 16);
      bodyGrad.addColorStop(0, "#dbe7f4");
      bodyGrad.addColorStop(1, "#9fb4cd");
      ctx.beginPath();
      roundRect(ctx, -16, -14, 32, 28, 9);
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.strokeStyle = "#7d93ad";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // visor (front = +x)
      ctx.beginPath();
      roundRect(ctx, 2, -9, 12, 18, 6);
      ctx.fillStyle = "#0e2233";
      ctx.fill();
      // eyes
      ctx.beginPath();
      ctx.arc(7, -4, 2.1, 0, Math.PI * 2);
      ctx.arc(7, 4, 2.1, 0, Math.PI * 2);
      ctx.fillStyle = blocked ? "#f87171" : "#22d3ee";
      ctx.fill();

      // antenna
      ctx.beginPath();
      ctx.moveTo(-6, -14);
      ctx.lineTo(-6, -22);
      ctx.strokeStyle = "#7d93ad";
      ctx.lineWidth = 2;
      ctx.stroke();
      const blink = this.listening ? (Math.sin(now / 130) > 0 ? 1 : 0.25) : 0.85;
      ctx.beginPath();
      ctx.arc(-6, -24, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = blocked ? "#f87171"
        : "rgba(251, 191, 36, " + blink.toFixed(2) + ")";
      ctx.fill();
      ctx.restore();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  window.VRB = VRB;
  window.VRB.RobotSim = RobotSim;
  window.VRB.BOARD = BOARD;
})();
