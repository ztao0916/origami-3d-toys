import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const CHRISTMAS_PALETTE = {
  snowPaper: 0xf5f0e6,
  snowWarm: 0xebe3d4,
  pineDark: 0x244a35,
  pineGreen: 0x2c553e,
  christmasRed: 0xb8332a,
  goldWarm: 0xffd27a,
  goldFoil: 0xe5b44b,
  paperEdge: 0xede1cb,
};

export function createSharedMaterials(textures = {}) {
  const makeMat = (opts) => {
    const mat = new THREE.MeshStandardMaterial({
      metalness: opts.metalness ?? 0.0,
      roughness: opts.roughness ?? 0.93,
      color: opts.color,
      map: opts.noAlbedo ? null : (textures.albedo || null),
      normalMap: textures.normal || null,
      roughnessMap: textures.roughness || null,
      emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
    if (mat.normalMap) {
      mat.normalScale.set(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0);
    }
    if ('envMapIntensity' in mat) {
      mat.envMapIntensity = 0.35;
    }
    return mat;
  };

  return {
    snow: makeMat({ color: CHRISTMAS_PALETTE.snowPaper, roughness: 0.94 }),
    snowWarm: makeMat({ color: CHRISTMAS_PALETTE.snowWarm, roughness: 0.95 }),
    red: makeMat({ color: CHRISTMAS_PALETTE.christmasRed, roughness: 0.91 }),
    goldFoil: makeMat({
      color: CHRISTMAS_PALETTE.goldFoil,
      roughness: 0.45,
      metalness: 0.25,
      normalScale: 0.35,
    }),
    lanternGlow: makeMat({
      color: CHRISTMAS_PALETTE.goldWarm,
      emissive: 0xffae3d,
      emissiveIntensity: 1.9,
      roughness: 0.65,
      noAlbedo: true,
      normalScale: 0.2,
    }),
    paperEdge: makeMat({
      color: CHRISTMAS_PALETTE.paperEdge,
      roughness: 0.95,
      noAlbedo: true,
      normalScale: 0.4,
    }),
  };
}

function upgradeGltfMaterial(mat, hasVertexColor, textures, perDayGlowMat) {
  if (!mat) return mat;
  const name = mat.name || '';

  if (name === 'Mat_LanternGlow') {
    return perDayGlowMat;
  }

  const upgraded = mat.clone();
  upgraded.vertexColors = hasVertexColor;
  if ('envMapIntensity' in upgraded) {
    upgraded.envMapIntensity = 0.35;
  }

  if (name === 'Mat_GoldFoil' || name === 'Mat_CopperPaper') {
    upgraded.metalness = 0.2;
    upgraded.roughness = 0.52;
  } else if (name === 'Mat_IcePond') {
    upgraded.metalness = 0.08;
    upgraded.roughness = 0.24;
    if ('envMapIntensity' in upgraded) {
      upgraded.envMapIntensity = 0.85;
    }
  } else {
    upgraded.metalness = 0.0;
    upgraded.roughness = Math.max(0.9, typeof upgraded.roughness === 'number' ? upgraded.roughness : 0.93);
  }

  if (textures?.normal) {
    upgraded.normalMap = textures.normal;
    if (upgraded.normalScale) {
      const ns = name === 'Mat_PaperEdge' ? 0.55 : name === 'Mat_IcePond' ? 0.22 : 1.25;
      upgraded.normalScale.set(ns, ns);
    }
  }
  if (textures?.roughness && name !== 'Mat_IcePond') {
    upgraded.roughnessMap = textures.roughness;
  }
  if (textures?.albedo && name !== 'Mat_PaperEdge' && name !== 'Mat_IcePond') {
    upgraded.map = textures.albedo;
  }
  if (name === 'Mat_PaperEdge') {
    upgraded.color.setHex(CHRISTMAS_PALETTE.paperEdge);
  }

  upgraded.needsUpdate = true;
  return upgraded;
}

export async function loadDayModelTemplates(cardstockTextures = {}) {
  const loader = new GLTFLoader();
  const templates = new Map();
  const glowMaterials = new Map();

  const days = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  await Promise.all(
    days.map(async (day) => {
      const gltf = await loader.loadAsync(`./assets/models/advent_day${day}.glb`);
      const modelRoot = gltf.scene;

      const glowMat = new THREE.MeshStandardMaterial({
        name: `Mat_LanternGlow_Day${day}`,
        color: CHRISTMAS_PALETTE.goldWarm,
        emissive: new THREE.Color(0xffae3d),
        emissiveIntensity: 1.9,
        roughness: 0.68,
        metalness: 0.0,
      });
      glowMaterials.set(day, glowMat);

      const matCache = new Map();
      modelRoot.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        const hasVCol = Boolean(child.geometry?.hasAttribute('color'));

        const mapOne = (src) => {
          if (!src) return src;
          const key = `${src.uuid}:${hasVCol ? 1 : 0}`;
          if (matCache.has(key)) return matCache.get(key);
          const up = upgradeGltfMaterial(src, hasVCol, cardstockTextures, glowMat);
          matCache.set(key, up);
          return up;
        };

        if (Array.isArray(child.material)) {
          child.material = child.material.map(mapOne);
        } else {
          child.material = mapOne(child.material);
        }
      });

      templates.set(day, modelRoot);
    })
  );

  return { templates, glowMaterials };
}

function createCoverTexture(dayMeta) {
  const { day, implemented, isToday } = dayMeta;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = isToday ? '#FFF7E8' : implemented ? '#F5EFE3' : '#EBE4D6';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 420; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90,72,54,0.035)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = isToday ? '#E5A93B' : implemented ? '#B8332A' : '#2C553E';
  ctx.lineWidth = isToday ? 6 : 4;
  ctx.strokeRect(14, 14, 228, 228);

  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = implemented ? 'rgba(184, 51, 42, 0.5)' : 'rgba(44, 85, 62, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 208, 208);
  ctx.restore();

  // Top fold crease hint
  ctx.strokeStyle = 'rgba(72, 56, 40, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 8);
  ctx.lineTo(238, 8);
  ctx.stroke();

  if (!implemented) {
    ctx.fillStyle = 'rgba(184, 51, 42, 0.14)';
    ctx.fillRect(118, 16, 20, 224);
    ctx.fillRect(16, 118, 224, 20);
  }

  ctx.beginPath();
  ctx.arc(128, 126, 58, 0, Math.PI * 2);
  ctx.fillStyle = implemented ? '#B8332A' : '#2C553E';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#E5B44B';
  ctx.stroke();

  ctx.fillStyle = '#FFF9EE';
  ctx.font = '700 62px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(day), 128, 130);

  ctx.fillStyle = isToday ? '#B8332A' : implemented ? '#2C553E' : 'rgba(44, 85, 62, 0.65)';
  ctx.font = '700 18px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(isToday ? '★ TODAY · TAP ★' : implemented ? 'OPEN' : 'SEALED', 128, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildCoverFlap(dayMeta, mats) {
  const hingeCover = new THREE.Group();
  hingeCover.name = 'Hinge_Cover';
  hingeCover.position.set(0, 0.032, -0.85);

  const tex = createCoverTexture(dayMeta);
  const topMat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: mats.snow.normalMap,
    roughnessMap: mats.snow.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  });
  topMat.normalScale.set(0.65, 0.65);

  const flapGeo = new THREE.BoxGeometry(1.70, 0.032, 1.70);
  flapGeo.translate(0, 0.016, 0.85);
  const flapMesh = new THREE.Mesh(flapGeo, [
    mats.paperEdge,
    mats.paperEdge,
    topMat,
    mats.snowWarm,
    mats.paperEdge,
    mats.paperEdge,
  ]);
  flapMesh.castShadow = true;
  flapMesh.receiveShadow = true;
  hingeCover.add(flapMesh);

  const tabGeo = new THREE.BoxGeometry(0.28, 0.022, 0.14);
  tabGeo.translate(0, 0.011, 0);
  const tab = new THREE.Mesh(tabGeo, dayMeta.implemented ? mats.goldFoil : mats.red);
  tab.position.set(0, 0.032, 1.62);
  tab.castShadow = true;
  hingeCover.add(tab);

  return hingeCover;
}

export function buildAdventCellGroup(dayMeta, sharedMats, dayTemplate = null) {
  const root = new THREE.Group();
  root.name = `AdventCell_${dayMeta.day}`;

  const bedGeo = new THREE.BoxGeometry(1.80, 0.024, 1.80);
  bedGeo.translate(0, 0.012, 0);
  const snowBed = new THREE.Mesh(bedGeo, sharedMats.snow);
  snowBed.castShadow = true;
  snowBed.receiveShadow = true;
  root.add(snowBed);

  const coverFlap = buildCoverFlap(dayMeta, sharedMats);
  root.add(coverFlap);

  if (dayTemplate) {
    const modelInstance = dayTemplate.clone(true);
    root.add(modelInstance);
  }

  return root;
}

/**
 * Builds today's glowing guide beacon ring + floating star indicator.
 */
export function buildTodayGuideBeacon(sharedMats) {
  const group = new THREE.Group();
  group.name = 'Today_GuideBeacon';

  const ringGeo = new THREE.RingGeometry(0.84, 0.96, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffc64b,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.075;
  ring.renderOrder = 3;
  group.add(ring);

  const starGeo = new THREE.OctahedronGeometry(0.11, 0);
  const star = new THREE.Mesh(starGeo, sharedMats.lanternGlow);
  star.position.set(0, 0.36, 0);
  star.name = 'GuideStar';
  group.add(star);

  return { group, ring, ringMat, star };
}

/**
 * Builds one collectible golden sleigh bell with subtle halo pad.
 */
export function buildCollectibleBell(id, sharedMats) {
  const group = new THREE.Group();
  group.name = `CollectibleBell_${id}`;

  const bellBody = new THREE.Group();
  bellBody.name = 'BellSpinner';
  bellBody.position.y = 0.24;

  const skirtGeo = new THREE.ConeGeometry(0.13, 0.19, 8);
  const skirt = new THREE.Mesh(skirtGeo, sharedMats.goldFoil);
  skirt.castShadow = true;
  bellBody.add(skirt);

  const rimGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.032, 8);
  const rim = new THREE.Mesh(rimGeo, sharedMats.goldFoil);
  rim.position.y = -0.085;
  rim.castShadow = true;
  bellBody.add(rim);

  const clapperGeo = new THREE.SphereGeometry(0.042, 8, 8);
  const clapper = new THREE.Mesh(clapperGeo, sharedMats.lanternGlow);
  clapper.position.y = -0.115;
  bellBody.add(clapper);

  const ribbonGeo = new THREE.BoxGeometry(0.08, 0.05, 0.08);
  const ribbon = new THREE.Mesh(ribbonGeo, sharedMats.red);
  ribbon.position.y = 0.11;
  bellBody.add(ribbon);

  group.add(bellBody);

  const haloGeo = new THREE.RingGeometry(0.16, 0.23, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 0.036;
  group.add(halo);

  return { group, bellBody, halo, haloMat };
}
