# Pop-up Atlas Development & Blind-Eval Log (Append-Only)

> This log is strictly append-only; historical entries are preserved without overwriting.

---

## [2026-12-03 22:12] Phase 1: Visual Reference Study & Core Assumptions

### 1. Collected Reference Materials
- **Concept art (`references/concepts/`)**:
  - `concept_01_open_book_panorama.jpg`: Open pop-up book panorama, warm wooden desk, layered pine trees and village, stone-arch paper bridge, warm key light with cool shadows, strong tilt-shift blur.
  - `concept_02_paper_traveler_bridge.jpg`: Hinged cardstock traveler with backpack and walking stick crossing a bridge, exposed hinge tabs, warm bridge lantern contrasting with cool shadows.
  - `concept_03_hinge_unfolding_mechanism.jpg`: Clear V-fold and box-fold support mechanisms, dashed crease lines and slots on flat book pages.
  - `concept_05_wfc_tile_grid_study.jpg`: Square modular tile grid, outer flat book margins transitioning to central pop-up terrain, continuous winding river, stone bridge, dirt path, and stepped contour hills.
- **Real pop-up book & kirigami photos (`references/real_photos/`, from Wikimedia Commons)**:
  - `real_01_bangkok_popup_book.jpg`: Die-cut paper silhouettes with ~1-2 mm raw white paper core edges and layered foreground/background occlusion.
  - `real_03_malton_popup_closeup.jpg`: Warm aged cotton book-page texture, score lines, and grounded pop-up support tabs.
  - `real_04_paper_diorama_villa_01.jpg`: Layered perspective depth in a paper theater diorama.
  - `real_05_kirigami_layers.jpg`: Thick cardstock cut edges, crease grooves, and matte paper-fiber diffuse shading.

### 2. Visual & Engineering Assumptions
1. **Image Generation**: Use the built-in `image-generator` toolchain to produce high-resolution concept studies and seamless paper/printed-page textures.
2. **Cardstock Edges & Fiber Detail**: To hold a steady 60 fps in laptop browsers without million-poly micro-fiber geometry, use **extruded cardstock thickness in Blender (2-4 mm equivalent scale) + beveled highlight rims + baked paper-fiber albedo/normal maps + cream core edge material**.
3. **Tilt-Shift DoF Performance Tradeoff**: Full-resolution bokeh DOF drops frames on M1 MacBook Air browsers; use a **custom lightweight 2-pass separable Tilt-Shift blur post-processor (half-resolution Gaussian blur blended by screen Y and focus band)** to lock 60 fps while preserving strong miniature tilt-shift blur.
4. **Deadlock-Free Streaming WFC Pages**: Use a **9x9 active tile window (sliding around the traveler's current cell)** where the outer 1-tile ring remains flat/folded and the inner 7x7 pops upright. WFC collapses newly entered boundary slots against adjacent sockets with fallback rules (preferring connected meadow/path tiles) so the traveler is never trapped on an island.
5. **Non-Skeuomorphic UI**: Keep only borderless semi-transparent typographic HUD overlays (title, minimal control hint, audio toggle, FPS/seed controls) with no skeuomorphic leather frames or external brand assets.

---

## [2026-12-03 22:12] Phase 2: Component Inventory & Measurable Targets

| ID | Role | Files | Measurable Targets |
| --- | --- | --- | --- |
| **C1** | Blender Asset Engineer | `assets/models/*.glb`, `scripts/build_blender_assets.py` | 10 modular tiles + 1 articulated traveler; <= 1,500 tris per tile; hinge pivots grounded on page/crease axes; roughness >= 0.88; baked vertex AO & paper edge thickness |
| **C2** | WFC World Architect | `src/world/wfc.js`, `src/world/TileManager.js` | 100% 4-way socket continuity; 500 contiguous tiles with 0 deadlocks; < 2 ms per sliding-window update; outer ring flattened, inner 7x7 popped |
| **C3** | Spring & Character Physicist | `src/world/SpringFold.js`, `src/player/TravelerController.js` | Underdamped spring fold overshoot 8%-15%, settling within 0.8s; WASD + click-to-move < 16 ms response; accurate bridge/obstacle sliding; hand lantern point light |
| **C4** | Tilt-Shift Render Lead | `src/render/StageRenderer.js`, `src/render/TiltShiftPass.js` | 45-deg high-angle miniature camera with smooth follow; warm key + cool fill soft shadows; clear top/bottom tilt-shift blur; >= 58-60 fps at 1280x720 on M1 Air |
| **C5** | Procedural Paper Audio Designer | `src/audio/PaperAudio.js` | Pure Web Audio synthesis for cardstock slide + crease snap + footsteps; +/-25% pitch variation by fold speed; polyphony limiter preventing clipping |
| **C6** | Minimal UI & App Integrator | `src/ui/HudOverlay.js`, `src/main.js`, `index.html` | Minimal HUD, zero external brand assets; clean Vite production build; exposed stats and demo walkthrough hooks for 30s recording and blind evaluation |

---

## [2026-12-03 22:17] Phase 3: Textures & Blender Assets Log

- Generated and verified seamless textures (`public/assets/textures/`):
  - `tex_cardstock_fiber_albedo.png` (512x512 warm cotton paper fiber map)
  - `tex_cardstock_fiber_normal.png` (512x512 seamless paper-fiber normal map)
  - `tex_cardstock_fiber_roughness.png` (512x512 0.88-0.98 matte roughness map)
  - `tex_atlas_printed_page.png` & `_512.jpg` (seamless vintage cartographic grid and dashed fold-line page print)
- Built and exported in Blender 5.3.0 via `scripts/build_blender_assets.py`:
  - `public/assets/models/popup_atlas_kit.glb` (946 KB): 10 modular tile types with `Hinge_Fold_*` pivots, cardstock thickness, light cream cut-edge material `Mat_PaperEdge`, vertex crease AO, and fold keyframe animation.
  - `public/assets/models/traveler.glb` (473 KB): articulated papercraft traveler (torso, cape, backpack, hat brim, limb pivots, walking stick, and warm hand lantern).
- Visual self-check fix: Initial Cycles render showed back hill support struts poking through the front and slight Z-fighting between riverbed and baseplate. Tilted hill struts backward (`-26 deg`) and raised layered river/path height offsets; re-rendered with zero clipping (1,186 polygons total).

---

## [2026-12-03 22:50] Phases 4-6: Integration, Blind-Eval Iterations & Performance Verification (Append-Only)

### Blind A/B Comparison Scores (Randomized Order, Independent Blind Evaluator)
- **Round 1** (Initial integration):
  - `evals/ab_r1_pair1.jpg` (A=Ref, B=Impl): Winner **A**, Score_A **9/10** vs Score_B **4/10**. Main issues: Blender export rest pose inherited Frame 1 `89 deg` tilt causing tilted trees/hills, overly bright white grid lines, overexposed traveler point light.
  - `evals/ab_r1_pair2.jpg` (A=Impl, B=Ref): Winner **B**, Score_A **3/10** vs Score_B **9/10**.
- **Round 2** (Fixed export rest pose, removed white grid lines, smoothed river curves, kraft-cardboard arch bridge, boosted paper fiber):
  - `evals/ab_r2_pair1.jpg` (A=Ref, B=Impl): Winner **A**, Score_A **9/10** vs Score_B **5/10** (+1 pt).
  - `evals/ab_r2_pair2.jpg` (A=Ref, B=Impl): Winner **A**, Score_A **9/10** vs Score_B **5/10** (+2 pts). Remaining issues: outer flattened parts looked like scattered fragments; 3/4 perspective and recessed riverbed depth were weak.
- **Round 3** (3/4 book-spine perspective camera, warm/cool contrast, flattened Z depth compression):
  - `evals/ab_r3_pair1.jpg` (A=Ref, B=Impl): Winner **A**, Score_A **9/10** vs Score_B **5.5/10** (+0.5 pt).
  - `evals/ab_r3_pair2.jpg` (A=Ref, B=Impl, cropped without book borders): Winner **A**, Score_A **9/10** vs Score_B **4/10**.
- **Round 4** (Pulled camera back + reduced tilt-shift DoF + thickened hill tiers + cream outer page cells):
  - `evals/ab_r4_pair1.jpg` (A=Ref, B=Impl): Winner **A**, Score_A **9.0/10** vs Score_B **4.5/10** (**regression -1.0 pt**).
  - **Rollback decision**: Reverted Round 4's weakened tilt-shift blur and distant camera while retaining cream scored page tiles and thickened hill tiers.
- **Round 5** (Restored strong tilt-shift DoF + soft shadows `radius=4.0` + aligned straight/corner river seam heights):
  - `evals/ab_r5_pair1.jpg` (A=Impl, B=Ref): Winner **B**, Score_A **5/10** vs Score_B **9/10** (1280x720 verified capture restoring warm lantern pools, fiber cardstock, and strong tilt-shift blur; remaining gap vs reference stems from real-time low-poly contour layer density and physical book-spine leaf geometry).

### Functional, Audio & 60 fps Performance Verification (M1 MacBook Air 16+256GB, Chrome Metal GPU `1280x720`)
- **Seamless WFC Test**: 23x23 (529 tiles) and 25x25 (625 tiles) across 30 random seeds + 300-step sliding windows: **0 seam errors, 0 deadlocks**, average step time `0.021 ms` (target `< 2 ms`).
- **Interaction & Audio**: WASD (`KeyW`) and mouse click-to-move both work cleanly; 30s automated walkthrough triggered **126** pitch-varied (`0.83-1.17x`) Web Audio procedural paper fold and footstep events with `[]` console errors.
- **Frame Rate & Frame Time**:
  - Normal interactive mode (`1280x720`): steady **`60 fps`**, CPU+WebGL work **`5.51-6.94 ms`** per frame (well under 16.6 ms budget).
  - During in-process `MediaRecorder` VP9 capture: `42.5 fps` (render work `6.45 ms`).
- **Final Deliverables**:
  - Vite production build: `dist/` (`npm run build` in 115 ms) and `README.md`
  - 30s H.264/AAC demo video: `deliverables/pop-up-atlas-demo-30s.mp4` (1280x720, 30.0s, 12.4 MB with live synthesized paper audio)
  - Final side-by-side comparison: `deliverables/final_ab_comparison.jpg`
