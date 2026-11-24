import { DUNGEON_GRID, type DungeonActor, type FloorConfig } from '../data/dungeonMaps';

const FOV = Math.PI / 3;

// Crisp 10x14 retro pixel-art humanoid silhouettes per role
const SPRITE_PATTERN = [
  '....11....',
  '...1221...',
  '...1221...',
  '....11....',
  '..111111..',
  '.11211211.',
  '.11111111.',
  '.1.1111.1.',
  '...1111...',
  '...1..1...',
  '...1..1...',
  '..11..11..',
];

const BOSS_CROWN = [
  '.2.2222.2.',
  '.22222222.',
];

export function renderDungeonFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  px: number,
  py: number,
  angle: number,
  bobY: number,
  floor: FloorConfig,
  clearedActorIds: Set<string>,
  nowMs: number
) {
  const horizon = Math.floor(H / 2 + bobY);

  // Ceiling & Floor
  ctx.fillStyle = floor.ceilingColor;
  ctx.fillRect(0, 0, W, Math.max(0, horizon));
  ctx.fillStyle = floor.floorColor;
  ctx.fillRect(0, Math.max(0, horizon), W, H - Math.max(0, horizon));

  // Floor horizon depth bands
  for (let y = Math.max(0, horizon); y < H; y += 3) {
    const depth = (y - horizon) / Math.max(1, H - horizon);
    ctx.fillStyle = `rgba(255,255,255,${(depth * 0.055).toFixed(3)})`;
    ctx.fillRect(0, y, W, 1);
  }

  // Z-Buffer for proper sprite occlusion behind walls
  const zBuffer = new Float32Array(W);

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

    const wallH = Math.min(H * 2.2, Math.floor((H * 0.92) / perpDist));
    const startY = Math.floor(horizon - wallH / 2);

    let wallX = side === 0 ? py + rawDist * dirY : px + rawDist * dirX;
    wallX -= Math.floor(wallX);

    let [r, g, b] = side === 1 ? floor.wallAlt : floor.wallColor;
    if (hit === 2) {
      // Golden Boss Hall Pillars
      [r, g, b] = side === 1 ? [146, 108, 28] : [202, 152, 38];
    }

    const seam = wallX < 0.04 || wallX > 0.96 || Math.abs(wallX - 0.5) < 0.024;
    const shade = Math.max(0.18, 1 - perpDist / 12.5) * (seam ? 0.65 : 1);

    ctx.fillStyle = `rgb(${Math.round(r * shade)},${Math.round(g * shade)},${Math.round(b * shade)})`;
    ctx.fillRect(col, startY, 1, wallH);

    if (wallH > 18) {
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      for (let band = 1; band <= 3; band++) {
        ctx.fillRect(col, startY + Math.floor((wallH * band) / 4), 1, 1);
      }
    }
  }

  // Render Actors (NPCs) as Z-buffered DOOM sprites sorted far -> near
  const sortedActors = floor.actors
    .map((actor) => {
      const dx = actor.x - px;
      const dy = actor.y - py;
      return { actor, dist: Math.hypot(dx, dy), dx, dy };
    })
    .sort((a, b) => b.dist - a.dist);

  const pulse = Math.sin(nowMs / 240) * 1.5;

  for (const { actor, dist, dx, dy } of sortedActors) {
    if (dist < 0.35 || dist > 13) continue;

    let spriteAngle = Math.atan2(dy, dx) - angle;
    while (spriteAngle < -Math.PI) spriteAngle += Math.PI * 2;
    while (spriteAngle > Math.PI) spriteAngle -= Math.PI * 2;

    if (Math.abs(spriteAngle) > FOV * 0.72) continue;

    const perpDist = Math.max(0.3, dist * Math.cos(spriteAngle));
    const screenX = Math.floor((0.5 + spriteAngle / FOV) * W);

    const scaleBoost = actor.role === 'boss' ? 0.95 : 0.76;
    const spriteH = Math.min(H * 1.6, Math.floor((H * scaleBoost) / perpDist));
    const spriteW = Math.max(6, Math.floor(spriteH * 0.72));
    const drawStartX = Math.floor(screenX - spriteW / 2);
    const drawStartY = Math.floor(horizon - spriteH * 0.36 + (actor.role === 'boss' ? -2 : 0));

    const pattern = actor.role === 'boss' ? [...BOSS_CROWN, ...SPRITE_PATTERN] : SPRITE_PATTERN;
    const rows = pattern.length;
    const cols = pattern[0].length;
    const cleared = clearedActorIds.has(actor.id);

    const pixelW = spriteW / cols;
    const pixelH = spriteH / rows;

    let anyVisible = false;
    for (let sx = 0; sx < cols; sx++) {
      const colStart = Math.floor(drawStartX + sx * pixelW);
      const colEnd = Math.max(colStart + 1, Math.floor(drawStartX + (sx + 1) * pixelW));

      for (let x = colStart; x < colEnd; x++) {
        if (x < 0 || x >= W || perpDist >= zBuffer[x]) continue;
        anyVisible = true;
        for (let sy = 0; sy < rows; sy++) {
          const ch = pattern[sy][sx];
          if (ch === '.') continue;
          ctx.fillStyle = cleared
            ? ch === '2'
              ? '#cbd5e1'
              : '#64748b'
            : ch === '2'
            ? actor.accentColor
            : actor.spriteColor;
          const pyTop = Math.floor(drawStartY + sy * pixelH);
          const pyH = Math.max(1, Math.ceil(pixelH));
          ctx.fillRect(x, pyTop, 1, pyH);
        }
      }
    }

    // Floating status marker (! or ✓) above visible sprite
    if (anyVisible && screenX >= 10 && screenX <= W - 10) {
      const markerY = Math.max(12, Math.floor(drawStartY - 8 + (cleared ? 0 : pulse)));
      ctx.font = `bold ${Math.max(8, Math.min(13, Math.floor(spriteH * 0.22)))}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = cleared ? '#34d399' : actor.role === 'boss' ? '#fde047' : '#fbbf24';
      ctx.fillText(cleared ? '✓' : '!', screenX, markerY);

      if (dist < 4.2) {
        ctx.font = 'bold 8px sans-serif';
        ctx.fillStyle = 'rgba(5,10,20,0.75)';
        const label = actor.name;
        const tw = ctx.measureText(label).width + 8;
        ctx.fillRect(Math.floor(screenX - tw / 2), markerY - 19, tw, 11);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, screenX, markerY - 11);
      }
    }
  }

  // Mini-Map (top-left) showing walls + all 6 actor dots
  const cell = Math.max(3, Math.floor(W / 62));
  const ox = 8;
  const oy = 8;
  ctx.fillStyle = 'rgba(5,10,20,0.82)';
  ctx.fillRect(
    ox - 3,
    oy - 3,
    DUNGEON_GRID[0].length * cell + 6,
    DUNGEON_GRID.length * cell + 6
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
      Math.floor(ox + actor.x * cell - 1),
      Math.floor(oy + actor.y * cell - 1),
      3,
      3
    );
  }

  // Player dot & facing vector
  const mx = ox + px * cell;
  const my = oy + py * cell;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(mx - 1, my - 1, 3, 3);
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.lineTo(mx + Math.cos(angle) * 7, my + Math.sin(angle) * 7);
  ctx.stroke();

  // Center crosshair
  ctx.fillStyle = 'rgba(248,250,252,0.5)';
  ctx.fillRect(Math.floor(W / 2) - 4, Math.floor(H / 2), 9, 1);
  ctx.fillRect(Math.floor(W / 2), Math.floor(H / 2) - 4, 1, 9);
}

export function findNearestActor(
  px: number,
  py: number,
  angle: number,
  actors: DungeonActor[]
): DungeonActor | null {
  let best: DungeonActor | null = null;
  let bestDist = 2.15;
  for (const a of actors) {
    const dx = a.x - px;
    const dy = a.y - py;
    const d = Math.hypot(dx, dy);
    if (d < bestDist) {
      // Slightly prefer actors roughly in front of the player, or very close (<1.3)
      let diff = Math.atan2(dy, dx) - angle;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      if (d < 1.35 || Math.abs(diff) < Math.PI / 2.2) {
        best = a;
        bestDist = d;
      }
    }
  }
  return best;
}
