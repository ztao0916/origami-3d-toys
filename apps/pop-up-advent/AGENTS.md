# Pop-up Advent Workspace Rules

When developing a new Advent Calendar day (`Day N`) or modifying `apps/pop-up-advent/`:

1. **Follow the Daily SOP Skill**: Before proposing or editing code for a new day, load and follow `.agents/skills/pop-up-advent-daily/SKILL.md`, and check `docs/day-ideas.md` for pre-recorded day themes/community ideas.
2. **Design Differentiation First**: Check the 5×5 grid neighbors in `src/world/AdventGrid.js` and propose 3 distinct origami concepts (different silhouette, color palette, and motion/particle hook) that avoid blocking rear tiles before writing code.
3. **Preserve Prior Days**: When exporting Blender assets, always run with `ADVENT_ONLY_DAY=<N>` so earlier `advent_day*.glb` files are not regenerated or overwritten.
4. **Always Build, Record & Visually Inspect**: Every new day requires `npm run build`, an updated `scripts/record_demo.py` producing `deliverables/pop-up-advent-day<N>.mp4` + `deliverables/pop-up-advent-day<N>-cover.png`, `ffprobe` stream check, and inspecting the cover PNG via `read_file`.
5. **Git Scope**: `.mp4` files are ignored by `.gitignore`; commit source files, `public/assets/models/advent_day<N>.glb`, and `deliverables/pop-up-advent-day<N>-cover.png` when pushing.
