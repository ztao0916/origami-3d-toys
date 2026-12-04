import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Separable 9-tap Gaussian blur pass (operates in linear HDR space at half resolution)
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uTexelStep;

varying vec2 vUv;

void main() {
  vec4 sum = texture2D(tDiffuse, vUv) * 0.2270270270;

  vec2 o1 = uTexelStep * 1.0;
  vec2 o2 = uTexelStep * 2.0;
  vec2 o3 = uTexelStep * 3.0;
  vec2 o4 = uTexelStep * 4.0;

  sum += (texture2D(tDiffuse, vUv + o1) + texture2D(tDiffuse, vUv - o1)) * 0.1945945946;
  sum += (texture2D(tDiffuse, vUv + o2) + texture2D(tDiffuse, vUv - o2)) * 0.1216216216;
  sum += (texture2D(tDiffuse, vUv + o3) + texture2D(tDiffuse, vUv - o3)) * 0.0540540541;
  sum += (texture2D(tDiffuse, vUv + o4) + texture2D(tDiffuse, vUv - o4)) * 0.0162162162;

  gl_FragColor = sum;
}
`;

// Final tilt-shift composite pass: blends sharp linear scene and half-res Gaussian blur,
// applies subtle macro vignette, ACES Filmic tone mapping, tactile paper micro-grain, and sRGB encode.
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tSharp;
uniform sampler2D tBlur;
uniform float uFocusY;
uniform float uFocusRadius;
uniform float uFalloff;
uniform float uBlurStrength;
uniform float uVignette;
uniform float uGrainStrength;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 sharp = texture2D(tSharp, vUv);
  vec4 blurred = texture2D(tBlur, vUv);

  // Vertical tilt-shift focus band with subtle corner macro boost
  float dy = abs(vUv.y - uFocusY);
  float band = smoothstep(uFocusRadius, uFocusRadius + max(uFalloff, 0.001), dy);

  vec2 centered = vec2((vUv.x - 0.5) * 0.78, vUv.y - uFocusY);
  float cornerBoost = smoothstep(0.32, 0.92, length(centered)) * 0.24;
  float blurAmount = clamp((band + cornerBoost * band) * uBlurStrength, 0.0, 1.0);

  vec3 col = mix(sharp.rgb, blurred.rgb, blurAmount);

  // Subtle warm cream lift inside out-of-focus regions for tactile miniature look
  col = mix(col, col * vec3(1.015, 1.005, 0.985), blurAmount * 0.45);

  // Soft optical vignette around outer frame
  vec2 vPos = vUv - 0.5;
  float vig = 1.0 - dot(vPos, vPos) * (1.35 * uVignette);
  col *= clamp(vig, 0.4, 1.0);

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>

  // Subtle paper micro-grain applied post-tonemap so cream highlights stay textured
  float grain = (hash12(gl_FragCoord.xy) - 0.5) * uGrainStrength;
  gl_FragColor.rgb = max(gl_FragColor.rgb + vec3(grain, grain * 0.96, grain * 0.88), 0.0);

  #include <colorspace_fragment>
}
`;

/**
 * Ultra-fast 2-pass separable Tilt-Shift Depth-of-Field post-processor.
 * Renders scene in linear HDR to full-res target, performs 9-tap separable H/V
 * Gaussian blur at half resolution, then composites to screen with tone mapping + sRGB.
 */
export class TiltShiftRenderer {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {number} width  Framebuffer pixel width
   * @param {number} height Framebuffer pixel height
   */
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));

    const targetType = renderer.capabilities?.isWebGL2
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;

    this.sceneTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.sceneTarget.texture.colorSpace = THREE.NoColorSpace;

    const halfW = Math.max(1, this.width >> 1);
    const halfH = Math.max(1, this.height >> 1);

    this.blurTargetH = new THREE.WebGLRenderTarget(halfW, halfH, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.blurTargetH.texture.colorSpace = THREE.NoColorSpace;

    this.blurTargetV = new THREE.WebGLRenderTarget(halfW, halfH, {
      type: targetType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.blurTargetV.texture.colorSpace = THREE.NoColorSpace;

    // 1.75 half-res texel step (~3.5 full-res px per tap) gives creamy miniature tilt-shift bokeh
    this._blurSpread = 1.75;

    this._blurHMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: this.sceneTarget.texture },
        uTexelStep: { value: new THREE.Vector2(this._blurSpread / halfW, 0) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this._blurVMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: this.blurTargetH.texture },
        uTexelStep: { value: new THREE.Vector2(0, this._blurSpread / halfH) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.uniforms = {
      tSharp: { value: this.sceneTarget.texture },
      tBlur: { value: this.blurTargetV.texture },
      uFocusY: { value: 0.45 },
      uFocusRadius: { value: 0.13 },
      uFalloff: { value: 0.22 },
      uBlurStrength: { value: 1.2 },
      uVignette: { value: 0.16 },
      uGrainStrength: { value: 0.015 },
    };

    this._compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });

    this._quadScene = new THREE.Scene();
    this._quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quadGeometry = new THREE.PlaneGeometry(2, 2);
    this._quadMesh = new THREE.Mesh(this._quadGeometry, this._compositeMaterial);
    this._quadMesh.frustumCulled = false;
    this._quadScene.add(this._quadMesh);
  }

  /**
   * Executes scene render -> half-res horizontal blur -> half-res vertical blur -> screen composite.
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   */
  render(scene, camera) {
    const renderer = this.renderer;

    // Step 1: Main scene into full-resolution linear HDR target
    renderer.setRenderTarget(this.sceneTarget);
    if (!renderer.autoClear) {
      renderer.clear();
    }
    renderer.render(scene, camera);

    // Step 2: Separable horizontal 9-tap blur into half-res target
    this._quadMesh.material = this._blurHMaterial;
    renderer.setRenderTarget(this.blurTargetH);
    renderer.render(this._quadScene, this._quadCamera);

    // Step 3: Separable vertical 9-tap blur into half-res target
    this._quadMesh.material = this._blurVMaterial;
    renderer.setRenderTarget(this.blurTargetV);
    renderer.render(this._quadScene, this._quadCamera);

    // Step 4: Composite sharp + blurred to default framebuffer with tone mapping & sRGB
    this._quadMesh.material = this._compositeMaterial;
    renderer.setRenderTarget(null);
    if (!renderer.autoClear) {
      renderer.clear();
    }
    renderer.render(this._quadScene, this._quadCamera);
  }

  /**
   * Resizes internal render targets and updates blur texel steps.
   * @param {number} width  Framebuffer pixel width
   * @param {number} height Framebuffer pixel height
   */
  setSize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) {
      return;
    }

    this.width = w;
    this.height = h;

    const halfW = Math.max(1, w >> 1);
    const halfH = Math.max(1, h >> 1);

    this.sceneTarget.setSize(w, h);
    this.blurTargetH.setSize(halfW, halfH);
    this.blurTargetV.setSize(halfW, halfH);

    this._blurHMaterial.uniforms.uTexelStep.value.set(this._blurSpread / halfW, 0);
    this._blurVMaterial.uniforms.uTexelStep.value.set(0, this._blurSpread / halfH);
  }

  /**
   * Releases GPU render targets, geometry, and shader materials.
   */
  dispose() {
    this.sceneTarget.dispose();
    this.blurTargetH.dispose();
    this.blurTargetV.dispose();
    this._quadGeometry.dispose();
    this._blurHMaterial.dispose();
    this._blurVMaterial.dispose();
    this._compositeMaterial.dispose();
  }
}
