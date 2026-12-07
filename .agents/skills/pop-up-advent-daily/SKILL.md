---
name: pop-up-advent-daily
description: >-
  Standard end-to-end workflow for adding a new Advent Calendar day (Day N) to
  apps/pop-up-advent: theme differentiation, Blender GLB modeling and isolated
  export, Three.js grid/lights/animation wiring, Playwright + FFmpeg demo video
  & cover recording, visual verification, and Git push. Use whenever the user asks
  to develop, design, or record the next day in Pop-up Advent.
---

# Pop-up Advent Daily Development SOP

Follow these steps in order whenever developing a new day (`Day N`) in `apps/pop-up-advent/`.

## Step 1: Check Grid Neighbors & Propose 3 Distinct Themes

1. Compute `Day N` coordinates in [AdventGrid.js](../../../apps/pop-up-advent/src/world/AdventGrid.js):
   - `index = N - 1`, `row = Math.floor(index / 5)`, `col = index % 5`
   - `gx = col - 2`, `gz = row - 2`, `worldX = gx * 2.0`, `worldZ = gz * 2.0`
2. Check what already sits behind (`gz - 1`) and beside (`gx ± 1`) `Day N`, and which golden bell (`BELL_SPAWNS`: `#1 (-2.95, -2.95)`, `#2 (-1.0, -2.95)`, `#3 (2.95, -2.95)`) is closest.
3. Propose **3 distinct origami concepts** before editing any code:
   - Avoid repeating silhouettes or roof colors of immediate neighbors.
   - If `Day N` sits in front of a scenic rear tile, favor open-air, low-profile, or mid-section see-through structures so rear tiles stay visible.
   - Specify a signature interactive particle effect or continuous animation for `Day N`.
4. After the user picks a theme, output an execution plan listing files, model design, and verification steps, and wait for approval.

## Step 2: Build & Export `advent_day<N>.glb` via Blender

1. Add `build_day<N>_...()` in [build_advent_assets.py](../../../apps/pop-up-advent/scripts/build_advent_assets.py) and register `("<N>", build_day<N>_..., "advent_day<N>.glb")` in `main()`.
2. **Coordinate & Animation Rules**:
   - Blender Z-up exports with `export_yup=True` (`-Y` is front facing camera `+Z`; `+Z` is Three.js `+Y`).
   - Keep footprint within `[-0.78, +0.78]` in X/Y so everything fits cleanly on the `1.80 × 1.80` snow bed.
   - Wrap pop-up sub-assemblies in `Hinge_Fold_*` Empties.
   - **Never animate `Hinge_Fold_*` directly in JS** (`SpringFold.js` drives its `rotation.x`, `scale.y`, `scale.z`, and `visible`). Place any continuous rotation/bobbing on a **child Empty** (e.g., `*_Pivot`) inside `Hinge_Fold_*`.
   - Use `Mat_LanternGlow` on warm light panes/lanterns and optionally add an emitter Empty (e.g., `Chimney_Top`, `Arch_Top`, `Carousel_Top`) for poke particles.
3. Export **only** Day N so earlier `.glb` files remain untouched:

   ```bash
   ADVENT_ONLY_DAY=<N> /Applications/Blender.app/Contents/MacOS/Blender \
     --background --python apps/pop-up-advent/scripts/build_advent_assets.py
   ```

## Step 3: Wire Three.js Grid, Materials, Lights & Animations

1. [AdventGrid.js](../../../apps/pop-up-advent/src/world/AdventGrid.js):
   - Add `N` to `IMPLEMENTED_DAYS`.
   - Update `DEFAULT_INTRO_DAYS` to `[1, ..., N - 1]` and `FEATURED_TODAY_DAY = N`.
   - Add `details[N]` (`title` and `note`).
2. [AdventModels.js](../../../apps/pop-up-advent/src/world/AdventModels.js):
   - Add `N` to `days` in `loadDayModelTemplates`.
   - Add any custom material handling in `upgradeGltfMaterial` (e.g. non-matte sheen like `Mat_IcePond`).
3. [AdventTileManager.js](../../../apps/pop-up-advent/src/world/AdventTileManager.js):
   - Bump `LANTERN_POOL_SIZE` to `N` (or keep pooled dynamically).
   - Bind any `Day N` continuous pivot/sub-nodes during `loadAssets`, animate them in `update(dt)` when `this.openedDays.has(N)`, and boost them in `triggerPoke(day)`.
   - Configure `_spawnPokeParticles(entry)` for `Day N` with an explicit `origin` height clear of roofs/canopies so particles burst visibly in sharp focus.
4. [StageRenderer.js](../../../apps/pop-up-advent/src/render/StageRenderer.js):
   - Update all fairy-bulb array/loop references (`constructor`, `buildBookStage`, `setLitDays`, `_disposeStage`) to `N` groups (`3 * N` bulbs).

## Step 4: Update `scripts/record_demo.py` & Record Demo

1. Update [record_demo.py](../../../apps/pop-up-advent/scripts/record_demo.py):
   - Set outputs to `deliverables/pop-up-advent-day<N>.mp4` and `deliverables/pop-up-advent-day<N>-cover.png`.
   - Ensure `scale` includes `N` and `audio_events` logs `1 .. N - 1` intro folds (`0.25 + idx * 0.22`).
   - Storyboard:
     1. Overview shot showing Days `1 .. N - 1` standing and `Day N` beacon pulsing (`~2.6s`).
     2. Switch to `View: Follow` (`[data-action="view"]`), wait `~1.5s`, click the nearest golden bell and wait `~1.8s–2.1s` so the traveler actually reaches and picks it up (`BELLS: 1 / 3`).
     3. Click `Day N` (`worldX, worldZ, 0.14`) to pop open the new diorama and display the `Dec N` note card.
     4. Slight wheel zoom-out + smooth orbit drag to showcase `Day N` beside its neighbors.
     5. Click `Day N` (`worldX, worldZ, 0.20`) to poke it, wait `~0.28s–0.38s` so particles/steam are mid-burst, capture `pop-up-advent-day<N>-cover.png`, then hold `~1.5s`.
2. Build and record using `127.0.0.1` explicitly (avoids IPv6 `::1`-only refusal) and local Chrome + `uv`:

   ```bash
   cd apps/pop-up-advent
   npm run build
   npx vite preview --host 127.0.0.1 --port 4178 --strictPort >/tmp/advent-preview.log 2>&1 &
   PID=$!
   trap "kill $PID 2>/dev/null || true" EXIT
   sleep 2
   CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
     ADVENT_URL="http://127.0.0.1:4178/" \
     uv run --with playwright python3 scripts/record_demo.py
   ```

## Step 5: Verify & Push

1. Confirm `Console/page errors: []`, `openedDays` includes `1..N`, `collectedBells` is non-empty (if a bell was targeted), and Web Audio was captured (`max_volume > -55.0 dB`).
2. Inspect `deliverables/pop-up-advent-day<N>.mp4` with `ffprobe` (`1280×720` H.264 + AAC stereo).
3. Inspect `deliverables/pop-up-advent-day<N>-cover.png` directly with `read_file` to verify framing, note card, particle visibility, and HUD counts (`N / 25`).
4. When pushing to `origin/main`, stage modified source/scripts, `public/assets/models/advent_day<N>.glb`, and `deliverables/pop-up-advent-day<N>-cover.png` (`.mp4` files remain gitignored).
