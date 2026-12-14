export const GRID_SIZE = 5;
export const TILE_SIZE = 2.0;
export const HALF_SPAN = (GRID_SIZE * TILE_SIZE) * 0.5; // 5.0
export const STORAGE_KEY = 'pop_up_advent_state_v2';

export const IMPLEMENTED_DAYS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
export const DEFAULT_INTRO_DAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const FEATURED_TODAY_DAY = 14;

export const BELL_SPAWNS = [
  { id: 1, x: -2.95, z: -2.95, label: 'Pine Meadow Bell' },
  { id: 2, x: -1.0, z: -2.95, label: 'Ribbon Path Bell' },
  { id: 3, x: 2.95, z: -2.95, label: 'Cabin Porch Bell' },
];

export const ADVENT_DAYS = Array.from({ length: 25 }, (_, index) => {
  const day = index + 1;
  const row = Math.floor(index / GRID_SIZE);
  const col = index % GRID_SIZE;
  const gx = col - 2; // -2 .. +2
  const gz = row - 2; // -2 .. +2

  const details = {
    1: {
      title: 'Snowy Origami Pine',
      note: 'Folded boughs dusted with winter paper snow. Tap the tree anytime to twinkle its fairy lights!',
    },
    2: {
      title: 'Mulled Wine Stall',
      note: 'Warm spiced cider & glowing paper lanterns under a candy-striped canopy. Tap to send up cozy steam!',
    },
    3: {
      title: 'Ribboned Gift Stack',
      note: 'Three hand-folded parcels waiting beneath a tiny fir. Tap the ribbons for a festive bounce!',
    },
    4: {
      title: 'Log Snow Cabin',
      note: 'Happy Dec 4! Cozy timber walls, warm mullioned windows, and a brick chimney—tap the roof for paper smoke puffs!',
    },
    5: {
      title: 'Gingerbread Bakery',
      note: 'Happy Dec 5! Caramel gingerbread walls, royal-icing eaves, candy-cane pillars & a folded cookie greeter—tap the roof for warm bakery steam!',
    },
    6: {
      title: 'Frozen Skating Pond',
      note: 'Happy Dec 6! A shimmering paper-ice rink beneath a holly wreath arch with a twirling origami skater—tap for icy frost sparkles!',
    },
    7: {
      title: 'Origami Carousel',
      note: 'Happy Dec 7! A red-and-cream striped canopy spinning four festive paper steeds beneath a golden star—tap for music-box sparkles!',
    },
    8: {
      title: 'Nutcracker Drumstand',
      note: 'Happy Dec 8! A crimson-and-royal-blue origami nutcracker soldier marching atop a gilded toy drum—tap for drumroll confetti!',
    },
    9: {
      title: 'Reindeer Sleigh',
      note: 'Happy Dec 9! A leaping origami reindeer with golden antlers pulling Santa’s gift-laden sleigh past a North Pole postbox—tap for festive stardust!',
    },
    10: {
      title: 'Snowflake Ferris Wheel',
      note: 'Happy Dec 10! A glittering paper-snowflake Ferris wheel turning six glowing Christmas gondolas—tap to spin faster with frosty starlight!',
    },
    11: {
      title: 'Santa’s Toy Workshop',
      note: 'Happy Dec 11! An open timber workshop with meshed golden gears, a hammering elf, and toys looping across the workbench belt—tap for workshop sparkles!',
    },
    12: {
      title: 'Wind-up Reindeer Bench',
      note: 'Happy Dec 12! A brass-keyed origami toy reindeer darting back and forth from one end of the testing workbench to the other—tap to wind it into a sprint!',
    },
    13: {
      title: 'Crystal Snowflake Fountain',
      note: 'Happy Dec 13! An octagonal limestone pavilion fountain with a glossy ice-blue basin and a levitating crystal snowflake spire—tap to awaken a frost-gold wish!',
    },
    14: {
      title: 'North Pole Mini Express',
      note: 'Happy Dec 14! A folded-paper steam locomotive puffing along a diagonal timber railway past a glowing crossing signal with a parcel-laden tender—tap to blow the whistle and puff steam!',
    },
  };

  const info = details[day] || {
    title: `Day ${day} · Sealed`,
    note: 'Tied with a festive paper ribbon—unlocking in the next chapter!',
  };

  return {
    day,
    row,
    col,
    gx,
    gz,
    worldX: gx * TILE_SIZE,
    worldZ: gz * TILE_SIZE,
    implemented: IMPLEMENTED_DAYS.has(day),
    isToday: day === FEATURED_TODAY_DAY,
    title: info.title,
    note: info.note,
  };
});

export function getDayAtGrid(gx, gz) {
  if (gx < -2 || gx > 2 || gz < -2 || gz > 2) return null;
  const col = gx + 2;
  const row = gz + 2;
  return ADVENT_DAYS[row * GRID_SIZE + col] || null;
}

export function getDayAtWorld(x, z) {
  const gx = Math.round(x / TILE_SIZE);
  const gz = Math.round(z / TILE_SIZE);
  return getDayAtGrid(gx, gz);
}

export function loadAdventState() {
  const fallback = {
    hasSaved: false,
    openedDays: new Set(DEFAULT_INTRO_DAYS),
    collectedBells: new Set(),
  };

  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw);
    const openedDays = new Set();
    if (Array.isArray(parsed?.openedDays)) {
      for (const item of parsed.openedDays) {
        const n = Number(item);
        if (IMPLEMENTED_DAYS.has(n)) openedDays.add(n);
      }
    }

    const collectedBells = new Set();
    if (Array.isArray(parsed?.collectedBells)) {
      for (const b of parsed.collectedBells) {
        const id = Number(b);
        if (id >= 1 && id <= BELL_SPAWNS.length) collectedBells.add(id);
      }
    }

    return {
      hasSaved: true,
      openedDays,
      collectedBells,
    };
  } catch {
    return fallback;
  }
}

export function saveAdventState(openedSet, bellsSet) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload = {
      openedDays: Array.from(openedSet).sort((a, b) => a - b),
      collectedBells: Array.from(bellsSet).sort((a, b) => a - b),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function resetAdventStateToIntro() {
  const openedDays = new Set(DEFAULT_INTRO_DAYS);
  const collectedBells = new Set();
  saveAdventState(openedDays, collectedBells);
  return { openedDays, collectedBells };
}
