export const TILE_SIZE = 2.0;

/**
 * Socket order is [N, E, S, W] in Three.js Y-up coordinates:
 *   N (0) = -Z (grid gz - 1)
 *   E (1) = +X (grid gx + 1)
 *   S (2) = +Z (grid gz + 1)
 *   W (3) = -X (grid gx - 1)
 *
 * Rotating a tile by `tileGroup.rotation.y = -rotSteps * (Math.PI / 2)`
 * shifts [N, E, S, W] right by `rotSteps`:
 *   rotated[(i + rotSteps) % 4] = base[i]
 */
export const TILE_CATALOG = {
  Tile_Meadow: {
    id: 'Tile_Meadow',
    baseSockets: ['G', 'G', 'G', 'G'],
    weight: 2.8,
    canRotate: false,
    hasLantern: false,
  },
  Tile_Path_Straight: {
    id: 'Tile_Path_Straight',
    baseSockets: ['P', 'G', 'P', 'G'],
    weight: 2.2,
    canRotate: true,
    hasLantern: true,
  },
  Tile_Path_Corner: {
    id: 'Tile_Path_Corner',
    baseSockets: ['P', 'P', 'G', 'G'],
    weight: 2.0,
    canRotate: true,
    hasLantern: false,
  },
  Tile_Path_Tee: {
    id: 'Tile_Path_Tee',
    baseSockets: ['P', 'P', 'P', 'G'],
    weight: 1.2,
    canRotate: true,
    hasLantern: true,
  },
  Tile_River_Straight: {
    id: 'Tile_River_Straight',
    baseSockets: ['R', 'G', 'R', 'G'],
    weight: 1.6,
    canRotate: true,
    hasLantern: false,
  },
  Tile_River_Corner: {
    id: 'Tile_River_Corner',
    baseSockets: ['R', 'R', 'G', 'G'],
    weight: 1.4,
    canRotate: true,
    hasLantern: false,
  },
  Tile_Bridge: {
    id: 'Tile_Bridge',
    baseSockets: ['R', 'P', 'R', 'P'],
    weight: 1.3,
    canRotate: true,
    hasLantern: true,
  },
  Tile_Hill_Ridge: {
    id: 'Tile_Hill_Ridge',
    baseSockets: ['G', 'G', 'G', 'G'],
    weight: 1.5,
    canRotate: true,
    hasLantern: false,
  },
  Tile_Forest_Grove: {
    id: 'Tile_Forest_Grove',
    baseSockets: ['G', 'G', 'G', 'G'],
    weight: 1.7,
    canRotate: true,
    hasLantern: false,
  },
  Tile_Lantern_Cottage: {
    id: 'Tile_Lantern_Cottage',
    baseSockets: ['G', 'G', 'P', 'G'],
    weight: 1.1,
    canRotate: true,
    hasLantern: true,
  },
};

const DIRS = [
  { dx: 0, dz: -1, opp: 2 }, // N
  { dx: 1, dz: 0, opp: 3 },  // E
  { dx: 0, dz: 1, opp: 0 },  // S
  { dx: -1, dz: 0, opp: 1 }, // W
];

const SOCKET_INDEX = { G: 0, P: 1, R: 2 };

export function rotateSockets(baseSockets, rotSteps) {
  const r = ((rotSteps % 4) + 4) % 4;
  const out = new Array(4);
  for (let i = 0; i < 4; i++) {
    out[(i + r) % 4] = baseSockets[i];
  }
  return out;
}

// Build all rotational variants (37 variants total, fits in two 32-bit bitmasks)
const VARIANTS = [];
const VARIANT_BY_KEY = new Map();

for (const def of Object.values(TILE_CATALOG)) {
  const rotCount = def.canRotate ? 4 : 1;
  const perRotWeight = def.weight / rotCount;
  for (let rotSteps = 0; rotSteps < rotCount; rotSteps++) {
    const sockets = rotateSockets(def.baseSockets, rotSteps);
    const socketIds = [
      SOCKET_INDEX[sockets[0]],
      SOCKET_INDEX[sockets[1]],
      SOCKET_INDEX[sockets[2]],
      SOCKET_INDEX[sockets[3]],
    ];
    const id = VARIANTS.length;
    const variant = {
      id,
      type: def.id,
      rotSteps,
      sockets,
      socketIds,
      weight: perRotWeight,
      hasLantern: def.hasLantern,
    };
    VARIANTS.push(variant);
    VARIANT_BY_KEY.set(`${def.id}:${rotSteps}`, variant);
  }
}

const NUM_VARIANTS = VARIANTS.length; // 37
const FULL_MASK_LO = 0xffffffff >>> 0;
const FULL_MASK_HI = ((1 << (NUM_VARIANTS - 32)) - 1) >>> 0;

// Bitmasks of variants having socket `s` in direction `d`
const DIR_SOCKET_MASK_LO = Array.from({ length: 4 }, () => new Uint32Array(3));
const DIR_SOCKET_MASK_HI = Array.from({ length: 4 }, () => new Uint32Array(3));

for (const v of VARIANTS) {
  const bit = v.id < 32 ? (1 << v.id) >>> 0 : (1 << (v.id - 32)) >>> 0;
  for (let d = 0; d < 4; d++) {
    const s = v.socketIds[d];
    if (v.id < 32) {
      DIR_SOCKET_MASK_LO[d][s] = (DIR_SOCKET_MASK_LO[d][s] | bit) >>> 0;
    } else {
      DIR_SOCKET_MASK_HI[d][s] = (DIR_SOCKET_MASK_HI[d][s] | bit) >>> 0;
    }
  }
}

function popcount32(x) {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

function createMulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tileKey(gx, gz) {
  return `${gx},${gz}`;
}

// Curated 3x3 starting cluster around (0, 0) / (0, -1) with 100% matching sockets.
// Showcases path, bridge, river, lantern cottage, hills, and forest grove immediately.
const PRESEEDED_CLUSTER = [
  { gx: 0, gz: 0, type: 'Tile_Path_Straight', rotSteps: 0 },
  { gx: 0, gz: -1, type: 'Tile_Path_Corner', rotSteps: 1 },
  { gx: 1, gz: -1, type: 'Tile_Bridge', rotSteps: 0 },
  { gx: 1, gz: -2, type: 'Tile_River_Straight', rotSteps: 0 },
  { gx: 1, gz: 0, type: 'Tile_River_Corner', rotSteps: 0 },
  { gx: -1, gz: -1, type: 'Tile_Lantern_Cottage', rotSteps: 0 },
  { gx: -1, gz: 0, type: 'Tile_Path_Straight', rotSteps: 0 },
  { gx: 0, gz: -2, type: 'Tile_Hill_Ridge', rotSteps: 0 },
  { gx: -1, gz: -2, type: 'Tile_Forest_Grove', rotSteps: 0 },
];

export class WFCWorld {
  constructor(seed = 1337) {
    this.seed = seed >>> 0;
    this.rng = createMulberry32(this.seed);
    this.tiles = new Map();
    this._preseedOrigin();
  }

  _preseedOrigin() {
    for (const spec of PRESEEDED_CLUSTER) {
      const variant = VARIANT_BY_KEY.get(`${spec.type}:${spec.rotSteps}`);
      this._commitVariant(spec.gx, spec.gz, variant, true);
    }
  }

  _commitVariant(gx, gz, variant, pinned = false) {
    const key = tileKey(gx, gz);
    const record = {
      gx,
      gz,
      key,
      type: variant.type,
      rotSteps: variant.rotSteps,
      sockets: variant.sockets.slice(),
      socketIds: variant.socketIds,
      hasLantern: variant.hasLantern,
      pinned,
    };
    this.tiles.set(key, record);
    return record;
  }

  reset(newSeed = this.seed) {
    this.seed = newSeed >>> 0;
    this.rng = createMulberry32(this.seed);
    this.tiles.clear();
    this._preseedOrigin();
  }

  getTileAt(gx, gz) {
    const key = tileKey(gx, gz);
    const existing = this.tiles.get(key);
    if (existing) return existing;

    // Solve a local lookahead patch around (gx, gz) so edge sockets have valid continuations
    const solved = this._solveLocalRegion(gx, gz, 2, false);
    if (!solved) {
      // Fallback: reopen non-pinned neighbors in a small radius if an isolated pocket formed
      this._solveLocalRegion(gx, gz, 2, true);
    }

    const after = this.tiles.get(key);
    if (after) return after;

    // Ultimate safe fallback: pick best socket-compatible tile (never deadlocks)
    const fallbackVariant = this._pickBestCompatibleFallback(gx, gz);
    return this._commitVariant(gx, gz, fallbackVariant, false);
  }

  ensureWindow(centerGx, centerGz, radius = 4) {
    // Grow outward in manageable steps so large initial windows (e.g. verifyNoSeams(12))
    // solve cleanly in fast local batches without hitting backtrack limits.
    if (radius > 5) {
      for (let r = 4; r < radius; r += 3) {
        this.ensureWindow(centerGx, centerGz, r);
      }
    }

    let hasMissing = false;
    for (let dz = -radius; dz <= radius && !hasMissing; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (!this.tiles.has(tileKey(centerGx + dx, centerGz + dz))) {
          hasMissing = true;
          break;
        }
      }
    }
    if (!hasMissing) return;

    // Solve the missing window + 1-ring lookahead in a single AC-3 + backtracking pass
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this._solveWindowBatch(centerGx, centerGz, radius, 1, false)) {
        return;
      }
    }

    // Rare contradiction recovery: allow reopening non-pinned frontier tiles in the batch
    if (this._solveWindowBatch(centerGx, centerGz, radius, 1, true)) {
      return;
    }

    // Fallback per missing cell in outward spiral order
    for (let r = 0; r <= radius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const gx = centerGx + dx;
          const gz = centerGz + dz;
          if (!this.tiles.has(tileKey(gx, gz))) {
            this.getTileAt(gx, gz);
          }
        }
      }
    }
  }

  _solveWindowBatch(centerGx, centerGz, commitRadius, lookaheadPad, allowReopen) {
    const solveRadius = commitRadius + lookaheadPad;
    const coords = [];
    for (let dz = -solveRadius; dz <= solveRadius; dz++) {
      for (let dx = -solveRadius; dx <= solveRadius; dx++) {
        const gx = centerGx + dx;
        const gz = centerGz + dz;
        const key = tileKey(gx, gz);
        const existing = this.tiles.get(key);
        const dist = Math.max(Math.abs(dx), Math.abs(dz));
        if (!existing) {
          coords.push({ gx, gz, key, commit: dist <= commitRadius });
        } else if (allowReopen && !existing.pinned && dist <= commitRadius) {
          // Only reopen non-pinned frontier tiles that border an uncollapsed cell
          let touchesMissing = false;
          for (let d = 0; d < 4; d++) {
            if (!this.tiles.has(tileKey(gx + DIRS[d].dx, gz + DIRS[d].dz))) {
              touchesMissing = true;
              break;
            }
          }
          if (touchesMissing) {
            coords.push({ gx, gz, key, commit: true });
          }
        }
      }
    }
    if (coords.length === 0) return true;

    const assignment = this._runWfcSolver(coords, allowReopen);
    if (!assignment) return false;

    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      if (c.commit) {
        this._commitVariant(c.gx, c.gz, VARIANTS[assignment[i]], false);
      }
    }
    return true;
  }

  _solveLocalRegion(targetGx, targetGz, radius, allowReopen) {
    const coords = [];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const gx = targetGx + dx;
        const gz = targetGz + dz;
        const key = tileKey(gx, gz);
        const existing = this.tiles.get(key);
        if (!existing) {
          coords.push({
            gx,
            gz,
            key,
            commit: Math.abs(dx) <= 1 && Math.abs(dz) <= 1,
          });
        } else if (allowReopen && !existing.pinned) {
          coords.push({
            gx,
            gz,
            key,
            commit: true,
          });
        }
      }
    }
    if (coords.length === 0) return true;

    const assignment = this._runWfcSolver(coords, allowReopen);
    if (!assignment) return false;

    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      if (c.commit) {
        this._commitVariant(c.gx, c.gz, VARIANTS[assignment[i]], false);
      }
    }
    return true;
  }

  _runWfcSolver(coords, ignoreReopenedInMap) {
    const n = coords.length;
    const indexByKey = new Map();
    for (let i = 0; i < n; i++) {
      indexByKey.set(coords[i].key, i);
    }

    const domLo = new Uint32Array(n);
    const domHi = new Uint32Array(n);
    domLo.fill(FULL_MASK_LO);
    domHi.fill(FULL_MASK_HI);

    // Precompute neighbor index (-1 if outside patch) and external committed constraints
    const neighborIdx = new Int32Array(n * 4);
    neighborIdx.fill(-1);

    for (let i = 0; i < n; i++) {
      const { gx, gz } = coords[i];
      for (let d = 0; d < 4; d++) {
        const nx = gx + DIRS[d].dx;
        const nz = gz + DIRS[d].dz;
        const nKey = tileKey(nx, nz);
        const j = indexByKey.get(nKey);
        if (j !== undefined) {
          neighborIdx[i * 4 + d] = j;
        } else {
          const ext = this.tiles.get(nKey);
          if (ext && (!ignoreReopenedInMap || !indexByKey.has(nKey))) {
            const reqSocket = ext.socketIds[DIRS[d].opp];
            domLo[i] = (domLo[i] & DIR_SOCKET_MASK_LO[d][reqSocket]) >>> 0;
            domHi[i] = (domHi[i] & DIR_SOCKET_MASK_HI[d][reqSocket]) >>> 0;
          }
        }
      }
      if (domLo[i] === 0 && domHi[i] === 0) {
        return null;
      }
    }

    // AC-3 queue (ring/flat array)
    const queue = new Int32Array(n * 4);
    const inQueue = new Uint8Array(n);

    const propagate = (lo, hi, seedCells) => {
      let head = 0;
      let tail = 0;
      inQueue.fill(0);
      if (seedCells) {
        for (let k = 0; k < seedCells.length; k++) {
          const c = seedCells[k];
          if (!inQueue[c]) {
            queue[tail++] = c;
            inQueue[c] = 1;
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          queue[tail++] = i;
          inQueue[i] = 1;
        }
      }

      while (head < tail) {
        const u = queue[head++];
        inQueue[u] = 0;
        const uLo = lo[u];
        const uHi = hi[u];

        for (let d = 0; d < 4; d++) {
          const v = neighborIdx[u * 4 + d];
          if (v < 0) continue;

          // Build allowed socket bitmask (bits 0..2) that u can emit in direction d
          let allowedLo = 0;
          let allowedHi = 0;
          const opp = DIRS[d].opp;
          for (let s = 0; s < 3; s++) {
            if (
              ((uLo & DIR_SOCKET_MASK_LO[d][s]) !== 0) ||
              ((uHi & DIR_SOCKET_MASK_HI[d][s]) !== 0)
            ) {
              allowedLo = (allowedLo | DIR_SOCKET_MASK_LO[opp][s]) >>> 0;
              allowedHi = (allowedHi | DIR_SOCKET_MASK_HI[opp][s]) >>> 0;
            }
          }

          const prevLo = lo[v];
          const prevHi = hi[v];
          const nextLo = (prevLo & allowedLo) >>> 0;
          const nextHi = (prevHi & allowedHi) >>> 0;

          if (nextLo === 0 && nextHi === 0) {
            return false;
          }

          if (nextLo !== prevLo || nextHi !== prevHi) {
            lo[v] = nextLo;
            hi[v] = nextHi;
            if (!inQueue[v]) {
              queue[tail++] = v;
              inQueue[v] = 1;
            }
          }
        }
      }
      return true;
    };

    if (!propagate(domLo, domHi, null)) {
      return null;
    }

    const result = new Int32Array(n);
    result.fill(-1);
    const seedTmp = new Int32Array(1);
    let backtracks = 0;
    const maxBacktracks = Math.max(250, n * 8);

    const search = (lo, hi) => {
      // Pick uncollapsed cell with Minimum Remaining Values (MRV)
      let bestCell = -1;
      let bestCount = 999;
      let bestNoise = 2;

      for (let i = 0; i < n; i++) {
        const count = popcount32(lo[i]) + popcount32(hi[i]);
        if (count === 0) return false;
        if (count === 1) {
          if (result[i] < 0) {
            // Determine single variant id
            result[i] = this._firstBitIndex(lo[i], hi[i]);
          }
          continue;
        }
        const noise = this.rng();
        if (count < bestCount || (count === bestCount && noise < bestNoise)) {
          bestCount = count;
          bestCell = i;
          bestNoise = noise;
        }
      }

      if (bestCell === -1) {
        // Every cell has count === 1
        for (let i = 0; i < n; i++) {
          if (result[i] < 0) {
            result[i] = this._firstBitIndex(lo[i], hi[i]);
          }
        }
        return true;
      }

      // Gather weighted candidate variants for bestCell
      const candidates = this._orderedCandidates(
        lo[bestCell],
        hi[bestCell],
        bestCell,
        coords[bestCell],
        neighborIdx,
        result
      );

      for (let c = 0; c < candidates.length; c++) {
        const vId = candidates[c];
        const nextLo = lo.slice();
        const nextHi = hi.slice();
        const savedResult = result.slice();

        if (vId < 32) {
          nextLo[bestCell] = (1 << vId) >>> 0;
          nextHi[bestCell] = 0;
        } else {
          nextLo[bestCell] = 0;
          nextHi[bestCell] = (1 << (vId - 32)) >>> 0;
        }
        result[bestCell] = vId;
        seedTmp[0] = bestCell;

        if (propagate(nextLo, nextHi, seedTmp)) {
          if (search(nextLo, nextHi)) {
            return true;
          }
        }

        result.set(savedResult);
        backtracks++;
        if (backtracks > maxBacktracks) {
          return false;
        }
      }
      return false;
    };

    if (search(domLo, domHi)) {
      return result;
    }
    return null;
  }

  _firstBitIndex(lo, hi) {
    if (lo !== 0) {
      return 31 - Math.clz32(lo & -lo);
    }
    return 32 + (31 - Math.clz32(hi & -hi));
  }

  _orderedCandidates(lo, hi, cellIdx, cell, neighborIdx, patchResult) {
    const ids = [];
    const weights = [];

    for (let vId = 0; vId < NUM_VARIANTS; vId++) {
      const hasBit = vId < 32 ? ((lo & (1 << vId)) !== 0) : ((hi & (1 << (vId - 32))) !== 0);
      if (!hasBit) continue;

      const variant = VARIANTS[vId];
      let w = variant.weight;

      // Soft aesthetic preferences (never eliminate choices, only shape distribution)
      for (let d = 0; d < 4; d++) {
        let nType = null;
        const nb = neighborIdx[cellIdx * 4 + d];
        if (nb >= 0 && patchResult[nb] >= 0) {
          nType = VARIANTS[patchResult[nb]].type;
        } else {
          const ext = this.tiles.get(tileKey(cell.gx + DIRS[d].dx, cell.gz + DIRS[d].dz));
          if (ext) nType = ext.type;
        }
        if (nType) {
          if (variant.type === 'Tile_Bridge' && nType === 'Tile_Bridge') w *= 0.12;
          if (variant.type === 'Tile_Lantern_Cottage' && nType === 'Tile_Lantern_Cottage') w *= 0.35;
          if (variant.type === 'Tile_Hill_Ridge' && nType === 'Tile_Hill_Ridge') w *= 0.65;
        }
      }

      ids.push(vId);
      weights.push(w);
    }

    // Weighted shuffle without replacement (using exponential/Efraimidis-Spirakis key u^(1/w))
    const keyed = ids.map((id, idx) => {
      const u = Math.max(1e-7, this.rng());
      return { id, score: Math.pow(u, 1 / Math.max(0.01, weights[idx])) };
    });
    keyed.sort((a, b) => b.score - a.score);
    return keyed.map((k) => k.id);
  }

  _pickBestCompatibleFallback(gx, gz) {
    let bestVariant = VARIANTS[0]; // Tile_Meadow
    let bestMatches = -1;
    let bestWeight = -1;

    for (let vId = 0; vId < NUM_VARIANTS; vId++) {
      const v = VARIANTS[vId];
      let matches = 0;
      for (let d = 0; d < 4; d++) {
        const ext = this.tiles.get(tileKey(gx + DIRS[d].dx, gz + DIRS[d].dz));
        if (!ext || ext.sockets[DIRS[d].opp] === v.sockets[d]) {
          matches++;
        }
      }
      if (matches > bestMatches || (matches === bestMatches && v.weight > bestWeight)) {
        bestMatches = matches;
        bestWeight = v.weight;
        bestVariant = v;
      }
    }
    return bestVariant;
  }

  _worldToTileLocal(wx, wz) {
    const gx = Math.round(wx / TILE_SIZE);
    const gz = Math.round(wz / TILE_SIZE);
    const tile = this.getTileAt(gx, gz);
    const dx = wx - gx * TILE_SIZE;
    const dz = wz - gz * TILE_SIZE;

    // Inverse of rotation.y = -rotSteps * (PI / 2)
    let lx;
    let lz;
    switch (tile.rotSteps) {
      case 1:
        lx = dz;
        lz = -dx;
        break;
      case 2:
        lx = -dx;
        lz = -dz;
        break;
      case 3:
        lx = -dz;
        lz = dx;
        break;
      default:
        lx = dx;
        lz = dz;
        break;
    }

    return { tile, lx, lz };
  }

  isPositionWalkable(wx, wz) {
    const { tile, lx, lz } = this._worldToTileLocal(wx, wz);

    switch (tile.type) {
      case 'Tile_River_Straight':
        return Math.abs(lx) >= 0.34;

      case 'Tile_River_Corner': {
        // Curved river connects N (lz < 0) to E (lx > 0).
        // Outer grass corner (lx < -0.35 || lz > 0.35) and inner NE corner are walkable;
        // the curved river channel sector is blocked.
        if (lx > -0.34 && lz < 0.34 && !(lx > 0.44 && lz < -0.44)) {
          return false;
        }
        return true;
      }

      case 'Tile_Bridge': {
        // River |lx| < 0.34 is blocked ONLY outside bridge deck |lz| > 0.24
        if (Math.abs(lx) < 0.34 && Math.abs(lz) > 0.24) {
          return false;
        }
        return true;
      }

      case 'Tile_Lantern_Cottage': {
        // Cottage house body box in canonical glTF space (Blender +Y -> -Z)
        if (Math.abs(lx) < 0.36 && lz > -0.46 && lz < 0.14) {
          return false;
        }
        return true;
      }

      case 'Tile_Hill_Ridge': {
        // Steep rear hill card softly blocked
        if (lz < -0.05 && Math.abs(lx) < 0.72) {
          return false;
        }
        return true;
      }

      default:
        return true;
    }
  }

  getGroundHeight(wx, wz) {
    const { tile, lx, lz } = this._worldToTileLocal(wx, wz);

    if (tile.type === 'Tile_Bridge' && Math.abs(lz) <= 0.24 && Math.abs(lx) < 0.62) {
      const arch = 0.26 * Math.cos(Math.min(1, Math.abs(lx) / 0.62) * Math.PI * 0.5);
      return 0.025 + arch;
    }

    return 0.025;
  }
}

/**
 * Verifies that a generated `(2 * radius + 1)^2` grid has 0 mismatched edge sockets.
 * Returns `{ tileCount, edgesChecked, mismatches }`.
 */
export function verifyNoSeams(radius = 12, seed = 1337) {
  const world = new WFCWorld(seed);
  world.ensureWindow(0, 0, radius);

  // Also ensure every tile via getTileAt
  for (let gz = -radius; gz <= radius; gz++) {
    for (let gx = -radius; gx <= radius; gx++) {
      world.getTileAt(gx, gz);
    }
  }

  let tileCount = 0;
  let edgesChecked = 0;
  const mismatches = [];

  for (let gz = -radius; gz <= radius; gz++) {
    for (let gx = -radius; gx <= radius; gx++) {
      const tile = world.getTileAt(gx, gz);
      tileCount++;

      // Check East neighbor (1) and South neighbor (2) to verify every interior edge once
      if (gx < radius) {
        const east = world.getTileAt(gx + 1, gz);
        edgesChecked++;
        if (tile.sockets[1] !== east.sockets[3]) {
          mismatches.push({
            a: [gx, gz, tile.type, tile.rotSteps, tile.sockets[1]],
            b: [gx + 1, gz, east.type, east.rotSteps, east.sockets[3]],
            dir: 'E-W',
          });
        }
      }
      if (gz < radius) {
        const south = world.getTileAt(gx, gz + 1);
        edgesChecked++;
        if (tile.sockets[2] !== south.sockets[0]) {
          mismatches.push({
            a: [gx, gz, tile.type, tile.rotSteps, tile.sockets[2]],
            b: [gx, gz + 1, south.type, south.rotSteps, south.sockets[0]],
            dir: 'S-N',
          });
        }
      }
    }
  }

  return { tileCount, edgesChecked, mismatches };
}
