import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HALF_SPAN } from '../world/AdventGrid.js';

const TRAVELER_MODEL_URL = './assets/models/traveler.glb';
const WALK_SPEED = 2.8;
const CLICK_STOP_RADIUS = 0.14;
const MAX_DT = 0.05;
const BOUND_LIMIT = HALF_SPAN - 0.18; // 4.82 inside the 5x5 book grid
const RING_DEFAULT_Y = 0.048;
const RING_FADE_DURATION = 0.85;

const MOVE_KEY_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
]);

/**
 * Controls the articulated papercraft Christmas traveler (red pointy hat + lantern)
 * within the 5x5 Advent calendar book spread.
 */
export class TravelerController {
  constructor(scene, onStep = null) {
    this.scene = scene;
    this.onStep = onStep;

    this.root = new THREE.Group();
    this.root.name = 'AdventTravelerRoot';
    if (this.scene) {
      this.scene.add(this.root);
    }

    this.model = null;
    this.lanternLight = null;

    this._bodyPivot = null;
    this._legL = null;
    this._legR = null;
    this._armL = null;
    this._armR = null;

    this._bodyBaseY = 0.19;
    this._bodyBaseRotZ = 0;
    this._legLBaseRotX = 0;
    this._legRBaseRotX = 0;
    this._armLBaseRotX = 0;
    this._armRBaseRotX = 0;

    this._pressedKeys = new Set();
    this._clickTarget = new THREE.Vector3();
    this._hasClickTarget = false;

    this._walkPhase = 0;
    this._walkBlend = 0;

    this._targetRing = this._createTargetRing();
    this._ringTimer = RING_FADE_DURATION;
    if (this.scene) {
      this.scene.add(this._targetRing);
    }

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onBlur = this._handleBlur.bind(this);

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
    }
  }

  _createTargetRing() {
    const geometry = new THREE.RingGeometry(0.15, 0.21, 32);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.MeshBasicMaterial({
      color: 0xb8332a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const ring = new THREE.Mesh(geometry, material);
    ring.name = 'Traveler_TargetRing';
    ring.position.set(0, RING_DEFAULT_Y, 0);
    ring.visible = false;
    ring.renderOrder = 2;
    return ring;
  }

  _handleKeyDown(event) {
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) {
      return;
    }
    if (MOVE_KEY_CODES.has(event.code)) {
      this._pressedKeys.add(event.code);
      this._hasClickTarget = false;
    }
  }

  _handleKeyUp(event) {
    this._pressedKeys.delete(event.code);
  }

  _handleBlur() {
    this._pressedKeys.clear();
  }

  async loadAsset(cardstockTextures = null) {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(TRAVELER_MODEL_URL);
    const model = gltf.scene;

    const normalMap = cardstockTextures?.normal ?? null;
    const roughnessMap = cardstockTextures?.roughness ?? null;
    const albedoMap = cardstockTextures?.albedo ?? null;

    let lanternNode = null;

    model.traverse((child) => {
      if (!child.isMesh) return;

      child.castShadow = true;
      child.receiveShadow = true;

      const isLantern = child.name.startsWith('Traveler_Lantern');
      if (isLantern && !lanternNode) {
        lanternNode = child;
      }

      if (child.name === 'Traveler_HatTop') {
        child.visible = false;
        return;
      }

      const makeCardstockMat = (hexColor, emissiveHex = null, emissiveInt = 0) => {
        const mat = new THREE.MeshStandardMaterial({
          color: hexColor,
          roughness: emissiveHex ? 0.65 : 0.92,
          metalness: 0.0,
          vertexColors: Boolean(child.geometry?.hasAttribute('color')),
          emissive: emissiveHex ? new THREE.Color(emissiveHex) : new THREE.Color(0x000000),
          emissiveIntensity: emissiveInt,
        });
        if (!emissiveHex) {
          if (normalMap) {
            mat.normalMap = normalMap;
            mat.normalScale.set(0.35, 0.35);
          }
          if (roughnessMap) mat.roughnessMap = roughnessMap;
          if (albedoMap) mat.map = albedoMap;
        }
        return mat;
      };

      if (isLantern) {
        child.material = makeCardstockMat(0xffd27a, 0xffb84d, 2.3);
      } else if (child.name === 'Traveler_HatBrim') {
        child.material = makeCardstockMat(0xf4efe6);
      } else if (
        child.name === 'Traveler_Cape' ||
        child.name.startsWith('Traveler_LegMesh') ||
        child.name === 'Traveler_Torso'
      ) {
        child.material = makeCardstockMat(0xb8332a);
      } else if (child.name === 'Traveler_Backpack') {
        child.material = makeCardstockMat(0x2c553e);
      } else {
        child.material = makeCardstockMat(0xf2e6d4);
      }
    });

    // Attach crisp paper-craft red pointy Santa/elf hat onto Traveler_Head
    const headNode = model.getObjectByName('Traveler_Head');
    if (headNode) {
      const hatGroup = new THREE.Group();
      hatGroup.name = 'Traveler_PointyHat';
      hatGroup.position.set(0, 0.125, 0);

      const coneGeo = new THREE.ConeGeometry(0.11, 0.25, 6);
      coneGeo.translate(0, 0.125, 0);
      const coneMat = new THREE.MeshStandardMaterial({
        color: 0xb8332a,
        roughness: 0.91,
        metalness: 0.0,
        map: albedoMap,
        normalMap,
        roughnessMap,
      });
      const coneMesh = new THREE.Mesh(coneGeo, coneMat);
      coneMesh.rotation.x = -0.14;
      coneMesh.castShadow = true;
      hatGroup.add(coneMesh);

      const pomGeo = new THREE.OctahedronGeometry(0.038, 0);
      const pomMat = new THREE.MeshStandardMaterial({
        color: 0xf7f2e8,
        roughness: 0.94,
        metalness: 0.0,
      });
      const pomMesh = new THREE.Mesh(pomGeo, pomMat);
      pomMesh.position.set(0, 0.25, -0.036);
      pomMesh.castShadow = true;
      hatGroup.add(pomMesh);

      headNode.add(hatGroup);
    }

    if (this.model && this.model.parent === this.root) {
      this.root.remove(this.model);
    }

    this.model = model;
    this.root.add(model);

    this._bodyPivot = model.getObjectByName('Traveler_BodyPivot') || null;
    this._legL = model.getObjectByName('Traveler_Leg_L') || null;
    this._legR = model.getObjectByName('Traveler_Leg_R') || null;
    this._armL = model.getObjectByName('Traveler_Arm_L') || null;
    this._armR = model.getObjectByName('Traveler_Arm_R') || null;

    if (this._bodyPivot) {
      this._bodyBaseY = this._bodyPivot.position.y;
      this._bodyBaseRotZ = this._bodyPivot.rotation.z;
    }
    if (this._legL) this._legLBaseRotX = this._legL.rotation.x;
    if (this._legR) this._legRBaseRotX = this._legR.rotation.x;
    if (this._armL) this._armLBaseRotX = this._armL.rotation.x;
    if (this._armR) this._armRBaseRotX = this._armR.rotation.x;

    // Warm hand lantern PointLight
    const pointLight = new THREE.PointLight(0xffad42, 0.68, 3.4, 2.0);
    pointLight.castShadow = false;
    if (lanternNode) {
      pointLight.position.set(0.06, 0.04, 0.08);
      lanternNode.add(pointLight);
    } else if (this._armR) {
      pointLight.position.set(0.06, -0.06, 0.14);
      this._armR.add(pointLight);
    } else {
      pointLight.position.set(0.18, 0.34, 0.16);
      this.root.add(pointLight);
    }
    this.lanternLight = pointLight;

    return this.root;
  }

  setClickTarget(worldPoint) {
    if (!worldPoint) return;

    const clampedX = THREE.MathUtils.clamp(worldPoint.x, -BOUND_LIMIT, BOUND_LIMIT);
    const clampedZ = THREE.MathUtils.clamp(worldPoint.z, -BOUND_LIMIT, BOUND_LIMIT);

    this._clickTarget.set(clampedX, 0.025, clampedZ);
    this._hasClickTarget = true;

    this._targetRing.position.set(clampedX, RING_DEFAULT_Y, clampedZ);
    this._targetRing.scale.setScalar(0.8);
    this._targetRing.material.opacity = 0.85;
    this._targetRing.visible = true;
    this._ringTimer = 0;
  }

  getPosition() {
    return this.root.position;
  }

  setPosition(x, z) {
    const cx = THREE.MathUtils.clamp(x, -BOUND_LIMIT, BOUND_LIMIT);
    const cz = THREE.MathUtils.clamp(z, -BOUND_LIMIT, BOUND_LIMIT);
    this.root.position.set(cx, 0.028, cz);
    this._hasClickTarget = false;
    this._walkBlend = 0;
    this._applyWalkPose(0);
  }

  _updateTargetRing(dt) {
    if (!this._targetRing.visible) return;

    this._ringTimer += dt;
    const t = Math.min(1, this._ringTimer / RING_FADE_DURATION);
    if (t >= 1) {
      this._targetRing.visible = false;
      this._targetRing.material.opacity = 0;
      return;
    }

    const easeOut = 1 - (1 - t) * (1 - t);
    this._targetRing.scale.setScalar(0.8 + easeOut * 0.45);
    this._targetRing.material.opacity = 0.85 * (1 - t);
  }

  _applyWalkPose(blend) {
    const swing = Math.sin(this._walkPhase) * 0.55 * blend;

    if (this._legL) this._legL.rotation.x = this._legLBaseRotX + swing;
    if (this._legR) this._legR.rotation.x = this._legRBaseRotX - swing;
    if (this._armL) this._armL.rotation.x = this._armLBaseRotX - swing * 0.85;
    if (this._armR) {
      this._armR.rotation.x = this._armRBaseRotX - 0.16 * blend + swing * 0.52;
    }
    if (this._bodyPivot) {
      const hop = Math.abs(Math.sin(this._walkPhase)) * 0.045 * blend;
      const sway = Math.cos(this._walkPhase) * 0.06 * blend;
      this._bodyPivot.position.y = this._bodyBaseY + hop;
      this._bodyPivot.rotation.z = this._bodyBaseRotZ + sway;
    }
  }

  update(dt) {
    const clampedDt = Math.min(Math.max(dt, 0), MAX_DT);
    if (clampedDt === 0) return;

    this._updateTargetRing(clampedDt);

    let kbX = 0;
    let kbZ = 0;
    if (this._pressedKeys.has('KeyW') || this._pressedKeys.has('ArrowUp')) kbZ -= 1;
    if (this._pressedKeys.has('KeyS') || this._pressedKeys.has('ArrowDown')) kbZ += 1;
    if (this._pressedKeys.has('KeyA') || this._pressedKeys.has('ArrowLeft')) kbX -= 1;
    if (this._pressedKeys.has('KeyD') || this._pressedKeys.has('ArrowRight')) kbX += 1;

    let moveX = 0;
    let moveZ = 0;
    let maxStep = WALK_SPEED * clampedDt;
    let wantsMove = false;

    if (kbX !== 0 || kbZ !== 0) {
      this._hasClickTarget = false;
      const len = Math.hypot(kbX, kbZ);
      moveX = kbX / len;
      moveZ = kbZ / len;
      wantsMove = true;
    } else if (this._hasClickTarget) {
      const dx = this._clickTarget.x - this.root.position.x;
      const dz = this._clickTarget.z - this.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= CLICK_STOP_RADIUS) {
        this._hasClickTarget = false;
      } else {
        moveX = dx / dist;
        moveZ = dz / dist;
        maxStep = Math.min(maxStep, dist);
        wantsMove = true;
      }
    }

    const curX = this.root.position.x;
    const curZ = this.root.position.z;
    let nextX = curX;
    let nextZ = curZ;

    if (wantsMove) {
      nextX = THREE.MathUtils.clamp(curX + moveX * maxStep, -BOUND_LIMIT, BOUND_LIMIT);
      nextZ = THREE.MathUtils.clamp(curZ + moveZ * maxStep, -BOUND_LIMIT, BOUND_LIMIT);
      this.root.position.x = nextX;
      this.root.position.z = nextZ;
    }

    const movedDist = Math.hypot(nextX - curX, nextZ - curZ);
    const isMoving = wantsMove && movedDist > 1e-4;

    if (wantsMove) {
      const targetYaw = Math.atan2(moveX, moveZ);
      const yawDiff = Math.atan2(
        Math.sin(targetYaw - this.root.rotation.y),
        Math.cos(targetYaw - this.root.rotation.y)
      );
      const turnLerp = 1 - Math.exp(-12 * clampedDt);
      this.root.rotation.y += yawDiff * turnLerp;
    }

    const targetBlend = isMoving ? 1 : 0;
    const blendLerp = 1 - Math.exp(-14 * clampedDt);
    this._walkBlend += (targetBlend - this._walkBlend) * blendLerp;

    if (isMoving) {
      const speedRatio = Math.min(1.15, movedDist / (WALK_SPEED * clampedDt || 1));
      const prevStepIdx = Math.floor(this._walkPhase / Math.PI);
      this._walkPhase += clampedDt * 10.5 * (0.35 + 0.65 * speedRatio);
      const nextStepIdx = Math.floor(this._walkPhase / Math.PI);

      if (nextStepIdx > prevStepIdx) {
        this.onStep?.();
      }
    }

    if (this._walkBlend > 0.002) {
      this._applyWalkPose(this._walkBlend);
    } else if (this._walkBlend > 0) {
      this._walkBlend = 0;
      this._applyWalkPose(0);
    }
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
    }
    if (this._targetRing) {
      this._targetRing.geometry.dispose();
      this._targetRing.material.dispose();
      this.scene?.remove(this._targetRing);
    }
    this.scene?.remove(this.root);
  }
}
