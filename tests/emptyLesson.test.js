// «Пустой урок» индива: ученик не пришёл — в HollyHop пропуск без теста, урок засчитывается на 50 %.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let api;
const TG = 4301;
const DAILY = { 13: 5, 9: 5, 10: 5 };

before(async () => {
  await h.setupDb();
  await h.addTeacher({ telegram_id: TG, hollihop_id: '101', full_name: 'Иванова Анна', lang: 'ru' });
  api = await h.start();
});
after(() => api.close());
beforeEach(async () => {
  h.mock.reset();
  for (const t of ['submissions', 'edit_requests', 'hh_cleanup']) await h.db.query(`DELETE FROM ${t}`);
});

const individual = id => { h.mock.state.types[id] = 'Individual'; };
const view = group => api.request('GET', `/api/groups/${group}/students?date=${h.WED}`, { tg: TG });
const save = (group, students, extra = {}) => api.request('POST', '/api/lessons',
  { tg: TG, body: { key: h.uuid(), groupId: group, date: h.WED, topic: '', homework: '', students, ...extra } });
const roster = async group => (await view(group)).json.students;
// Уроки преподавателя за день по выгрузке «Фактические отметки».
const lessonsCounted = async () => {
  const rep = (await api.request('GET', `/admin-api/export/submissions?from=${h.WED}&to=${h.WED}`, { admin: true })).json;
  return rep.sheets.flatMap(s => s.rows).find(r => r.name === 'Иванова Анна').lessons;
};

test('индив: признак individual приходит в карточку группы; у обычной группы — нет', async () => {
  individual(9003);
  assert.equal((await view('9003')).json.individual, true);
  assert.equal((await view('9001')).json.individual, false);
});

test('пустой урок: в HollyHop пропуск, тестов и коинов нет, ДЗ и тема не нужны; засчитывается 50 %', async () => {
  individual(9003);                                              // 15:00–16:30 — 90 минут, т. е. два урока
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));   // даже если прислали «был» — станет пропуск
  const res = await save('9003', list, { emptyLesson: true, personal: { categoryId: 1, testTypeId: 1 } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.status, 'done');

  assert.ok(h.mock.state.writes.length && h.mock.state.writes.every(w => w.Pass === true));
  assert.equal(h.mock.state.personal.length, 0);                 // ни ежедневного, ни доп. теста
  assert.equal(h.mock.state.coinWrites.length, 0);

  const saved = (await view('9003')).json.submitted.payload;
  assert.equal(saved.emptyLesson, true);
  assert.equal(saved.personal, null);
  assert.ok(saved.students.every(s => s.status === 'absent' && !s.skills));
  assert.equal(await lessonsCounted(), 1);                       // 2 урока × 50 %
});

test('пустой урок у обычной группы запрещён', async () => {
  const list = (await roster('9001')).map(s => ({ id: s.id, status: 'absent' }));
  const res = await save('9001', list, { emptyLesson: true });
  assert.equal(res.status, 422);
  assert.equal(res.json.error, 'empty_not_individual');
});

test('обычная отметка индива считается целиком', async () => {
  individual(9003);
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  const res = await save('9003', list, { topic: 'Unit 1', homework: 'Ex. 1' });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(await lessonsCounted(), 2);
});

test('по одобренному исправлению обычную отметку индива можно сделать пустой: тест — в ручное удаление, урок — 50 %', async () => {
  individual(9003);
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  assert.equal((await save('9003', list, { topic: 'Unit 1', homework: 'Ex. 1' })).status, 200);
  assert.equal((await api.request('POST', '/api/lessons/edit-request', { tg: TG, body: { groupId: '9003', date: h.WED, reason: 'Ученик не пришёл' } })).status, 200);
  const { requests } = (await api.request('GET', '/admin-api/edit-requests?status=', { admin: true })).json;
  await api.request('POST', `/admin-api/edit-requests/${requests.find(r => r.status === 'pending').id}/approve`, { admin: true, body: { note: 'ок' } });

  const res = await api.request('POST', '/api/lessons/edit', { tg: TG, body: { editKey: h.uuid(), groupId: '9003', date: h.WED, topic: '', homework: '',
    emptyLesson: true, students: list.map(s => ({ id: s.id, status: 'absent' })) } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const saved = (await view('9003')).json.submitted.payload;
  assert.equal(saved.emptyLesson, true);
  assert.ok(saved.students.every(s => s.status === 'absent'));
  const [{ n }] = (await h.db.query('SELECT COUNT(*) n FROM hh_cleanup'))[0];
  assert.equal(Number(n), list.length);                          // записанные ежедневные тесты удалить в HollyHop вручную
  assert.equal(await lessonsCounted(), 1);
});

test('индив с пропуском без признака emptyLesson — всё равно пустой урок: без темы и ДЗ, 50 %', async () => {
  individual(9003);
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'absent' }));
  const res = await save('9003', list);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal((await view('9003')).json.submitted.payload.emptyLesson, true);
  assert.equal(await lessonsCounted(), 1);
});

test('обычная группа, где не пришёл никто: ДЗ нужно, урок считается целиком', async () => {
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'absent' }));
  assert.equal((await save('9003', list)).json.error, 'homework_required');
  assert.equal((await save('9003', list, { topic: 'Unit 1', homework: 'Ex. 1' })).status, 200);
  assert.equal((await view('9003')).json.submitted.payload.emptyLesson, undefined);
  assert.equal(await lessonsCounted(), 2);
});

test('исправление без признака: «Пропуск» у индива делает урок пустым, «Был» — снова обычным', async () => {
  individual(9003);
  const list = (await roster('9003')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  assert.equal((await save('9003', list, { topic: 'Unit 1', homework: 'Ex. 1' })).status, 200);
  const edit = async (students, extra) => {
    assert.equal((await api.request('POST', '/api/lessons/edit-request', { tg: TG, body: { groupId: '9003', date: h.WED, reason: 'Исправить посещаемость' } })).status, 200);
    const { requests } = (await api.request('GET', '/admin-api/edit-requests?status=', { admin: true })).json;
    await api.request('POST', `/admin-api/edit-requests/${requests.find(r => r.status === 'pending').id}/approve`, { admin: true, body: { note: 'ок' } });
    const res = await api.request('POST', '/api/lessons/edit', { tg: TG, body: { editKey: h.uuid(), groupId: '9003', date: h.WED, students, ...extra } });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  await edit(list.map(s => ({ id: s.id, status: 'absent' })), { topic: '', homework: '' });
  assert.equal(await lessonsCounted(), 1);
  await edit(list, { topic: 'Unit 1', homework: 'Ex. 1' });
  assert.equal((await view('9003')).json.submitted.payload.emptyLesson, undefined);
  assert.equal(await lessonsCounted(), 2);
});
