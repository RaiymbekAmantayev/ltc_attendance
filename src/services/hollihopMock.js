// Демо-режим HollyHop (HH_MOCK=1): отвечает в формате API 2.0 тестовыми данными, записи копит в памяти.
// Нужен, чтобы разрабатывать и показывать кабинет без ключей и песочницы, и для автотестов.
const TEACHERS = [
  { Id: 101, LastName: 'Иванова', FirstName: 'Анна', Fired: false, Offices: [{ Id: 7, Name: 'Абая' }] },
  { Id: 102, LastName: 'Смит', FirstName: 'John', Fired: false, Offices: [{ Id: 3, Name: 'Хайвилл' }] },
  { Id: 103, LastName: 'Сатпаева', FirstName: 'Алия', Fired: false, Offices: [{ Id: 7, Name: 'Абая' }] },
  { Id: 104, LastName: 'Петров', FirstName: 'Игорь', Fired: true, Offices: [] },
];
const WEEKDAYS = { work: 31, odd: 21, even: 42 };            // Пн–Пт, Пн/Ср/Пт, Вт/Чт/Сб
const item = (weekdays, from, to, teacher) => ({
  Weekdays: weekdays, BeginTime: from, EndTime: to, TeacherIds: [teacher], Teacher: nameOf(teacher),
});
const nameOf = id => { const t = TEACHERS.find(x => x.Id === id); return `${t.LastName} ${t.FirstName}`; };

const EDUNITS = [
  { Id: 9001, Name: 'English Elementary A1', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 6, Vacancies: 4, Level: 'Elementary', Discipline: 'English', ScheduleItems: [item(WEEKDAYS.odd, '10:00', '11:30', 101)] },
  { Id: 9002, Name: 'English Pre-Intermediate B1', OfficeOrCompanyId: 3, OfficeOrCompanyName: 'Хайвилл', StudentsCount: 8, Vacancies: 2, Level: 'Pre-Intermediate', Discipline: 'English', ScheduleItems: [item(WEEKDAYS.odd, '12:00', '13:30', 102)] },
  { Id: 9003, Name: 'IELTS Intensive', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 2, Vacancies: 8, Level: 'Upper-Intermediate', Discipline: 'IELTS', ScheduleItems: [item(WEEKDAYS.work, '15:00', '16:30', 101)] },
  { Id: 9004, Name: 'Русский для иностранцев', OfficeOrCompanyId: 3, OfficeOrCompanyName: 'Хайвилл', StudentsCount: 11, Vacancies: -1, Level: 'Beginner', Discipline: 'Russian', ScheduleItems: [item(WEEKDAYS.even, '18:00', '19:30', 103)] },
  { Id: 9005, Name: 'Kids Starter', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 7, Vacancies: 3, Level: 'Starter', Discipline: 'English', ScheduleItems: [item(WEEKDAYS.work, '09:00', '10:00', 103)] },
];
const STUDENT_NAMES = ['Аян Сериков', 'Мира Ахметова', 'Тимур Бекенов', 'Дина Оспанова', 'Alex Brown', 'Лейла Нурпеисова',
  'Руслан Ким', 'Сабина Жумабаева', 'Данияр Тулеубеков', 'Emma Davis', 'Амина Касымова'];

// Учебная единица 31 — тестовая (как в песочнице HollyHop): занятия каждый день.
EDUNITS.push({ Id: 31, Name: 'TEST · Sandbox group', OfficeOrCompanyId: 7, OfficeOrCompanyName: 'Абая', StudentsCount: 3, Vacancies: 5, Level: 'Test', Discipline: 'English', ScheduleItems: [item(127, '09:00', '10:00', 101)] });
const SKILLS_BY_TYPE = { 131: { 8: 45, 9: 5, 10: 5, 11: 5 }, 132: { 8: 45, 9: 5, 10: 5, 13: 5 } };   // набор навыков и максимумы каждого типа теста
const TEST_TYPES = [131, 132];
// Персональные типы 1 (Progress Test) и 4 (Final Test «Общий»): без любого из навыков HollyHop отвечает 500 «The skill "…" is not specified».
const FULL_SKILLS = { 1: 'listening', 2: 'reading', 3: 'grammar', 4: 'vocabulary', 5: 'pronunciation', 6: 'speaking', 7: 'writing' };
const PERSONAL_SKILLS_BY_TYPE = { 1: { ...FULL_SKILLS, 21: 'attendance' }, 4: FULL_SKILLS };

const state = { writes: [], tests: [], personal: [], edits: [], results: new Map(), lastId: 1000, failures: [], coins: {}, extraFields: {}, coinWrites: [], rosters: {}, types: {} };   // types: EdUnitId → Type (по умолчанию Group); coins: ClientId → «Коины»; extraFields: ClientId → прочие поля; rosters: edUnitId → строки GetEdUnitStudents (для тестов)

/** Для тестов: следующий вызов метода завершится ошибкой {status, body}; when(payload) — только подходящий вызов. */
const failNext = (method, failure) => state.failures.push({ method, ...failure });
const reset = () => { state.writes = []; state.tests = []; state.personal = []; state.edits = []; state.results = new Map(); state.lastId = 1000; state.failures = []; state.coins = {}; state.extraFields = {}; state.coinWrites = []; state.rosters = {}; state.types = {}; };

const ok = body => ({ status: 200, body });

async function respond(method, payload) {
  const index = state.failures.findIndex(f => f.method === method && (!f.when || f.when(payload)));
  if (index >= 0) { const f = state.failures.splice(index, 1)[0]; return { status: f.status || 500, body: f.body ?? { Error: f.error || 'mock failure' }, headers: f.headers }; }

  switch (method) {
    case 'GetEdUnits': {
      let units = EDUNITS;
      if (payload.id) units = units.filter(u => String(u.Id) === String(payload.id));
      if (payload.teacherId) units = units.filter(u => u.ScheduleItems.some(i => i.TeacherIds.map(String).includes(String(payload.teacherId))));
      units = units.map(u => ({ Type: state.types[u.Id] || 'Group', ...u }));
      return ok({ EdUnits: units, Now: new Date().toISOString() });
    }
    case 'GetEdUnitStudents': {
      if (!payload.edUnitId) {                                   // все группы сразу (rostersInRange): страницы take/skip
        const ids = [...new Set([...EDUNITS.map(u => String(u.Id)), ...Object.keys(state.rosters)])];
        const all = [];
        for (const id of ids) {
          const unit = EDUNITS.find(u => String(u.Id) === id);
          const { body } = await respond('GetEdUnitStudents', { edUnitId: id });
          all.push(...body.EdUnitStudents.map(s => ({ EdUnitId: Number(id), EdUnitLevel: unit?.Level || '', EdUnitOfficeOrCompanyId: unit?.OfficeOrCompanyId,
            EdUnitOfficeOrCompanyName: unit?.OfficeOrCompanyName, ...s })));
        }
        const skip = payload.skip || 0;
        return ok({ EdUnitStudents: all.slice(skip, skip + (payload.take || 1000)) });
      }
      if (state.rosters[payload.edUnitId]) return ok({ EdUnitStudents: state.rosters[payload.edUnitId] });
      const unit = EDUNITS.find(u => String(u.Id) === String(payload.edUnitId));
      const count = unit ? unit.StudentsCount : 0;
      const rows = Array.from({ length: count }, (_, i) => ({
        StudentClientId: unit.Id * 100 + i + 1, StudentName: STUDENT_NAMES[i % STUDENT_NAMES.length], BeginDate: '2024-09-01',
      }));
      // Выбывший и ещё не зачисленный (без BeginDate) — в состав группы попасть не должны.
      if (unit) rows.push({ StudentClientId: unit.Id * 100 + 98, StudentName: 'Выбывший Ученик', BeginDate: '2024-09-01', EndDate: '2025-01-15' },
        { StudentClientId: unit.Id * 100 + 99, StudentName: 'Без Даты Начала' });
      return ok({ EdUnitStudents: rows });
    }
    case 'GetOffices':                                           // Абая (7) — Алматы, Хайвилл (3) — Астана
      return ok({ Offices: [{ Id: 7, Name: 'Абая' }, { Id: 3, Name: 'Хайвилл' }] });
    case 'GetTeachers':
      return ok({ Teachers: TEACHERS });
    case 'GetStudents':                                          // Id ученика ≠ ClientId: в демо Id = ClientId + 500000
      return ok({ Students: payload.clientId ? [{ Id: Number(payload.clientId) + 500000, ClientId: Number(payload.clientId),
        ExtraFields: [...Object.entries(state.extraFields[payload.clientId] || {}).map(([Name, Value]) => ({ Name, Value })),
          ...(state.coins[payload.clientId] != null ? [{ Name: 'Коины', Value: String(state.coins[payload.clientId]) }] : [])] }] : [] });
    case 'EditUserExtraFields': {
      if (!payload.studentClientId || !Array.isArray(payload.fields) || !payload.fields.length) return { status: 400, body: { Error: 'Не заполнены обязательные поля' } };
      // Как HollyHop: присланный набор полей заменяет весь прежний — не присланные поля стираются.
      delete state.coins[payload.studentClientId];
      state.extraFields[payload.studentClientId] = {};
      for (const f of payload.fields) {
        if (f.name === 'Коины') state.coins[payload.studentClientId] = f.value;
        else state.extraFields[payload.studentClientId][f.name] = f.value;
      }
      state.coinWrites.push(payload);
      return ok({ Success: true });
    }
    case 'SetStudentPasses':
      state.writes.push(...(Array.isArray(payload) ? payload : [payload]));
      return ok({ Success: true });
    case 'AddEditEdUnitTestResult': {
      // Те же проверки, что у HollyHop: тип теста, полный набор навыков, баллы не выше максимума.
      if (!TEST_TYPES.includes(payload.testTypeId)) return { status: 400, body: { Error: 'Неизвестный тип теста' } };
      const SKILLS = SKILLS_BY_TYPE[payload.testTypeId];
      const ids = (payload.skills || []).map(k => k.skillId).sort((a, b) => a - b).join(',');
      if (ids !== Object.keys(SKILLS).join(',')) return { status: 400, body: { Error: 'Набор навыков не соответствует типу теста' } };
      if (payload.skills.some(k => !(k.score >= 0) || k.score > SKILLS[k.skillId])) return { status: 400, body: { Error: 'Баллы превышают максимум' } };
      if (!payload.edUnitId || !payload.studentClientId || !payload.date) return { status: 400, body: { Error: 'Не заполнены обязательные поля' } };
      state.tests.push(payload);
      return ok({ Success: true });
    }
    case 'AddEditPersonalTestResult': {
      for (const field of ['studentClientId', 'dateTime', 'discipline', 'testTypeId']) {
        if (!payload[field]) return { status: 400, body: { Error: 'Не заполнено поле ' + field } };
      }
      if (!Array.isArray(payload.skills) || !payload.skills.length || payload.skills.some(k => !k.skillId || !(k.score >= 0))) {
        return { status: 400, body: { Error: 'Неверный набор навыков' } };
      }
      const SKILLS = SKILLS_BY_TYPE[payload.testTypeId];             // ежедневный тест 131/132 — те же проверки, что у теста группы
      if (SKILLS && payload.skills.map(k => k.skillId).sort((x, y) => x - y).join(',') !== Object.keys(SKILLS).join(',')) {
        return { status: 400, body: { Error: 'Набор навыков не соответствует типу теста' } };
      }
      if (SKILLS && payload.skills.some(k => k.score > SKILLS[k.skillId])) return { status: 400, body: { Error: 'Баллы превышают максимум' } };
      const PERSONAL = PERSONAL_SKILLS_BY_TYPE[payload.testTypeId];
      if (PERSONAL) {
        const missing = Object.keys(PERSONAL).find(id => !payload.skills.some(k => String(k.skillId) === id));
        if (missing) return { status: 500, body: { Error: `The skill "${PERSONAL[missing]}" is not specified` } };
      }
      const list = SKILLS ? state.tests : state.personal;            // ежедневный тест (131/132) — в tests, доп. тест — в personal
      if (payload.id != null) {                                       // правка: результат с таким Id должен существовать
        const prev = state.results.get(payload.id);
        if (!prev) return { status: 400, body: { Error: 'Результат теста не найден' } };
        for (const l of [state.tests, state.personal]) { const i = l.indexOf(prev); if (i >= 0) l.splice(i, 1); }
        list.push(payload);
        state.results.set(payload.id, payload);
        state.edits.push(payload);
        return ok({ Id: payload.id });
      }
      const Id = ++state.lastId;
      list.push(payload);
      state.results.set(Id, payload);                                 // запрос храним как прислан, Id — отдельно
      return ok({ Id });
    }
    case 'GetPersonalTestResults': {
      const inRange = r => (!payload.from || r.dateTime.slice(0, 16) >= payload.from) && (!payload.to || r.dateTime.slice(0, 16) <= payload.to);
      const rows = [...state.results].map(([Id, r]) => ({ Id, ...r }))
        .filter(r => (!payload.studentClientId || r.studentClientId === payload.studentClientId) && inRange(r))
        .map(r => ({ Id: r.Id, DateTime: r.dateTime, StudentClientId: r.studentClientId, TeacherId: r.teacherId ?? null, TestTypeId: r.testTypeId,
          Skills: r.skills.map(k => ({ SkillId: k.skillId, Score: k.score })), CommentHtml: r.commentHtml }));
      return ok({ PersonalTestResults: rows });
    }
    default:
      return { status: 404, body: { Error: 'unknown method ' + method } };
  }
}

module.exports = { respond, failNext, reset, state, EDUNITS, TEACHERS };
