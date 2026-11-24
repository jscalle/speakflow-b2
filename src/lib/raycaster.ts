import { DUNGEON_GRID, type CreatureType, type DungeonActor, type FloorConfig } from '../data/dungeonMaps';

const FOV = Math.PI / 3;
const TEX_SIZE = 64;

// 16x16 multi-color pixel-art mythological creatures!
// Legend: '.' transparent, 'k' dark outline, '1' primary color, '2' light highlight, '3' accent/belly/gold, 'e' glowing eye, 'w' white glint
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

// Cache pre-baked offscreen sprite & wall textures for fast 60 FPS blitting
const spriteCache = new Map<string, HTMLCanvasElement>();
const wallTexCache = new Map<string, HTMLCanvasElement>();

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

function getCreatureSprite(
  creature: CreatureType,
  primaryHex: string,
  accentHex: string,
  cleared: boolean
): HTMLCanvasElement {
  const key = `${creature}-${primaryHex}-${accentHex}-${cleared ? 1 : 0}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const grid = CREATURE_GRIDS[creature];
  const h = grid.length;
  const w = grid[0].length;
  const scale = 4; // 64x64 crisp internal sprite texture
  const off = document.createElement('canvas');
  off.width = w * scale;
  off.height = h * scale;
  const ctx = off.getContext('2d')!;

  const p1 = cleared ? '#64748b' : primaryHex;
  const p2 = cleared ? '#94a3b8' : tintHex(primaryHex, 1.32);
  const p3 = cleared ? '#cbd5e1' : accentHex;
  const eye = cleared ? '#34d399' : '#fef08a';

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = grid[y][x];
      if (ch === '.') continue;
      if (ch === 'k') ctx.fillStyle = '#090d16';
      else if (ch === '1') ctx.fillStyle = p1;
      else if (ch === '2') ctx.fillStyle = p2;
      else if (ch === '3') ctx.fillStyle = p3;
      else if (ch === 'e') ctx.fillStyle = eye;
      else if (ch === 'w') ctx.fillStyle = '#ffffff';
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }

  spriteCache.set(key, off);
  return off;
}

function getWallTexture(base: [number, number, number], isBossPillar: boolean): HTMLCanvasElement {
  const key = `${base.join(',')}-${isBossPillar ? 'boss' : 'wall'}`;
  const cached = wallTexCache.get(key);
  if (cached) return cached;

  const off = document.createElement('canvas');
  off.width = TEX_SIZE;
  off.height = TEX_SIZE;
  const ctx = off.getContext('2d')!;
  const [r, g, b] = base;

  const rgb = (f: number) =>
    `rgb(${Math.min(255, Math.max(0, Math.round(r * f)))},${Math.min(
      255,
      Math.max(0, Math.round(g * f))
    )},${Math.min(255, Math.max(0, Math.round(b * f)))})`;

  // Stone base (64x64 high-detail pixel masonry)
  ctx.fillStyle = rgb(0.95);
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 8 courses of detailed stone bricks with bevels, grain, and mortar
  const rows = 8;
  const rowH = TEX_SIZE / rows;
  const brickW = 16;
  for (let row = 0; row < rows; row++) {
    const y = row * rowH;
    const offset = row % 2 === 0 ? 0 : brickW / 2;

    for (let bx = -1; bx < 5; bx++) {
      const x = bx * brickW + offset;
      const hash = ((row * 17 + bx * 31) & 7) / 7;
      const tone = 0.86 + hash * 0.24;
      ctx.fillStyle = rgb(tone);
      ctx.fillRect(x + 1, y + 1, brickW - 2, rowH - 2);
      // Top bevel highlight
      ctx.fillStyle = rgb(tone * 1.18);
      ctx.fillRect(x + 1, y + 1, brickW - 2, 1);
      // Left subtle highlight
      ctx.fillStyle = rgb(tone * 1.1);
      ctx.fillRect(x + 1, y + 1, 1, rowH - 2);
      // Bottom shadow
      ctx.fillStyle = rgb(tone * 0.72);
      ctx.fillRect(x + 1, y + rowH - 2, brickW - 2, 1);
      // Subtle pixel stone speckle
      ctx.fillStyle = rgb(tone * 0.82);
      ctx.fillRect(x + 4 + ((row * 3) % 7), y + 3, 2, 1);
    }

    // Horizontal mortar
    ctx.fillStyle = 'rgba(6, 10, 18, 0.58)';
    ctx.fillRect(0, y, TEX_SIZE, 1);
  }

  // Vertical mortar
  ctx.fillStyle = 'rgba(6, 10, 18, 0.54)';
  for (let row = 0; row < rows; row++) {
    const y = row * rowH;
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let x = offset; x < TEX_SIZE; x += brickW) {
      ctx.fillRect(x, y, 1, rowH);
    }
  }

  // Carved glowing rune strip on Boss Hall pillars
  if (isBossPillar) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.52)';
    ctx.fillRect(28, 6, 8, TEX_SIZE - 12);
    ctx.fillStyle = 'rgba(120, 53, 15, 0.65)';
    for (let ry = 12; ry < TEX_SIZE - 12; ry += 10) {
      ctx.fillRect(30, ry, 4, 4);
    }
  }

  wallTexCache.set(key, off);
  return off;
}

export function renderDungeonFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  px: number,
  py: number,
  angle: number,
  bobY: number,
  pitchY: number,
  floor: FloorConfig,
  clearedActorIds: Set<string>,
  nowMs: number,
  showMinimap = true
) {
  ctx.imageSmoothingEnabled = false;
  const horizon = Math.floor(H / 2 + bobY + pitchY);

  // Atmospheric Ceiling & Floor Gradients
  const ceilGrad = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizon));
  ceilGrad.addColorStop(0, floor.ceilingColor);
  ceilGrad.addColorStop(1, '#04070e');
  ctx.fillStyle = ceilGrad;
  ctx.fillRect(0, 0, W, Math.max(0, horizon));

  const floorGrad = ctx.createLinearGradient(0, Math.max(0, horizon), 0, H);
  floorGrad.addColorStop(0, '#050912');
  floorGrad.addColorStop(1, floor.floorColor);
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, Math.max(0, horizon), W, H - Math.max(0, horizon));

  // Subtle dungeon floor tiles
  for (let y = Math.max(0, horizon + 2); y < H; y += 5) {
    const depth = (y - horizon) / Math.max(1, H - horizon);
    ctx.fillStyle = `rgba(255,255,255,${(depth * 0.045).toFixed(3)})`;
    ctx.fillRect(0, y, W, 1);
  }

  const wallTexMain = getWallTexture(floor.wallColor, false);
  const wallTexAlt = getWallTexture(floor.wallAlt, false);
  const bossTexMain = getWallTexture([206, 154, 42], true);
  const bossTexAlt = getWallTexture([154, 112, 30], true);

  const zBuffer = new Float32Array(W);

  // High-res textured column raycaster
  for (let col = 0; col < W; col++) {
    const rayAngle = angle - FOV / 2 + (col / W) * FOV;
    const dirX = Math.cos(rayAngle);
    const dirY = Math.sin(rayAngle);

    let mapX = Math.floor(px);
    let mapY = Math.floor(py);

    const deltaX = Math.abs(1 / (dirX || 1e-6));
    const deltaY = Math.abs(1 / (dirY || 1e-6));

    let stepX: number;
    let stepY: number;
    let sideDistX: number;
    let sideDistY: number;

    if (dirX < 0) {
      stepX = -1;
      sideDistX = (px - mapX) * deltaX;
    } else {
      stepX = 1;
      sideDistX = (mapX + 1.0 - px) * deltaX;
    }
    if (dirY < 0) {
      stepY = -1;
      sideDistY = (py - mapY) * deltaY;
    } else {
      stepY = 1;
      sideDistY = (mapY + 1.0 - py) * deltaY;
    }

    let hit = 0;
    let side = 0;
    for (let i = 0; i < 28; i++) {
      if (sideDistX < sideDistY) {
        sideDistX += deltaX;
        mapX += stepX;
        side = 0;
      } else {
        sideDistY += deltaY;
        mapY += stepY;
        side = 1;
      }
      const tile = DUNGEON_GRID[mapY]?.[mapX] ?? 1;
      if (tile > 0) {
        hit = tile;
        break;
      }
    }

    const rawDist =
      side === 0
        ? (mapX - px + (1 - stepX) / 2) / (dirX || 1e-6)
        : (mapY - py + (1 - stepY) / 2) / (dirY || 1e-6);
    const perpDist = Math.max(0.15, rawDist * Math.cos(rayAngle - angle));
    zBuffer[col] = perpDist;

    const wallH = Math.min(H * 2.4, Math.floor((H * 0.94) / perpDist));
    const startY = Math.floor(horizon - wallH / 2);

    let wallX = side === 0 ? py + rawDist * dirY : px + rawDist * dirX;
    wallX -= Math.floor(wallX);
    const texX = Math.min(TEX_SIZE - 1, Math.max(0, Math.floor(wallX * TEX_SIZE)));

    const tex =
      hit === 2 ? (side === 1 ? bossTexAlt : bossTexMain) : side === 1 ? wallTexAlt : wallTexMain;

    ctx.drawImage(tex, texX, 0, 1, TEX_SIZE, col, startY, 1, wallH);

    // Distance atmospheric fog overlay
    const fogAlpha = Math.min(0.76, Math.max(0, (perpDist - 1.4) / 11.5));
    if (fogAlpha > 0.02) {
      ctx.fillStyle = `rgba(4, 8, 16, ${fogAlpha.toFixed(2)})`;
      ctx.fillRect(col, startY, 1, wallH);
    }
  }

  // Render Mythological Creature Sprites (Z-buffered per column, sorted far -> near)
  const sortedActors = floor.actors
    .map((actor) => {
      const dx = actor.x - px;
      const dy = actor.y - py;
      return { actor, dist: Math.hypot(dx, dy), dx, dy };
    })
    .sort((a, b) => b.dist - a.dist);

  const idleFloat = Math.sin(nowMs / 280) * 2.5;

  for (const { actor, dist, dx, dy } of sortedActors) {
    if (dist < 0.35 || dist > 13) continue;

    let spriteAngle = Math.atan2(dy, dx) - angle;
    while (spriteAngle < -Math.PI) spriteAngle += Math.PI * 2;
    while (spriteAngle > Math.PI) spriteAngle -= Math.PI * 2;

    if (Math.abs(spriteAngle) > FOV * 0.72) continue;

    const perpDist = Math.max(0.3, dist * Math.cos(spriteAngle));
    const screenX = Math.floor((0.5 + spriteAngle / FOV) * W);

    const scaleBoost = actor.role === 'boss' ? 0.92 : 0.74;
    const spriteSize = Math.min(H * 1.5, Math.floor((H * scaleBoost) / perpDist));
    const drawStartX = Math.floor(screenX - spriteSize / 2);
    const hoverOffset =
      actor.creature === 'owl' || actor.creature === 'phoenix' || actor.creature === 'dragon'
        ? idleFloat
        : 0;
    const drawStartY = Math.floor(horizon - spriteSize * 0.36 + hoverOffset);

    const cleared = clearedActorIds.has(actor.id);
    const spriteTex = getCreatureSprite(actor.creature, actor.spriteColor, actor.accentColor, cleared);

    // Soft ground shadow under creature
    const shadowY = Math.floor(horizon + spriteSize * 0.56);
    const shadowW = Math.floor(spriteSize * 0.56);
    if (screenX >= 0 && screenX < W && perpDist < zBuffer[screenX]) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.ellipse(screenX, shadowY, Math.max(4, shadowW / 2), Math.max(2, spriteSize * 0.07), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Column-by-column Z-buffered crisp sprite draw
    let anyVisible = false;
    const xMin = Math.max(0, drawStartX);
    const xMax = Math.min(W - 1, drawStartX + spriteSize);
    for (let x = xMin; x <= xMax; x++) {
      if (perpDist >= zBuffer[x]) continue;
      anyVisible = true;
      const u = (x - drawStartX) / Math.max(1, spriteSize);
      const srcX = Math.min(spriteTex.width - 1, Math.max(0, Math.floor(u * spriteTex.width)));
      ctx.drawImage(spriteTex, srcX, 0, 1, spriteTex.height, x, drawStartY, 1, spriteSize);
    }

    // Floating crisp status badge (! or ✓) + nameplate
    if (anyVisible && screenX >= 14 && screenX <= W - 14) {
      const markerY = Math.max(18, Math.floor(drawStartY - 8 + (cleared ? 0 : idleFloat * 0.6)));
      const fontSize = Math.max(11, Math.min(18, Math.floor(spriteSize * 0.18)));
      ctx.font = `bold ${fontSize}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = cleared ? '#34d399' : actor.role === 'boss' ? '#fde047' : '#fbbf24';
      ctx.fillText(cleared ? '✓' : '!', screenX, markerY);

      if (dist < 4.8) {
        ctx.font = 'bold 11px sans-serif';
        const label = actor.name;
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(5, 10, 20, 0.82)';
        ctx.fillRect(Math.floor(screenX - tw / 2), markerY - 26, tw, 16);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, screenX, markerY - 14);
      }
    }
  }

  // Crisp Mini-Map (top-left)
  if (showMinimap) {
    const cell = Math.max(5, Math.floor(W / 68));
    const ox = 12;
    const oy = 12;
    ctx.fillStyle = 'rgba(5,10,20,0.84)';
    ctx.fillRect(
      ox - 4,
      oy - 4,
      DUNGEON_GRID[0].length * cell + 8,
      DUNGEON_GRID.length * cell + 8
    );

    for (let gy = 0; gy < DUNGEON_GRID.length; gy++) {
      for (let gx = 0; gx < DUNGEON_GRID[gy].length; gx++) {
        const tile = DUNGEON_GRID[gy][gx];
        if (tile === 0) continue;
        ctx.fillStyle = tile === 2 ? '#ca8a04' : '#334155';
        ctx.fillRect(ox + gx * cell, oy + gy * cell, cell - 1, cell - 1);
      }
    }

    for (const actor of floor.actors) {
      const cleared = clearedActorIds.has(actor.id);
      ctx.fillStyle = cleared ? '#475569' : actor.spriteColor;
      ctx.fillRect(
        Math.floor(ox + actor.x * cell - 2),
        Math.floor(oy + actor.y * cell - 2),
        4,
        4
      );
    }

    const mx = ox + px * cell;
    const my = oy + py * cell;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - 2, my - 2, 4, 4);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + Math.cos(angle) * 10, my + Math.sin(angle) * 10);
    ctx.stroke();
  }

  // Crisp center crosshair
  ctx.fillStyle = 'rgba(248,250,252,0.48)';
  ctx.fillRect(Math.floor(W / 2) - 6, Math.floor(H / 2), 13, 1);
  ctx.fillRect(Math.floor(W / 2), Math.floor(H / 2) - 6, 1, 13);
}

export function findNearestActor(
  px: number,
  py: number,
  angle: number,
  actors: DungeonActor[]
): DungeonActor | null {
  let best: DungeonActor | null = null;
  let bestDist = 2.25;
  for (const a of actors) {
    const dx = a.x - px;
    const dy = a.y - py;
    const d = Math.hypot(dx, dy);
    if (d < bestDist) {
      let diff = Math.atan2(dy, dx) - angle;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      if (d < 1.4 || Math.abs(diff) < Math.PI / 2.2) {
        best = a;
        bestDist = d;
      }
    }
  }
  return best;
}
