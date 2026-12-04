import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TILE_SIZE, TILE_CATALOG } from './wfc.js';
import { TileFoldAnimator } from './SpringFold.js';

const ACTIVE_RADIUS = 4; // 9x9 active grid = 81 tiles
const POPPED_RADIUS = 3; // Inner 7x7 = 49 popped tiles; outer 1-tile ring stays flat
const LANTERN_POOL_SIZE = 4;
const LANTERN_COLOR = 0xff9e3d;
const LANTERN_INTENSITY = 0.72;
const LANTERN_DISTANCE = 3.8;
const LANTERN_DECAY = 2.0;

const _tmpVec3 = new THREE.Vector3();

// Precomputed 9x9 window offsets in outward spiral order (zero per-frame allocations)
const WINDOW_OFFSETS = [];
for (let r = 0; r <= ACTIVE_RADIUS; r++) {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === r) {
        WINDOW_OFFSETS.push({ dx, dz, dist: r, euclidSq: dx * dx + dz * dz });
      }
    }
  }
}
WINDOW_OFFSETS.sort((a, b) => a.dist - b.dist || a.euclidSq - b.euclidSq);

function findLanternObject(root) {
  let found = null;
  root.traverse((obj) => {
    if (!found && obj.name && obj.name.includes('Lantern')) {
      found = obj;
    }
  });
  return found;
}

export class TileManager {
  /**
   * @param {THREE.Scene} scene
   * @param {import('./wfc.js').WFCWorld} wfc
   * @param {(eventName: string, tileMeta: object) => void} [onFoldEvent]
   */
  constructor(scene, wfc, onFoldEvent = null) {
    this.scene = scene;
    this.wfc = wfc;
    this.onFoldEvent = onFoldEvent;

    this.templates = new Map();
    this.activeTiles = new Map();
    this._materialCache = new Map();
    this._isFirstUpdate = true;
    this._assetsLoaded = false;

    // Preallocated scratch buffers for zero-allocation per-frame updates
    this._keysToRemove = [];
    this._bestEntries = new Array(LANTERN_POOL_SIZE).fill(null);
    this._bestDistSq = new Float64Array(LANTERN_POOL_SIZE);

    // Pool of 4 warm lantern PointLights attached dynamically to nearest popped lantern tiles
    this.lanternLights = [];
    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      const light = new THREE.PointLight(
        LANTERN_COLOR,
        0,
        LANTERN_DISTANCE,
        LANTERN_DECAY
      );
      light.castShadow = false;
      light.visible = false;
      light.name = `Pooled_Lantern_Light_${i}`;
      if (this.scene) {
        this.scene.add(light);
      }
      this.lanternLights.push(light);
    }
  }

  /**
   * Load `/assets/models/popup_atlas_kit.glb`, extract the 10 named `Tile_*` templates,
   * upgrade cardstock PBR materials, and cache templates for fast cloning.
   *
   * @param {{ albedo?: THREE.Texture, normal?: THREE.Texture, roughness?: THREE.Texture, atlasPage?: THREE.Texture }} [cardstockTextures]
   */
  async loadAssets(cardstockTextures = {}) {
    this._cardstockTextures = cardstockTextures;
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('/assets/models/popup_atlas_kit.glb');

    const tileNames = Object.keys(TILE_CATALOG);
    this.templates.clear();
    this._materialCache.clear();

    for (const name of tileNames) {
      const source = gltf.scene.getObjectByName(name);
      if (!source) {
        throw new Error(`TileManager: missing expected root node "${name}" in popup_atlas_kit.glb`);
      }

      const template = source.clone(true);
      template.position.set(0, 0, 0);
      template.rotation.set(0, 0, 0);
      template.scale.set(1, 1, 1);
      template.updateMatrixWorld(true);

      template.traverse((child) => {
        if (!child.isMesh) return;

        child.castShadow = true;
        child.receiveShadow = true;

        const hasVertexColor = Boolean(child.geometry && child.geometry.hasAttribute('color'));

        if (Array.isArray(child.material)) {
          child.material = child.material.map((mat) =>
            this._upgradeMaterial(mat, hasVertexColor, cardstockTextures)
          );
        } else if (child.material) {
          child.material = this._upgradeMaterial(child.material, hasVertexColor, cardstockTextures);
        }
      });

      this.templates.set(name, template);
    }

    this._assetsLoaded = true;
  }

  _upgradeMaterial(mat, hasVertexColor, cardstockTextures) {
    if (!mat) return mat;
    const cacheKey = `${mat.uuid}:${hasVertexColor ? 1 : 0}`;
    const cached = this._materialCache.get(cacheKey);
    if (cached) return cached;

    const upgraded = mat;
    upgraded.metalness = 0.0;
    upgraded.roughness = Math.max(
      0.9,
      typeof upgraded.roughness === 'number' ? upgraded.roughness : 0.92
    );
    upgraded.vertexColors = hasVertexColor;
    if ('envMapIntensity' in upgraded) {
      upgraded.envMapIntensity = 0.35;
    }

    if (cardstockTextures) {
      if (cardstockTextures.normal && upgraded.name !== 'Mat_LanternGlow') {
        upgraded.normalMap = cardstockTextures.normal;
        if (upgraded.normalScale) {
          const ns = upgraded.name === 'Mat_PaperEdge' ? 0.65 : 1.35;
          upgraded.normalScale.set(ns, ns);
        }
      }
      if (cardstockTextures.roughness) {
        upgraded.roughnessMap = cardstockTextures.roughness;
      }
      if (upgraded.name === 'Mat_PageBase' && cardstockTextures.atlasPage) {
        upgraded.map = cardstockTextures.atlasPage;
      } else if (
        cardstockTextures.albedo &&
        upgraded.name !== 'Mat_LanternGlow' &&
        upgraded.name !== 'Mat_PaperEdge'
      ) {
        upgraded.map = cardstockTextures.albedo;
      }
    }

    if (upgraded.name === 'Mat_LanternGlow') {
      upgraded.emissive = upgraded.emissive || new THREE.Color();
      upgraded.emissive.setHex(0xff9c2e);
      upgraded.emissiveIntensity = 1.75;
    } else if (upgraded.name === 'Mat_PaperEdge') {
      // Keep raw paper core edge bright cream without darkening
      upgraded.roughness = Math.max(0.92, upgraded.roughness);
      if (upgraded.color && upgraded.color.r < 0.7) {
        upgraded.color.setHex(0xede0c8);
      }
    }

    upgraded.needsUpdate = true;
    this._materialCache.set(cacheKey, upgraded);
    return upgraded;
  }

  /**
   * Stream tiles around `travelerWorldPos`, pop inner 7x7, flatten outer ring,
   * remove tiles beyond radius 4, and update animators & pooled lantern lights.
   *
   * @param {{ x: number, y?: number, z: number }} travelerWorldPos
   * @param {number} dt
   */
  update(travelerWorldPos, dt) {
    if (!this._assetsLoaded) return;

    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const centerGx = Math.round(travelerWorldPos.x / TILE_SIZE);
    const centerGz = Math.round(travelerWorldPos.z / TILE_SIZE);

    // 1. Ensure WFC collapses the active 9x9 window in outward spiral order
    this.wfc.ensureWindow(centerGx, centerGz, ACTIVE_RADIUS);

    // 2. Spawn missing tiles and update target popped state for active 9x9 window
    for (let i = 0; i < WINDOW_OFFSETS.length; i++) {
      const off = WINDOW_OFFSETS[i];
      const gx = centerGx + off.dx;
      const gz = centerGz + off.dz;
      const key = `${gx},${gz}`;
      const isInner = off.dist <= POPPED_RADIUS;

      let entry = this.activeTiles.get(key);
      if (!entry) {
        const meta = this.wfc.getTileAt(gx, gz);
        const template = this.templates.get(meta.type);
        if (!template) continue;

        const group = template.clone(true);
        group.position.set(gx * TILE_SIZE, 0, gz * TILE_SIZE);
        group.rotation.y = -meta.rotSteps * (Math.PI / 2);

        const tileMeta = {
          gx,
          gz,
          type: meta.type,
          rotSteps: meta.rotSteps,
          sockets: meta.sockets,
          hasLantern: meta.hasLantern,
          dist: off.dist,
        };

        const animator = new TileFoldAnimator(group, tileMeta, this.onFoldEvent);
        const lanternObject = meta.hasLantern ? findLanternObject(group) : null;
        const groundLayers = [];
        group.traverse((obj) => {
          if (!obj.isMesh) return;
          if (
            obj.name.includes('_Base') ||
            obj.name.includes('_River') ||
            obj.name.includes('_Path') ||
            obj.name.includes('_Contour') ||
            obj.name.includes('_Terrace')
          ) {
            groundLayers.push(obj);
          }
        });

        // On initial load, pop center immediately and ripple rings 2-3 outward
        const popDelay = this._isFirstUpdate && isInner && off.dist >= 2
          ? (off.dist - 1) * 0.055
          : 0;

        if (popDelay === 0) {
          animator.setTargetPopped(isInner);
        } else {
          animator.setTargetPopped(false);
        }

        if (this.scene) {
          this.scene.add(group);
        }

        if (!this._scoredSlabGeo) {
          this._scoredSlabGeo = new THREE.BoxGeometry(1.93, 0.028, 1.93);
          this._scoredSlabMat = new THREE.MeshStandardMaterial({
            color: 0xe6dbc5,
            map: this._cardstockTextures?.atlasPage || this._cardstockTextures?.albedo || null,
            normalMap: this._cardstockTextures?.normal || null,
            roughness: 0.95,
            metalness: 0.0,
          });
        }
        const scoredSlab = new THREE.Mesh(this._scoredSlabGeo, this._scoredSlabMat);
        scoredSlab.position.set(0, 0.014, 0);
        scoredSlab.receiveShadow = true;
        scoredSlab.castShadow = true;
        group.add(scoredSlab);

        entry = {
          gx,
          gz,
          key,
          group,
          animator,
          meta: tileMeta,
          targetPopped: popDelay === 0 ? isInner : false,
          desiredPopped: isInner,
          popDelay,
          lanternObject,
          groundLayers,
          scoredSlab,
        };
        for (let g = 0; g < groundLayers.length; g++) {
          groundLayers[g].visible = entry.targetPopped;
        }
        entry.scoredSlab.visible = !entry.targetPopped;
        this.activeTiles.set(key, entry);
      } else {
        entry.desiredPopped = isInner;
        if (entry.popDelay > 0) {
          entry.popDelay -= safeDt;
          if (entry.popDelay <= 0) {
            entry.popDelay = 0;
            if (entry.targetPopped !== entry.desiredPopped) {
              entry.targetPopped = entry.desiredPopped;
              entry.animator.setTargetPopped(entry.desiredPopped);
              for (let g = 0; g < entry.groundLayers.length; g++) {
                entry.groundLayers[g].visible = entry.targetPopped;
              }
              entry.scoredSlab.visible = !entry.targetPopped;
            }
          }
        } else if (entry.targetPopped !== isInner) {
          entry.targetPopped = isInner;
          entry.animator.setTargetPopped(isInner);
          for (let g = 0; g < entry.groundLayers.length; g++) {
            entry.groundLayers[g].visible = entry.targetPopped;
          }
          entry.scoredSlab.visible = !entry.targetPopped;
        }
      }
    }

    this._isFirstUpdate = false;

    // 3. Remove tiles outside Chebyshev distance > ACTIVE_RADIUS and update remaining animators
    this._keysToRemove.length = 0;
    for (const [key, entry] of this.activeTiles) {
      const cheb = Math.max(
        Math.abs(entry.gx - centerGx),
        Math.abs(entry.gz - centerGz)
      );
      if (cheb > ACTIVE_RADIUS) {
        this._keysToRemove.push(key);
      } else {
        entry.animator.update(safeDt);
      }
    }

    for (let i = 0; i < this._keysToRemove.length; i++) {
      const key = this._keysToRemove[i];
      const entry = this.activeTiles.get(key);
      if (entry) {
        if (this.scene) {
          this.scene.remove(entry.group);
        }
        if (typeof entry.animator.dispose === 'function') {
          entry.animator.dispose();
        }
        this.activeTiles.delete(key);
      }
    }

    // 4. Update pooled lantern PointLights to the 4 nearest popped lantern tiles
    this._updateLanternLights(travelerWorldPos, safeDt);
  }

  _updateLanternLights(travelerWorldPos, dt) {
    const bestEntries = this._bestEntries;
    const bestDistSq = this._bestDistSq;

    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      bestEntries[i] = null;
      bestDistSq[i] = Infinity;
    }

    const tx = travelerWorldPos.x;
    const tz = travelerWorldPos.z;

    for (const entry of this.activeTiles.values()) {
      if (!entry.lanternObject || !entry.targetPopped) continue;

      const dx = entry.gx * TILE_SIZE - tx;
      const dz = entry.gz * TILE_SIZE - tz;
      const d2 = dx * dx + dz * dz;

      // Insert into 4-slot sorted nearest list
      if (d2 < bestDistSq[LANTERN_POOL_SIZE - 1]) {
        let pos = LANTERN_POOL_SIZE - 1;
        while (pos > 0 && d2 < bestDistSq[pos - 1]) {
          bestDistSq[pos] = bestDistSq[pos - 1];
          bestEntries[pos] = bestEntries[pos - 1];
          pos--;
        }
        bestDistSq[pos] = d2;
        bestEntries[pos] = entry;
      }
    }

    const blend = 1 - Math.exp(-10 * Math.max(dt, 0.016));

    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      const light = this.lanternLights[i];
      const entry = bestEntries[i];

      if (entry && entry.lanternObject) {
        entry.lanternObject.updateWorldMatrix(true, false);
        entry.lanternObject.getWorldPosition(_tmpVec3);
        light.position.copy(_tmpVec3);
        light.visible = true;
        light.intensity += (LANTERN_INTENSITY - light.intensity) * blend;
      } else {
        light.intensity += (0 - light.intensity) * blend;
        if (light.intensity < 0.01) {
          light.intensity = 0;
          light.visible = false;
        }
      }
    }
  }

  /**
   * Returns count of active tiles currently folded flat on the book page.
   */
  getFoldedCount() {
    let count = 0;
    for (const entry of this.activeTiles.values()) {
      if (!entry.targetPopped) {
        count++;
      }
    }
    return count;
  }

  /**
   * Returns total number of active tiles in the 9x9 window.
   */
  getActiveTileCount() {
    return this.activeTiles.size;
  }

  /**
   * Clears active tiles and resets the WFC world with a new seed.
   * @param {number} [newSeed]
   */
  resetWorld(newSeed) {
    for (const entry of this.activeTiles.values()) {
      if (this.scene) {
        this.scene.remove(entry.group);
      }
      if (typeof entry.animator.dispose === 'function') {
        entry.animator.dispose();
      }
    }
    this.activeTiles.clear();

    for (let i = 0; i < LANTERN_POOL_SIZE; i++) {
      this.lanternLights[i].intensity = 0;
      this.lanternLights[i].visible = false;
    }

    this.wfc.reset(newSeed);
    this._isFirstUpdate = true;
  }
}
