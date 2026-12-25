// Удаление отметки в админке: урок освобождается для замены, коины списываются, тесты — в список ручного удаления.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let api, subId;
const TG = 4301, SUB = 4302;
const DAILY = { 13: 5, 9: 5, 10: 5 };                          // коины: 20

before(async () => {
  await h.setupDb();
  await h.addTeacher({ telegram_id: TG, hollihop_id: '101', full_name: 'Main Teacher', lang: 'ru' });
  subId = await h.addTeacher({ telegram_id: SUB, full_name: 'Cover Teacher', lang: 'ru' });
  api = await h.start();
});
after(() => api.close());
beforeEach(async () => {
  h.mock.reset();
  for (const t of ['submissions', 'edit_requests', 'hh_cleanup', 'substitutions', 'audit_log']) await h.db.query(`DELETE FROM ${t}`);
});

const save = async (students, tg = TG) => {
  const key = h.uuid();
  const r = await api.request('POST', '/api/lessons', { tg, body: { key, groupId: '31', date: h.WED, topic: 'Unit 3', homework: 'Ex. 1', students } });
  assert.equal(r.json.status, 'done', r.text);
  return key;
};
const remove = (key, reason = 'Урок провёл другой преподаватель', admin = true) =>
  api.request('DELETE', `/admin-api/submissions/${key}`, { admin, body: { reason } });
const assign = () => api.request('POST', '/admin-api/substitutions',
  { admin: true, body: { group_id: '31', lesson_date: h.WED, substitute_id: subId, replaced_hh_id: '101' } });
const count = async table => Number((await h.db.query(`SELECT COUNT(*) n FROM ${table}`))[0][0].n);
const coinsOf = id => Number(h.mock.state.coins[id] || 0);

test('после удаления можно поставить замену, и заменяющий отмечает урок', async () => {
  const key = await save([{ id: '3101', status: 'absent' }]);
  assert.equal((await assign()).status, 409);
  const r = await remove(key);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.cleanup, 0);
  assert.equal(await count('submissions'), 0);
  assert.equal((await assign()).status, 200);
  await save([{ id: '3101', status: 'present', skills: DAILY }], SUB);
  assert.equal(coinsOf(3101), 20);
});

test('коины списываются, тест уходит в ручное удаление с Id, отметка остаётся в аудите', async () => {
  const key = await save([{ id: '3101', status: 'present', skills: DAILY }, { id: '3102', status: 'absent' }]);
  assert.equal(coinsOf(3101), 20);
  const [testId] = [...h.mock.state.results.keys()];
  assert.equal((await remove(key)).json.cleanup, 1);
  assert.equal(coinsOf(3101), 0);
  const [[c]] = await h.db.query('SELECT * FROM hh_cleanup');
  assert.equal(c.result_id, String(testId));
  assert.equal(c.student_id, '3101');
  const [log] = (await api.request('GET', '/admin-api/audit?action=submission_delete', { admin: true })).json;
  const detail = typeof log.detail === 'string' ? JSON.parse(log.detail) : log.detail;
  assert.equal(detail.before.topic, 'Unit 3');
  assert.deepEqual(detail.coins, { 3101: 20 });
  const Audit = require('../src/models/auditModel');
  assert.deepEqual(await Audit.lessonDatesSince('submission_delete', '2000-01-01 00:00:00', h.WED, h.WED), [h.WED]);   // для Google Таблицы
});

test('HollyHop не списал коины — отметка остаётся, повтор списывает один раз', async () => {
  const key = await save([{ id: '3101', status: 'present', skills: DAILY }, { id: '3103', status: 'present', skills: DAILY }]);
  const hollihop = require('../src/services/hollihopService'), original = hollihop.addCoins;
  hollihop.addCoins = (id, n) => (String(id) === '3103' ? Promise.reject(new Error('timeout')) : original(id, n));
  try { assert.equal((await remove(key)).status, 502); } finally { hollihop.addCoins = original; }
  assert.equal(await count('submissions'), 1);
  assert.equal(await count('hh_cleanup'), 0);
  assert.equal((await remove(key)).status, 200);
  assert.equal(coinsOf(3101), 0);
  assert.equal(coinsOf(3103), 0);
});

test('нужны причина и вход в админку; повторное удаление — 404; запрос на исправление закрывается', async () => {
  const key = await save([{ id: '3101', status: 'absent' }]);
  await api.request('POST', '/api/lessons/edit-request', { tg: TG, body: { groupId: '31', date: h.WED, reason: 'Ученик был на уроке' } });
  assert.equal((await remove(key, '')).status, 422);
  assert.equal((await remove(key, 'Ошибка преподавателя', false)).status, 401);
  assert.equal(await count('submissions'), 1);
  assert.equal((await remove(key)).status, 200);
  assert.equal((await remove(key)).status, 404);
  const [[r]] = await h.db.query('SELECT status FROM edit_requests');
  assert.equal(r.status, 'rejected');
});
