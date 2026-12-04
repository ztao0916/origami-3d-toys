/**
 * Second-order underdamped spring dynamics and staggered kirigami tile
 * pop-up animation reused from Pop-up Atlas, extended with Advent cover
 * flap hinge opening and tactile sealed-flap nudge feedback.
 */

const FLAT_ANGLE = 1.54; // ~88.2 deg around local X so cutouts lie flat on the page
const FLAT_LIFT_Y = -0.008;
const FLAT_SCALE_Y = 0.94;
const COVER_OPEN_ANGLE = -1.78; // swings Advent window flap back open
const MAX_DT = 0.05;
const SUBSTEP_DT = 1 / 120;

function fract(v) {
  return v - Math.floor(v);
}

function deterministicHash(seed) {
  return fract(Math.sin(seed) * 43758.5453123);
}

/**
 * Underdamped second-order scalar spring:
 *   a = k * (target - x) - c * v
 */
export class SpringScalar {
  constructor(initial = 0, stiffness = 195, damping = 12.5) {
    this.x = initial;
    this.target = initial;
    this.v = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  setTarget(t) {
    this.target = t;
  }

  kick(vel) {
    this.v += vel;
  }

  snap(value) {
    this.x = value;
    this.target = value;
    this.v = 0;
  }

  isSettled(posEps = 0.002, velEps = 0.01) {
    return (
      Math.abs(this.target - this.x) <= posEps &&
      Math.abs(this.v) <= velEps
    );
  }

  update(dt) {
    const clampedDt = Math.min(Math.max(dt, 0), MAX_DT);
    if (clampedDt === 0) return this.x;

    const steps = Math.max(1, Math.ceil(clampedDt / SUBSTEP_DT));
    const h = clampedDt / steps;
    const k = this.stiffness;
    const c = this.damping;
    const target = this.target;

    let x = this.x;
    let v = this.v;

    for (let i = 0; i < steps; i++) {
      const a = k * (target - x) - c * v;
      v += a * h;
      x += v * h;
    }

    this.x = x;
    this.v = v;
    return x;
  }
}

/**
 * Drives staggered kirigami hinge unfolding/folding and Advent door cover
 * opening/nudge for a single calendar cell.
 */
export class TileFoldAnimator {
  constructor(tileGroup, tileMeta = {}, onFoldEvent = null) {
    this.tileGroup = tileGroup;
    this.tileMeta = tileMeta || {};
    this.onFoldEvent = onFoldEvent;

    this._baseGroupY = tileGroup ? tileGroup.position.y : 0;
    this._liftSpring = new SpringScalar(FLAT_LIFT_Y, 175, 14.0);
    if (this.tileGroup) {
      this.tileGroup.position.y = this._baseGroupY + FLAT_LIFT_Y;
    }

    this._popped = false;
    this._elapsed = 0;
    this.hinges = [];
    this._coverHinge = null;
    this._coverSpring = new SpringScalar(0, 210, 14.5);

    if (this.tileGroup) {
      this._collectHinges();
    }
  }

  _collectHinges() {
    const found = [];
    this.tileGroup.traverse((node) => {
      if (!node.name) return;
      if (node.name === 'Hinge_Cover') {
        this._coverHinge = node;
      } else if (node.name.startsWith('Hinge_Fold_')) {
        found.push(node);
      }
    });

    const count = found.length;
    const gx = this.tileMeta.gx ?? 0;
    const gz = this.tileMeta.gz ?? 0;

    for (let i = 0; i < count; i++) {
      const node = found[i];
      const baseRotX = node.rotation.x;
      const baseRotZ = node.rotation.z;
      const baseScaleY = node.scale.y;

      if (
        Math.abs(node.rotation.y) > 1e-4 &&
        Math.abs(baseRotX) < 1e-4 &&
        Math.abs(baseRotZ) < 1e-4
      ) {
        node.rotation.order = 'YXZ';
      }

      const distFromCenter = Math.hypot(node.position.x, node.position.z);
      const distNorm = Math.min(distFromCenter / 1.4, 1.0);
      const idxNorm = count > 1 ? i / (count - 1) : 0;
      const delay = Math.min(0.18, (idxNorm * 0.55 + distNorm * 0.45) * 0.18);

      const h1 = deterministicHash((i + 1) * 12.9898 + gx * 78.233 + gz * 37.719);
      const h2 = deterministicHash((i + 3) * 45.164 + gx * 19.31 + gz * 63.72);
      const stiffness = 180 + h1 * 55;
      const damping = 11.2 + h2 * 2.8;

      const spring = new SpringScalar(FLAT_ANGLE, stiffness, damping);

      node.rotation.x = baseRotX + FLAT_ANGLE;
      node.scale.y = baseScaleY * FLAT_SCALE_Y;
      node.scale.z = 0.05;
      node.visible = false;

      this.hinges.push({
        node,
        baseRotX,
        baseRotZ,
        baseScaleY,
        baseScaleZ: 1.0,
        spring,
        delay,
        triggeredUnfold: false,
        triggeredFold: true,
      });
    }
  }

  /**
   * Gives a tactile spring bounce (used for sealed Day 5-25 taps or re-tapping opened days).
   */
  nudge(strength = 1.0) {
    this._liftSpring.kick(0.35 * strength);
    if (!this._popped && this._coverHinge) {
      this._coverSpring.kick(-2.6 * strength);
    } else if (this._popped) {
      for (let i = 0; i < this.hinges.length; i++) {
        this.hinges[i].spring.kick(1.8 * strength);
      }
    }
  }

  setTargetPopped(popped, immediate = false) {
    const nextPopped = Boolean(popped);

    if (immediate) {
      this._popped = nextPopped;
      this._elapsed = 0;

      const targetAngle = nextPopped ? 0 : FLAT_ANGLE;
      const targetLift = nextPopped ? 0 : FLAT_LIFT_Y;
      const targetScaleY = nextPopped ? 1.0 : FLAT_SCALE_Y;
      const targetCover = nextPopped ? COVER_OPEN_ANGLE : 0;

      this._liftSpring.snap(targetLift);
      this._coverSpring.snap(targetCover);
      if (this.tileGroup) {
        this.tileGroup.position.y = this._baseGroupY + targetLift;
      }
      if (this._coverHinge) {
        this._coverHinge.rotation.x = targetCover;
        this._coverHinge.visible = !nextPopped;
      }

      for (let i = 0; i < this.hinges.length; i++) {
        const item = this.hinges[i];
        item.spring.snap(targetAngle);
        item.triggeredUnfold = nextPopped;
        item.triggeredFold = !nextPopped;
        item.node.rotation.x = item.baseRotX + targetAngle;
        item.node.scale.y = item.baseScaleY * targetScaleY;
        item.node.scale.z = item.baseScaleZ * (nextPopped ? 1.0 : 0.05);
        item.node.visible = nextPopped;
      }
      return;
    }

    if (nextPopped === this._popped) {
      return;
    }

    this._popped = nextPopped;
    this._elapsed = 0;
    this._liftSpring.setTarget(nextPopped ? 0 : FLAT_LIFT_Y);
    this._coverSpring.setTarget(nextPopped ? COVER_OPEN_ANGLE : 0);

    for (let i = 0; i < this.hinges.length; i++) {
      const item = this.hinges[i];
      if (nextPopped) {
        item.triggeredUnfold = false;
      } else {
        item.triggeredFold = false;
      }
    }

    this.onFoldEvent?.({
      kind: nextPopped ? 'unfold' : 'fold',
      day: this.tileMeta.day,
      elementCount: this.hinges.length,
      gx: this.tileMeta.gx,
      gz: this.tileMeta.gz,
    });
  }

  update(dt) {
    const clampedDt = Math.min(Math.max(dt, 0), MAX_DT);
    this._elapsed += clampedDt;

    let settling = false;

    const liftY = this._liftSpring.update(clampedDt);
    if (this.tileGroup) {
      this.tileGroup.position.y = this._baseGroupY + liftY;
    }
    if (!this._liftSpring.isSettled(0.0004, 0.004)) {
      settling = true;
    }

    if (this._coverHinge) {
      const coverAngle = this._coverSpring.update(clampedDt);
      this._coverHinge.rotation.x = coverAngle;
      // Tuck flat cover door once swung open past ~75%
      const openProgress = Math.min(1, Math.max(0, coverAngle / COVER_OPEN_ANGLE));
      const scaleFade = 1 - Math.max(0, (openProgress - 0.55) / 0.45);
      this._coverHinge.scale.setScalar(Math.max(0.001, scaleFade));
      this._coverHinge.visible = !this._popped || openProgress < 0.96;
      if (!this._coverSpring.isSettled(0.002, 0.01)) {
        settling = true;
      }
    }

    for (let i = 0; i < this.hinges.length; i++) {
      const item = this.hinges[i];

      if (this._popped && !item.triggeredUnfold) {
        if (this._elapsed >= item.delay + 0.06) {
          item.triggeredUnfold = true;
          item.spring.setTarget(0);
        } else {
          settling = true;
        }
      } else if (!this._popped && !item.triggeredFold) {
        if (this._elapsed >= item.delay * 0.7) {
          item.triggeredFold = true;
          item.spring.setTarget(FLAT_ANGLE);
        } else {
          settling = true;
        }
      }

      const angle = item.spring.update(clampedDt);
      item.node.rotation.x = item.baseRotX + angle;

      const popFrac = Math.max(0, Math.min(1, 1 - angle / FLAT_ANGLE));
      item.node.scale.y =
        item.baseScaleY * (FLAT_SCALE_Y + (1.0 - FLAT_SCALE_Y) * popFrac);
      item.node.scale.z =
        item.baseScaleZ * (0.05 + 0.95 * popFrac);
      item.node.visible = popFrac > 0.03 || this._popped;

      if (!item.spring.isSettled(0.002, 0.01)) {
        settling = true;
      }
    }

    return settling;
  }
}
