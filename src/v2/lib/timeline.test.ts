import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveCueIndex,
  formatClock,
  getNextCueStartMs,
  getPrevCueStartMs,
  getStageStartMs,
} from './timeline.ts';
import type { V2Cue } from '../types.ts';

const SAMPLE_CUES: V2Cue[] = [
  {
    id: 0,
    stage: 'listen',
    stageLabel: '1. Escucha natural',
    label: 'Intro',
    startMs: 0,
    endMs: 3000,
    turnIndex: null,
    speaker: 'coach',
    isPause: false,
    en: null,
    es: 'Intro',
    words: null,
    linking: null,
    phoneticHint: null,
  },
  {
    id: 1,
    stage: 'listen',
    stageLabel: '1. Escucha natural',
    label: 'Turn 1',
    startMs: 3500,
    endMs: 7000,
    turnIndex: 0,
    speaker: 'A',
    isPause: false,
    en: "Hey man, how's it going?",
    es: 'Hola, ¿cómo vas?',
    words: null,
    linking: null,
    phoneticHint: 'jei men, hau-zit goin?',
  },
  {
    id: 2,
    stage: 'echo',
    stageLabel: '5. Práctica de eco',
    label: 'Pause',
    startMs: 7500,
    endMs: 11000,
    turnIndex: 0,
    speaker: null,
    isPause: true,
    en: "Hey man, how's it going?",
    es: 'Hola, ¿cómo vas?',
    words: null,
    linking: null,
    phoneticHint: 'jei men, hau-zit goin?',
  },
];

test('findActiveCueIndex locates the active cue across boundaries', () => {
  assert.equal(findActiveCueIndex([], 1000), -1);
  assert.equal(findActiveCueIndex(SAMPLE_CUES, 0), 0);
  assert.equal(findActiveCueIndex(SAMPLE_CUES, 2900), 0);
  assert.equal(findActiveCueIndex(SAMPLE_CUES, 4000), 1);
  assert.equal(findActiveCueIndex(SAMPLE_CUES, 9000), 2);
});

test('getPrevCueStartMs restarts current cue after 1.5s or jumps back before 1.5s', () => {
  assert.equal(getPrevCueStartMs(SAMPLE_CUES, 1, 5500), 3500);
  assert.equal(getPrevCueStartMs(SAMPLE_CUES, 1, 4200), 0);
  assert.equal(getPrevCueStartMs(SAMPLE_CUES, 0, 500), 0);
});

test('getNextCueStartMs and getStageStartMs jump cleanly', () => {
  assert.equal(getNextCueStartMs(SAMPLE_CUES, 0), 3500);
  assert.equal(getNextCueStartMs(SAMPLE_CUES, 2), 7500);
  assert.equal(getStageStartMs(SAMPLE_CUES, 'echo'), 7500);
  assert.equal(getStageStartMs(SAMPLE_CUES, 'linking'), null);
});

test('formatClock formats milliseconds to m:ss', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(65000), '1:05');
  assert.equal(formatClock(785000), '13:05');
});
