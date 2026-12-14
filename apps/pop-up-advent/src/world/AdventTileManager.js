import * as THREE from 'three';
import {
  ADVENT_DAYS,
  BELL_SPAWNS,
  DEFAULT_INTRO_DAYS,
  FEATURED_TODAY_DAY,
  getDayAtWorld,
  loadAdventState,
  saveAdventState,
  resetAdventStateToIntro,
} from './AdventGrid.js';
import { TileFoldAnimator } from './SpringFold.js';
import {
  createSharedMaterials,
  loadDayModelTemplates,
  buildAdventCellGroup,
  buildTodayGuideBeacon,
  buildCollectibleBell,
} from './AdventModels.js';

const LANTERN_POOL_SIZE = 14;
const LANTERN_COLOR = 0xffb347;
const LANTERN_INTENSITY = 0.92;
const LANTERN_DISTANCE = 4.4;
const LANTERN_DECAY = 2.0;

const STEP_TRIGGER_RADIUS = 0.72;
const BELL_PICKUP_RADIUS = 0.68;
const _tmpVec3 = new THREE.Vector3();

function findNamedObject(root, substring) {
  let found = null;
  root.traverse((obj) => {
    if (!found && obj.name && obj.name.includes(substring)) {
      found = obj;
    }
  });
  return found;
}

export class AdventTileManager {
  constructor(scene, callbacks = {}) {
    this.scene = scene;
    this.onFoldEvent = callbacks.onFoldEvent || null;
    this.onDayOpened = callbacks.onDayOpened || null;
    this.onDayPoked = callbacks.onDayPoked || null;
    this.onSealedTap = callbacks.onSealedTap || null;
    this.onBellCollected = callbacks.onBellCollected || null;

    this.cells = new Map();
    this.hitMeshes = [];
    this.glowMaterials = new Map();
    this._glowPulseTimers = new Map();

    const saved = loadAdventState();
    this._hasSavedState = saved.hasSaved;
    this.openedDays = saved.openedDays;
    this.collectedBells = saved.collectedBells;

    this._introQueue = [];
    this._introElapsed = 0;
    this._lastSteppedDay = null;
    this._assetsLoaded = false;

    this._todayBeacon = null;
    this._beaconClock = 0;
    this._skaterPivot = null;
    this._skaterBoost = 0;
    this._carouselPivot = null;
    this._carouselSteeds = [];
    this._carouselBoost = 0;
    this._nutcrackerPivot = null;
    this._nutcrackerBaseY = 0;
    this._nutcrackerArmL = null;
    this._nutcrackerArmR = null;
    this._nutcrackerBoost = 0;
    this._sleighPivot = null;
    this._sleighBaseY = 0;
    this._reindeerPivot = null;
    this._reindeerBaseY = 0;
    this._sleighBoost = 0;
    this._ferrisPivot = null;
    this._ferrisGondolas = [];
    this._ferrisAngle = 0;
    this._ferrisBoost = 0;
    this._workshopToys = [];
    this._workshopGear0 = null;
    this._workshopGear1 = null;
    this._workshopElfArm = null;
    this._workshopLoopAngle = 0;
    this._workshopBoost = 0;
    this._windupDeer = null;
    this._windupBaseY = 0;
    this._windupKey = null;
    this._windupPhase = 0;
    this._windupBoost = 0;
    this._fountainCrystalPivot = null;
    this._fountainCrystalBaseY = 0;
    this._fountainBoost = 0;
    this._trainPivot = null;
    this._trainBaseY = 0;
    this._trainPhase = 0;
    this._trainBoost = 0;

    this._bells = [];
    this._particles = [];
    this._particleGeo = new THREE.OctahedronGeometry(0.055, 0);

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
      light.name = `Advent_Pooled_Light_${i}`;
      if (this.scene) {
        this.scene.add(light);
      }
      this.lanternLights.push(light);
    }
  }

  async loadAssets(cardstockTextures = {}) {
    this.materials = createSharedMaterials(cardstockTextures);
    const { templates, glowMaterials } = await loadDayModelTemplates(cardstockTextures);
    this.glowMaterials = glowMaterials;

    const hitGeo = new THREE.BoxGeometry(1.88, 0.28, 1.88);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const shouldRunIntro = !this._hasSavedState;

    for (const dayMeta of ADVENT_DAYS) {
      const dayTemplate = templates.get(dayMeta.day) || null;
      const group = buildAdventCellGroup(dayMeta, this.materials, dayTemplate);
      group.position.set(dayMeta.worldX, 0, dayMeta.worldZ);

      const animator = new TileFoldAnimator(group, dayMeta, this.onFoldEvent);
      const lanternObject = dayMeta.implemented ? findNamedObject(group, 'Lantern') : null;
      const emitterNode =
        findNamedObject(group, 'Train_Chimney') ||
        findNamedObject(group, 'Fountain_Top') ||
        findNamedObject(group, 'Bench_Top') ||
        findNamedObject(group, 'Workshop_Top') ||
        findNamedObject(group, 'Ferris_Top') ||
        findNamedObject(group, 'Sleigh_Top') ||
        findNamedObject(group, 'Nutcracker_Top') ||
        findNamedObject(group, 'Carousel_Top') ||
        findNamedObject(group, 'Arch_Top') ||
        findNamedObject(group, 'Chimney_Top') ||
        findNamedObject(group, 'SteamAnchor') ||
        lanternObject;
      if (dayMeta.day === 6) {
        this._skaterPivot = findNamedObject(group, 'Skater_Pivot');
      } else if (dayMeta.day === 7) {
        this._carouselPivot = findNamedObject(group, 'Carousel_Pivot');
        this._carouselSteeds = [];
        group.traverse((obj) => {
          if (obj.name && obj.name.startsWith('Carousel_Steed_')) {
            const idx = Number(obj.name.split('_').pop()) || 0;
            this._carouselSteeds.push({
              node: obj,
              baseY: obj.position.y,
              phase: idx * Math.PI * 0.5,
            });
          }
        });
      } else if (dayMeta.day === 8) {
        this._nutcrackerPivot = findNamedObject(group, 'Nutcracker_Pivot');
        this._nutcrackerBaseY = this._nutcrackerPivot ? this._nutcrackerPivot.position.y : 0;
        this._nutcrackerArmL = findNamedObject(group, 'Nutcracker_Arm_L');
        this._nutcrackerArmR = findNamedObject(group, 'Nutcracker_Arm_R');
      } else if (dayMeta.day === 9) {
        this._sleighPivot = findNamedObject(group, 'Sleigh_Pivot');
        this._sleighBaseY = this._sleighPivot ? this._sleighPivot.position.y : 0;
        this._reindeerPivot = findNamedObject(group, 'Reindeer_Pivot');
        this._reindeerBaseY = this._reindeerPivot ? this._reindeerPivot.position.y : 0;
      } else if (dayMeta.day === 10) {
        this._ferrisPivot = findNamedObject(group, 'Ferris_Pivot');
        this._ferrisGondolas = [];
        group.traverse((obj) => {
          if (obj.name && obj.name.startsWith('Ferris_Gondola_')) {
            const idx = Number(obj.name.split('_').pop()) || 0;
            this._ferrisGondolas.push({
              node: obj,
              phase: idx * (Math.PI / 3.0),
            });
          }
        });
      } else if (dayMeta.day === 11) {
        this._workshopGear0 = findNamedObject(group, 'Workshop_Gear_0');
        this._workshopGear1 = findNamedObject(group, 'Workshop_Gear_1');
        this._workshopElfArm = findNamedObject(group, 'Workshop_ElfArm');
        this._workshopToys = [];
        group.traverse((obj) => {
          if (obj.name && obj.name.startsWith('Workshop_Loop_')) {
            const idx = Number(obj.name.split('_').pop()) || 0;
            this._workshopToys.push({
              node: obj,
              phase: idx * (Math.PI / 3.0),
            });
          }
        });
      } else if (dayMeta.day === 12) {
        this._windupDeer = findNamedObject(group, 'Windup_ReindeerPivot');
        this._windupBaseY = this._windupDeer ? this._windupDeer.position.y : 0;
        this._windupKey = findNamedObject(group, 'Windup_Key');
      } else if (dayMeta.day === 13) {
        this._fountainCrystalPivot = findNamedObject(group, 'Fountain_CrystalPivot');
        this._fountainCrystalBaseY = this._fountainCrystalPivot
          ? this._fountainCrystalPivot.position.y
          : 0;
      } else if (dayMeta.day === 14) {
        this._trainPivot = findNamedObject(group, 'Train_Pivot');
        this._trainBaseY = this._trainPivot ? this._trainPivot.position.y : 0;
      }

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(dayMeta.worldX, 0.14, dayMeta.worldZ);
      hitMesh.name = `HitCell_${dayMeta.day}`;
      hitMesh.userData.day = dayMeta.day;
      if (this.scene) {
        this.scene.add(hitMesh);
        this.scene.add(group);
      }
      this.hitMeshes.push(hitMesh);

      const shouldStartImmediate =
        this._hasSavedState && dayMeta.implemented && this.openedDays.has(dayMeta.day);
      animator.setTargetPopped(shouldStartImmediate, true);

      this.cells.set(dayMeta.day, {
        day: dayMeta.day,
        meta: dayMeta,
        group,
        animator,
        lanternObject,
        emitterNode,
        opened: shouldStartImmediate,
      });
    }

    // Build today's highlight guide beacon
    const todayMeta = ADVENT_DAYS[FEATURED_TODAY_DAY - 1];
    this._todayBeacon = buildTodayGuideBeacon(this.materials);
    this._todayBeacon.group.position.set(todayMeta.worldX, 0, todayMeta.worldZ);
    this._todayBeacon.group.visible = !this.openedDays.has(FEATURED_TODAY_DAY);
    if (this.scene) {
      this.scene.add(this._todayBeacon.group);
    }

    // Build 3 collectible golden bells along the snowy paths near Day 1-4
    for (const spawn of BELL_SPAWNS) {
      const bellObj = buildCollectibleBell(spawn.id, this.materials);
      bellObj.group.position.set(spawn.x, 0, spawn.z);
      bellObj.group.visible = !this.collectedBells.has(spawn.id);
      if (this.scene) {
        this.scene.add(bellObj.group);
      }
      this._bells.push({
        id: spawn.id,
        x: spawn.x,
        z: spawn.z,
        label: spawn.label,
        collected: this.collectedBells.has(spawn.id),
        ...bellObj,
      });
    }

    this._assetsLoaded = true;
    this._syncLanternLights();

    if (shouldRunIntro) {
      this.openedDays.clear();
      this._scheduleIntroPopups(DEFAULT_INTRO_DAYS);
    }
  }

  _scheduleIntroPopups(days) {
    this._introQueue = days.map((day, idx) => ({
      day,
      delay: 0.25 + idx * 0.22,
    }));
    this._introElapsed = 0;
  }

  getHitMeshes() {
    return this.hitMeshes;
  }

  getOpenedCount() {
    return this.openedDays.size;
  }

  getCollectedBellCount() {
    return this.collectedBells.size;
  }

  getTotalBellCount() {
    return BELL_SPAWNS.length;
  }

  getFoldedCount() {
    let count = 0;
    for (const entry of this.cells.values()) {
      if (!entry.opened) count += 1;
    }
    return count;
  }

  _spawnPokeParticles(entry) {
    if (!this.scene || !entry) return;
    entry.group.updateMatrixWorld(true);

    const origin = new THREE.Vector3(entry.meta.worldX, 0.85, entry.meta.worldZ);
    if (entry.day === 6) {
      origin.set(entry.meta.worldX, 0.36, entry.meta.worldZ);
    } else if (entry.day === 7) {
      origin.set(entry.meta.worldX, 1.08, entry.meta.worldZ);
    } else if (entry.day === 8) {
      origin.set(entry.meta.worldX, 0.86, entry.meta.worldZ);
    } else if (entry.day === 9) {
      origin.set(entry.meta.worldX, 0.68, entry.meta.worldZ);
    } else if (entry.day === 10) {
      origin.set(entry.meta.worldX, 1.32, entry.meta.worldZ);
    } else if (entry.day === 11) {
      origin.set(entry.meta.worldX, 0.88, entry.meta.worldZ);
    } else if (entry.day === 12) {
      origin.set(entry.meta.worldX, 0.86, entry.meta.worldZ);
    } else if (entry.day === 13) {
      origin.set(entry.meta.worldX, 1.02, entry.meta.worldZ);
    } else if (entry.emitterNode) {
      entry.emitterNode.getWorldPosition(origin);
    }

    const isSmoke = entry.day === 2 || entry.day === 4 || entry.day === 5 || entry.day === 14;
    const isFrost = entry.day === 6 || entry.day === 13;
    const isCarousel = entry.day === 7;
    const isNutcracker = entry.day === 8;
    const isSleigh = entry.day === 9;
    const isFerris = entry.day === 10;
    const isWorkshop = entry.day === 11 || entry.day === 12;
    const count = isSmoke
      ? 8
      : isFrost || isCarousel || isNutcracker || isSleigh || isFerris || isWorkshop
        ? 12
        : 9;

    for (let i = 0; i < count; i++) {
      const color = isSmoke
        ? i % 2 === 0
          ? 0xf5f0e6
          : 0xdde4ec
        : isFrost
          ? i % 3 === 0
            ? 0x9fdcff
            : i % 3 === 1
              ? 0xf2fbff
              : 0xffd27a
          : isCarousel || isSleigh || isWorkshop
            ? i % 3 === 0
              ? 0xffd27a
              : i % 3 === 1
                ? 0xb8332a
                : 0x62d098
            : isNutcracker
              ? i % 3 === 0
                ? 0xffd27a
                : i % 3 === 1
                  ? 0xb8332a
                  : 0x457be8
              : isFerris
                ? i % 3 === 0
                  ? 0x9fdcff
                  : i % 3 === 1
                    ? 0xffd27a
                    : 0xb8332a
                : i % 2 === 0
                  ? 0xffd27a
                  : 0xb8332a;
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(this._particleGeo, mat);
      mesh.position.copy(origin);
      mesh.position.x += (Math.random() - 0.5) * (isSmoke ? 0.12 : 0.45);
      mesh.position.z += (Math.random() - 0.5) * (isSmoke ? 0.12 : 0.45);
      mesh.scale.setScalar(isSmoke ? 0.95 : 0.72);
      this.scene.add(mesh);

      this._particles.push({
        mesh,
        mat,
        vx: (Math.random() - 0.5) * (isSmoke ? 0.35 : 1.15),
        vy: isSmoke ? 0.72 + Math.random() * 0.45 : 0.95 + Math.random() * 0.65,
        vz: (Math.random() - 0.5) * (isSmoke ? 0.35 : 1.15),
        age: 0,
        maxAge: isSmoke ? 1.15 : 0.78,
        isSmoke,
      });
    }
  }

  _spawnBellSparkles(x, z) {
    if (!this.scene) return;
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xffd27a : 0xfff7df,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(this._particleGeo, mat);
      mesh.position.set(x, 0.28, z);
      mesh.scale.setScalar(0.75);
      this.scene.add(mesh);
      const ang = (i / 10) * Math.PI * 2;
      this._particles.push({
        mesh,
        mat,
        vx: Math.cos(ang) * 0.95,
        vy: 1.05 + Math.random() * 0.45,
        vz: Math.sin(ang) * 0.95,
        age: 0,
        maxAge: 0.75,
        isSmoke: false,
      });
    }
  }

  triggerPoke(day) {
    const entry = this.cells.get(day);
    if (!entry || !entry.opened) return;
    entry.animator.nudge(1.15);
    if (day === 6) {
      this._skaterBoost = 3.2;
    } else if (day === 7) {
      this._carouselBoost = 3.0;
    } else if (day === 8) {
      this._nutcrackerBoost = 1.6;
    } else if (day === 9) {
      this._sleighBoost = 1.8;
    } else if (day === 10) {
      this._ferrisBoost = 2.4;
    } else if (day === 11) {
      this._workshopBoost = 2.0;
    } else if (day === 12) {
      this._windupBoost = 2.2;
    } else if (day === 13) {
      this._fountainBoost = 2.6;
    } else if (day === 14) {
      this._trainBoost = 2.0;
    }
    this._glowPulseTimers.set(day, 0.75);
    this._spawnPokeParticles(entry);
    this.onDayPoked?.({ day, meta: entry.meta });
  }

  triggerDay(day, { source = 'click', silentNote = false } = {}) {
    const entry = this.cells.get(day);
    if (!entry) return false;

    if (!entry.meta.implemented) {
      entry.animator.nudge(0.95);
      this.onSealedTap?.({ day, meta: entry.meta, source });
      return false;
    }

    if (entry.opened) {
      if (source === 'click') {
        this.triggerPoke(day);
      }
      return true;
    }

    entry.opened = true;
    entry.animator.setTargetPopped(true, false);
    this.openedDays.add(day);
    saveAdventState(this.openedDays, this.collectedBells);

    if (day === FEATURED_TODAY_DAY && this._todayBeacon) {
      this._todayBeacon.group.visible = false;
    }

    this._glowPulseTimers.set(day, 0.85);
    this._syncLanternLights();
    this.onDayOpened?.({ day, meta: entry.meta, source, silentNote });
    return true;
  }

  checkTravelerInteractions(worldPos) {
    if (!this._assetsLoaded || !worldPos) return;

    // 1. Check golden bell collection
    for (const bell of this._bells) {
      if (bell.collected) continue;
      const dist = Math.hypot(worldPos.x - bell.x, worldPos.z - bell.z);
      if (dist <= BELL_PICKUP_RADIUS) {
        bell.collected = true;
        bell.group.visible = false;
        this.collectedBells.add(bell.id);
        saveAdventState(this.openedDays, this.collectedBells);
        this._spawnBellSparkles(bell.x, bell.z);
        this.onBellCollected?.({
          id: bell.id,
          label: bell.label,
          count: this.collectedBells.size,
          total: BELL_SPAWNS.length,
        });
      }
    }

    // 2. Check tile stepping trigger
    const dayMeta = getDayAtWorld(worldPos.x, worldPos.z);
    if (!dayMeta) {
      this._lastSteppedDay = null;
      return;
    }

    const dx = worldPos.x - dayMeta.worldX;
    const dz = worldPos.z - dayMeta.worldZ;
    if (Math.hypot(dx, dz) > STEP_TRIGGER_RADIUS) {
      return;
    }

    if (this._lastSteppedDay === dayMeta.day) {
      return;
    }
    this._lastSteppedDay = dayMeta.day;

    const entry = this.cells.get(dayMeta.day);
    if (!entry) return;

    if (entry.meta.implemented && !entry.opened) {
      this.triggerDay(dayMeta.day, { source: 'step' });
    } else if (!entry.meta.implemented) {
      this.triggerDay(dayMeta.day, { source: 'step' });
    }
  }

  resetProgress() {
    const fresh = resetAdventStateToIntro();
    this.openedDays = new Set();
    this.collectedBells = fresh.collectedBells;
    this._lastSteppedDay = null;
    this._glowPulseTimers.clear();

    for (const entry of this.cells.values()) {
      entry.opened = false;
      entry.animator.setTargetPopped(false, false);
    }

    if (this._todayBeacon) {
      this._todayBeacon.group.visible = true;
    }

    for (const bell of this._bells) {
      bell.collected = false;
      bell.group.visible = true;
    }

    this._syncLanternLights();
    this._scheduleIntroPopups(DEFAULT_INTRO_DAYS);
  }

  _syncLanternLights() {
    let lightIdx = 0;
    for (const entry of this.cells.values()) {
      if (lightIdx >= LANTERN_POOL_SIZE) break;
      if (entry.opened && entry.lanternObject) {
        entry.group.updateMatrixWorld(true);
        entry.lanternObject.getWorldPosition(_tmpVec3);
        const light = this.lanternLights[lightIdx];
        light.position.set(_tmpVec3.x, Math.max(0.45, _tmpVec3.y + 0.14), _tmpVec3.z);
        light.intensity = LANTERN_INTENSITY;
        light.visible = true;
        lightIdx += 1;
      }
    }
    for (let i = lightIdx; i < LANTERN_POOL_SIZE; i++) {
      this.lanternLights[i].intensity = 0;
      this.lanternLights[i].visible = false;
    }
  }

  update(dt) {
    if (!this._assetsLoaded) return;
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.05);

    // 1. Staggered intro pop-ups for earlier chapters
    if (this._introQueue.length > 0) {
      this._introElapsed += safeDt;
      while (this._introQueue.length > 0 && this._introElapsed >= this._introQueue[0].delay) {
        const next = this._introQueue.shift();
        this.triggerDay(next.day, { source: 'intro', silentNote: true });
      }
    }

    // 2. Today's highlight beacon animation
    this._beaconClock += safeDt;
    if (this._todayBeacon && this._todayBeacon.group.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(this._beaconClock * 3.6);
      this._todayBeacon.ring.scale.setScalar(0.95 + pulse * 0.08);
      this._todayBeacon.ringMat.opacity = 0.52 + pulse * 0.42;
      this._todayBeacon.star.position.y = 0.34 + Math.sin(this._beaconClock * 2.8) * 0.07;
      this._todayBeacon.star.rotation.y += safeDt * 1.8;
    }

    // 2b. Day 6 twirling origami skater animation
    if (this._skaterPivot && this.openedDays.has(6)) {
      this._skaterPivot.rotation.y += safeDt * (1.35 + this._skaterBoost);
      this._skaterPivot.position.y = Math.sin(this._beaconClock * 4.2) * 0.015;
      if (this._skaterBoost > 0) {
        this._skaterBoost = Math.max(0, this._skaterBoost - safeDt * 2.4);
      }
    }

    // 2c. Day 7 spinning origami carousel + bobbing steeds
    if (this._carouselPivot && this.openedDays.has(7)) {
      this._carouselPivot.rotation.y += safeDt * (0.95 + this._carouselBoost);
      for (let i = 0; i < this._carouselSteeds.length; i++) {
        const st = this._carouselSteeds[i];
        st.node.position.y = st.baseY + Math.sin(this._beaconClock * 3.6 + st.phase) * 0.045;
      }
      if (this._carouselBoost > 0) {
        this._carouselBoost = Math.max(0, this._carouselBoost - safeDt * 2.2);
      }
    }

    // 2d. Day 8 marching nutcracker & drumming arms
    if (this._nutcrackerPivot && this.openedDays.has(8)) {
      const tempo = 6.2 + this._nutcrackerBoost * 4.5;
      const sway = Math.sin(this._beaconClock * 4.4) * (0.055 + this._nutcrackerBoost * 0.03);
      this._nutcrackerPivot.rotation.z = sway;
      this._nutcrackerPivot.position.y =
        this._nutcrackerBaseY + Math.abs(Math.sin(this._beaconClock * 4.4)) * 0.022;
      const swing = Math.sin(this._beaconClock * tempo) * (0.28 + this._nutcrackerBoost * 0.14);
      if (this._nutcrackerArmL) this._nutcrackerArmL.rotation.x = swing;
      if (this._nutcrackerArmR) this._nutcrackerArmR.rotation.x = -swing;
      if (this._nutcrackerBoost > 0) {
        this._nutcrackerBoost = Math.max(0, this._nutcrackerBoost - safeDt * 1.4);
      }
    }

    // 2e. Day 9 galloping reindeer & Santa sleigh
    if (this._sleighPivot && this._reindeerPivot && this.openedDays.has(9)) {
      const pace = 5.4 + this._sleighBoost * 4.2;
      const gallop = Math.sin(this._beaconClock * pace);
      const sleighPhase = Math.sin(this._beaconClock * pace - 0.6);
      this._reindeerPivot.position.y =
        this._reindeerBaseY + Math.abs(gallop) * (0.042 + this._sleighBoost * 0.028);
      this._reindeerPivot.rotation.z = gallop * (0.085 + this._sleighBoost * 0.045);
      this._sleighPivot.position.y =
        this._sleighBaseY + Math.abs(sleighPhase) * (0.022 + this._sleighBoost * 0.015);
      this._sleighPivot.rotation.z = sleighPhase * (0.042 + this._sleighBoost * 0.02);
      if (this._sleighBoost > 0) {
        this._sleighBoost = Math.max(0, this._sleighBoost - safeDt * 1.5);
      }
    }

    // 2f. Day 10 rotating snowflake Ferris wheel & upright counter-rotating gondolas
    if (this._ferrisPivot && this.openedDays.has(10)) {
      this._ferrisAngle += safeDt * (0.68 + this._ferrisBoost);
      this._ferrisPivot.rotation.z = this._ferrisAngle;
      for (let i = 0; i < this._ferrisGondolas.length; i++) {
        const g = this._ferrisGondolas[i];
        g.node.rotation.z = -this._ferrisAngle + Math.sin(this._beaconClock * 2.6 + g.phase) * 0.055;
      }
      if (this._ferrisBoost > 0) {
        this._ferrisBoost = Math.max(0, this._ferrisBoost - safeDt * 1.6);
      }
    }

    // 2g. Day 11 Santa's Toy Workshop looping workbench belt, meshed gears & hammering elf
    if (this.openedDays.has(11) && this._workshopToys.length > 0) {
      const beltSpeed = 0.85 + this._workshopBoost * 2.2;
      this._workshopLoopAngle += safeDt * beltSpeed;
      for (let i = 0; i < this._workshopToys.length; i++) {
        const t = this._workshopToys[i];
        const a = this._workshopLoopAngle + t.phase;
        t.node.position.x = Math.cos(a) * 0.37;
        t.node.position.z = -Math.sin(a) * 0.155;
        const dx = -0.37 * Math.sin(a);
        const dz = -0.155 * Math.cos(a);
        t.node.rotation.y = Math.atan2(dx, dz);
      }
      const gearSpeed = 1.25 + this._workshopBoost * 2.8;
      if (this._workshopGear0) this._workshopGear0.rotation.z += safeDt * gearSpeed;
      if (this._workshopGear1) this._workshopGear1.rotation.z -= safeDt * gearSpeed * (8 / 6);
      if (this._workshopElfArm) {
        this._workshopElfArm.rotation.x =
          Math.sin(this._beaconClock * (6.0 + this._workshopBoost * 4.5)) * 0.32;
      }
      if (this._workshopBoost > 0) {
        this._workshopBoost = Math.max(0, this._workshopBoost - safeDt * 1.5);
      }
    }

    // 2h. Day 12 wind-up toy reindeer running back and forth across the workbench
    if (this._windupDeer && this.openedDays.has(12)) {
      const runRate = 1.35 + this._windupBoost * 1.9;
      this._windupPhase += safeDt * runRate;
      const u = Math.sin(this._windupPhase);
      const vel = Math.cos(this._windupPhase);
      this._windupDeer.position.x = u * 0.44;
      const dir = Math.tanh(vel * 8.0);
      this._windupDeer.rotation.y = (1 - dir) * 0.5 * Math.PI;
      const trot = Math.sin(this._windupPhase * 6.0);
      this._windupDeer.position.y =
        this._windupBaseY + Math.abs(trot) * (0.024 + this._windupBoost * 0.014);
      this._windupDeer.rotation.z = trot * 0.06;
      if (this._windupKey) {
        this._windupKey.rotation.y += safeDt * (6.5 + this._windupBoost * 10.0);
      }
      if (this._windupBoost > 0) {
        this._windupBoost = Math.max(0, this._windupBoost - safeDt * 1.5);
      }
    }

    // 2i. Day 13 levitating rotating snowflake crystal spire in the wishing fountain
    if (this._fountainCrystalPivot && this.openedDays.has(13)) {
      this._fountainCrystalPivot.rotation.y += safeDt * (1.25 + this._fountainBoost * 1.8);
      this._fountainCrystalPivot.position.y =
        this._fountainCrystalBaseY +
        Math.sin(this._beaconClock * 2.8) * (0.042 + this._fountainBoost * 0.015);
      if (this._fountainBoost > 0) {
        this._fountainBoost = Math.max(0, this._fountainBoost - safeDt * 1.8);
      }
    }

    // 2j. Day 14 miniature steam express chugging back and forth along its diagonal rails
    if (this._trainPivot && this.openedDays.has(14)) {
      const chugRate = 0.95 + this._trainBoost * 1.45;
      this._trainPhase += safeDt * chugRate;
      this._trainPivot.position.x = Math.sin(this._trainPhase) * 0.14;
      const chug = Math.sin(this._trainPhase * 6.0);
      this._trainPivot.position.y =
        this._trainBaseY + Math.abs(chug) * (0.016 + this._trainBoost * 0.012);
      this._trainPivot.rotation.z = chug * (0.025 + this._trainBoost * 0.018);
      if (this._trainBoost > 0) {
        this._trainBoost = Math.max(0, this._trainBoost - safeDt * 1.5);
      }
    }

    // 3. Collectible golden bells idle bob & spin
    for (let i = 0; i < this._bells.length; i++) {
      const b = this._bells[i];
      if (b.collected) continue;
      b.bellBody.rotation.y += safeDt * 2.1;
      b.bellBody.position.y = 0.24 + Math.sin(this._beaconClock * 3.2 + i * 1.4) * 0.05;
      b.haloMat.opacity = 0.45 + 0.3 * Math.sin(this._beaconClock * 3.8 + i);
    }

    // 4. Glow pulse decay on poked / newly opened tiles
    for (const [day, remaining] of this._glowPulseTimers) {
      const next = remaining - safeDt;
      const mat = this.glowMaterials.get(day);
      if (next <= 0) {
        this._glowPulseTimers.delete(day);
        if (mat) mat.emissiveIntensity = 1.9;
      } else {
        this._glowPulseTimers.set(day, next);
        if (mat) {
          const twinkle = 0.5 + 0.5 * Math.sin(next * 24.0);
          mat.emissiveIntensity = 1.9 + (next / 0.85) * (1.2 + twinkle * 0.8);
        }
      }
    }

    // 5. Paper smoke / sparkle particles
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.age += safeDt;
      if (p.age >= p.maxAge) {
        this.scene?.remove(p.mesh);
        p.mat.dispose();
        this._particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.maxAge;
      p.mesh.position.x += p.vx * safeDt;
      p.mesh.position.y += p.vy * safeDt;
      p.mesh.position.z += p.vz * safeDt;
      if (!p.isSmoke) {
        p.vy -= 1.8 * safeDt;
      }
      p.mesh.rotation.x += safeDt * 2.2;
      p.mesh.rotation.y += safeDt * 1.7;
      p.mesh.scale.setScalar(p.isSmoke ? 0.9 + t * 0.7 : 0.8 * (1 - t * 0.7));
      p.mat.opacity = Math.max(0, (1 - t) * 0.92);
    }

    // 6. Update tile fold animators & pooled lights
    let anyPopped = false;
    for (const entry of this.cells.values()) {
      entry.animator.update(safeDt);
      if (entry.opened) anyPopped = true;
    }
    if (anyPopped) {
      this._syncLanternLights();
    }
  }
}
