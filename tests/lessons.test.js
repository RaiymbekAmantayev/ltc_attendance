const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let api, t1, t2, t3;
const TG = { teacher: 1001, other: 1002, coord: 1003, director: 999, stranger: 5555, third: 1004 };

before(async () => {
  await h.setupDb();
  t1 = await h.addTeacher({ telegram_id: TG.teacher, hollihop_id: '101', full_name: 'Иванова Анна' });
  t2 = await h.addTeacher({ telegram_id: TG.other, hollihop_id: '102', full_name: 'Smith John', lang: 'en' });
  await h.addTeacher({ telegram_id: TG.coord, full_name: 'Координатор', role: 'coordinator' });
  t3 = await h.addTeacher({ telegram_id: TG.third, hollihop_id: '103', full_name: 'Сатпаева Алия' });
  api = await h.start();
});
after(() => api.close());
beforeEach(async () => { h.mock.reset(); await h.db.query('DELETE FROM submissions'); await h.db.query('DELETE FROM substitutions'); });

const students = async group => (await api.request('GET', `/api/groups/${group}/students?date=${h.WED}`, { tg: TG.teacher })).json.students;
const DAILY = { 13: 5, 9: 5, 10: 5 };                            // ежедневный тест обязателен для присутствовавших
const body = (key, group, list, extra = {}) => ({ key, groupId: group, date: h.WED, topic: 'Past Simple', homework: 'Ex. 1', students: list, ...extra });

test('initData: подделка, чужой токен, просрочка и незнакомый человек отклоняются', async () => {
  assert.equal((await api.request('GET', '/api/me')).status, 401);
  assert.equal((await api.request('GET', '/api/me', { tg: h.initData(TG.teacher, { tamper: true }) })).status, 401);
  assert.equal((await api.request('GET', '/api/me', { tg: h.initData(TG.teacher, { token: '1:OTHER' }) })).status, 401);
  assert.equal((await api.request('GET', '/api/me', { tg: h.initData(TG.teacher, { authDate: Math.floor(Date.now() / 1000) - 90000 }) })).status, 401);
  assert.equal((await api.request('GET', '/api/me', { tg: TG.stranger })).status, 403);
  const ok = await api.request('GET', '/api/me', { tg: TG.other });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.lang, 'en');                       // Foreign → английский (разд. 8 ТЗ)
});

test('преподаватель видит только свои группы на дату', async () => {
  const mine = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json;
  assert.deepEqual(mine.map(g => g.id).sort(), ['31', '9001', '9003']);   // 31 — тестовая группа песочницы
  const other = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.other })).json;
  assert.deepEqual(other.map(g => g.id), ['9002']);
  const foreign = await api.request('GET', `/api/groups/9002/students?date=${h.WED}`, { tg: TG.teacher });
  assert.equal(foreign.status, 403);
});

test('иностранному преподавателю ФИО учеников приходят латиницей', async () => {
  assert.equal((await students('9001'))[0].name, 'Аян Сериков');
  const roster = (await api.request('GET', `/api/groups/9002/students?date=${h.WED}`, { tg: TG.other })).json.students;
  assert.ok(roster.every(s => !/[Ѐ-ӿ]/.test(s.name)));
  assert.equal(roster[0].name, 'Ayan Serikov');
});

test('в составе группы только актуальные ученики: без BeginDate и с прошедшей EndDate не показываются', async () => {
  const roster = await students('9001');
  assert.equal(roster.length, 6);                                // StudentsCount 9001 — выбывший и незачисленный отброшены
  assert.ok(!roster.some(s => ['900198', '900199'].includes(s.id)));
  const lessons = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json;
  assert.equal(lessons.find(g => g.id === '9001').students, 6);   // в карточке занятия — тоже только актуальные
});

test('сохранение пишет посещаемость в HollyHop; повтор того же нажатия не дублирует', async () => {
  const list = (await students('9001')).map((s, i) => ({ id: s.id, status: i === 0 ? 'absent' : 'present', skills: i === 0 ? null : { 13: '5', 9: '4', 10: '4' }, comment: 'не используется' }));
  const key = h.uuid();
  const first = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(key, '9001', list) });
  assert.equal(first.json.status, 'done');
  assert.equal(h.mock.state.writes.length, list.length);
  const absent = h.mock.state.writes.find(w => w.Pass);
  assert.equal(absent.Description, undefined);           // причины пропуска больше нет
  // тест: местный преподаватель → тип 132; навык 8 всегда 45; в комментарий уходит тема урока
  assert.equal(h.mock.state.tests.length, list.length - 1);   // всем, кроме пропустившего
  const test = h.mock.state.tests[0];
  assert.equal(test.testTypeId, 132);
  assert.equal(test.teacherId, 101);
  assert.equal(test.dateTime, `${h.WED}T10:00:00`);           // начало занятия по расписанию
  assert.deepEqual(test.skills, [{ skillId: 8, score: 45 }, { skillId: 13, score: 5 }, { skillId: 9, score: 4 }, { skillId: 10, score: 4 }]);
  assert.equal(test.commentHtml, 'Past Simple<br>Дз/Hw: Ex. 1');

  const again = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(key, '9001', list) });
  assert.equal(again.json.status, 'done');
  assert.equal(h.mock.state.writes.length, list.length, 'повтор не должен писать в HollyHop второй раз');
  const [{ n }] = (await h.db.query('SELECT COUNT(*) n FROM submissions'))[0];
  assert.equal(Number(n), 1);
});

test('правка задним числом запрещена: другое нажатие на то же занятие → 409', async () => {
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) });
  const edit = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) });
  assert.equal(edit.status, 409);
  const view = await api.request('GET', `/api/groups/9001/students?date=${h.WED}`, { tg: TG.teacher });
  assert.equal(view.json.submitted.payload.topic, 'Past Simple');
});

test('второй преподаватель того же урока отмечает своё; третьей отметки нет', async () => {
  await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t2 } });
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) })).json.status, 'done');

  // у второго преподавателя форма открыта: он видит только свою отметку
  const view = (await api.request('GET', `/api/groups/9001/students?date=${h.WED}`, { tg: TG.other })).json;
  assert.equal(view.submitted, null);
  assert.equal((await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.other })).json.find(g => g.id === '9001').status, 'none');

  const foreign = list.map(s => ({ ...s, skills: { 11: 5, 9: 5, 10: 5 } }));          // Foreign → тип 131
  const second = await api.request('POST', '/api/lessons', { tg: TG.other, body: body(h.uuid(), '9001', foreign) });
  assert.equal(second.json.status, 'done', JSON.stringify(second.json));
  assert.deepEqual([...new Set(h.mock.state.tests.map(t => t.teacherId))], [101, 102], 'у каждого преподавателя свой тест');
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.other, body: body(h.uuid(), '9001', foreign) })).json.error, 'already_saved');

  // замену на уже отмеченный урок не назначить — третий преподаватель доступа к уроку не получает
  assert.equal((await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t3 } })).status, 409);
  const third = await api.request('POST', '/api/lessons', { tg: TG.third, body: body(h.uuid(), '9001', list) });
  assert.equal(third.status, 403);
  const [rows] = await h.db.query('SELECT teacher_id, slot FROM submissions WHERE group_id="9001" ORDER BY slot');
  assert.deepEqual(rows.map(r => [r.teacher_id, r.slot]), [[t1, 1], [t2, 2]]);
});

test('замена местного: местный слот занят заменяющим — иностранный всё равно отмечает', async () => {
  await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t3 } });
  await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t2 } });
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.third, body: body(h.uuid(), '9001', list) })).json.status, 'done');

  const local = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) });
  assert.equal(local.json.error, 'lesson_lang_taken', 'второй местный — нельзя');

  const foreign = list.map(s => ({ ...s, skills: { 11: 5, 9: 5, 10: 5 } }));
  const second = await api.request('POST', '/api/lessons', { tg: TG.other, body: body(h.uuid(), '9001', foreign) });
  assert.equal(second.json.status, 'done', JSON.stringify(second.json));
  const [rows] = await h.db.query('SELECT teacher_id, slot FROM submissions WHERE group_id="9001" ORDER BY slot');
  assert.deepEqual(rows.map(r => [r.teacher_id, r.slot]), [[t3, 1], [t2, 2]]);
});

test('два местных в одной группе в разное время (09:30 и 10:20) — каждый отмечает своё занятие', async () => {
  // как 1581 в HollyHop по пятницам: 09:30–10:15 и 10:20–11:05 — оба преподавателя местные
  const unit = { Id: 9007, Name: 'Two locals Pre-Intermediate', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 3, Vacancies: 5, Level: 'Pre-Intermediate', Discipline: 'English',
    ScheduleItems: [
      { Weekdays: 21, BeginTime: '10:20', EndTime: '11:05', TeacherIds: [103], Teacher: 'Сатпаева Алия' },
      { Weekdays: 21, BeginTime: '09:30', EndTime: '10:15', TeacherIds: [101], Teacher: 'Иванова Анна' },
    ] };
  h.mock.EDUNITS.push(unit);
  try {
    const list = (await students('9007')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
    const late = await api.request('POST', '/api/lessons', { tg: TG.third, body: body(h.uuid(), '9007', list) });
    assert.equal(late.json.status, 'done', JSON.stringify(late.json));
    const early = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9007', list) });
    assert.equal(early.json.status, 'done', JSON.stringify(early.json));
    const [rows] = await h.db.query('SELECT teacher_id, JSON_UNQUOTE(JSON_EXTRACT(payload, "$.dateTime")) at FROM submissions WHERE group_id="9007" ORDER BY at');
    assert.deepEqual(rows.map(r => [r.teacher_id, r.at]), [[t1, `${h.WED}T09:30:00`], [t3, `${h.WED}T10:20:00`]]);
  } finally {
    h.mock.EDUNITS.splice(h.mock.EDUNITS.indexOf(unit), 1);
  }
});

test('занятия идут по порядку — с утра до вечера', async () => {
  const lessons = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json;
  assert.deepEqual(lessons.map(g => g.time), ['09:00–10:00', '10:00–11:30', '15:00–16:30']);
});

test('защита: чужая группа, ученик не из группы, плохие данные', async () => {
  const list = [{ id: '900101', status: 'present', skills: DAILY }];
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9002', list) })).status, 403);
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', [{ id: '777', status: 'present' }]) })).status, 400);
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body('bad-key', '9001', list) })).status, 400);
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list, { date: '2026-02-31' }) })).status, 400);
  const nan = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', [{ id: '900101', status: 'present', skills: { 13: 'abc', 9: 3, 10: 3 } }]) });
  assert.equal(nan.status, 422);
  assert.equal(nan.json.error, 'bad_score');
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.coord, body: body(h.uuid(), '9001', list) })).status, 403);   // у координатора нет своих групп
});

test('сбой HollyHop → «частично», досылка пишет только недостающее и без дублей', async () => {
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  for (let i = 0; i < 5; i++) h.mock.failNext('SetStudentPasses', { status: 500 });   // исчерпать повторы первого ученика
  const key = h.uuid();
  const res = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(key, '9001', list) });
  assert.equal(res.json.status, 'partial');
  assert.equal(h.mock.state.writes.length, list.length - 1);

  const sub = require('../src/services/submissionService');
  assert.equal((await sub.push(key)).status, 'done');
  assert.equal(h.mock.state.writes.length, list.length);
  const ids = h.mock.state.writes.map(w => w.StudentClientId);
  assert.equal(new Set(ids).size, ids.length, 'каждый ученик записан ровно один раз');

  const lessons = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json;
  const card = lessons.find(g => g.id === '9001');
  assert.equal(card.status, 'done');
  assert.equal(card.done, card.total);
});

test('нет прав на запись → «нужно внимание», без бесконечных повторов; админ может повторить', async () => {
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  h.mock.failNext('SetStudentPasses', { status: 403, body: { Error: 'Нет прав доступа' } });
  const key = h.uuid();
  const res = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(key, '9001', list) });
  assert.equal(res.json.status, 'attention');
  const [row] = (await h.db.query('SELECT status, last_error FROM submissions WHERE idem_key=?', [key]))[0];
  assert.equal(row.status, 'attention');
  const { findRetryable } = require('../src/models/submissionModel');
  assert.equal((await findRetryable()).length, 0, 'воркер не должен долбить «attention»');

  const retry = await api.request('POST', `/api/admin-api/submissions/${key}/retry`.replace('/api/admin-api', '/admin-api'), { admin: true });
  assert.equal(retry.json.status, 'done');
});

test('замена на дату открывает группу заменяющему (вариант B) и фиксирует настоящего автора', async () => {
  const before = await api.request('GET', `/api/groups/9002/students?date=${h.WED}`, { tg: TG.teacher });
  assert.equal(before.status, 403);
  await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9002', lesson_date: h.WED, substitute_id: t1 } });
  const lessons = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json;
  assert.equal(lessons.find(g => g.id === '9002' && g.substitution).replaces, 'Смит John', 'заменяющий видит, кого заменяет');
  const groups = (await api.request('GET', `/admin-api/groups?date=${h.WED}`, { admin: true })).json;
  assert.deepEqual(groups.find(g => g.id === '9001'), { id: '9001', name: 'English Elementary A1', branch: 'Абая', city: 'Алматы', time: '10:00–11:30', level: 'Elementary', teacher: 'Иванова Анна',
    slots: [{ teacherId: '101', teacher: 'Иванова Анна', time: '10:00–11:30' }] });
  const list = (await api.request('GET', `/api/groups/9002/students?date=${h.WED}`, { tg: TG.teacher })).json.students.map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  const saved = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9002', list) });
  assert.equal(saved.json.status, 'done');
  const [rows] = await h.db.query('SELECT teacher_id FROM submissions WHERE group_id="9002"');
  assert.equal(rows[0].teacher_id, t1);
});

test('аудит-лог пишет автора, а профиль считает месяц', async () => {
  const today = require('../src/lib/date').todayIso();
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'late', skills: DAILY }));
  // для профиля нужна отметка «сегодняшнего» месяца: записываем напрямую
  await h.db.query(`INSERT INTO submissions (idem_key, teacher_id, group_id, lesson_date, payload, progress, status)
    VALUES (?,?,?,?,?,?,?)`, [h.uuid(), t1, '9001', today, JSON.stringify({ topic: '', minutes: 90, students: list }), '[]', 'done']);
  const profile = (await api.request('GET', '/api/profile', { tg: TG.teacher })).json;
  assert.equal(profile.lessons, 2, 'занятие от 90 минут — два урока');
  assert.equal(profile.attendanceRate, 100);
  assert.equal(profile.checklist.done, 1);
  await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) });
  const audit = (await api.request('GET', '/admin-api/audit', { admin: true })).json;
  assert.ok(audit.find(a => a.action === 'save' && a.actor === `teacher:${t1}`));
});

test('замена в админке: занятого в это время преподавателя назначить нельзя', async () => {
  const busy = async group => (await api.request('GET', `/admin-api/substitutions/busy?date=${h.WED}&group=${group}`, { admin: true })).json;
  // 31 — 09:00–10:00: своя группа у Ивановой и Kids Starter 09:00–10:00 у Сатпаевой; 9001 (10:00–11:30) с 09:00–10:00 не пересекается
  const at31 = await busy('31');
  assert.deepEqual(Object.keys(at31).map(Number).sort(), [t1, t3].sort());
  assert.equal(at31[t3][0].time, '09:00–10:00');
  assert.deepEqual(Object.keys(await busy('9001')).map(Number), [t1]);

  const add = substitute_id => api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '31', lesson_date: h.WED, substitute_id } });
  const refused = await add(t3);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /09:00–10:00 · Kids Starter/);
  assert.equal((await add(t2)).status, 200);
  // уже назначенная замена занимает время в других группах: Kids Starter тоже 09:00–10:00
  assert.deepEqual(Object.keys(await busy('9005')).map(Number).sort(), [t1, t2, t3].sort());
  assert.deepEqual(Object.keys(await busy('31')).map(Number).sort(), [t1, t3].sort(), 'своя замена в этой же группе — не занятость');
});

test('закрытые и будущие строки расписания не попадают во время занятия на дату', async () => {
  // как 1436 в HollyHop: по Id приходят и старые строки — до августа урок был 15:20–16:05, теперь 15:50–16:35
  const row = (from, to, begin, end) => ({ Weekdays: 21, BeginTime: from, EndTime: to, BeginDate: begin, EndDate: end, TeacherIds: [102], Teacher: 'Смит John' });
  h.mock.EDUNITS.push({ Id: 9007, Name: 'Moved group', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 5, Vacancies: 5, Level: 'Elementary', Discipline: 'English',
    ScheduleItems: [row('15:20', '16:05', '2026-08-20', '2026-08-27'), row('15:50', '16:35', '2026-08-30', h.WED), row('17:00', '17:45', '2026-10-15')] });
  try {
    const own = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.other })).json.find(g => g.id === '9007');
    assert.equal(own.time, '15:50–16:35');
    const add = await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9007', lesson_date: h.WED, substitute_id: t3, replaced_hh_id: '102' } });
    assert.equal(add.status, 200, JSON.stringify(add.json));
    const lesson = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.third })).json.find(g => g.id === '9007');
    assert.equal(lesson.time, '15:50–16:35', 'у заменяющего — действующее время');
  } finally { h.mock.EDUNITS.splice(h.mock.EDUNITS.findIndex(u => u.Id === 9007), 1); }
});

test('группа с двумя преподавателями: замена только на слот заменяемого', async () => {
  // как 1317 в HollyHop: по Пн/Ср 10:20–11:05 — иностранец (первой строкой), 09:30–10:15 — местный
  const unit = { Id: 9006, Name: 'Co-teach Elementary', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 5, Vacancies: 5, Level: 'Elementary', Discipline: 'English',
    ScheduleItems: [
      { Weekdays: 21, BeginTime: '10:20', EndTime: '11:05', TeacherIds: [102], Teacher: 'Смит John' },
      { Weekdays: 21, BeginTime: '09:30', EndTime: '10:15', TeacherIds: [101], Teacher: 'Иванова Анна' },
    ] };
  h.mock.EDUNITS.push(unit);
  try {
    const groups = (await api.request('GET', `/admin-api/groups?date=${h.WED}`, { admin: true })).json;
    assert.deepEqual(groups.find(g => g.id === '9006').slots, [
      { teacherId: '101', teacher: 'Иванова Анна', time: '09:30–10:15' },
      { teacherId: '102', teacher: 'Смит John', time: '10:20–11:05' },
    ], 'у каждого преподавателя своё время, по порядку');

    const busy = async teacher => (await api.request('GET', `/admin-api/substitutions/busy?date=${h.WED}&group=9006&teacher=${teacher}`, { admin: true })).json;
    // слот местного 09:30–10:15: иностранец того же урока (10:20) свободен, Сатпаева (Kids Starter 09:00–10:00) занята
    const local = await busy('101');
    assert.ok(!local[t2], 'второй преподаватель группы в это время свободен');
    assert.ok(local[t3]);
    // слот иностранца 10:20–11:05: Сатпаева свободна, Иванова занята своей 9001 (10:00–11:30)
    const foreign = await busy('102');
    assert.ok(!foreign[t3]);
    assert.ok(foreign[t1]);

    const add = await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9006', lesson_date: h.WED, substitute_id: t3, replaced_hh_id: '102' } });
    assert.equal(add.status, 200, JSON.stringify(add.json));
    const lesson = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.third })).json.find(g => g.id === '9006');
    assert.equal(lesson.time, '10:20–11:05', 'заменяющий видит время слота, а не всего занятия');
    assert.equal(lesson.replaces, 'Смит John');

    // заменённый слот больше не предлагается и второй раз не назначается, пока замену не уберут
    const after = (await api.request('GET', `/admin-api/groups?date=${h.WED}`, { admin: true })).json.find(g => g.id === '9006');
    assert.deepEqual(after.slots.map(s => s.teacherId), ['101']);
    const again = await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9006', lesson_date: h.WED, substitute_id: t1, replaced_hh_id: '102' } });
    assert.equal(again.status, 409);

    // у заменяемого урок скрыт, у второго преподавателя группы — остаётся
    const lessonsOf = async tg => (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg })).json.map(g => g.id);
    assert.ok(!(await lessonsOf(TG.other)).includes('9006'), 'заменяемый не видит урок');
    assert.ok((await lessonsOf(TG.teacher)).includes('9006'));
  } finally {
    h.mock.EDUNITS.splice(h.mock.EDUNITS.indexOf(unit), 1);
  }
});

/* ---- Кейсы с прода (5.12.2026): группа 1584 — замена при заранее сделанной отметке; группа 186 — урок без учеников ---- */

test('отметить занятие будущей даты нельзя (так основной преподаватель заранее занимал урок и блокировал замену)', async () => {
  const { todayIso, addDays } = require('../src/lib/date');
  const future = addDays(todayIso(), 4);                          // группа 31 занимается каждый день
  const list = (await api.request('GET', `/api/groups/31/students?date=${future}`, { tg: TG.teacher })).json.students
    .map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  const early = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '31', list, { date: future }) });
  assert.equal(early.status, 422);
  assert.equal(early.json.error, 'lesson_in_future');
  assert.equal(h.mock.state.writes.length, 0, 'в HollyHop ничего не ушло');
});

test('замену на урок, который заменяемый уже отметил, назначить нельзя — иначе заменяющий упрётся в lesson_lang_taken', async () => {
  const list = (await students('9001')).map(s => ({ id: s.id, status: 'present', skills: DAILY }));
  assert.equal((await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', list) })).json.status, 'done');

  const admin = await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t3, replaced_hh_id: '101' } });
  assert.equal(admin.status, 409);
  assert.match(admin.json.error, /уже отметил/);
  const dash = await api.request('POST', '/api/dash/substitutions', { tg: TG.director, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t3, replaced_hh_id: '101' } });
  assert.equal(dash.status, 409);
  assert.equal(dash.json.error, 'replaced_already_marked');
  // старая замена «на всю группу» (без replaced_hh_id) — тоже нельзя, урок уже отмечен основным
  const whole = await api.request('POST', '/admin-api/substitutions', { admin: true, body: { group_id: '9001', lesson_date: h.WED, substitute_id: t3 } });
  assert.equal(whole.status, 409);
  const [[{ n }]] = await h.db.query('SELECT COUNT(*) n FROM substitutions');
  assert.equal(Number(n), 0);
});

test('урок без учеников (Speaking club, пустой состав в HollyHop) сохраняется: пишется только тема', async () => {
  h.mock.state.rosters['9001'] = [];
  const view = (await api.request('GET', `/api/groups/9001/students?date=${h.WED}`, { tg: TG.teacher })).json;
  assert.deepEqual(view.students, []);
  const saved = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '9001', []) });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.status, 'done');
  assert.equal(h.mock.state.writes.length, 0, 'посещаемости нет — писать нечего');
  const lesson = (await api.request('GET', `/api/lessons?date=${h.WED}`, { tg: TG.teacher })).json.find(g => g.id === '9001');
  assert.equal(lesson.status, 'done');

  // если состав есть — пустой список учеников по-прежнему некорректен
  delete h.mock.state.rosters['9001'];
  const empty = await api.request('POST', '/api/lessons', { tg: TG.teacher, body: body(h.uuid(), '31', []) });
  assert.equal(empty.status, 400);
});
