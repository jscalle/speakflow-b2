import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_ACCESS_KEY_LENGTH,
  checkAccessKey,
  checkBodySize,
} from './_auth.ts';

const KEY = 'k'.repeat(40);

function withEnv(value: string | undefined, fn: () => void) {
  const prev = process.env.APP_ACCESS_PIN;
  if (value === undefined) delete process.env.APP_ACCESS_PIN;
  else process.env.APP_ACCESS_PIN = value;
  try {
    fn();
  } finally {
    if (prev === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prev;
  }
}

const reqWith = (header: unknown) => ({ headers: { 'x-speakflow-pin': header } });

test('minimum key length is 32', () => {
  assert.equal(MIN_ACCESS_KEY_LENGTH, 32);
});

test('correct key returns ok', () => {
  withEnv(KEY, () => assert.equal(checkAccessKey(reqWith(KEY)), 'ok'));
});

test('correct key with surrounding whitespace returns ok', () => {
  withEnv(KEY, () => assert.equal(checkAccessKey(reqWith(`  ${KEY} `)), 'ok'));
});

test('wrong key of same length is unauthorized', () => {
  withEnv(KEY, () => assert.equal(checkAccessKey(reqWith('x'.repeat(40))), 'unauthorized'));
});

test('wrong key of different length is unauthorized', () => {
  withEnv(KEY, () => assert.equal(checkAccessKey(reqWith('short')), 'unauthorized'));
});

test('missing header is unauthorized', () => {
  withEnv(KEY, () => {
    assert.equal(checkAccessKey({ headers: {} }), 'unauthorized');
    assert.equal(checkAccessKey({}), 'unauthorized');
  });
});

test('array header uses first value', () => {
  withEnv(KEY, () => {
    assert.equal(checkAccessKey(reqWith([KEY, 'other'])), 'ok');
    assert.equal(checkAccessKey(reqWith(['other', KEY])), 'unauthorized');
  });
});

test('missing env is misconfigured', () => {
  withEnv(undefined, () => assert.equal(checkAccessKey(reqWith(KEY)), 'misconfigured'));
});

test('env shorter than 32 chars is misconfigured', () => {
  withEnv('1234', () => assert.equal(checkAccessKey(reqWith('1234')), 'misconfigured'));
  withEnv('a'.repeat(31), () => assert.equal(checkAccessKey(reqWith('a'.repeat(31))), 'misconfigured'));
});

test('env of exactly 32 chars is accepted', () => {
  const k = 'a'.repeat(32);
  withEnv(k, () => assert.equal(checkAccessKey(reqWith(k)), 'ok'));
});

test('checkBodySize rejects oversized string body', () => {
  assert.equal(checkBodySize({ body: 'a'.repeat(101), headers: {} }, 100), false);
});

test('checkBodySize accepts small string body', () => {
  assert.equal(checkBodySize({ body: 'a'.repeat(100), headers: {} }, 100), true);
});

test('checkBodySize rejects oversized object body without content-length', () => {
  assert.equal(checkBodySize({ body: { a: 'x'.repeat(200) }, headers: {} }, 100), false);
});

test('checkBodySize accepts small object body', () => {
  assert.equal(checkBodySize({ body: { a: 'x' }, headers: {} }, 100), true);
});

test('checkBodySize rejects oversized object body by content-length', () => {
  assert.equal(
    checkBodySize({ body: { a: 'x' }, headers: { 'content-length': '5000' } }, 100),
    false,
  );
});

test('checkBodySize accepts missing body', () => {
  assert.equal(checkBodySize({ headers: {} }, 100), true);
});
