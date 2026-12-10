/* ==========================================================================
 * world.js - Grid world: bounds, obstacles, pathfinding (BFS).
 * Coordinates: x = column (0..9, left->right), y = row (0..9, top->bottom).
 * ========================================================================== */
"use strict";

const GRID_SIZE = 10;

const HEADING_VECTORS = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};
const HEADING_LIST = ["N", "E", "S", "W"];
const HEADING_NAMES = { N: "north", E: "east", S: "south", W: "west" };
const HEADING_ARROWS = { N: "\u2191", E: "\u2192", S: "\u2193", W: "\u2190" };

const START_CELL = { x: 2, y: 8 };
const START_HEADING = "N";

/* Default obstacle layout: a few walls that create interesting routes while
 * keeping plenty of open space around the robot's start cell. */
const DEFAULT_OBSTACLES = [
  "5,2", "5,3", "5,4", "5,5",     // vertical wall
  "2,4", "3,4",                    // hook near start column
  "7,6", "7,7", "8,7",             // corner block
  "0,6", "1,6",                    // low wall left
  "3,1",                           // lone crate
];

class World {
  constructor(size = GRID_SIZE) {
    this.size = size;
    this.obstacles = new Set(DEFAULT_OBSTACLES);
  }

  key(x, y) { return x + "," + y; }

  inBounds(x, y) {
    return Number.isInteger(x) && Number.isInteger(y) &&
           x >= 0 && y >= 0 && x < this.size && y < this.size;
  }

  isObstacle(x, y) { return this.obstacles.has(this.key(x, y)); }

  /* A cell is blocked when out of bounds or occupied by an obstacle. */
  isBlocked(x, y) { return !this.inBounds(x, y) || this.isObstacle(x, y); }

  addObstacle(x, y) { if (this.inBounds(x, y)) this.obstacles.add(this.key(x, y)); }
  removeObstacle(x, y) { this.obstacles.delete(this.key(x, y)); }
  obstacleCount() { return this.obstacles.size; }

  /* Randomly re-place obstacles. Avoids the given safe cells and guarantees
   * the robot keeps access to a large reachable area. */
  randomize(safeCells = []) {
    const safe = new Set(safeCells.map(c => this.key(c.x, c.y)));
    const total = this.size * this.size;
    for (let attempt = 0; attempt < 30; attempt++) {
      this.obstacles = new Set();
      const target = 10 + Math.floor(Math.random() * 5); // 10..14 obstacles
      let guard = 0;
      while (this.obstacles.size < target && guard++ < 500) {
        const x = Math.floor(Math.random() * this.size);
        const y = Math.floor(Math.random() * this.size);
        if (!safe.has(this.key(x, y))) this.obstacles.add(this.key(x, y));
      }
      // Reachability check from the first safe cell.
      const start = safeCells[0] || { x: 0, y: 0 };
      const reach = this.reachableFrom(start);
      if (reach.length >= total - this.obstacles.size - 2 &&
          reach.length >= 45) {
        return;
      }
    }
  }

  /* Flood fill of cells reachable from `start` (used by randomize + tests). */
  reachableFrom(start) {
    const seen = new Set([this.key(start.x, start.y)]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      for (const h of HEADING_LIST) {
        const nx = cur.x + HEADING_VECTORS[h].x;
        const ny = cur.y + HEADING_VECTORS[h].y;
        if (this.isBlocked(nx, ny)) continue;
        const k = this.key(nx, ny);
        if (!seen.has(k)) { seen.add(k); queue.push({ x: nx, y: ny }); }
      }
    }
    return [...seen];
  }

  /* Breadth-first search around obstacles.
   * Returns the path as a list of cells EXCLUDING the start, or null when
   * the goal is unreachable. */
  bfsPath(start, goal) {
    if (!this.inBounds(goal.x, goal.y)) return null;
    if (this.isObstacle(goal.x, goal.y)) return null;
    const startKey = this.key(start.x, start.y);
    if (startKey === this.key(goal.x, goal.y)) return [];

    const prev = new Map([[startKey, null]]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      for (const h of HEADING_LIST) {
        const nx = cur.x + HEADING_VECTORS[h].x;
        const ny = cur.y + HEADING_VECTORS[h].y;
        if (this.isBlocked(nx, ny)) continue;
        const k = this.key(nx, ny);
        if (prev.has(k)) continue;
        prev.set(k, { cell: { x: cur.x, y: cur.y }, heading: h });
        if (nx === goal.x && ny === goal.y) {
          // Reconstruct.
          const path = [];
          let node = { x: nx, y: ny };
          while (node && !(node.x === start.x && node.y === start.y)) {
            path.unshift(node);
            node = prev.get(this.key(node.x, node.y)).cell;
          }
          return path;
        }
        queue.push({ x: nx, y: ny });
      }
    }
    return null;
  }
}

window.VRB = window.VRB || {};
window.VRB.World = World;
window.VRB.GRID_SIZE = GRID_SIZE;
window.VRB.HEADING_VECTORS = HEADING_VECTORS;
window.VRB.HEADING_LIST = HEADING_LIST;
window.VRB.HEADING_NAMES = HEADING_NAMES;
window.VRB.HEADING_ARROWS = HEADING_ARROWS;
window.VRB.START_CELL = START_CELL;
window.VRB.START_HEADING = START_HEADING;
