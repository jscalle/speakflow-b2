import type { RankId } from '../types';
import { FLOORS, RANK_ORDER, type CreatureType, type DungeonActor, type SpanglishTrap } from './dungeonMaps';

export { RANK_ORDER, type CreatureType, type DungeonActor, type SpanglishTrap };

// 22 cols x 18 rows Pokémon GBA/DS-inspired Top-Down Overworld Map
// T = Tree (solid), R = Rock (solid), W = Water (solid), B = Wooden Bridge (walkable)
// G = Grass, F = Flowers, H = Tall grass, P = Dirt path, S = Signpost (solid/interact)
// A = Alchemy Cauldron (solid/interact)
export const OVERWORLD_MAP: string[] = [
  'TTTTTTTTTWWWWTTTTTTTTT',
  'TGGGGGGGTWBBWTGGGGGGGT',
  'TGGFGGGTTWBBWTTGGFGGGT',
  'TGGPGGGGGWBBWGGGGPGGGT',
  'TGGPPPPPPPPPPTGGGPGGGT',
  'TGGPHHGGGPPGGTTTTPGGGT',
  'TGGPHHGGGPPGGGGGGPGGGT',
  'TTTPGGGGGPPGGFGGGPGGGT',
  'TGGPPPPPPPPPPPPPPPGGGT',
  'TGGPGGFGGPPGGWWWWWGGGT',
  'TGGPGGGGAPPGGWGGGGGGGT',
  'TGGPGHGGGPPSGWGGFGGGGT',
  'TGGPGHHGGPPGGWGGHGGGGT',
  'TGGPPPPPPPPPPBBBBGGGG', // fixed to 22 chars below
  'TGGFGGGGGPPGGWGGPGGGGT',
  'TGGGRGGGGPPGGWGGPGGGGT',
  'TGGGGGGSGPPGGWWWPGGGGT',
  'TTTTTTTTTTTTTTTTTTTTTT',
];

// Guarantee exact 22-char rows cleanly
export const WORLD_GRID: string[] = [
  'TTTTTTTTTWWWWTTTTTTTTT',
  'TGGGGGGGTWBBWTGGGGGGGT',
  'TGGFGGGTTWBBWTTGGFGGGT',
  'TGGPGGGGGWBBWGGGGPGGGT',
  'TGGPPPPPPPPPPGGGGPGGGT',
  'TGGPHHGGGPPGGTTTTPGGGT',
  'TGGPHHGGGPPGGGGGGPGGGT',
  'TTTPGGGGGPPGGFGGGPGGGT',
  'TGGPPPPPPPPPPPPPPPGGGT',
  'TGGPGGFGGPPGGWWWWWGGGT',
  'TGGPGGGGAPPGGWGGGGGGGT',
  'TGGPGHGGGPPSGWGGFGGGGT',
  'TGGPGHHGGPPGGWGGHGGGGT',
  'TGGPPPPPPPPPPBBBGGGGGT',
  'TGGFGGGGGPPGGWGGPGGGGT',
  'TGGGRGGGGPPGGWGGPGGGGT',
  'TGGGGGGSGPPGGWWWPGGGGT',
  'TTTTTTTTTTTTTTTTTTTTTT',
];

export const WORLD_COLS = WORLD_GRID[0].length; // 22
export const WORLD_ROWS = WORLD_GRID.length; // 18
export const HERO_SPAWN = { x: 10.0, y: 15.2 };

export interface BiomePalette {
  grassLight: string;
  grassMid: string;
  grassDark: string;
  pathLight: string;
  pathDark: string;
  treeTop: string;
  treeMid: string;
  treeDark: string;
  waterLight: string;
  waterMid: string;
  waterDark: string;
  flowerA: string;
  flowerB: string;
  accentHex: string;
}

export interface HiddenOrb {
  id: string;
  x: number;
  y: number;
  label: string;
  isQuestItem?: boolean;
  givesIngredients?: string[];
  secretTipEs: string;
  exampleEn: string;
}

export interface WorldSign {
  id: string;
  x: number;
  y: number;
  title: string;
  bodyEs: string;
  exampleEn: string;
}

export interface AlchemyRecipe {
  id: string;
  partA: string; // e.g. "WAKE"
  partB: string; // e.g. "UP"
  result: string; // e.g. "wake up"
  meaningEs: string;
  exampleEn: string;
  clueEs: string;
}

export interface RegionConfig {
  rank: RankId;
  regionName: string;
  title: string;
  subtitle: string;
  storyIntroEs: string;
  questItemName: string;
  questItemId: string;
  deliveryActorId: string;
  palette: BiomePalette;
  actors: DungeonActor[];
  traps: SpanglishTrap[];
  orbs: HiddenOrb[];
  signs: WorldSign[];
  recipes: AlchemyRecipe[];
  cauldronPos: { x: number; y: number };
}

// Coords for the 6 mythical creatures on the 22x18 Top-Down Overworld
const ACTOR_COORDS: Record<string, { x: number; y: number; roomName: string }> = {
  mentor: { x: 10.0, y: 12.2, roomName: 'Plaza Central' },
  scene1: { x: 3.0, y: 11.5, roomName: 'Sendero del Bosque (Oeste)' },
  scene2: { x: 18.2, y: 13.0, roomName: 'Isla del Puente (Este)' },
  scene3: { x: 3.5, y: 2.5, roomName: 'Claro de Flores (Noroeste)' },
  defuser: { x: 18.5, y: 2.8, roomName: 'Bosque de Chispas (Noreste)' },
  boss: { x: 10.5, y: 2.0, roomName: 'Santuario del Puente Norte' },
};

const BIOMES: Record<RankId, { regionName: string; palette: BiomePalette }> = {
  A1: {
    regionName: 'Aldea Verde',
    palette: {
      grassLight: '#6cc858',
      grassMid: '#58b347',
      grassDark: '#449936',
      pathLight: '#e5cf94',
      pathDark: '#c9ae6e',
      treeTop: '#3c9e47',
      treeMid: '#277a35',
      treeDark: '#175224',
      waterLight: '#4cb8f0',
      waterMid: '#2d93d6',
      waterDark: '#1d6fa8',
      flowerA: '#fef08a',
      flowerB: '#fb7185',
      accentHex: '#34d399',
    },
  },
  A2: {
    regionName: 'Puerto Brisa',
    palette: {
      grassLight: '#5ec287',
      grassMid: '#48a872',
      grassDark: '#358a5b',
      pathLight: '#f2dfb1',
      pathDark: '#d6be89',
      treeTop: '#2f9978',
      treeMid: '#1f755c',
      treeDark: '#134e3e',
      waterLight: '#38bdf8',
      waterMid: '#0284c7',
      waterDark: '#0369a1',
      flowerA: '#fde047',
      flowerB: '#f472b6',
      accentHex: '#60a5fa',
    },
  },
  B1: {
    regionName: 'Valle Engranaje',
    palette: {
      grassLight: '#9cc254',
      grassMid: '#82a840',
      grassDark: '#698c2e',
      pathLight: '#dfcaa0',
      pathDark: '#bfa678',
      treeTop: '#d97726',
      treeMid: '#b55618',
      treeDark: '#7c360f',
      waterLight: '#55b8d9',
      waterMid: '#3393b5',
      waterDark: '#1f6c8a',
      flowerA: '#fed7aa',
      flowerB: '#fbbf24',
      accentHex: '#fbbf24',
    },
  },
  B2: {
    regionName: 'Cumbres Carmesí',
    palette: {
      grassLight: '#7db569',
      grassMid: '#639952',
      grassDark: '#4c7d3e',
      pathLight: '#d4c3b4',
      pathDark: '#b39f8d',
      treeTop: '#c24156',
      treeMid: '#96283c',
      treeDark: '#631727',
      waterLight: '#5aa6e8',
      waterMid: '#387ec2',
      waterDark: '#235994',
      flowerA: '#fecdd3',
      flowerB: '#fde047',
      accentHex: '#fb7185',
    },
  },
  C1: {
    regionName: 'Bosque Amatista',
    palette: {
      grassLight: '#6da88d',
      grassMid: '#548c73',
      grassDark: '#3d6e58',
      pathLight: '#cfc4de',
      pathDark: '#ada0c2',
      treeTop: '#8b5cf6',
      treeMid: '#6d3fd1',
      treeDark: '#4c2699',
      waterLight: '#67e8f9',
      waterMid: '#22b8cf',
      waterDark: '#0f8299',
      flowerA: '#e9d5ff',
      flowerB: '#f9a8d4',
      accentHex: '#c084fc',
    },
  },
  C2: {
    regionName: 'Islas Doradas',
    palette: {
      grassLight: '#95cf69',
      grassMid: '#7cb552',
      grassDark: '#60963c',
      pathLight: '#f5e4b3',
      pathDark: '#d9c082',
      treeTop: '#eab308',
      treeMid: '#ca8a04',
      treeDark: '#854d0e',
      waterLight: '#34d399',
      waterMid: '#10b981',
      waterDark: '#047857',
      flowerA: '#fef9c3',
      flowerB: '#fca5a5',
      accentHex: '#facc15',
    },
  },
};

const REGION_LORE: Record<
  RankId,
  {
    storyIntroEs: string;
    questItemName: string;
    recipes: AlchemyRecipe[];
    signs: Omit<WorldSign, 'id'>[];
  }
> = {
  A1: {
    storyIntroEs:
      'La Niebla de la Traducción selló el puente hacia Puerto Brisa (A2). Habla con el Búho Mentor, encuentra el Grano de Café Mágico escondido en el bosque para Kitsune Sam y forja 2 pociones de Phrasal Verbs en el Caldero.',
    questItemName: 'Grano de Café Mágico',
    recipes: [
      {
        id: 'A1-rec1',
        partA: 'WAKE',
        partB: 'UP',
        result: 'wake up',
        meaningEs: 'Despertarse',
        exampleEn: 'I usually wake up at seven every morning.',
        clueEs: 'Lo primero que haces cuando suena la alarma en la mañana.',
      },
      {
        id: 'A1-rec2',
        partA: 'LOOK',
        partB: 'FOR',
        result: 'look for',
        meaningEs: 'Buscar algo',
        exampleEn: 'I am looking for a good coffee shop nearby.',
        clueEs: 'Cuando no encuentras tus llaves o buscas un lugar.',
      },
      {
        id: 'A1-rec3',
        partA: 'SIT',
        partB: 'DOWN',
        result: 'sit down',
        meaningEs: 'Sentarse',
        exampleEn: 'Please sit down and make yourself comfortable.',
        clueEs: 'Cuando te invitan a tomar asiento en una mesa.',
      },
      {
        id: 'A1-rec4',
        partA: 'GET',
        partB: 'UP',
        result: 'get up',
        meaningEs: 'Levantarse de la cama',
        exampleEn: 'It is hard to get up early on Mondays.',
        clueEs: 'Salir de la cama después de despertar.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Letrero de Entrada',
        bodyEs: 'Tip Anti-Traducción: Nunca digas "I have 28 years". La edad siempre usa BE: "I am 28".',
        exampleEn: 'I am twenty-eight years old and I live in Colombia.',
      },
      {
        x: 11,
        y: 11,
        title: 'Plaza del Caldero',
        bodyEs: 'Al oeste está el Caldero de Alquimia ⚗️. Recoge los orbes rojos escondidos para mezclar Phrasal Verbs.',
        exampleEn: 'Can I get a cup of coffee, please?',
      },
      {
        x: 11,
        y: 4,
        title: 'Puente del Dragón',
        bodyEs: 'Cruza al norte solo cuando tengas 3 llaves 🗝️ de los guardianes o de la Alquimia.',
        exampleEn: 'Here you go! Have a great day.',
      },
    ],
  },
  A2: {
    storyIntroEs:
      'El ferry de Puerto Brisa está retrasado. Recupera el Pasaporte Perdido escondido en la isla para Agente Claire y destila 2 pociones de viaje en el Caldero antes de enfrentar al Oficial Dragón.',
    questItemName: 'Pasaporte Perdido',
    recipes: [
      {
        id: 'A2-rec1',
        partA: 'CHECK',
        partB: 'IN',
        result: 'check in',
        meaningEs: 'Registrarse en vuelo u hotel',
        exampleEn: 'We need to check in two hours before our flight.',
        clueEs: 'El trámite obligatorio al llegar al counter del aeropuerto u hotel.',
      },
      {
        id: 'A2-rec2',
        partA: 'GET',
        partB: 'BACK',
        result: 'get back',
        meaningEs: 'Regresar / volver',
        exampleEn: 'What time did you get back to the hotel?',
        clueEs: 'Volver a un lugar o regresar de un viaje.',
      },
      {
        id: 'A2-rec3',
        partA: 'PICK',
        partB: 'UP',
        result: 'pick up',
        meaningEs: 'Recoger a alguien o algo',
        exampleEn: 'The shuttle will pick us up at the terminal.',
        clueEs: 'Pasar por alguien en carro o recoger tu maleta.',
      },
      {
        id: 'A2-rec4',
        partA: 'FIND',
        partB: 'OUT',
        result: 'find out',
        meaningEs: 'Averiguar / enterarse',
        exampleEn: 'Let me find out which gate our flight leaves from.',
        clueEs: 'Descubrir un dato que no sabías.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Muelle de Viajeros',
        bodyEs: 'Evita el falso amigo: tu destino de viaje es "destination" (no "destiny").',
        exampleEn: 'My final destination is New York City.',
      },
      {
        x: 11,
        y: 11,
        title: 'Caldero del Puerto',
        bodyEs: 'Combina verbos y partículas para dominar los Phrasal Verbs de aeropuerto y hotel.',
        exampleEn: 'Is there any chance I could get a window seat?',
      },
      {
        x: 11,
        y: 4,
        title: 'Control Norte',
        bodyEs: 'Recuerda: "wait FOR me", nunca "wait me". Reúne 3 llaves para el Dragón de Aduanas.',
        exampleEn: 'Could you wait for me near gate twelve?',
      },
    ],
  },
  B1: {
    storyIntroEs:
      'Un despliegue fallido bloqueó el Valle Engranaje. Encuentra el Token de Producción oculto para Scrum Master Ava y sintetiza 2 Phrasal Verbs de ingeniería en el Caldero antes del Sprint Review.',
    questItemName: 'Token de Producción',
    recipes: [
      {
        id: 'B1-rec1',
        partA: 'RUN',
        partB: 'INTO',
        result: 'run into',
        meaningEs: 'Toparse con un problema inesperado',
        exampleEn: 'Yesterday I ran into an issue with the database migration.',
        clueEs: 'Cuando avanzabas bien y de repente te encuentras un bloqueo o bug.',
      },
      {
        id: 'B1-rec2',
        partA: 'FIGURE',
        partB: 'OUT',
        result: 'figure out',
        meaningEs: 'Descifrar / descubrir cómo resolver',
        exampleEn: 'We finally figured out why the API was timing out.',
        clueEs: 'Entender la raíz de un problema después de analizarlo.',
      },
      {
        id: 'B1-rec3',
        partA: 'LOOK',
        partB: 'INTO',
        result: 'look into',
        meaningEs: 'Investigar un tema a fondo',
        exampleEn: 'I will look into those error logs right after the daily.',
        clueEs: 'Lo que dices en la daily cuando vas a revisar un bug.',
      },
      {
        id: 'B1-rec4',
        partA: 'KEEP',
        partB: 'UP',
        result: 'keep up',
        meaningEs: 'Seguir el ritmo / mantenerse al día',
        exampleEn: 'It is tough to keep up when native speakers talk fast.',
        clueEs: 'Mantener el paso de una conversación rápida o un proyecto.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Tablero de Daily',
        bodyEs: 'Regla Tech B1: Di "to resolve the bug", JAMÁS "for resolve".',
        exampleEn: 'I pushed a quick fix to resolve the timeout.',
      },
      {
        x: 11,
        y: 11,
        title: 'Laboratorio Alquímico',
        bodyEs: 'Usa el comodín "I’ll keep you posted" en vez de traducir "te cuento las noticias".',
        exampleEn: 'I am checking the pipeline now; I will keep you posted.',
      },
      {
        x: 11,
        y: 4,
        title: 'Puente del Tech Lead',
        bodyEs: 'Mantén todos tus verbos en pasado cuando cuentes lo que hiciste ayer.',
        exampleEn: 'Yesterday I got started early and fixed two bugs.',
      },
    ],
  },
  B2: {
    storyIntroEs:
      'Una tormenta de ambigüedad amenaza Cumbres Carmesí. Recupera el Plano de Arquitectura para SRE Maya y destila 2 Phrasal Verbs de precisión B2 en el Caldero.',
    questItemName: 'Plano de Arquitectura',
    recipes: [
      {
        id: 'B2-rec1',
        partA: 'TURN',
        partB: 'OUT',
        result: 'turn out',
        meaningEs: 'Resultar que / terminar siendo',
        exampleEn: 'It turned out that the cache layer was causing the delay.',
        clueEs: 'Cuando al final descubres cómo era realmente la situación.',
      },
      {
        id: 'B2-rec2',
        partA: 'BREAK',
        partB: 'DOWN',
        result: 'break down',
        meaningEs: 'Desglosar un problema / fallar',
        exampleEn: 'Let us break down this architecture into smaller services.',
        clueEs: 'Dividir un problema grande en partes claras para explicarlo.',
      },
      {
        id: 'B2-rec3',
        partA: 'FOLLOW',
        partB: 'UP',
        result: 'follow up',
        meaningEs: 'Hacer seguimiento',
        exampleEn: 'I will follow up with the backend team tomorrow morning.',
        clueEs: 'Retomar un pendiente con alguien para ver cómo avanzó.',
      },
      {
        id: 'B2-rec4',
        partA: 'COME',
        partB: 'UP WITH',
        result: 'come up with',
        meaningEs: 'Idear / proponer una solución',
        exampleEn: 'We came up with a cleaner solution that costs nothing.',
        clueEs: 'Cuando se te ocurre una idea o solución creativa.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Mirador B2',
        bodyEs: 'En B2 gana la concisión: evita rodeos largos y usa "It depends ON" (no "of").',
        exampleEn: 'It really depends on how much traffic we expect.',
      },
      {
        x: 11,
        y: 11,
        title: 'Caldero Carmesí',
        bodyEs: 'Forja Phrasal Verbs de reuniones reales: break down, follow up y turn out.',
        exampleEn: 'The tradeoff here is simplicity versus raw performance.',
      },
      {
        x: 11,
        y: 4,
        title: 'Paso del VP Dragón',
        bodyEs: 'Recuerda: "actually" es "de hecho", no "actualmente" ("currently").',
        exampleEn: 'Actually, we narrowed it down to a single config flag.',
      },
    ],
  },
  C1: {
    storyIntroEs:
      'El Consejo de Bosque Amatista debate el futuro del reino. Encuentra el Sello Estratégico para Staff Eng Priya y crea 2 pociones C1 en el Caldero.',
    questItemName: 'Sello Estratégico',
    recipes: [
      {
        id: 'C1-rec1',
        partA: 'BOIL',
        partB: 'DOWN TO',
        result: 'boil down to',
        meaningEs: 'Resumirse en lo esencial',
        exampleEn: 'At the end of the day, it all boils down to consistency.',
        clueEs: 'Reducir un debate largo a su punto central.',
      },
      {
        id: 'C1-rec2',
        partA: 'CARRY',
        partB: 'OUT',
        result: 'carry out',
        meaningEs: 'Ejecutar / llevar a cabo',
        exampleEn: 'We carried out a full load test before launch.',
        clueEs: 'Realizar un plan, prueba o auditoría de forma formal.',
      },
      {
        id: 'C1-rec3',
        partA: 'BRING',
        partB: 'ABOUT',
        result: 'bring about',
        meaningEs: 'Provocar / generar un cambio',
        exampleEn: 'Small daily habits bring about massive fluency gains.',
        clueEs: 'Causar que ocurra una transformación importante.',
      },
      {
        id: 'C1-rec4',
        partA: 'PHASE',
        partB: 'OUT',
        result: 'phase out',
        meaningEs: 'Retirar gradualmente',
        exampleEn: 'We plan to phase out the legacy API over two quarters.',
        clueEs: 'Dejar de usar un sistema viejo paso a paso.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Sendero Amatista',
        bodyEs: 'Di "make a decision" y "despite the delay" (nunca "despite of").',
        exampleEn: 'That being said, it might be worth reconsidering the scope.',
      },
      {
        x: 11,
        y: 11,
        title: 'Caldero Estratégico',
        bodyEs: 'Los verbos compuestos C1 proyectan seguridad ejecutiva sin sonar robótico.',
        exampleEn: 'What it boils down to is protecting our users’ time.',
      },
      {
        x: 11,
        y: 4,
        title: 'Puente de la CTO',
        bodyEs: 'Recuerda: "look forward to hearing" (con -ing).',
        exampleEn: 'I look forward to hearing your thoughts on the proposal.',
      },
    ],
  },
  C2: {
    storyIntroEs:
      'Has llegado a las Islas Doradas. Recoge la Corona de Elocuencia para Host Owen y forja las 2 pociones finales de maestría idiomática para retar al Gran Dragón.',
    questItemName: 'Corona de Elocuencia',
    recipes: [
      {
        id: 'C2-rec1',
        partA: 'IRON',
        partB: 'OUT',
        result: 'iron out',
        meaningEs: 'Pulir los últimos detalles / limar asperezas',
        exampleEn: 'We just need to iron out a few edge cases before shipping.',
        clueEs: 'Resolver pequeños detalles finales para que todo quede perfecto.',
      },
      {
        id: 'C2-rec2',
        partA: 'ZERO',
        partB: 'IN ON',
        result: 'zero in on',
        meaningEs: 'Enfocarse con precisión láser en algo',
        exampleEn: 'Let us zero in on the real bottleneck right away.',
        clueEs: 'Apuntar directamente al núcleo de un asunto.',
      },
      {
        id: 'C2-rec3',
        partA: 'BEAR',
        partB: 'IN MIND',
        result: 'bear in mind',
        meaningEs: 'Tener muy presente',
        exampleEn: 'Bear in mind that fluency is built through daily retrieval.',
        clueEs: 'Recordar un detalle crucial al tomar una decisión.',
      },
      {
        id: 'C2-rec4',
        partA: 'CUT',
        partB: 'TO THE CHASE',
        result: 'cut to the chase',
        meaningEs: 'Ir directo al grano',
        exampleEn: 'Let me cut to the chase and share the key numbers.',
        clueEs: 'Saltarse los rodeos e ir directo al punto principal.',
      },
    ],
    signs: [
      {
        x: 7,
        y: 16,
        title: 'Orilla Dorada',
        bodyEs: 'Maestría C2: "Had I known, I would have acted sooner" (inversión elegante).',
        exampleEn: 'Had I known earlier, I would have redesigned the flow.',
      },
      {
        x: 11,
        y: 11,
        title: 'Caldero Dorado',
        bodyEs: 'Combina giros nativos de alta precisión: iron out, zero in on y cut to the chase.',
        exampleEn: 'Needless to say, we ironed out every last glitch.',
      },
      {
        x: 11,
        y: 4,
        title: 'Santuario del Gran Dragón',
        bodyEs: 'Usa "fewer people" para contables y "Not only did he..." para énfasis.',
        exampleEn: 'Not only did we ship on time, we cut latency in half.',
      },
    ],
  },
};

export const REGIONS: Record<RankId, RegionConfig> = Object.fromEntries(
  RANK_ORDER.map((rank) => {
    const baseFloor = FLOORS[rank];
    const biome = BIOMES[rank];
    const lore = REGION_LORE[rank];

    const actors: DungeonActor[] = baseFloor.actors.map((a) => {
      const suffix = a.id.split('-')[1] || 'mentor';
      const pos = ACTOR_COORDS[suffix] || { x: 10, y: 10, roomName: a.roomName };
      return {
        ...a,
        x: pos.x,
        y: pos.y,
        roomName: pos.roomName,
      };
    });

    const r0 = lore.recipes[0];
    const r1 = lore.recipes[1];
    const r2 = lore.recipes[2];
    const r3 = lore.recipes[3];

    const orbs: HiddenOrb[] = [
      {
        id: `${rank}-orb-quest`,
        x: 19.2,
        y: 15.8,
        label: lore.questItemName,
        isQuestItem: true,
        secretTipEs: `¡Objeto de historia encontrado! Llévale "${lore.questItemName}" a ${actors[1].name} en el sendero oeste.`,
        exampleEn: r0.exampleEn,
      },
      {
        id: `${rank}-orb-1`,
        x: 1.8,
        y: 5.5,
        label: `Ingredientes: ${r0.partA} + ${r0.partB}`,
        givesIngredients: [r0.partA, r0.partB, r1.partA],
        secretTipEs: `Encontraste esencias ocultas en la hierba alta. Úsalas en el Caldero ⚗️ para forjar "${r0.result}".`,
        exampleEn: r0.exampleEn,
      },
      {
        id: `${rank}-orb-2`,
        x: 19.2,
        y: 6.2,
        label: `Ingredientes: ${r1.partB} + ${r2.partA}`,
        givesIngredients: [r1.partB, r2.partA, r2.partB],
        secretTipEs: `¡Tesoro escondido junto al bosque! Ahora puedes destilar "${r1.result}" y "${r2.result}".`,
        exampleEn: r1.exampleEn,
      },
      {
        id: `${rank}-orb-3`,
        x: 2.0,
        y: 15.2,
        label: `Ingredientes: ${r3.partA} + ${r3.partB}`,
        givesIngredients: [r3.partA, r3.partB],
        secretTipEs: `¡Esencia rara detrás de las rocas! Combínala en el Caldero para forjar "${r3.result}".`,
        exampleEn: r3.exampleEn,
      },
    ];

    const signs: WorldSign[] = lore.signs.map((s, idx) => ({
      ...s,
      id: `${rank}-sign-${idx + 1}`,
    }));

    return [
      rank,
      {
        rank,
        regionName: biome.regionName,
        title: `${rank} · ${biome.regionName}`,
        subtitle: baseFloor.subtitle,
        storyIntroEs: lore.storyIntroEs,
        questItemName: lore.questItemName,
        questItemId: `${rank}-quest-item`,
        deliveryActorId: actors[1].id,
        palette: biome.palette,
        actors,
        traps: baseFloor.traps,
        orbs,
        signs,
        recipes: lore.recipes,
        cauldronPos: { x: 8, y: 10 },
      } satisfies RegionConfig,
    ];
  })
) as Record<RankId, RegionConfig>;

export function isTileWalkable(gx: number, gy: number): boolean {
  const row = WORLD_GRID[gy];
  if (!row) return false;
  const ch = row[gx];
  if (!ch) return false;
  return ch === 'G' || ch === 'F' || ch === 'H' || ch === 'P' || ch === 'B';
}
