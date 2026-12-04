# Origami 3D Toys

A collection of interactive Three.js & Blender cardstock pop-up dioramas.

## Projects

- **`apps/pop-up-atlas/`** — Procedural WFC folded cardstock world with spring-hinged pop-up tiles, tilt-shift miniature DoF, and procedural Web Audio paper foley.
- **`apps/pop-up-advent/`** — Interactive 5×5 Christmas Advent Calendar pop-up book with Blender origami architecture, orbit/follow camera, collectible golden bells, and music-box bell chimes.

## Local Development

```bash
# Run Pop-up Atlas
cd apps/pop-up-atlas
npm install
npm run dev

# Run Pop-up Advent
cd apps/pop-up-advent
npm install
npm run dev
```

## Static Deployment (Cloudflare Pages)

Each app builds into a self-contained static `dist/` directory:
- **Pop-up Atlas**: Root directory `apps/pop-up-atlas`, Build command `npm run build`, Output directory `dist`
- **Pop-up Advent**: Root directory `apps/pop-up-advent`, Build command `npm run build`, Output directory `dist`
