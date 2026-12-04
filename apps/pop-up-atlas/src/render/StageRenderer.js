import * as THREE from 'three';
import { TiltShiftRenderer } from './TiltShiftPass.js';

const BOOK_WIDTH = 18.6;
const BOOK_DEPTH = 17.6;
const DEFAULT_TILE_SIZE = 2.0;
const ATLAS_GRID_CELLS = 4; // tex_atlas_printed_page has a 4x4 cartographic grid

export class StageRenderer {
  /**
   * @param {HTMLElement} containerEl
   */
  constructor(containerEl) {
    if (!containerEl) {
      throw new Error('StageRenderer requires a valid container element.');
    }

    this.containerEl = containerEl;
    this.tileSize = DEFAULT_TILE_SIZE;
    this.tiltShiftEnabled = true;

    const { width, height } = this._measureContainer();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(
      width > 1920 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25)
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
    this.scene.background = new THREE.Color(0xD8CCB9);
    this.scene.fog = new THREE.FogExp2(0xD8CCB9, 0.014);

    // High-angle 3/4 miniature camera framing the open book spread, spine/page deck, and desk
    this.camera = new THREE.PerspectiveCamera(33, width / height, 0.5, 90);
    this._cameraOffset = new THREE.Vector3(2.2, 7.6, 11.6);
    this._lookOffset = new THREE.Vector3(0, 0.25, -0.2);
    this._smoothTarget = new THREE.Vector3(0, 0, 0);
    this._cameraInitialized = false;

    // Preallocated scratch vectors for zero per-frame allocations
    this._targetVec = new THREE.Vector3();
    this._lookAtPos = new THREE.Vector3();
    this._snappedLightTarget = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.camera.position.copy(this._cameraOffset);
    this.camera.lookAt(this._lookOffset);

    this._setupLights();

    const pr = this.renderer.getPixelRatio();
    this.tiltShift = new TiltShiftRenderer(
      this.renderer,
      Math.round(width * pr),
      Math.round(height * pr)
    );

    this.stageGroup = null;
    this.bookGroup = null;
    this._deskMesh = null;
    this._deskTexture = null;
    this._atlasPageTexture = null;
    this._stageDisposables = [];

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  _measureContainer() {
    const width = Math.max(1, this.containerEl.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, this.containerEl.clientHeight || window.innerHeight || 720);
    return { width, height };
  }

  _setupLights() {
    // Warm golden key light from dramatic side-front elevation for crisp layered shadows
    this._keyOffset = new THREE.Vector3(12, 10.5, 7);
    this.keyLight = new THREE.DirectionalLight(0xFFDCA8, 2.75);
    this.keyLight.position.copy(this._keyOffset);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);

    const shadowCam = this.keyLight.shadow.camera;
    shadowCam.left = -11;
    shadowCam.right = 11;
    shadowCam.top = 11;
    shadowCam.bottom = -11;
    shadowCam.near = 2;
    shadowCam.far = 42;
    shadowCam.updateProjectionMatrix();

    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.022;
    this.keyLight.shadow.radius = 4.0;

    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Precompute light-space basis for texel-snapped shadow movement
    this._lightDir = this._keyOffset.clone().normalize();
    this._lightRight = new THREE.Vector3(0, 1, 0).cross(this._lightDir).normalize();
    this._lightUp = this._lightDir.clone().cross(this._lightRight).normalize();
    this._shadowTexelSize = 22.0 / 1536;

    // Deeper cool slate-blue shadow fill so warm key vs cool shadows pop
    this.hemiLight = new THREE.HemisphereLight(0x98B5D9, 0x3D516B, 0.64);
    this.scene.add(this.hemiLight);

    // Cool rim separation light from opposite back-right
    this._fillOffset = new THREE.Vector3(-9, 8, -10);
    this.fillLight = new THREE.DirectionalLight(0x7FA8D9, 0.58);
    this.fillLight.position.copy(this._fillOffset);
    this.scene.add(this.fillLight);
    this.scene.add(this.fillLight.target);
  }

  /**
   * Builds the warm desk backdrop and layered open pop-up book spread.
   * @param {THREE.Texture} [atlasPageTexture]
   */
  buildBookStage(atlasPageTexture) {
    this._disposeStage();

    this.stageGroup = new THREE.Group();
    this.stageGroup.name = 'StageEnvironment';
    this.scene.add(this.stageGroup);

    // 1. Warm wooden/linen desk backdrop at y = -0.35
    const deskTex = this._createDeskTexture();
    this._deskTexture = deskTex;
    this._stageDisposables.push(deskTex);

    const deskGeo = new THREE.PlaneGeometry(110, 110);
    deskGeo.rotateX(-Math.PI / 2);
    const deskMat = new THREE.MeshStandardMaterial({
      map: deskTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    this._deskMesh = new THREE.Mesh(deskGeo, deskMat);
    this._deskMesh.position.set(0, -0.35, 0);
    this._deskMesh.receiveShadow = true;
    this.stageGroup.add(this._deskMesh);
    this._stageDisposables.push(deskGeo, deskMat);

    // 2. Open Pop-up Book Spread (20.4 x 19.6 centered under active 9x9 tile grid)
    this.bookGroup = new THREE.Group();
    this.bookGroup.name = 'OpenBookSpread';
    this.stageGroup.add(this.bookGroup);

    // Soft contact shadow pad under the book cover
    const contactTex = this._createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(BOOK_WIDTH + 2.4, BOOK_DEPTH + 2.4);
    contactGeo.rotateX(-Math.PI / 2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    });
    const contactMesh = new THREE.Mesh(contactGeo, contactMat);
    contactMesh.position.set(0, -0.345, 0);
    this.bookGroup.add(contactMesh);
    this._stageDisposables.push(contactTex, contactGeo, contactMat);

    // Hardcover linen binding peeking around outer border
    const coverGeo = new THREE.BoxGeometry(BOOK_WIDTH + 0.85, 0.12, BOOK_DEPTH + 0.85);
    const coverMat = new THREE.MeshStandardMaterial({
      color: 0x7A5842,
      roughness: 0.91,
      metalness: 0.0,
    });
    const coverMesh = new THREE.Mesh(coverGeo, coverMat);
    coverMesh.position.set(0, -0.28, 0);
    coverMesh.receiveShadow = true;
    coverMesh.castShadow = true;
    this.bookGroup.add(coverMesh);
    this._stageDisposables.push(coverGeo, coverMat);

    // Central stitched spine strip
    const spineGeo = new THREE.BoxGeometry(0.76, 0.14, BOOK_DEPTH + 0.92);
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x654633,
      roughness: 0.92,
      metalness: 0.0,
    });
    const spineMesh = new THREE.Mesh(spineGeo, spineMat);
    spineMesh.position.set(0, -0.27, 0);
    spineMesh.receiveShadow = true;
    this.bookGroup.add(spineMesh);
    this._stageDisposables.push(spineGeo, spineMat);

    // Thick left & right stacked cream page blocks with striated leaf edges
    const edgeTex = this._createPageEdgeTexture();
    const edgeMat = new THREE.MeshStandardMaterial({
      map: edgeTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const blockTopMat = new THREE.MeshStandardMaterial({
      color: 0xE3D5BC,
      roughness: 0.94,
      metalness: 0.0,
    });
    // Box material order: +X, -X, +Y, -Y, +Z, -Z
    const blockMats = [edgeMat, edgeMat, blockTopMat, blockTopMat, edgeMat, edgeMat];

    const halfBlockW = (BOOK_WIDTH - 0.06) * 0.5;
    const blockGeo = new THREE.BoxGeometry(halfBlockW, 0.212, BOOK_DEPTH);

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

    // Subtle recessed spine bridge inside the central gutter
    const gutterGeo = new THREE.BoxGeometry(0.08, 0.19, BOOK_DEPTH - 0.02);
    const gutterMat = new THREE.MeshStandardMaterial({
      color: 0xC8B79A,
      roughness: 0.95,
      metalness: 0.0,
    });
    const gutterMesh = new THREE.Mesh(gutterGeo, gutterMat);
    gutterMesh.position.set(0, -0.125, 0);
    gutterMesh.receiveShadow = true;
    this.bookGroup.add(gutterMesh);

    this._stageDisposables.push(edgeTex, edgeMat, blockTopMat, blockGeo, gutterGeo, gutterMat);

    // Top printed open book spread: flat at y = -0.004 under the 18x18 tiles,
    // gentle page-curl at outer left/right margins (|x| > 9.05), subtle spine AO vertex color.
    const pageTex = atlasPageTexture || this._createFallbackAtlasTexture();
    if (!atlasPageTexture) {
      this._stageDisposables.push(pageTex);
    }
    pageTex.wrapS = THREE.RepeatWrapping;
    pageTex.wrapT = THREE.RepeatWrapping;
    pageTex.colorSpace = THREE.SRGBColorSpace;
    pageTex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy?.() || 1);

    const worldSpan = this.tileSize * ATLAS_GRID_CELLS;
    pageTex.repeat.set(BOOK_WIDTH / worldSpan, BOOK_DEPTH / worldSpan);
    this._atlasPageTexture = pageTex;

    const spreadGeo = this._createBookSpreadGeometry(BOOK_WIDTH, BOOK_DEPTH);
    const spreadMat = new THREE.MeshStandardMaterial({
      map: pageTex,
      roughness: 0.93,
      metalness: 0.0,
      vertexColors: true,
    });
    const spreadMesh = new THREE.Mesh(spreadGeo, spreadMat);
    spreadMesh.receiveShadow = true;
    this.bookGroup.add(spreadMesh);
    this._stageDisposables.push(spreadGeo, spreadMat);

    this._syncStageUVs();
  }

  _createBookSpreadGeometry(width, depth) {
    const geo = new THREE.PlaneGeometry(width, depth, 64, 4);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const halfW = width * 0.5;
    const flatLimit = 7.4; // Outer margin curls gently outside the 7x7 popped terrain

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const ax = Math.abs(x);

      let y = -0.004;
      if (ax > flatLimit) {
        const t = Math.min(1, (ax - flatLimit) / (halfW - flatLimit));
        y += 0.045 * t * t;
      }
      pos.setY(i, y);

      // Spine gutter crease shadow near x = 0 & soft outer paper rim shading
      let shade = 1.0;
      if (ax < 0.72) {
        const g = ax / 0.72;
        shade = 0.78 + 0.22 * (g * g * (3 - 2 * g));
      } else if (ax > halfW - 0.35) {
        const e = (ax - (halfW - 0.35)) / 0.35;
        shade = 1.0 - 0.05 * e;
      }

      const idx = i * 3;
      colors[idx] = shade;
      colors[idx + 1] = shade * 0.995;
      colors[idx + 2] = shade * 0.985;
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

    ctx.fillStyle = '#9C8368';
    ctx.fillRect(0, 0, 256, 256);

    // Soft organic walnut/linen desk grain streaks
    for (let y = 0; y < 256; y += 2) {
      const n = Math.sin(y * 0.18) * 6 + Math.cos(y * 0.07) * 4;
      const alpha = 0.04 + 0.025 * Math.sin(y * 0.31);
      ctx.fillStyle = n > 0 ? `rgba(74, 54, 38, ${alpha})` : `rgba(218, 198, 170, ${alpha})`;
      ctx.fillRect(0, y, 256, 2);
    }

    // Subtle linen cross-weave
    ctx.fillStyle = 'rgba(65, 48, 34, 0.03)';
    for (let x = 0; x < 256; x += 4) {
      ctx.fillRect(x, 0, 1, 256);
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
    grad.addColorStop(0.0, 'rgba(38, 26, 16, 0.9)');
    grad.addColorStop(0.72, 'rgba(38, 26, 16, 0.45)');
    grad.addColorStop(1.0, 'rgba(38, 26, 16, 0.0)');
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

    ctx.fillStyle = '#E3D5BC';
    ctx.fillRect(0, 0, 128, 64);

    for (let y = 0; y < 64; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? '#D6C5A7' : '#EAE0CA';
      ctx.fillRect(0, y, 128, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(6, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _createFallbackAtlasTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#EFE3CA';
    ctx.fillRect(0, 0, 512, 512);

    // 4x4 cartographic grid matching tex_atlas_printed_page
    ctx.strokeStyle = 'rgba(138, 118, 92, 0.38)';
    ctx.lineWidth = 1.5;
    const step = 512 / ATLAS_GRID_CELLS;
    for (let i = 0; i <= ATLAS_GRID_CELLS; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }

    // Subtle diagonal fold guidelines
    ctx.strokeStyle = 'rgba(138, 118, 92, 0.16)';
    ctx.setLineDash([6, 6]);
    for (let i = 0; i < ATLAS_GRID_CELLS; i++) {
      for (let j = 0; j < ATLAS_GRID_CELLS; j++) {
        const x = i * step;
        const y = j * step;
        ctx.strokeRect(x + 8, y + 8, step - 16, step - 16);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }

  _syncStageUVs() {
    if (!this.bookGroup) return;

    const cx = this.bookGroup.position.x;
    const cz = this.bookGroup.position.z;

    if (this._atlasPageTexture) {
      const worldSpan = this.tileSize * ATLAS_GRID_CELLS;
      const rx = this._atlasPageTexture.repeat.x;
      const ry = this._atlasPageTexture.repeat.y;
      // Align 4x4 printed grid lines with world tile seams at ±1, ±3, ...
      const rawU = cx / worldSpan + 0.125 - 0.5 * rx;
      const rawV = -cz / worldSpan + 0.125 - 0.5 * ry;
      this._atlasPageTexture.offset.x = ((rawU % 1) + 1) % 1;
      this._atlasPageTexture.offset.y = ((rawV % 1) + 1) % 1;
    }

    if (this._deskMesh && this._deskTexture) {
      this._deskMesh.position.x = cx;
      this._deskMesh.position.z = cz;
      const deskSpan = 110 / this._deskTexture.repeat.x;
      const du = cx / deskSpan;
      const dv = -cz / deskSpan;
      this._deskTexture.offset.x = ((du % 1) + 1) % 1;
      this._deskTexture.offset.y = ((dv % 1) + 1) % 1;
    }
  }

  _updateBookAndLights(targetPos, dt) {
    // 1. Snap key shadow target to texel grid in directional light space (prevents shimmer)
    const rx = targetPos.dot(this._lightRight);
    const ry = targetPos.dot(this._lightUp);
    const rz = targetPos.dot(this._lightDir);

    const ts = this._shadowTexelSize;
    const rxSnap = Math.round(rx / ts) * ts;
    const rySnap = Math.round(ry / ts) * ts;

    this._snappedLightTarget
      .copy(this._lightRight)
      .multiplyScalar(rxSnap)
      .addScaledVector(this._lightUp, rySnap)
      .addScaledVector(this._lightDir, rz);

    this.keyLight.target.position.copy(this._snappedLightTarget);
    this.keyLight.position.copy(this._snappedLightTarget).add(this._keyOffset);
    this.keyLight.target.updateMatrixWorld();

    // Keep cool rim fill light centered around traveler
    this.fillLight.target.position.copy(this._smoothTarget);
    this.fillLight.position.copy(this._smoothTarget).add(this._fillOffset);
    this.fillLight.target.updateMatrixWorld();

    // 2. Smoothly center open book spread under the active 9x9 tile grid
    if (this.bookGroup) {
      const snapX = Math.round(targetPos.x / this.tileSize) * this.tileSize;
      const snapZ = Math.round(targetPos.z / this.tileSize) * this.tileSize;

      if (!this._cameraInitialized) {
        this.bookGroup.position.set(snapX, 0, snapZ);
      } else {
        const bookAlpha = 1 - Math.exp(-7.5 * dt);
        this.bookGroup.position.x += (snapX - this.bookGroup.position.x) * bookAlpha;
        this.bookGroup.position.z += (snapZ - this.bookGroup.position.z) * bookAlpha;
      }
      this._syncStageUVs();
    }
  }

  /**
   * Smoothly follows targetPos with miniature camera, texel-snapped key light, and scrolling book spread.
   * @param {THREE.Vector3|{x:number,y?:number,z:number}} targetPos
   * @param {number} dt Delta time in seconds
   */
  updateCamera(targetPos, dt = 0.016) {
    if (!targetPos) return;

    const safeDt = Math.min(Math.max(dt, 0.0001), 0.1);
    this._targetVec.set(targetPos.x, targetPos.y ?? 0, targetPos.z);

    if (!this._cameraInitialized) {
      this._smoothTarget.copy(this._targetVec);
      this._updateBookAndLights(this._targetVec, safeDt);
      this._cameraInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-5.5 * safeDt);
      this._smoothTarget.lerp(this._targetVec, alpha);
      this._updateBookAndLights(this._targetVec, safeDt);
    }

    this.camera.position.copy(this._smoothTarget).add(this._cameraOffset);
    this._lookAtPos.copy(this._smoothTarget).add(this._lookOffset);
    this.camera.lookAt(this._lookAtPos);
  }

  /**
   * Renders the scene through the Tilt-Shift post-processor (or directly if disabled).
   */
  render() {
    if (this.tiltShiftEnabled) {
      this.tiltShift.render(this.scene, this.camera);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  /**
   * Toggles Tilt-Shift Depth-of-Field for A/B debug comparison.
   * @param {boolean} enabled
   */
  setTiltShiftEnabled(enabled) {
    this.tiltShiftEnabled = Boolean(enabled);
  }

  /**
   * Raycasts screen NDC coordinates onto the horizontal ground plane (y = 0).
   * @param {number} ndcX Normalized device X in [-1, 1]
   * @param {number} ndcY Normalized device Y in [-1, 1]
   * @returns {THREE.Vector3|null}
   */
  getGroundRaycast(ndcX, ndcY) {
    this._ndc.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._ndc, this.camera);
    const hit = new THREE.Vector3();
    return this._raycaster.ray.intersectPlane(this._groundPlane, hit);
  }

  /**
   * Handles container / window resize for camera, WebGLRenderer, and TiltShift targets.
   */
  resize() {
    const { width, height } = this._measureContainer();
    const pr = width > 1920 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.25);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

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
    this._deskMesh = null;
    this._deskTexture = null;
    this._atlasPageTexture = null;

    for (let i = 0; i < this._stageDisposables.length; i++) {
      this._stageDisposables[i].dispose();
    }
    this._stageDisposables.length = 0;
  }

  /**
   * Cleans up event listeners, post-processing targets, stage meshes, and WebGLRenderer.
   */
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
