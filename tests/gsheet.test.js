// Ежедневная выгрузка тестов в Google Таблицу: листы как в Excel (категория доп. теста, Daily test), первая колонка — дата;
// день дописывается вниз, повторная выгрузка дня заменяет его строки; крон — в 23:30 по UTC+5, пропущенный день догоняется.
// Google (токен и Sheets API) — локальная заглушка, которая хранит листы.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const h = require('./helpers');

const google = { tabs: new Map(), nextId: 1, formats: [] };   // title → { sheetId, rows }
let api, server, daily, cron, ivanova;

/** =DATE(2026,11,30) → серийный номер, как хранит Google. */
const serial = v => {
  const m = typeof v === 'string' && v.match(/^=DATE\((\d+),(\d+),(\d+)\)$/);
  return m ? (Date.UTC(+m[1], m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000 : v;
};
const trim = rows => { const out = rows.map(r => r || []); while (out.length && !out[out.length - 1].some(v => v !== '' && v != null)) out.pop(); return out; };

function fakeGoogle(req, res) {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://x'), send = obj => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/token') return send({ access_token: 'tok', expires_in: 3600 });
    const byId = id => [...google.tabs.values()].find(t => t.sheetId === id);
    if (req.method === 'GET' && url.pathname === '/v4/spreadsheets/SHEET') {
      return send({ sheets: [...google.tabs].map(([title, t]) => ({ properties: { sheetId: t.sheetId, title, gridProperties: { rowCount: 1000, columnCount: 26 } } })) });
    }
    if (url.pathname === '/v4/spreadsheets/SHEET/values:batchGet') {
      return send({ valueRanges: url.searchParams.getAll('ranges').map(r => {
        const [, title, range] = r.match(/^'(.*)'!(.*)$/), rows = google.tabs.get(title).rows;
        return { range: r, values: range === '1:2' ? trim(rows.slice(0, 2)) : trim(rows.map(x => (x ? [x[0]] : []))) };
      }) });
    }
    if (url.pathname === '/v4/spreadsheets/SHEET:batchUpdate') {
      const replies = [];
      for (const r of JSON.parse(body).requests) {
        if (r.addSheet) {
          const t = { sheetId: google.nextId++, rows: [] };
          google.tabs.set(r.addSheet.properties.title, t);
          replies.push({ addSheet: { properties: { ...r.addSheet.properties, sheetId: t.sheetId } } });
        } else if (r.deleteDimension) {
          const { sheetId, startIndex, endIndex } = r.deleteDimension.range;
          byId(sheetId).rows.splice(startIndex, endIndex - startIndex);
          replies.push({});
        } else if (r.insertDimension) {
          const { sheetId, startIndex, endIndex } = r.insertDimension.range;
          byId(sheetId).rows.splice(startIndex, 0, ...Array.from({ length: endIndex - startIndex }, () => []));
          replies.push({});
        } else { google.formats.push(r); replies.push({}); }
      }
      return send({ replies });
    }
    if (url.pathname === '/v4/spreadsheets/SHEET/values:batchUpdate') {
      for (const { range, values } of JSON.parse(body).data) {
        const [, title, row] = range.match(/^'(.*)'!A(\d+)$/), rows = google.tabs.get(title).rows;
        values.forEach((v, i) => { rows[Number(row) - 1 + i] = v.map(serial); });
      }
      return send({});
    }
    res.statusCode = 404; send({ error: { message: 'not found' } });
  });
}

before(async () => {
  server = http.createServer(fakeGoogle);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  Object.assign(process.env, {
    GSHEET_ID: 'https://docs.google.com/spreadsheets/d/SHEET/edit#gid=0', GOOGLE_SA_EMAIL: 'ltc@test.iam.gserviceaccount.com',
    GOOGLE_SA_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n'), GOOGLE_SHEETS_API: base, GOOGLE_TOKEN_URL: `${base}/token`,
  });
  await h.setupDb();
  ivanova = await h.addTeacher({ telegram_id: 7001, hollihop_id: '101', full_name: 'Иванова Анна' });
  api = await h.start();
  daily = require('../src/services/gsheetDailyService');
  cron = require('../src/jobs/gsheetDaily');
});
after(() => { api.close(); server.close(); });

const insert = (date, students, extra = {}, group = '1') => h.db.query(
  `INSERT INTO submissions (idem_key, teacher_id, group_id, group_name, lesson_date, slot, payload, progress, status) VALUES (?,?,?,?,?,?,?,?,?)`,
  [h.uuid(), ivanova, group, `G${group}`, date, 1, JSON.stringify({ topic: 'x', testTypeId: 132, level: 'Beginner', students, ...extra }), '[]', 'done']);
const st = (id, name) => ({ id, name, status: 'present', skills: { 8: 45, 13: 5, 9: 4, 10: 3 } });
const FULL = { 1: 10, 2: 15, 3: 40, 4: 40, 5: 20, 6: 15, 7: 10, 21: 2 }, WEAK = { 1: 0, 2: 5, 3: 20, 4: 20, 5: 10, 6: 5, 7: 5, 21: 1 };
const D1 = '2026-11-30', D2 = '2026-12-01';
const S1 = serial('=DATE(2026,11,30)'), S2 = serial('=DATE(2026,12,1)');            // серийные номера дат Google

test('выгрузка дня: листы как в Excel, первая колонка — дата; повтор дня заменяет строки, следующий день — ниже', async () => {
  await insert(D1, [{ ...st('1', 'Аня'), personalSkills: FULL }, { ...st('2', 'Боря'), personalSkills: WEAK }], { personal: { categoryId: 1, testTypeId: 1 } });

  const first = await daily.run(D1);
  assert.deepEqual(first.tabs, [{ tab: 'Progress Test', rows: 2, replaced: 0 }, { tab: 'Daily test', rows: 2, replaced: 0 }]);
  const progress = google.tabs.get('Progress Test').rows;
  assert.deepEqual(progress[1].slice(0, 6), ['Дата', 'Ученик', 'Преподаватель', 'Группа', 'Уровень', 'Тест']);
  assert.deepEqual(progress[1].slice(-3), ['Результат теста', 'Макс. балл', 'Результат теста, %']);
  assert.ok(!progress[1].includes('Attendance') && !progress[1].includes('№'));
  assert.equal(progress[0][progress[1].indexOf('Listening')], 10);                       // максимум навыка — над шапкой
  assert.deepEqual(progress.slice(2).map(r => [r[0], r[1], r[2], r[3], r[4], r[5], r.at(-3), r.at(-2), r.at(-1)]), [
    [S1, 'Аня', 'Иванова Анна', 'G1', 'Beginner', 'Progress Test', 150, 150, 1],
    [S1, 'Боря', 'Иванова Анна', 'G1', 'Beginner', 'Progress Test', 65, 150, 0.4333]]);
  const dailyTab = google.tabs.get('Daily test').rows;
  assert.deepEqual(dailyTab[1], ['Дата', 'Ученик', 'Преподаватель', 'Группа', 'Уровень', 'Уроков', 'Домашнее задание', 'Активность', 'Дисциплина', 'Средний балл', 'Макс. балл', 'Результат, %']);
  assert.deepEqual(dailyTab[2], [S1, 'Аня', 'Иванова Анна', 'G1', 'Beginner', 1, 5, 4, 3, 12, 15, 0.8]);
  // Дата и % — форматом числа (не текстом): фильтры и сортировка в таблице работают.
  assert.ok(google.formats.some(r => r.repeatCell?.cell.userEnteredFormat.numberFormat?.type === 'DATE'));
  assert.ok(google.formats.some(r => r.repeatCell?.cell.userEnteredFormat.numberFormat?.type === 'PERCENT'));

  // Повтор того же дня (досдали ещё одного) — строки дня заменены, не задвоены.
  await insert(D1, [st('3', 'Вика')], {}, '2');
  const again = await daily.run(D1);
  assert.deepEqual(again.tabs.find(t => t.tab === 'Daily test'), { tab: 'Daily test', rows: 3, replaced: 2 });
  assert.equal(google.tabs.get('Progress Test').rows.length, 4);
  assert.deepEqual(google.tabs.get('Daily test').rows.slice(2).map(r => r[1]), ['Аня', 'Боря', 'Вика']);

  // Следующий день — ниже, прошлый не тронут.
  await insert(D2, [st('1', 'Аня')]);
  await daily.run(D2);
  assert.deepEqual(google.tabs.get('Daily test').rows.slice(2).map(r => [r[0], r[1]]), [[S1, 'Аня'], [S1, 'Боря'], [S1, 'Вика'], [S2, 'Аня']]);
  assert.equal(google.tabs.get('Progress Test').rows.length, 4);                         // доп. тестов за D2 нет — лист не тронут

  assert.deepEqual(await daily.run('2026-11-01'), { date: '2026-11-01', tabs: [] });      // нет тестов — ничего не пишем

  // Пропущенный день, догруженный позже (крон не сработал), встаёт по дате между соседними днями, а не в конец.
  await insert('2026-11-29', [st('4', 'Гоша')]);
  await daily.run('2026-11-29');
  const S0 = serial('=DATE(2026,11,29)');
  assert.deepEqual(google.tabs.get('Daily test').rows.slice(2).map(r => [r[0], r[1]]), [[S0, 'Гоша'], [S1, 'Аня'], [S1, 'Боря'], [S1, 'Вика'], [S2, 'Аня']]);
  // Повтор пропущенного дня — заменяется на своём месте.
  await daily.run('2026-11-29');
  assert.deepEqual(google.tabs.get('Daily test').rows.slice(2).map(r => r[1]), ['Гоша', 'Аня', 'Боря', 'Вика', 'Аня']);
});

test('крон: в 23:30 по UTC+5 — сегодня, раньше — вчера; заодно перевыгружает изменённые и пропущенные дни', async () => {
  assert.equal(cron.targetDay(new Date('2026-12-01T18:29:00Z')), D1);                    // 23:29 — ещё вчера
  assert.equal(cron.targetDay(new Date('2026-12-01T18:30:00Z')), D2);                    // 23:30 — сегодня

  // Первый запуск (истории нет): сегодня + дни с отметками за последние двое суток + пропущенные дни за две недели.
  cron._reset();
  const before = google.tabs.get('Daily test').rows.length;
  const first = await cron.tick(new Date('2026-12-01T18:30:00Z'));
  assert.deepEqual([first[0].date, first.at(-1).date, first.length], ['2026-11-17', D2, 15]);
  assert.deepEqual(Object.fromEntries(first.filter(r => r.reason !== 'пропущен').map(r => [r.date, r.reason])),
    { '2026-11-29': 'изменения', [D1]: 'изменения', [D2]: 'день' });
  assert.equal(google.tabs.get('Daily test').rows.length, before);                        // перевыгрузка заменила строки — дублей нет
  const [log] = await h.db.query(`SELECT COUNT(*) n FROM audit_log WHERE action = 'gsheet_daily' AND actor = 'cron'`);
  assert.equal(log[0].n, 15);

  assert.equal(await cron.tick(new Date('2026-12-01T18:45:00Z')), null);                 // тот же день — повторно не пишем
  cron._reset();                                                                          // перезапуск сервера: день уже в аудите
  assert.equal(await cron.tick(new Date('2026-12-01T19:00:00Z')), null);

  // Следующий вечер: урок за 30.11 отметили только сейчас (поздно) — он попадает в таблицу, на место 30.11, а не теряется.
  await h.db.query('UPDATE submissions SET created_at = NOW() - INTERVAL 3 DAY');          // прежние отметки — давно
  await h.db.query(`UPDATE audit_log SET created_at = NOW() - INTERVAL 2 DAY WHERE action = 'gsheet_daily'`);
  await insert(D1, [st('5', 'Дима')], {}, '3');
  cron._reset();
  const next = await cron.tick(new Date('2026-12-02T18:30:00Z'));
  assert.deepEqual(next.map(r => [r.date, r.reason]), [[D1, 'изменения'], ['2026-12-02', 'день']]);
  const S = serial('=DATE(2026,11,30)');
  assert.deepEqual(google.tabs.get('Daily test').rows.slice(2).filter(r => r[0] === S).map(r => r[1]), ['Аня', 'Боря', 'Вика', 'Дима']);
});
