import {
  WORLD_COLS,
  WORLD_GRID,
  WORLD_ROWS,
  type BiomePalette,
  type CreatureType,
  type DungeonActor,
  type HiddenOrb,
  type RegionConfig,
} from '../data/worldMaps';

const TILE_PX = 32;

// 16x16 multi-color pixel-art mythical creatures (Pokémon overworld companion style)
const CREATURE_GRIDS: Record<CreatureType, string[]> = {
  owl: [
    '....kk....kk....',
    '...k11k..k11k...',
    '..k1211kk1121k..',
    '..k1111111111k..',
    '.k11wkekkeww11k.',
    '.k11weekkeew11k.',
    '.k111113311111k.',
    '.k121133331121k.',
    'k11211322311211k',
    'k11113322331111k',
    'k11113233231111k',
    '.k111332233111k.',
    '..k1113333111k..',
    '...kk111111kk...',
    '....k33..33k....',
    '...k33k..k33k...',
  ],
  fox: [
    '..kk........kk..',
    '.k11k......k11k.',
    '.k131k....k131k.',
    '.k1321kkkk1231k.',
    '..k1111111111k..',
    '..k1121111211k..',
    '.k11ek1111ke11k.',
    '.k11111kk11111k.',
    '..k2222kk2222k..',
    '...k11333311k..k',
    '..k1113223111k1k',
    '..k111333311112k',
    '..k111111111122k',
    '...k11k..k11kk..',
    '...k11k..k11k...',
    '...kkk....kkk...',
  ],
  wolf: [
    '..kk........kk..',
    '.k11k......k11k.',
    '.k121k....k121k.',
    '.k1111kkkk1111k.',
    '..k1122222211k..',
    '.k111ek11ke111k.',
    '.k112111111211k.',
    '.k11221kk12211k.',
    '..k222wwww222k..',
    '..k1122222211k..',
    '.k111233332111k.',
    '.k111122221111k.',
    '..k1111111111k..',
    '..k11k....k11k..',
    '..k22k....k22k..',
    '..kkk......kkk..',
  ],
  golem: [
    '.....kkkkkk.....',
    '...kk332233kk...',
    '..k3222332223k..',
    '.k111111111111k.',
    '.k1211k11k1121k.',
    'k1111ek11ke1111k',
    'k12111111111121k',
    'k11122333322111k',
    'k11112322321111k',
    '.k111133331111k.',
    '.k111111111111k.',
    '..k1111kk1111k..',
    '..k111k..k111k..',
    '..k121k..k121k..',
    '.k1111k..k1111k.',
    '.kkkkk....kkkkk.',
  ],
  phoenix: [
    '......k33k......',
    '.....k3223k.....',
    'k....k1111k....k',
    'k3k..k1ek1k..k3k',
    'k32k.k1331k.k23k',
    'k132kk1221kk231k',
    '.k132113311231k.',
    '.k113212212311k.',
    '..k1133223311k..',
    '...k11133111k...',
    '....k112211k....',
    '...k31133113k...',
    '..k32k1111k23k..',
    '..k3k.k33k.k3k..',
    '......k22k......',
    '.......kk.......',
  ],
  dragon: [
    '.k3k........k3k.',
    '..k3k.k33k.k3k..',
    '..k11kk33kk11k..',
    '.k121111111121k.',
    'k111ek1111ke111k',
    'k12111111111121k',
    'k11111322311111k',
    'k11k11333311k11k',
    'k3k.k132231k.k3k',
    'k1k.k133331k.k1k',
    '.kk.k113311k.kk.',
    '....k112211k....',
    '...k11111111k...',
    '...k11k..k11k...',
    '..k331k..k133k..',
    '..kkkk....kkkk..',
  ],
};

// 16x16 Pokémon GBA-style Trainer Hero sprite (cap, headband, jacket, backpack, stride)
const HERO_IDLE = [
  '.....kkkkkk.....',
  '....krrrrrrk....',
  '...krrwwwwrrk...',
  '...krrrrrrrrk...',
  '...khhsssshhk...',
  '...khsekeshhk...',
  '...kssssssssk...',
  '....kssssssk....',
  '...kbbbbbbbbk...',
  '..kbbbyyyybbbk..',
  '..ksbbbyybbbsk..',
  '..kskbbbbbbksk..',
  '....kdd..ddk....',
  '....kdd..ddk....',
  '...krrk..krrk...',
  '...kkk....kkk...',
];

const HERO_WALK = [
  '.....kkkkkk.....',
  '....krrrrrrk....',
  '...krrwwwwrrk...',
  '...krrrrrrrrk...',
  '...khhsssshhk...',
  '...khsekeshhk...',
  '...kssssssssk...',
  '....kssssssk....',
  '...kbbbbbbbbk...',
  '..kbbbyyyybbbk..',
  '..ksbbbyybbbsk..',
  '...kkbbbbbbkk...',
  '...kdd....ddk...',
  '..kddk....kddk..',
  '..krrk.....krrk.',
  '..kkk.......kkk.',
];

const spriteCache = new Map<string, HTMLCanvasElement>();

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function tintHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

function getHeroCanvas(walking: boolean): HTMLCanvasElement {
  const key = walking ? 'hero-walk' : 'hero-idle';
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const grid = walking ? HERO_WALK : HERO_IDLE;
  const off = document.createElement('canvas');
  off.width = 32;
  off.height = 32;
  const ctx = off.getContext('2d')!;
  const colors: Record<string, string> = {
    k: '#111827',
    r: '#ef4444',
    w: '#f8fafc',
    h: '#3b2416',
    s: '#f8c99d',
    e: '#0f172a',
    b: '#2563eb',
    y: '#fbbf24',
    d: '#1e293b',
  };
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const ch = grid[y][x];
      if (ch === '.' || !colors[ch]) continue;
      ctx.fillStyle = colors[ch];
      ctx.fillRect(x * 2, y * 2, 2, 2);
    }
  }
  spriteCache.set(key, off);
  return off;
}

function getCreatureCanvas(
  creature: CreatureType,
  primary: string,
  accent: string,
  cleared: boolean
): HTMLCanvasElement {
  const key = `td-${creature}-${primary}-${accent}-${cleared ? 1 : 0}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const grid = CREATURE_GRIDS[creature];
  const off = document.createElement('canvas');
  off.width = 32;
  off.height = 32;
  const ctx = off.getContext('2d')!;

  const p1 = cleared ? '#64748b' : primary;
  const p2 = cleared ? '#94a3b8' : tintHex(primary, 1.32);
  const p3 = cleared ? '#cbd5e1' : accent;
  const eye = cleared ? '#34d399' : '#fef08a';

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const ch = grid[y][x];
      if (ch === '.') continue;
      if (ch === 'k') ctx.fillStyle = '#090d16';
      else if (ch === '1') ctx.fillStyle = p1;
      else if (ch === '2') ctx.fillStyle = p2;
      else if (ch === '3') ctx.fillStyle = p3;
      else if (ch === 'e') ctx.fillStyle = eye;
      else if (ch === 'w') ctx.fillStyle = '#ffffff';
      ctx.fillRect(x * 2, y * 2, 2, 2);
    }
  }
  spriteCache.set(key, off);
  return off;
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  ch: string,
  gx: number,
  gy: number,
  sx: number,
  sy: number,
  p: BiomePalette,
  frameTick: number
) {
  // Base grass underneath almost everything
  ctx.fillStyle = (gx + gy) % 2 === 0 ? p.grassLight : p.grassMid;
  ctx.fillRect(sx, sy, TILE_PX, TILE_PX);

  // Subtle pixel grass blades
  ctx.fillStyle = p.grassDark;
  if ((gx * 7 + gy * 13) % 3 === 0) {
    ctx.fillRect(sx + 6, sy + 10, 2, 4);
    ctx.fillRect(sx + 8, sy + 12, 2, 2);
    ctx.fillRect(sx + 20, sy + 22, 2, 4);
  }

  if (ch === 'P') {
    // Warm sandy dirt path with soft pebble speckles
    ctx.fillStyle = p.pathLight;
    ctx.fillRect(sx, sy, TILE_PX, TILE_PX);
    ctx.fillStyle = p.pathDark;
    ctx.fillRect(sx, sy, TILE_PX, 2);
    ctx.fillRect(sx + ((gx * 9) % 22) + 3, sy + ((gy * 11) % 20) + 5, 3, 2);
    ctx.fillRect(sx + ((gx * 17) % 20) + 6, sy + ((gy * 5) % 18) + 10, 2, 2);
    return;
  }

  if (ch === 'W') {
    // Sparkling animated Pokémon GBA water
    ctx.fillStyle = p.waterMid;
    ctx.fillRect(sx, sy, TILE_PX, TILE_PX);
    ctx.fillStyle = p.waterDark;
    ctx.fillRect(sx, sy + 28, TILE_PX, 4);
    // Animated wave glint
    const shift = (frameTick + gx * 3 + gy) % 16;
    ctx.fillStyle = p.waterLight;
    ctx.fillRect(sx + ((shift * 2) % 24), sy + 8, 8, 2);
    ctx.fillRect(sx + (((shift * 2) + 12) % 24), sy + 20, 6, 2);
    // Shoreline foam if grass/path above
    const above = WORLD_GRID[gy - 1]?.[gx];
    if (above && above !== 'W' && above !== 'B') {
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(sx, sy, TILE_PX, 3);
    }
    return;
  }

  if (ch === 'B') {
    // Wooden plank bridge over water
    ctx.fillStyle = p.waterMid;
    ctx.fillRect(sx, sy, TILE_PX, TILE_PX);
    ctx.fillStyle = '#925d33';
    ctx.fillRect(sx + 1, sy, TILE_PX - 2, TILE_PX);
    ctx.fillStyle = '#b87a46';
    for (let py = 2; py < TILE_PX; py += 6) {
      ctx.fillRect(sx + 2, sy + py, TILE_PX - 4, 4);
    }
    ctx.fillStyle = '#5c361a';
    ctx.fillRect(sx, sy, 3, TILE_PX);
    ctx.fillRect(sx + TILE_PX - 3, sy, 3, TILE_PX);
    return;
  }

  if (ch === 'F') {
    // Swaying wildflowers
    const sway = frameTick % 2 === 0 ? 0 : 1;
    const drawFlower = (fx: number, fy: number, col: string) => {
      ctx.fillStyle = p.grassDark;
      ctx.fillRect(fx + 2, fy + 4, 2, 3);
      ctx.fillStyle = col;
      ctx.fillRect(fx + sway, fy, 6, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx + 2 + sway, fy + 1, 2, 2);
    };
    drawFlower(sx + 5, sy + 7, p.flowerA);
    drawFlower(sx + 19, sy + 18, p.flowerB);
    return;
  }

  if (ch === 'H') {
    // Tall Pokémon-style rustling grass tufts
    ctx.fillStyle = p.grassDark;
    for (let i = 0; i < 3; i++) {
      const tx = sx + 3 + i * 9;
      ctx.fillRect(tx, sy + 6, 7, 10);
      ctx.fillRect(tx + 1, sy + 18, 7, 10);
    }
    ctx.fillStyle = p.grassLight;
    for (let i = 0; i < 3; i++) {
      const tx = sx + 4 + i * 9;
      ctx.fillRect(tx, sy + 6, 3, 5);
      ctx.fillRect(tx + 2, sy + 18, 3, 5);
    }
    return;
  }

  if (ch === 'R') {
    // Mossy pixel boulder
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(sx + 4, sy + 24, 24, 5);
    ctx.fillStyle = '#475569';
    ctx.fillRect(sx + 5, sy + 9, 22, 17);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(sx + 7, sy + 7, 18, 12);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(sx + 9, sy + 9, 10, 5);
    return;
  }

  if (ch === 'T') {
    // Lush layered Pokémon GBA tree with canopy & shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(sx + 4, sy + 25, 24, 6);
    // Trunk
    ctx.fillStyle = '#6b4226';
    ctx.fillRect(sx + 12, sy + 21, 8, 8);
    // Canopy dark base
    ctx.fillStyle = p.treeDark;
    ctx.fillRect(sx + 2, sy + 9, 28, 15);
    ctx.fillRect(sx + 5, sy + 4, 22, 20);
    // Canopy mid
    ctx.fillStyle = p.treeMid;
    ctx.fillRect(sx + 4, sy + 5, 24, 15);
    // Canopy sunlit top
    ctx.fillStyle = p.treeTop;
    ctx.fillRect(sx + 7, sy + 4, 18, 9);
    ctx.fillStyle = tintHex(p.treeTop, 1.2);
    ctx.fillRect(sx + 10, sy + 5, 10, 4);
    return;
  }

  if (ch === 'S') {
    // Wooden signpost
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(sx + 10, sy + 26, 12, 4);
    ctx.fillStyle = '#5c361a';
    ctx.fillRect(sx + 14, sy + 18, 4, 10);
    ctx.fillStyle = '#925d33';
    ctx.fillRect(sx + 5, sy + 6, 22, 14);
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(sx + 7, sy + 8, 18, 10);
    ctx.fillStyle = '#5c361a';
    ctx.fillRect(sx + 9, sy + 10, 14, 2);
    ctx.fillRect(sx + 9, sy + 14, 10, 2);
    return;
  }

  if (ch === 'A') {
    // Bubbling Emerald Alchemy Cauldron
    ctx.fillStyle = p.pathLight;
    ctx.fillRect(sx, sy, TILE_PX, TILE_PX);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(sx + 5, sy + 25, 22, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(sx + 5, sy + 11, 22, 15);
    ctx.fillRect(sx + 7, sy + 9, 18, 18);
    ctx.fillStyle = '#334155';
    ctx.fillRect(sx + 7, sy + 12, 14, 9);
    // Glowing bubbling potion
    ctx.fillStyle = '#10b981';
    ctx.fillRect(sx + 8, sy + 9, 16, 4);
    ctx.fillStyle = '#6ee7b7';
    const bShift = frameTick % 4;
    ctx.fillRect(sx + 10 + bShift, sy + 5 - (bShift % 2), 3, 3);
    ctx.fillRect(sx + 18 - bShift, sy + 3 + (bShift % 2), 2, 2);
  }
}

export interface WorldRenderInput {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  heroX: number;
  heroY: number;
  heroWalking: boolean;
  region: RegionConfig;
  clearedActorIds: Set<string>;
  collectedOrbIds: Set<string>;
  showMinimap: boolean;
  highlightPos?: { x: number; y: number } | null;
  nowMs: number;
}

export function renderTopDownWorld({
  ctx,
  W,
  H,
  heroX,
  heroY,
  heroWalking,
  region,
  clearedActorIds,
  collectedOrbIds,
  showMinimap,
  highlightPos,
  nowMs,
}: WorldRenderInput) {
  ctx.imageSmoothingEnabled = false;
  const frameTick = Math.floor(nowMs / 360);

  // Camera centered on hero, clamped smoothly to world bounds
  const worldW = WORLD_COLS * TILE_PX;
  const worldH = WORLD_ROWS * TILE_PX;
  let camX = Math.round(heroX * TILE_PX - W / 2 + TILE_PX / 2);
  let camY = Math.round(heroY * TILE_PX - H / 2 + TILE_PX / 2);

  if (worldW <= W) camX = Math.round((worldW - W) / 2);
  else camX = Math.max(0, Math.min(worldW - W, camX));

  if (worldH <= H) camY = Math.round((worldH - H) / 2);
  else camY = Math.max(0, Math.min(worldH - H, camY));

  // Fill background
  ctx.fillStyle = region.palette.treeDark;
  ctx.fillRect(0, 0, W, H);

  // Draw visible tiles
  const startCol = Math.max(0, Math.floor(camX / TILE_PX) - 1);
  const endCol = Math.min(WORLD_COLS - 1, Math.ceil((camX + W) / TILE_PX) + 1);
  const startRow = Math.max(0, Math.floor(camY / TILE_PX) - 1);
  const endRow = Math.min(WORLD_ROWS - 1, Math.ceil((camY + H) / TILE_PX) + 1);

  for (let gy = startRow; gy <= endRow; gy++) {
    for (let gx = startCol; gx <= endCol; gx++) {
      const ch = WORLD_GRID[gy][gx];
      drawTile(ctx, ch, gx, gy, gx * TILE_PX - camX, gy * TILE_PX - camY, region.palette, frameTick);
    }
  }

  // Interactive highlight ring under nearby object/creature
  if (highlightPos) {
    const hx = highlightPos.x * TILE_PX - camX + TILE_PX / 2;
    const hy = highlightPos.y * TILE_PX - camY + TILE_PX / 2;
    const pulse = 13 + Math.sin(nowMs / 180) * 2.5;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy + 4, pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Draw uncollected Hidden Orbs (Pokéball-style glowing treasures)
  for (const orb of region.orbs) {
    if (collectedOrbIds.has(orb.id)) continue;
    const ox = Math.round(orb.x * TILE_PX - camX);
    const oy = Math.round(orb.y * TILE_PX - camY + Math.sin(nowMs / 260 + orb.x) * 2);
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(ox + 9, oy + 23, 14, 4);
    // Orb body (gold for quest item, crimson-white Pokéball style for ingredients)
    ctx.fillStyle = '#090d16';
    ctx.fillRect(ox + 8, oy + 8, 16, 16);
    ctx.fillStyle = orb.isQuestItem ? '#facc15' : '#ef4444';
    ctx.fillRect(ox + 10, oy + 10, 12, 6);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(ox + 10, oy + 16, 12, 6);
    ctx.fillStyle = '#090d16';
    ctx.fillRect(ox + 9, oy + 15, 14, 2);
    ctx.fillStyle = orb.isQuestItem ? '#fef08a' : '#ffffff';
    ctx.fillRect(ox + 14, oy + 14, 4, 4);
  }

  // Collect drawables sorted by Y for crisp RPG depth overlap (actors + hero)
  const entities: { y: number; draw: () => void }[] = [];

  for (const actor of region.actors) {
    const ax = Math.round(actor.x * TILE_PX - camX);
    const ay = Math.round(actor.y * TILE_PX - camY);
    const cleared = clearedActorIds.has(actor.id);
    const isBoss = actor.role === 'boss';
    const size = isBoss ? 40 : 34;
    const bob =
      actor.creature === 'owl' || actor.creature === 'phoenix' || actor.creature === 'dragon'
        ? Math.round(Math.sin(nowMs / 250 + actor.x) * 2.5)
        : 0;

    entities.push({
      y: actor.y,
      draw: () => {
        // Ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.beginPath();
        ctx.ellipse(ax + 16, ay + 28, isBoss ? 14 : 11, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        const spr = getCreatureCanvas(actor.creature, actor.spriteColor, actor.accentColor, cleared);
        ctx.drawImage(spr, ax + (32 - size) / 2, ay + (32 - size) + bob - 2, size, size);

        // Status badge (! or ✓)
        const badgeY = ay - (isBoss ? 10 : 4) + (cleared ? 0 : Math.round(Math.sin(nowMs / 220) * 2));
        ctx.fillStyle = 'rgba(9, 14, 26, 0.85)';
        ctx.fillRect(ax + 9, badgeY - 10, 14, 12);
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = cleared ? '#34d399' : isBoss ? '#fde047' : '#fbbf24';
        ctx.fillText(cleared ? '✓' : '!', ax + 16, badgeY - 1);

        // Crisp Nameplate when hero is nearby
        const d = Math.hypot(actor.x - heroX, actor.y - heroY);
        if (d < 4.5) {
          ctx.font = 'bold 9px sans-serif';
          const tw = ctx.measureText(actor.name).width + 10;
          ctx.fillStyle = 'rgba(9, 14, 26, 0.82)';
          ctx.fillRect(Math.round(ax + 16 - tw / 2), ay + 30, tw, 13);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(actor.name, ax + 16, ay + 40);
        }
      },
    });
  }

  // Hero entity
  entities.push({
    y: heroY,
    draw: () => {
      const hx = Math.round(heroX * TILE_PX - camX);
      const hy = Math.round(heroY * TILE_PX - camY);
      const walkFrame = heroWalking && Math.floor(nowMs / 150) % 2 === 1;
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(hx + 16, hy + 28, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(getHeroCanvas(walkFrame), hx, hy - 2, 32, 32);
    },
  });

  entities.sort((a, b) => a.y - b.y);
  for (const e of entities) e.draw();

  // Optional crisp top-left Mini-Map
  if (showMinimap) {
    const cell = 4;
    const ox = 8;
    const oy = 8;
    ctx.fillStyle = 'rgba(9, 14, 26, 0.82)';
    ctx.fillRect(ox - 3, oy - 3, WORLD_COLS * cell + 6, WORLD_ROWS * cell + 6);
    for (let gy = 0; gy < WORLD_ROWS; gy++) {
      for (let gx = 0; gx < WORLD_COLS; gx++) {
        const ch = WORLD_GRID[gy][gx];
        if (ch === 'W') ctx.fillStyle = region.palette.waterMid;
        else if (ch === 'T' || ch === 'R') ctx.fillStyle = region.palette.treeDark;
        else if (ch === 'P' || ch === 'B') ctx.fillStyle = region.palette.pathLight;
        else if (ch === 'A') ctx.fillStyle = '#10b981';
        else ctx.fillStyle = region.palette.grassMid;
        ctx.fillRect(ox + gx * cell, oy + gy * cell, cell, cell);
      }
    }
    // Uncollected orb pips
    for (const orb of region.orbs) {
      if (collectedOrbIds.has(orb.id)) continue;
      ctx.fillStyle = orb.isQuestItem ? '#facc15' : '#ef4444';
      ctx.fillRect(ox + Math.floor(orb.x) * cell, oy + Math.floor(orb.y) * cell, cell, cell);
    }
    // Actor pips
    for (const a of region.actors) {
      ctx.fillStyle = clearedActorIds.has(a.id) ? '#64748b' : a.spriteColor;
      ctx.fillRect(ox + Math.floor(a.x) * cell, oy + Math.floor(a.y) * cell, cell, cell);
    }
    // Hero dot
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox + Math.floor(heroX) * cell, oy + Math.floor(heroY) * cell, cell, cell);
  }
}

export type NearbyTarget =
  | { kind: 'actor'; actor: DungeonActor; x: number; y: number }
  | { kind: 'orb'; orb: HiddenOrb; x: number; y: number }
  | { kind: 'sign'; sign: { id: string; title: string; bodyEs: string; exampleEn: string }; x: number; y: number }
  | { kind: 'cauldron'; x: number; y: number };

export function findNearestInteractable(
  hx: number,
  hy: number,
  region: RegionConfig,
  collectedOrbIds: Set<string>
): NearbyTarget | null {
  let best: NearbyTarget | null = null;
  let bestDist = 1.65;

  for (const orb of region.orbs) {
    if (collectedOrbIds.has(orb.id)) continue;
    const d = Math.hypot(orb.x - hx, orb.y - hy);
    if (d < bestDist) {
      best = { kind: 'orb', orb, x: orb.x, y: orb.y };
      bestDist = d;
    }
  }

  const dCauldron = Math.hypot(region.cauldronPos.x - hx, region.cauldronPos.y - hy);
  if (dCauldron < bestDist) {
    best = { kind: 'cauldron', x: region.cauldronPos.x, y: region.cauldronPos.y };
    bestDist = dCauldron;
  }

  for (const sign of region.signs) {
    const d = Math.hypot(sign.x - hx, sign.y - hy);
    if (d < bestDist) {
      best = { kind: 'sign', sign, x: sign.x, y: sign.y };
      bestDist = d;
    }
  }

  for (const actor of region.actors) {
    const d = Math.hypot(actor.x - hx, actor.y - hy);
    if (d < bestDist + 0.2) {
      best = { kind: 'actor', actor, x: actor.x, y: actor.y };
      bestDist = d;
    }
  }

  return best;
}
