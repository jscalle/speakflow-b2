import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSessionRecommendations,
  evaluatePronunciation,
  isWeakPhrase,
  type PhraseAttemptRecord,
} from './pronunciation.ts';

test('evaluatePronunciation scores exact & contraction-equivalent speech >= 90%', () => {
  const res = evaluatePronunciation("Hey man, how's it going?", 'Hey man how is it going');
  assert.equal(res.score, 100);
  assert.equal(res.passed, true);
  assert.deepEqual(res.missedWords, []);

  const gonnaRes = evaluatePronunciation('Are you gonna grab a bite?', 'Are you going to grab a bite');
  assert.equal(gonnaRes.score, 100);
  assert.equal(gonnaRes.passed, true);

  // Connected-speech homophones ("if you're" === "If your", "for a" === "four a")
  const ifYourRes = evaluatePronunciation("if you're", 'If your');
  assert.equal(ifYourRes.score, 100);
  assert.equal(ifYourRes.passed, true);

  const fourRes = evaluatePronunciation('for a quick ride', 'four a quick ride');
  assert.equal(fourRes.score, 100);
  assert.equal(fourRes.passed, true);
});

test('evaluatePronunciation fails below 70% and lists missed words', () => {
  const res = evaluatePronunciation(
    'We should go for a quick ride so you can try it out',
    'we should go'
  );
  assert.equal(res.passed, false);
  assert.ok(res.score < 70);
  assert.ok(res.missedWords.includes('ride'));
  assert.ok(res.missedWords.includes('try'));
});

test('isWeakPhrase flags phrases with 3+ attempts under 85% or bestScore < 80', () => {
  const strong: PhraseAttemptRecord = {
    cueId: 1,
    startMs: 1000,
    en: 'Sounds good',
    es: 'Suena bien',
    phoneticHint: 'saundz gud',
    linkingSpoken: null,
    linkingExplanation: null,
    scores: [78, 92],
    bestScore: 92,
    attemptsBelow85: 1,
  };
  assert.equal(isWeakPhrase(strong), false);

  const struggled: PhraseAttemptRecord = {
    ...strong,
    scores: [55, 68, 74, 88],
    bestScore: 88,
    attemptsBelow85: 3,
  };
  assert.equal(isWeakPhrase(struggled), true);

  const lowBest: PhraseAttemptRecord = {
    ...strong,
    scores: [72],
    bestScore: 72,
    attemptsBelow85: 1,
  };
  assert.equal(isWeakPhrase(lowBest), true);

  const recs = buildSessionRecommendations([strong, struggled]);
  assert.ok(recs.length >= 2);
});
