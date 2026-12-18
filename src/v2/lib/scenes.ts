export interface SceneTheme {
  category: string;
  taglineEs: string;
  gradientObsidian: string;
  gradientPearl: string;
  accentHex: string;
  secondaryHex: string;
}

export const SCENE_THEMES: Record<string, SceneTheme> = {
  friends: {
    category: 'friends',
    taglineEs: 'Atardecer y ruta',
    gradientObsidian: 'linear-gradient(145deg, #162238 0%, #1d2d44 48%, #2e2442 100%)',
    gradientPearl: 'linear-gradient(145deg, #e0ecff 0%, #eef2ff 52%, #f3e8ff 100%)',
    accentHex: '#38bdf8',
    secondaryHex: '#c084fc',
  },
  work: {
    category: 'work',
    taglineEs: 'Pausa de café',
    gradientObsidian: 'linear-gradient(145deg, #1b2432 0%, #262e3d 55%, #332a24 100%)',
    gradientPearl: 'linear-gradient(145deg, #e8edf5 0%, #f1f5f9 50%, #fef3c7 100%)',
    accentHex: '#94a3b8',
    secondaryHex: '#fbbf24',
  },
  supermarket: {
    category: 'supermarket',
    taglineEs: 'Pasillos y compras',
    gradientObsidian: 'linear-gradient(145deg, #11242b 0%, #153238 55%, #1e293b 100%)',
    gradientPearl: 'linear-gradient(145deg, #dcfce7 0%, #ecfeff 55%, #f1f5f9 100%)',
    accentHex: '#34d399',
    secondaryHex: '#38bdf8',
  },
  mall: {
    category: 'mall',
    taglineEs: 'Café y postre',
    gradientObsidian: 'linear-gradient(145deg, #271b30 0%, #32223c 55%, #2b2434 100%)',
    gradientPearl: 'linear-gradient(145deg, #fce7f3 0%, #f3e8ff 55%, #fef3c7 100%)',
    accentHex: '#f472b6',
    secondaryHex: '#fbbf24',
  },
  neighbors: {
    category: 'neighbors',
    taglineEs: 'Lobby y lluvia',
    gradientObsidian: 'linear-gradient(145deg, #172030 0%, #1f2e42 55%, #243447 100%)',
    gradientPearl: 'linear-gradient(145deg, #e0f2fe 0%, #f1f5f9 55%, #e2e8f0 100%)',
    accentHex: '#60a5fa',
    secondaryHex: '#cbd5e1',
  },
  transit: {
    category: 'transit',
    taglineEs: 'Ciudad en movimiento',
    gradientObsidian: 'linear-gradient(145deg, #141e30 0%, #243b55 55%, #1c2541 100%)',
    gradientPearl: 'linear-gradient(145deg, #dbeafe 0%, #e0e7ff 55%, #f1f5f9 100%)',
    accentHex: '#818cf8',
    secondaryHex: '#38bdf8',
  },
  family: {
    category: 'family',
    taglineEs: 'Llamada cercana',
    gradientObsidian: 'linear-gradient(145deg, #2a1f2d 0%, #3a2634 55%, #2b2333 100%)',
    gradientPearl: 'linear-gradient(145deg, #ffedd5 0%, #fce7f3 55%, #f8fafc 100%)',
    accentHex: '#fb7185',
    secondaryHex: '#fbbf24',
  },
  errands: {
    category: 'errands',
    taglineEs: 'Cuidado diario',
    gradientObsidian: 'linear-gradient(145deg, #13272c 0%, #1a383c 55%, #1d2d3a 100%)',
    gradientPearl: 'linear-gradient(145deg, #ccfbf1 0%, #e0f2fe 55%, #f8fafc 100%)',
    accentHex: '#2dd4bf',
    secondaryHex: '#93c5fd',
  },
  weekend: {
    category: 'weekend',
    taglineEs: 'Plan de salida',
    gradientObsidian: 'linear-gradient(145deg, #251d36 0%, #33244a 55%, #1e293b 100%)',
    gradientPearl: 'linear-gradient(145deg, #ede9fe 0%, #dbeafe 55%, #fef3c7 100%)',
    accentHex: '#a78bfa',
    secondaryHex: '#fbbf24',
  },
  home: {
    category: 'home',
    taglineEs: 'Casa conectada',
    gradientObsidian: 'linear-gradient(145deg, #152232 0%, #1c3144 55%, #232d3f 100%)',
    gradientPearl: 'linear-gradient(145deg, #e0f2fe 0%, #ede9fe 55%, #f1f5f9 100%)',
    accentHex: '#38bdf8',
    secondaryHex: '#a5b4fc',
  },
};

export function getSceneTheme(category: string): SceneTheme {
  return SCENE_THEMES[category] ?? SCENE_THEMES.friends;
}
