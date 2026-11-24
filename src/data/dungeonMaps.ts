import type { RankId } from '../types';

export interface DungeonRoom {
  id: string;
  tileCode: number; // 2, 3, 4, 5
  name: string;
  npcName: string;
  roleEs: string;
  deckStart: number; // slice start inside the 100-item deck (0..99)
  deckEnd: number;
  isBoss?: boolean;
}

export interface FloorConfig {
  rank: RankId;
  title: string;
  subtitle: string;
  wallColor: [number, number, number];
  wallAlt: [number, number, number];
  ceilingColor: string;
  floorColor: string;
  accentHex: string;
  rooms: DungeonRoom[];
}

export const RANK_ORDER: RankId[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// 10x10 DOOM-style grid map:
// 0 = open floor, 1 = solid brick wall
// 2 = Room 1 door, 3 = Room 2 door, 4 = Room 3 door, 5 = Boss Chamber door
export const DUNGEON_GRID: number[][] = [
  [1, 1, 1, 1, 5, 1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 1, 1, 0, 1, 1, 0, 0, 1],
  [2, 0, 0, 0, 0, 0, 1, 0, 0, 3],
  [1, 0, 1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 1, 0, 0, 0, 1, 1, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 1, 1, 0, 1, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 4],
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
];

export const FLOORS: Record<RankId, FloorConfig> = {
  A1: {
    rank: 'A1',
    title: 'Piso A1 · Supervivencia Diaria',
    subtitle: '100 bloques básicos (café, saludos, rutina)',
    wallColor: [30, 95, 76],
    wallAlt: [22, 70, 56],
    ceilingColor: '#09111c',
    floorColor: '#131d2b',
    accentHex: '#34d399',
    rooms: [
      { id: 'A1-r1', tileCode: 2, name: 'Cafetería Central', npcName: 'Barista Sam', roleEs: 'Saludos y pedidos básicos', deckStart: 0, deckEnd: 25 },
      { id: 'A1-r2', tileCode: 3, name: 'Calle y Transporte', npcName: 'Guía Mia', roleEs: 'Direcciones y preguntas simples', deckStart: 25, deckEnd: 50 },
      { id: 'A1-r3', tileCode: 4, name: 'Casa y Rutina', npcName: 'Roommate Alex', roleEs: 'Hábitos y horarios diarios', deckStart: 50, deckEnd: 75 },
      { id: 'A1-boss', tileCode: 5, name: 'Puerta del Jefe A1', npcName: 'Capitán Gate', roleEs: 'Prueba final de supervivencia', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
  A2: {
    rank: 'A2',
    title: 'Piso A2 · Viajes y Historias',
    subtitle: '100 bloques de aeropuerto, hotel y pasado simple',
    wallColor: [38, 76, 130],
    wallAlt: [28, 56, 98],
    ceilingColor: '#080e1a',
    floorColor: '#111b2e',
    accentHex: '#60a5fa',
    rooms: [
      { id: 'A2-r1', tileCode: 2, name: 'Counter de Aeropuerto', npcName: 'Agente Claire', roleEs: 'Check-in, equipaje y vuelos', deckStart: 0, deckEnd: 25 },
      { id: 'A2-r2', tileCode: 3, name: 'Recepción del Hotel', npcName: 'Host Daniel', roleEs: 'Reservas y solicitudes', deckStart: 25, deckEnd: 50 },
      { id: 'A2-r3', tileCode: 4, name: 'Restaurante Local', npcName: 'Mesero Leo', roleEs: 'Pedidos, cuentas y quejas suaves', deckStart: 50, deckEnd: 75 },
      { id: 'A2-boss', tileCode: 5, name: 'Puerta del Jefe A2', npcName: 'Oficial Border', roleEs: 'Vuelo cancelado y plan B', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
  B1: {
    rank: 'B1',
    title: 'Piso B1 · Independencia y Trabajo',
    subtitle: '100 bloques para dailies, bloqueos y phrasal verbs',
    wallColor: [146, 92, 32],
    wallAlt: [110, 68, 22],
    ceilingColor: '#130e08',
    floorColor: '#1f170f',
    accentHex: '#fbbf24',
    rooms: [
      { id: 'B1-r1', tileCode: 2, name: 'Sala de Daily Standup', npcName: 'Scrum Master Ava', roleEs: 'Reportar avance y bloqueos', deckStart: 0, deckEnd: 25 },
      { id: 'B1-r2', tileCode: 3, name: 'Mesa de Debugging', npcName: 'Dev Noah', roleEs: 'Explicar bugs y pasos', deckStart: 25, deckEnd: 50 },
      { id: 'B1-r3', tileCode: 4, name: 'Café de Networking', npcName: 'Colega Emma', roleEs: 'Opiniones y comodines sociales', deckStart: 50, deckEnd: 75 },
      { id: 'B1-boss', tileCode: 5, name: 'Puerta del Jefe B1', npcName: 'Tech Lead Marcus', roleEs: 'Explicar incidente en pasado', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
  B2: {
    rank: 'B2',
    title: 'Piso B2 · Fluidez Tech y Social',
    subtitle: '100 bloques de negociación, claridad QA y conectores',
    wallColor: [140, 42, 58],
    wallAlt: [104, 30, 44],
    ceilingColor: '#16090d',
    floorColor: '#221016',
    accentHex: '#fb7185',
    rooms: [
      { id: 'B2-r1', tileCode: 2, name: 'War Room de Producción', npcName: 'SRE Maya', roleEs: 'Incidentes y root cause', deckStart: 0, deckEnd: 25 },
      { id: 'B2-r2', tileCode: 3, name: 'Review de Arquitectura', npcName: 'Architect Liam', roleEs: 'Tradeoffs y decisiones', deckStart: 25, deckEnd: 50 },
      { id: 'B2-r3', tileCode: 4, name: 'Conferencia Internacional', npcName: 'Speaker Chloe', roleEs: 'Charla fluida sin guion', deckStart: 50, deckEnd: 75 },
      { id: 'B2-boss', tileCode: 5, name: 'Puerta del Jefe B2', npcName: 'VP Eng Jordan', roleEs: 'Entrevista / Pitch B2', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
  C1: {
    rank: 'C1',
    title: 'Piso C1 · Dominio Estratégico',
    subtitle: '100 bloques avanzados de persuasión y matices',
    wallColor: [98, 54, 146],
    wallAlt: [72, 38, 110],
    ceilingColor: '#100918',
    floorColor: '#1a1126',
    accentHex: '#c084fc',
    rooms: [
      { id: 'C1-r1', tileCode: 2, name: 'Comité Técnico', npcName: 'Staff Eng Priya', roleEs: 'Defender propuestas complejas', deckStart: 0, deckEnd: 25 },
      { id: 'C1-r2', tileCode: 3, name: 'Mesa de Negociación', npcName: 'PM Lucas', roleEs: 'Prioridades y concesiones', deckStart: 25, deckEnd: 50 },
      { id: 'C1-r3', tileCode: 4, name: 'Debate de Producto', npcName: 'Founder Nora', roleEs: 'Matices y marcadores avanzados', deckStart: 50, deckEnd: 75 },
      { id: 'C1-boss', tileCode: 5, name: 'Puerta del Jefe C1', npcName: 'CTO Elena', roleEs: 'Defensa ejecutiva en vivo', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
  C2: {
    rank: 'C2',
    title: 'Piso C2 · Maestría Nativa',
    subtitle: '100 bloques idiomáticos y agilidad retórica',
    wallColor: [165, 132, 42],
    wallAlt: [122, 96, 30],
    ceilingColor: '#141108',
    floorColor: '#211c0f',
    accentHex: '#facc15',
    rooms: [
      { id: 'C2-r1', tileCode: 2, name: 'Keynote Stage', npcName: 'Host Owen', roleEs: 'Storytelling y humor sutil', deckStart: 0, deckEnd: 25 },
      { id: 'C2-r2', tileCode: 3, name: 'Podcast en Vivo', npcName: 'Podcaster Zara', roleEs: 'Improvisación rápida', deckStart: 25, deckEnd: 50 },
      { id: 'C2-r3', tileCode: 4, name: 'Boardroom Global', npcName: 'Advisor Grant', roleEs: 'Precisión idiomática', deckStart: 50, deckEnd: 75 },
      { id: 'C2-boss', tileCode: 5, name: 'Trono C2', npcName: 'Gran Maestro', roleEs: 'Prueba de maestría total', deckStart: 75, deckEnd: 100, isBoss: true },
    ],
  },
};
