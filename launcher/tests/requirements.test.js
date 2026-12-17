const test = require('node:test');
const assert = require('node:assert');
const { requiredMajor, selectedMajor } = require('../src/java/requirements');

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

test('preferência manual não pode escolher Java abaixo do exigido', () => {
  assert.equal(selectedMajor('26.3', '21'), 25);
  assert.equal(selectedMajor('26.3', '17'), 25);
  assert.equal(selectedMajor('1.21.11', '17'), 21);
  assert.equal(selectedMajor('1.21.11', '25'), 25);
  assert.equal(selectedMajor('1.20.4', '17'), 17);
  assert.equal(selectedMajor('26.3', 'auto'), 25);
});
