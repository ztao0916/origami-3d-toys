import * as THREE from 'three';
import { TiltShiftRenderer } from './TiltShiftPass.js';
import { ADVENT_DAYS, GRID_SIZE, TILE_SIZE } from '../world/AdventGrid.js';

const BOOK_WIDTH = 12.2;
const BOOK_DEPTH = 11.4;
const SNOW_COUNT = 240;

const MIN_ELEVATION = 0.36; // ~21 deg above table so camera never clips below book
const MAX_ELEVATION = 1.32; // ~76 deg steep top-down

export class StageRenderer {
  constructor(containerEl) {
    if (!containerEl) {
      throw new Error('StageRenderer requires a valid container element.');
    }

    this.containerEl = containerEl;
    this.tiltShiftEnabled = true;
    this.viewMode = 'overview'; // 'overview' | 'follow'

    const { width, height } = this._measureContainer();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(
      width > 1920 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    containerEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcfd8e0);
    this.scene.fog = new THREE.FogExp2(0xcfd8e0, 0.012);

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.5, 130);

    // Spherical orbit state
    this._targetYaw = 0.02;
    this._curYaw = 0.02;
    this._targetElev = 0.76;
    this._curElev = 0.76;
    this._overviewBaseDist = 18.4;
    this._targetDist = 18.4;
    this._curDist = 18.4;

    this._smoothTarget = new THREE.Vector3(0, 0.1, 0.2);
    this._desiredTarget = new THREE.Vector3(0, 0.1, 0.2);
    this._cameraInitialized = false;

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this._setupLights();

    const pr = this.renderer.getPixelRatio();
    this.tiltShift = new TiltShiftRenderer(
      this.renderer,
      Math.round(width * pr),
      Math.round(height * pr)
    );

    this.stageGroup = null;
    this.bookGroup = null;
    this._fairyBulbGroups = [[], [], [], [], [], [], [], [], [], [], [], []]; // mapped to Day 1..12
    this._snowMesh = null;
    this._snowData = null;
    this._snowDummy = new THREE.Object3D();
    this._stageDisposables = [];

    this._updateViewportFraming(width / height, true);
    this.setViewMode('overview');
    this.updateCamera(null, 0.016);

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  _measureContainer() {
    const width = Math.max(1, this.containerEl.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, this.containerEl.clientHeight || window.innerHeight || 720);
    return { width, height };
  }

  _updateViewportFraming(aspect, resetDistance = false) {
    if (aspect < 1.0) {
      const portraitLerp = Math.min(1, (1.0 - aspect) / 0.55);
      this.camera.fov = 34 + portraitLerp * 12;
      this.camera.updateProjectionMatrix();

      const halfTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
      const neededDist = 6.6 / Math.max(0.08, halfTan * aspect);
      this._overviewBaseDist = Math.max(19.2, Math.min(36.0, neededDist));
    } else {
      this.camera.fov = 34;
      this.camera.updateProjectionMatrix();
      this._overviewBaseDist = aspect > 2.0 ? 19.6 : 18.2;
    }

    if (resetDistance && this.viewMode === 'overview') {
      this._targetDist = this._overviewBaseDist;
      this._curDist = this._overviewBaseDist;
    }
  }

  setViewMode(mode) {
    this.viewMode = mode === 'follow' ? 'follow' : 'overview';
    if (this.viewMode === 'follow') {
      this._targetDist = 7.4;
      this._targetElev = 0.54;
      this.tiltShift.uniforms.uFocusY.value = 0.46;
      this.tiltShift.uniforms.uFocusRadius.value = 0.14;
      this.tiltShift.uniforms.uFalloff.value = 0.22;
      this.tiltShift.uniforms.uBlurStrength.value = 1.25;
    } else {
      this._targetDist = this._overviewBaseDist;
      this._targetElev = 0.76;
      this._targetYaw = 0.02;
      this.tiltShift.uniforms.uFocusY.value = 0.54;
      this.tiltShift.uniforms.uFocusRadius.value = 0.30;
      this.tiltShift.uniforms.uFalloff.value = 0.24;
      this.tiltShift.uniforms.uBlurStrength.value = 0.65;
    }
    return this.viewMode;
  }

  getViewMode() {
    return this.viewMode;
  }

  orbitBy(deltaYaw, deltaElev) {
    this._targetYaw += deltaYaw;
    this._targetElev = THREE.MathUtils.clamp(
      this._targetElev + deltaElev,
      MIN_ELEVATION,
      MAX_ELEVATION
    );
  }

  zoomBy(scaleFactor) {
    const minDist = this.viewMode === 'follow' ? 4.8 : 7.5;
    const maxDist = this.viewMode === 'follow' ? 14.5 : 38.0;
    this._targetDist = THREE.MathUtils.clamp(
      this._targetDist * scaleFactor,
      minDist,
      maxDist
    );
  }

  _setupLights() {
    this.keyLight = new THREE.DirectionalLight(0xffe1b5, 2.55);
    this.keyLight.position.set(10, 12.5, 8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);

    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.left = -9;
    shadowCam.right = 9;
    shadowCam.top = 9;
    shadowCam.bottom = -9;
    shadowCam.near = 2;
    shadowCam.far = 36;
    shadowCam.updateProjectionMatrix();

    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 3.5;

    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xbcd3ec, 0x3b4d5e, 0.72);
    this.scene.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0x9bc0e8, 0.58);
    this.fillLight.position.set(-9, 8, -9);
    this.scene.add(this.fillLight);
  }

  buildBookStage(cardstockTextures = {}) {
    this._disposeStage();

    this.stageGroup = new THREE.Group();
    this.stageGroup.name = 'ChristmasStageEnvironment';
    this.scene.add(this.stageGroup);

    const deskTex = this._createDeskTexture();
    const deskGeo = new THREE.PlaneGeometry(110, 110);
    deskGeo.rotateX(-Math.PI / 2);
    const deskMat = new THREE.MeshStandardMaterial({
      map: deskTex,
      roughness: 0.93,
      metalness: 0.0,
    });
    const deskMesh = new THREE.Mesh(deskGeo, deskMat);
    deskMesh.position.set(0, -0.35, 0);
    deskMesh.receiveShadow = true;
    this.stageGroup.add(deskMesh);
    this._stageDisposables.push(deskTex, deskGeo, deskMat);

    this.bookGroup = new THREE.Group();
    this.bookGroup.name = 'AdventBookSpread';
    this.stageGroup.add(this.bookGroup);

    const contactTex = this._createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(BOOK_WIDTH + 2.2, BOOK_DEPTH + 2.2);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    });
    const contactMesh = new THREE.Mesh(contactGeo, contactMat);
    contactMesh.position.set(0, -0.344, 0);
    this.bookGroup.add(contactMesh);
    this._stageDisposables.push(contactTex, contactGeo, contactMat);

    const coverGeo = new THREE.BoxGeometry(BOOK_WIDTH + 0.76, 0.12, BOOK_DEPTH + 0.76);
    const coverMat = new THREE.MeshStandardMaterial({
      color: 0x254735,
      roughness: 0.91,
      metalness: 0.0,
    });
    const coverMesh = new THREE.Mesh(coverGeo, coverMat);
    coverMesh.position.set(0, -0.28, 0);
    coverMesh.receiveShadow = true;
    coverMesh.castShadow = true;
    this.bookGroup.add(coverMesh);
    this._stageDisposables.push(coverGeo, coverMat);

    const spineGeo = new THREE.BoxGeometry(0.68, 0.14, BOOK_DEPTH + 0.84);
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x932620,
      roughness: 0.9,
      metalness: 0.0,
    });
    const spineMesh = new THREE.Mesh(spineGeo, spineMat);
    spineMesh.position.set(0, -0.27, 0);
    spineMesh.receiveShadow = true;
    this.bookGroup.add(spineMesh);
    this._stageDisposables.push(spineGeo, spineMat);

    const edgeTex = this._createPageEdgeTexture();
    const edgeMat = new THREE.MeshStandardMaterial({
      map: edgeTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const blockTopMat = new THREE.MeshStandardMaterial({
      color: 0xede5d6,
      roughness: 0.94,
      metalness: 0.0,
    });
    const blockMats = [edgeMat, edgeMat, blockTopMat, blockTopMat, edgeMat, edgeMat];
    const halfBlockW = (BOOK_WIDTH - 0.06) * 0.5;
    const blockGeo = new THREE.BoxGeometry(halfBlockW, 0.21, BOOK_DEPTH);

    const leftBlock = new THREE.Mesh(blockGeo, blockMats);
    leftBlock.position.set(-(halfBlockW * 0.5 + 0.03), -0.114, 0);
    leftBlock.receiveShadow = true;
    leftBlock.castShadow = true;
    this.bookGroup.add(leftBlock);

    const rightBlock = new THREE.Mesh(blockGeo, blockMats);
    rightBlock.position.set(halfBlockW * 0.5 + 0.03, -0.114, 0);
    rightBlock.receiveShadow = true;
    rightBlock.castShadow = true;
    this.bookGroup.add(rightBlock);

    const gutterGeo = new THREE.BoxGeometry(0.08, 0.19, BOOK_DEPTH - 0.02);
    const gutterMat = new THREE.MeshStandardMaterial({
      color: 0xcbc0ac,
      roughness: 0.95,
      metalness: 0.0,
    });
    const gutterMesh = new THREE.Mesh(gutterGeo, gutterMat);
    gutterMesh.position.set(0, -0.125, 0);
    gutterMesh.receiveShadow = true;
    this.bookGroup.add(gutterMesh);
    this._stageDisposables.push(edgeTex, edgeMat, blockTopMat, blockGeo, gutterGeo, gutterMat);

    const adventPageTex = this._createAdventPageTexture();
    const spreadGeo = this._createBookSpreadGeometry(BOOK_WIDTH, BOOK_DEPTH);
    const spreadMat = new THREE.MeshStandardMaterial({
      map: adventPageTex,
      normalMap: cardstockTextures.normal || null,
      roughnessMap: cardstockTextures.roughness || null,
      roughness: 0.93,
      metalness: 0.0,
      vertexColors: true,
    });
    if (spreadMat.normalMap) {
      spreadMat.normalScale.set(0.65, 0.65);
    }
    const spreadMesh = new THREE.Mesh(spreadGeo, spreadMat);
    spreadMesh.receiveShadow = true;
    this.bookGroup.add(spreadMesh);
    this._stageDisposables.push(adventPageTex, spreadGeo, spreadMat);

    this._buildFairyLights();
    this._buildSnowInstancedMesh();
  }

  _buildFairyLights() {
    this._fairyBulbGroups = [[], [], [], [], [], []];
    const bulbGeo = new THREE.SphereGeometry(0.08, 8, 8);
    const wireGeo = new THREE.BoxGeometry(BOOK_WIDTH - 1.2, 0.018, 0.018);
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0x2c553e,
      roughness: 0.9,
      metalness: 0.0,
    });
    const wire = new THREE.Mesh(wireGeo, wireMat);
    wire.position.set(0, 0.03, -BOOK_DEPTH * 0.5 + 0.14);
    this.bookGroup.add(wire);
    this._stageDisposables.push(bulbGeo, wireGeo, wireMat);

    // 12 per-day bulb materials so opening Day 1..12 illuminates corresponding edge lights
    for (let d = 0; d < 12; d++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf4dca8,
        emissive: new THREE.Color(0xffb845),
        emissiveIntensity: 0.25,
        roughness: 0.45,
        metalness: 0.0,
      });
      this._stageDisposables.push(mat);
      this._fairyBulbGroups[d] = { mat, bulbs: [] };
    }

    const count = 36;
    for (let i = 0; i < count; i++) {
      const dayIdx = Math.min(11, Math.floor(i / 3));
      const t = i / (count - 1);
      const x = -5.1 + t * 10.2;
      const z = -BOOK_DEPTH * 0.5 + 0.14 + Math.sin(t * Math.PI * 4) * 0.05;
      const bulb = new THREE.Mesh(bulbGeo, this._fairyBulbGroups[dayIdx].mat);
      bulb.position.set(x, 0.072, z);
      this.bookGroup.add(bulb);
      this._fairyBulbGroups[dayIdx].bulbs.push(bulb);
    }
  }

  setLitDays(openedSet) {
    for (let d = 1; d <= 12; d++) {
      const group = this._fairyBulbGroups[d - 1];
      if (!group || !group.mat) continue;
      const isLit = Boolean(openedSet && openedSet.has(d));
      group.mat.emissiveIntensity = isLit ? 2.6 : 0.22;
      group.mat.color.setHex(isLit ? 0xffe9aa : 0xcbc2b2);
    }
  }

  _buildSnowInstancedMesh() {
    const snowGeo = new THREE.OctahedronGeometry(0.05, 0);
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xfbf9f4,
      emissive: new THREE.Color(0xe6eef7),
      emissiveIntensity: 0.45,
      roughness: 0.85,
      metalness: 0.0,
    });
    const mesh = new THREE.InstancedMesh(snowGeo, snowMat, SNOW_COUNT);
    mesh.name = 'AdventSnowInstanced';
    mesh.frustumCulled = false;

    const data = [];
    for (let i = 0; i < SNOW_COUNT; i++) {
      const x = (Math.random() - 0.5) * 17.5;
      const y = Math.random() * 7.2;
      const z = (Math.random() - 0.5) * 16.0;
      const speed = 0.52 + Math.random() * 0.65;
      const scale = 0.62 + Math.random() * 0.72;
      const phase = Math.random() * Math.PI * 2;
      const sway = 0.16 + Math.random() * 0.24;
      const spin = (Math.random() - 0.5) * 2.4;
      data.push({ x, y, z, speed, scale, phase, sway, spin, rot: Math.random() * Math.PI });
    }

    this._snowMesh = mesh;
    this._snowData = data;
    this.stageGroup.add(mesh);
    this._stageDisposables.push(snowGeo, snowMat);
    this.updateSnow(0.016);
  }

  updateSnow(dt) {
    if (!this._snowMesh || !this._snowData) return;
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.05);
    const dummy = this._snowDummy;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const s = this._snowData[i];
      s.y -= s.speed * safeDt;
      s.phase += safeDt * 1.35;
      s.rot += s.spin * safeDt;
      if (s.y < -0.15) {
        s.y = 6.8 + Math.random() * 1.2;
        s.x = (Math.random() - 0.5) * 17.5;
        s.z = (Math.random() - 0.5) * 16.0;
      }
      const wx = s.x + Math.sin(s.phase) * s.sway;
      const wz = s.z + Math.cos(s.phase * 0.8) * s.sway * 0.6;
      dummy.position.set(wx, s.y, wz);
      dummy.rotation.set(s.rot, s.rot * 0.7, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      this._snowMesh.setMatrixAt(i, dummy.matrix);
    }
    this._snowMesh.instanceMatrix.needsUpdate = true;
  }

  _createAdventPageTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#F4EFE6';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let i = 0; i < 1800; i++) {
      const px = (i * 197) % 1024;
      const py = (i * 313) % 1024;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92,74,56,0.03)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(px, py, 2, 2);
    }

    ctx.strokeStyle = '#2C553E';
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, 988, 988);
    ctx.strokeStyle = 'rgba(184, 51, 42, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, 968, 968);

    ctx.fillStyle = '#2C553E';
    ctx.font = '700 21px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦  ADVENT POP-UP CALENDAR · DEC 1 – 25  ✦', 512, 46);

    const toPxX = (wx) => ((wx + BOOK_WIDTH * 0.5) / BOOK_WIDTH) * 1024;
    const toPxY = (wz) => ((wz + BOOK_DEPTH * 0.5) / BOOK_DEPTH) * 1024;

    ctx.strokeStyle = 'rgba(110, 92, 72, 0.36)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= GRID_SIZE; i++) {
      const worldCoord = -5.0 + i * TILE_SIZE;
      const px = toPxX(worldCoord);
      const py = toPxY(worldCoord);

      ctx.beginPath();
      ctx.moveTo(px, toPxY(-5.0));
      ctx.lineTo(px, toPxY(5.0));
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(toPxX(-5.0), py);
      ctx.lineTo(toPxX(5.0), py);
      ctx.stroke();
    }

    for (const dayMeta of ADVENT_DAYS) {
      const x0 = toPxX(dayMeta.worldX - 0.9);
      const y0 = toPxY(dayMeta.worldZ - 0.9);
      const x1 = toPxX(dayMeta.worldX + 0.9);
      const y1 = toPxY(dayMeta.worldZ + 0.9);

      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = dayMeta.implemented
        ? 'rgba(184, 51, 42, 0.35)'
        : 'rgba(44, 85, 62, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.restore();

      ctx.fillStyle = dayMeta.implemented ? 'rgba(184, 51, 42, 0.65)' : 'rgba(44, 85, 62, 0.45)';
      ctx.font = '700 22px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(dayMeta.day), x0 + 10, y0 + 8);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
    return tex;
  }

  _createBookSpreadGeometry(width, depth) {
    const geo = new THREE.PlaneGeometry(width, depth, 64, 4);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const halfW = width * 0.5;
    const flatLimit = 5.25;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const ax = Math.abs(x);

      let y = -0.004;
      if (ax > flatLimit) {
        const t = Math.min(1, (ax - flatLimit) / (halfW - flatLimit));
        y += 0.036 * t * t;
      }
      pos.setY(i, y);

      let shade = 1.0;
      if (ax < 0.58) {
        const g = ax / 0.58;
        shade = 0.84 + 0.16 * (g * g * (3 - 2 * g));
      } else if (ax > halfW - 0.3) {
        const e = (ax - (halfW - 0.3)) / 0.3;
        shade = 1.0 - 0.05 * e;
      }

      const idx = i * 3;
      colors[idx] = shade;
      colors[idx + 1] = shade * 0.996;
      colors[idx + 2] = shade * 0.99;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  _createDeskTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#7E6C5D';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 2) {
      const n = Math.sin(y * 0.18) * 5 + Math.cos(y * 0.07) * 4;
      const alpha = 0.035 + 0.02 * Math.sin(y * 0.31);
      ctx.fillStyle = n > 0 ? `rgba(48, 36, 26, ${alpha})` : `rgba(218, 206, 192, ${alpha})`;
      ctx.fillRect(0, y, 256, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createContactShadowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(64, 64, 24, 64, 64, 64);
    grad.addColorStop(0.0, 'rgba(26, 28, 34, 0.85)');
    grad.addColorStop(0.72, 'rgba(26, 28, 34, 0.42)');
    grad.addColorStop(1.0, 'rgba(26, 28, 34, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createPageEdgeTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#EAE2D2';
    ctx.fillRect(0, 0, 128, 64);
    for (let y = 0; y < 64; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? '#DDD2BE' : '#F2ECE0';
      ctx.fillRect(0, y, 128, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(6, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  updateCamera(travelerPos, dt = 0.016) {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.1);

    if (this.viewMode === 'follow' && travelerPos) {
      this._desiredTarget.set(travelerPos.x, 0.28, travelerPos.z);
    } else {
      const px = travelerPos ? THREE.MathUtils.clamp(travelerPos.x * 0.10, -0.5, 0.5) : 0;
      const pz = travelerPos ? THREE.MathUtils.clamp(travelerPos.z * 0.10, -0.5, 0.5) : 0;
      this._desiredTarget.set(px, 0.1, 0.2 + pz);
    }

    if (!this._cameraInitialized) {
      this._smoothTarget.copy(this._desiredTarget);
      this._curYaw = this._targetYaw;
      this._curElev = this._targetElev;
      this._curDist = this._targetDist;
      this._cameraInitialized = true;
    } else {
      const damp = 1 - Math.exp(-8.5 * safeDt);
      this._smoothTarget.lerp(this._desiredTarget, 1 - Math.exp(-6.0 * safeDt));
      this._curYaw += (this._targetYaw - this._curYaw) * damp;
      this._curElev += (this._targetElev - this._curElev) * damp;
      this._curDist += (this._targetDist - this._curDist) * damp;
    }

    const cosE = Math.cos(this._curElev);
    const sinE = Math.sin(this._curElev);
    const ox = Math.sin(this._curYaw) * cosE * this._curDist;
    const oy = sinE * this._curDist;
    const oz = Math.cos(this._curYaw) * cosE * this._curDist;

    this.camera.position.set(
      this._smoothTarget.x + ox,
      Math.max(1.2, this._smoothTarget.y + oy),
      this._smoothTarget.z + oz
    );
    this.camera.lookAt(this._smoothTarget);
  }

  render() {
    if (this.tiltShiftEnabled) {
      this.tiltShift.render(this.scene, this.camera);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  setTiltShiftEnabled(enabled) {
    this.tiltShiftEnabled = Boolean(enabled);
  }

  pickCellOrGround(ndcX, ndcY, hitMeshes = []) {
    this._ndc.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._ndc, this.camera);

    if (hitMeshes && hitMeshes.length > 0) {
      const hits = this._raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        return {
          day: hits[0].object.userData.day,
          point: hits[0].point.clone(),
        };
      }
    }

    const groundPt = new THREE.Vector3();
    const ok = this._raycaster.ray.intersectPlane(this._groundPlane, groundPt);
    return ok ? { day: null, point: groundPt } : null;
  }

  resize() {
    const { width, height } = this._measureContainer();
    const pr = width > 1920 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);

    this.camera.aspect = width / height;
    this._updateViewportFraming(width / height, this.viewMode === 'overview');

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);
    this.tiltShift.setSize(Math.round(width * pr), Math.round(height * pr));
  }

  _disposeStage() {
    if (this.stageGroup) {
      this.scene.remove(this.stageGroup);
      this.stageGroup = null;
    }
    this.bookGroup = null;
    this._fairyBulbGroups = [[], [], [], [], [], [], [], [], [], [], [], []];
    this._snowMesh = null;
    this._snowData = null;

    for (let i = 0; i < this._stageDisposables.length; i++) {
      this._stageDisposables[i].dispose();
    }
    this._stageDisposables.length = 0;
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this._disposeStage();
    this.tiltShift.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.containerEl) {
      this.containerEl.removeChild(this.renderer.domElement);
    }
  }
}
