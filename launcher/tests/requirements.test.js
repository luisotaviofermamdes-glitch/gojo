const test = require('node:test');
const assert = require('node:assert');
const { requiredMajor } = require('../src/java/requirements');

test('versões antigas usam Java 8 ou 17', () => {
  assert.equal(requiredMajor('1.16.5'), 8);
  assert.equal(requiredMajor('1.17.1'), 17);
  assert.equal(requiredMajor('1.20.4'), 17);
});

test('1.20.5 em diante usa Java 21', () => {
  assert.equal(requiredMajor('1.20.5'), 21);
  assert.equal(requiredMajor('1.21'), 21);
});

test('numeração por ano (26.x) usa Java 25', () => {
  assert.equal(requiredMajor('26.1'), 25);
  assert.equal(requiredMajor('26.3'), 25);
});
