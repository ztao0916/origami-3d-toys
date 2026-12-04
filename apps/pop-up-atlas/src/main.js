import * as THREE from 'three';
import { WFCWorld, TILE_SIZE } from './world/wfc.js';
import { TileManager } from './world/TileManager.js';
import { TravelerController } from './player/TravelerController.js';
import { StageRenderer } from './render/StageRenderer.js';
import { PaperAudio } from './audio/PaperAudio.js';
import { HudOverlay } from './ui/HudOverlay.js';

function loadTexture(loader, url, { srgb = false, repeat = 1 } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

async function boot() {
  const appEl = document.getElementById('app');
  const stage = new StageRenderer(appEl);
  const wfc = new WFCWorld(1337);
  const audio = new PaperAudio();

  const texLoader = new THREE.TextureLoader();
  const [albedo, normal, roughness, atlasPage] = await Promise.all([
    loadTexture(texLoader, '/assets/textures/tex_cardstock_fiber_albedo.png', { srgb: true, repeat: 3 }),
    loadTexture(texLoader, '/assets/textures/tex_cardstock_fiber_normal.png', { srgb: false, repeat: 3 }),
    loadTexture(texLoader, '/assets/textures/tex_cardstock_fiber_roughness.png', { srgb: false, repeat: 3 }),
    loadTexture(texLoader, '/assets/textures/tex_atlas_printed_page_512.jpg', { srgb: true, repeat: 1 }),
  ]);

  stage.buildBookStage(atlasPage);

  const cardstockTextures = { albedo, normal, roughness, atlasPage };
  const tileManager = new TileManager(stage.scene, wfc, (evt) => {
    const travPos = traveler.getPosition();
    const pan = THREE.MathUtils.clamp(((evt.gx * TILE_SIZE) - travPos.x) / 6.0, -0.65, 0.65);
    const dist = Math.hypot((evt.gx * TILE_SIZE) - travPos.x, (evt.gz * TILE_SIZE) - travPos.z);
    audio.playFold({
      kind: evt.kind,
      elementCount: evt.elementCount,
      distance: dist,
      pan,
    });
  });

  const traveler = new TravelerController(stage.scene, wfc, () => {
    const pos = traveler.getPosition();
    const gx = Math.round(pos.x / TILE_SIZE);
    const gz = Math.round(pos.z / TILE_SIZE);
    const meta = wfc.getTileAt(gx, gz);
    audio.playStep(meta?.type === 'Tile_Bridge');
  });

  await Promise.all([
    tileManager.loadAssets(cardstockTextures),
    traveler.loadAsset(cardstockTextures),
  ]);

  // Spawn traveler right on the starting path looking toward the bridge & cottage
  traveler.setPosition(0, 0.35);
  tileManager.update(traveler.getPosition(), 0.016);
  stage.updateCamera(traveler.getPosition(), 0.016);

  const hud = new HudOverlay(appEl, {
    onToggleMute: () => {
      audio.unlock();
      const next = !audio.isMuted();
      audio.setMuted(next);
      return next;
    },
    onNewSeed: () => {
      audio.unlock();
      const newSeed = Math.floor(Math.random() * 900000) + 1000;
      tileManager.resetWorld(newSeed);
      traveler.setPosition(0, 0.35);
      tileManager.update(traveler.getPosition(), 0.016);
    },
  });

  // Unlock Web Audio on first user interaction
  const unlockOnce = () => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  // Click-to-move on ground plane
  let pointerDownPos = null;
  stage.renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });
  stage.renderer.domElement.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || !pointerDownPos) return;
    const dx = e.clientX - pointerDownPos.x;
    const dy = e.clientY - pointerDownPos.y;
    pointerDownPos = null;
    if (dx * dx + dy * dy > 64) return;
    const rect = stage.renderer.domElement.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    const hit = stage.getGroundRaycast(ndcX, ndcY);
    if (hit) {
      traveler.setClickTarget(hit);
    }
  });

  // Automated walkthrough support using walkable sub-grid BFS over WFC
  let demoWaypoints = null;
  let demoIndex = 0;

  function buildWalkableDemoTour(startPos, stepCount = 34) {
    const cell = 1.0; // 1.0m sub-grid ensures safe paths across 2.0m tiles & bridges
    const keyOf = (ix, iz) => `${ix},${iz}`;
    const startIx = Math.round(startPos.x / cell);
    const startIz = Math.round(startPos.z / cell);
    const visited = new Set([keyOf(startIx, startIz)]);
    const path = [];
    let cx = startIx;
    let cz = startIz;
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    for (let s = 0; s < stepCount; s++) {
      wfc.ensureWindow(Math.round((cx * cell) / TILE_SIZE), Math.round((cz * cell) / TILE_SIZE), 4);
      let chosen = null;
      // Prefer forward/north-east unvisited walkable steps, especially bridges & paths
      const scored = [];
      for (const [dx, dz] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        const wx = nx * cell;
        const wz = nz * cell;
        if (!wfc.isPositionWalkable(wx, wz)) continue;
        // Also check midpoint so we never jump across thin river channels
        if (!wfc.isPositionWalkable((cx + dx * 0.5) * cell, (cz + dz * 0.5) * cell)) continue;
        const k = keyOf(nx, nz);
        const tile = wfc.getTileAt(Math.round(wx / TILE_SIZE), Math.round(wz / TILE_SIZE));
        let score = visited.has(k) ? -10 : 10;
        if (tile?.type === 'Tile_Bridge') score += 8;
        else if (tile?.type?.startsWith('Tile_Path')) score += 4;
        if (dz < 0) score += 2.5;
        if (dx > 0) score += 1.5;
        scored.push({ nx, nz, wx, wz, score });
      }
      scored.sort((a, b) => b.score - a.score);
      chosen = scored[0] || null;
      if (!chosen) break;
      cx = chosen.nx;
      cz = chosen.nz;
      visited.add(keyOf(cx, cz));
      path.push(new THREE.Vector3(chosen.wx, 0, chosen.wz));
    }
    return path;
  }

  let lastTime = performance.now();
  let fpsFrames = 0;
  let fpsAccum = 0;
  let currentFps = 60;
  let avgFrameMs = 16.6;
  const frameWindow = [];

  function tick(now) {
    requestAnimationFrame(tick);
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);

    if (demoWaypoints && demoIndex < demoWaypoints.length) {
      const target = demoWaypoints[demoIndex];
      const pos = traveler.getPosition();
      const dist = Math.hypot(target.x - pos.x, target.z - pos.z);
      if (dist < 0.25) {
        demoIndex += 1;
        if (demoIndex < demoWaypoints.length) {
          traveler.setClickTarget(demoWaypoints[demoIndex]);
        } else {
          demoWaypoints = null;
        }
      }
    }

    const t0 = performance.now();
    traveler.update(dt);
    const tPos = traveler.getPosition();
    tileManager.update(tPos, dt);
    stage.updateCamera(tPos, dt);
    stage.render();
    const frameWorkMs = performance.now() - t0;

    frameWindow.push(frameWorkMs);
    if (frameWindow.length > 120) frameWindow.shift();
    fpsFrames += 1;
    fpsAccum += rawDt;
    if (fpsAccum >= 0.4) {
      currentFps = fpsFrames / fpsAccum;
      avgFrameMs = frameWindow.reduce((a, b) => a + b, 0) / frameWindow.length;
      hud.updateMetrics({
        fps: currentFps,
        foldedCount: tileManager.getFoldedCount(),
        avgWorkMs: avgFrameMs,
      });
      fpsFrames = 0;
      fpsAccum = 0;
    }
  }

  requestAnimationFrame(tick);

  window.__POPUP_ATLAS__ = {
    stage,
    wfc,
    tileManager,
    traveler,
    audio,
    hud,
    getStats: () => ({
      fps: Number(currentFps.toFixed(1)),
      avgFrameMs: Number(avgFrameMs.toFixed(2)),
      activeTiles: tileManager.getActiveTileCount(),
      foldedTiles: tileManager.getFoldedCount(),
      travelerPos: traveler.getPosition().toArray().map((v) => Number(v.toFixed(2))),
      audio: audio.getStats(),
    }),
    setTiltShiftEnabled: (v) => stage.setTiltShiftEnabled(v),
    setHudVisible: (v) => hud.setVisible(v),
    startDemoWalk: (waypoints) => {
      demoWaypoints = waypoints || buildWalkableDemoTour(traveler.getPosition(), 38);
      demoIndex = 0;
      if (demoWaypoints.length > 0) {
        traveler.setClickTarget(demoWaypoints[0]);
      }
    },
    async recordDemoVideo(durationMs = 30500) {
      await audio.unlock();
      const canvasStream = stage.renderer.domElement.captureStream(30);
      const audioStream = audio.getCaptureStream();
      const tracks = [...canvasStream.getVideoTracks()];
      if (audioStream) {
        tracks.push(...audioStream.getAudioTracks());
      }
      const combined = new MediaStream(tracks);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const chunks = [];
      const recorder = new MediaRecorder(combined, {
        mimeType,
        videoBitsPerSecond: 6_000_000,
      });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      const donePromise = new Promise((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: mimeType });
          resolve(blob);
        };
      });
      recorder.start(250);
      window.__POPUP_ATLAS__.startDemoWalk();
      setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, durationMs);
      const blob = await donePromise;
      const arr = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < arr.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    },
  };
}

boot().catch((err) => {
  console.error('Pop-up Atlas boot failed:', err);
});
