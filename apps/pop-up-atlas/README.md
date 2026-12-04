# Pop-up Atlas

A tactile 3D pop-up book browser toy built with Three.js, Vite, Blender glTF assets, Wave Function Collapse (WFC), underdamped spring hinge physics, tilt-shift depth of field, and procedural Web Audio cardstock sound synthesis.

## Run & Build Instructions

```bash
cd apps/pop-up-atlas

# Install dependencies (if not already installed)
npm install

# Start development server
npm run dev

# Build production bundle (outputs to dist/)
npm run build

# Preview production build locally
npm run preview
```

## Controls
- **Move**: `WASD` / `Arrow Keys`, or **Click / Tap** anywhere on the ground to walk there.
- **New Atlas**: Generates a fresh WFC seed layout.
- **Sound: On / Off**: Toggles procedural Web Audio paper folding & footstep sound.

## Deliverables
- Playable Vite build: `dist/` (`npm run preview`)
- 30-second gameplay demo video (1280×720 H.264 + AAC Web Audio): `deliverables/pop-up-atlas-demo-30s.mp4`
- Final side-by-side blind comparison: `deliverables/final_ab_comparison.jpg`
- Append-only engineering & blind-review log: `docs/dev-log.md`
