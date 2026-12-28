// Город по офису HollyHop: «Онлайн» — офисы 7, 9 и 12, в том числе под прежним названием.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const cities = require('../src/config/cities');
const hollihop = require('../src/services/hollihopService');

test('офисы 7, 9 и 12 — Онлайн, остальные — Астана', () => {
  assert.deepEqual([7, '9', 12].map(cities.of), ['Онлайн', 'Онлайн', 'Онлайн']);
  assert.deepEqual([1, 11, null].map(cities.of), ['Астана', 'Астана', 'Астана']);
});

test('старые отметки офиса 12 с прежним названием — Онлайн', async () => {
  const cityOf = await hollihop.cityResolver();
  assert.deepEqual(['ONLINE ALMATY', 'Абая', 'Хайвилл', ''].map(cityOf), ['Онлайн', 'Онлайн', 'Астана', '—']);
});

test('прежнее значение фильтра «Алматы» — то же, что «Онлайн»', () => {
  assert.deepEqual(['Алматы', 'Онлайн', 'Астана', undefined].map(cities.fromQuery), ['Онлайн', 'Онлайн', 'Астана', '']);
});
