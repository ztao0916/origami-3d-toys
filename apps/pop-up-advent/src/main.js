import * as THREE from 'three';
import { TILE_SIZE, ADVENT_DAYS, FEATURED_TODAY_DAY } from './world/AdventGrid.js';
import { AdventTileManager } from './world/AdventTileManager.js';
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
  const audio = new PaperAudio();

  const texLoader = new THREE.TextureLoader();
  const [albedo, normal, roughness] = await Promise.all([
    loadTexture(texLoader, './assets/textures/tex_cardstock_fiber_albedo.png', { srgb: true, repeat: 2 }),
    loadTexture(texLoader, './assets/textures/tex_cardstock_fiber_normal.png', { srgb: false, repeat: 2 }),
    loadTexture(texLoader, './assets/textures/tex_cardstock_fiber_roughness.png', { srgb: false, repeat: 2 }),
  ]);

  const cardstockTextures = { albedo, normal, roughness };
  stage.buildBookStage(cardstockTextures);

  let hud = null;

  const tileManager = new AdventTileManager(stage.scene, {
    onFoldEvent: (evt) => {
      const travPos = traveler.getPosition();
      const pan = THREE.MathUtils.clamp(((evt.gx * TILE_SIZE) - travPos.x) / 6.0, -0.65, 0.65);
      const dist = Math.hypot((evt.gx * TILE_SIZE) - travPos.x, (evt.gz * TILE_SIZE) - travPos.z);
      audio.playFold({
        kind: evt.kind,
        day: evt.day,
        elementCount: evt.elementCount,
        distance: dist,
        pan,
      });
    },
    onDayOpened: ({ day, meta, silentNote }) => {
      stage.setLitDays(tileManager.openedDays);
      hud?.setProgress(tileManager.getOpenedCount(), 25);
      hud?.setTodayOpened(tileManager.openedDays.has(FEATURED_TODAY_DAY));

      if (!silentNote) {
        hud?.showNoteCard({
          eyebrow: day === FEATURED_TODAY_DAY ? `Dec ${day} · Today’s Pop-up` : `Dec ${day}`,
          title: meta.title,
          body: meta.note,
        });
      }
    },
    onDayPoked: ({ day, meta }) => {
      const travPos = traveler.getPosition();
      const pan = THREE.MathUtils.clamp((meta.worldX - travPos.x) / 6.0, -0.65, 0.65);
      audio.playPokeChime(day, pan);
      hud?.showNoteCard({
        eyebrow: `Dec ${day} · Interactive Pop-up`,
        title: meta.title,
        body: meta.note,
      }, 4800);
    },
    onSealedTap: ({ day, meta }) => {
      const dayMeta = ADVENT_DAYS[day - 1];
      const travPos = traveler.getPosition();
      const pan = dayMeta
        ? THREE.MathUtils.clamp((dayMeta.worldX - travPos.x) / 6.0, -0.65, 0.65)
        : 0;
      audio.playSealedTap(pan);
      hud?.showNoteCard({
        eyebrow: `Dec ${day} · Sealed`,
        title: 'Coming Soon',
        body: meta.note,
      }, 3200);
    },
    onBellCollected: ({ label, count, total }) => {
      audio.playBellPickup(0);
      hud?.setBellCount(count, total);
      hud?.showNoteCard({
        eyebrow: `Golden Bell Found (${count}/${total})`,
        title: label,
        body:
          count >= total
            ? 'You found all 3 golden bells across the snow page! Merry Christmas!'
            : `Keep wandering with the red-hat traveler to find ${total - count} more bell${total - count > 1 ? 's' : ''}.`,
      }, 4500);
    },
  });

  const traveler = new TravelerController(stage.scene, () => {
    audio.playStep();
  });

  await Promise.all([
    tileManager.loadAssets(cardstockTextures),
    traveler.loadAsset(cardstockTextures),
  ]);

  stage.setLitDays(tileManager.openedDays);
  traveler.setPosition(0.0, -1.0);
  stage.updateCamera(traveler.getPosition(), 0.016);

  hud = new HudOverlay(appEl, {
    onToggleView: () => {
      audio.unlock();
      const nextMode = stage.getViewMode() === 'overview' ? 'follow' : 'overview';
      return stage.setViewMode(nextMode);
    },
    onToggleMute: () => {
      audio.unlock();
      const next = !audio.isMuted();
      audio.setMuted(next);
      return next;
    },
    onReset: () => {
      audio.unlock();
      tileManager.resetProgress();
      stage.setLitDays(tileManager.openedDays);
      traveler.setPosition(0.0, -1.0);
      hud.setProgress(0, 25);
      hud.setBellCount(0, tileManager.getTotalBellCount());
      hud.setTodayOpened(false);
      hud.hideNoteCard();
    },
  });
  hud.setViewMode(stage.getViewMode());
  hud.setProgress(tileManager.getOpenedCount(), 25);
  hud.setBellCount(tileManager.getCollectedBellCount(), tileManager.getTotalBellCount());
  hud.setTodayOpened(tileManager.openedDays.has(FEATURED_TODAY_DAY));

  const unlockOnce = () => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  // Orbit drag + two-finger pinch zoom + single-finger/mouse Raycaster tap
  const domEl = stage.renderer.domElement;
  const activePointers = new Map();
  let gestureState = {
    isTapCandidate: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastPinchDist: null,
    dragged: false,
  };

  function getPinchDistance() {
    const pts = Array.from(activePointers.values());
    if (pts.length < 2) return null;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  domEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    audio.unlock();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1) {
      gestureState = {
        isTapCandidate: e.pointerType !== 'mouse' || e.button === 0,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        lastPinchDist: null,
        dragged: false,
      };
    } else if (activePointers.size === 2) {
      gestureState.isTapCandidate = false;
      gestureState.dragged = true;
      gestureState.lastPinchDist = getPinchDistance();
    }
  });

  domEl.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      const dist = getPinchDistance();
      if (dist && gestureState.lastPinchDist && dist > 8) {
        const ratio = gestureState.lastPinchDist / dist;
        stage.zoomBy(ratio);
      }
      gestureState.lastPinchDist = dist;
      gestureState.isTapCandidate = false;
      return;
    }

    if (activePointers.size === 1) {
      const dx = e.clientX - gestureState.lastX;
      const dy = e.clientY - gestureState.lastY;
      gestureState.lastX = e.clientX;
      gestureState.lastY = e.clientY;

      const totalDistSq =
        (e.clientX - gestureState.startX) ** 2 + (e.clientY - gestureState.startY) ** 2;
      if (totalDistSq > 100) {
        gestureState.isTapCandidate = false;
        gestureState.dragged = true;
      }

      if (gestureState.dragged) {
        stage.orbitBy(-dx * 0.006, dy * 0.005);
      }
    }
  });

  function handlePointerEnd(e) {
    if (!activePointers.has(e.pointerId)) return;
    const wasSingleTap =
      activePointers.size === 1 && gestureState.isTapCandidate && !gestureState.dragged;
    activePointers.delete(e.pointerId);

    if (activePointers.size < 2) {
      gestureState.lastPinchDist = null;
    }

    if (!wasSingleTap) return;

    const rect = domEl.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    const picked = stage.pickCellOrGround(ndcX, ndcY, tileManager.getHitMeshes());
    if (!picked) return;

    if (picked.day !== null) {
      tileManager.triggerDay(picked.day, { source: 'click' });
      const meta = ADVENT_DAYS[picked.day - 1];
      if (meta) {
        traveler.setClickTarget({ x: meta.worldX, z: meta.worldZ });
      }
    } else if (picked.point) {
      traveler.setClickTarget(picked.point);
    }
  }

  domEl.addEventListener('pointerup', handlePointerEnd);
  domEl.addEventListener('pointercancel', handlePointerEnd);
  domEl.addEventListener('contextmenu', (e) => e.preventDefault());

  domEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = 1 + Math.max(-0.25, Math.min(0.25, e.deltaY * 0.0012));
      stage.zoomBy(factor);
    },
    { passive: false }
  );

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

    const t0 = performance.now();
    traveler.update(dt);
    const tPos = traveler.getPosition();
    tileManager.checkTravelerInteractions(tPos);
    tileManager.update(dt);
    stage.updateSnow(dt);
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

  let activeAudioRecorder = null;
  let activeAudioChunks = [];
  let activeAudioMime = 'audio/webm';

  window.__POPUP_ADVENT__ = {
    stage,
    tileManager,
    traveler,
    audio,
    hud,
    projectWorldToScreen: (wx, wz, wy = 0.1) => {
      const vec = new THREE.Vector3(wx, wy, wz);
      vec.project(stage.camera);
      const rect = stage.renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + (vec.x * 0.5 + 0.5) * rect.width,
        y: rect.top + (-vec.y * 0.5 + 0.5) * rect.height,
      };
    },
    async startAudioCapture() {
      await audio.unlock();
      const stream = audio.getCaptureStream();
      if (!stream || typeof MediaRecorder === 'undefined') return false;
      activeAudioChunks = [];
      activeAudioMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      activeAudioRecorder = new MediaRecorder(stream, { mimeType: activeAudioMime });
      activeAudioRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) activeAudioChunks.push(ev.data);
      };
      activeAudioRecorder.start(100);
      return true;
    },
    async stopAudioCapture() {
      if (!activeAudioRecorder || activeAudioRecorder.state === 'inactive') return null;
      const rec = activeAudioRecorder;
      const done = new Promise((resolve) => {
        rec.onstop = () => resolve(new Blob(activeAudioChunks, { type: activeAudioMime }));
      });
      rec.stop();
      const blob = await done;
      const arr = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < arr.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    },
    getStats: () => ({
      fps: Number(currentFps.toFixed(1)),
      avgFrameMs: Number(avgFrameMs.toFixed(2)),
      viewMode: stage.getViewMode(),
      openedDays: Array.from(tileManager.openedDays).sort((a, b) => a - b),
      collectedBells: Array.from(tileManager.collectedBells).sort((a, b) => a - b),
      foldedCount: tileManager.getFoldedCount(),
      travelerPos: traveler.getPosition().toArray().map((v) => Number(v.toFixed(2))),
      audio: audio.getStats(),
    }),
  };
}

boot().catch((err) => {
  console.error('Pop-up Advent boot failed:', err);
});
