// Ежедневная выгрузка «Тестов учеников» в Google Таблицу (GSHEET_ID) — в формате листов Excel-выгрузки:
// лист на категорию доп. теста (Progress Test, Final Test, Revise&Check, …) и Daily test. Первая колонка — дата урока.
// Каждый запуск пишет строки за один день на место по дате (обычно — вниз листа; догруженный позже день — между соседними);
// повторный запуск за тот же день сначала удаляет его строки — данные дня заменяются, а не дублируются. Нет листа — создаётся; новых колонок (навык) нет в шапке — дописываются справа.
const config = require('../config/env');
const gsheets = require('../lib/gsheets');
const testsExport = require('./testsExportService');
const { AppError } = require('../middleware/errorHandler');

/** Серийный номер даты Google Таблиц (дни от 30.12.1899). */
const serialOf = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);

/**
 * Колонки листа как в Excel (testsExportService.resultsSheet), но первая — дата вместо №:
 * [{ name, max, value(row) , format }] — max пишется в строку 1 над навыком, format — формат числа колонки.
 */
function columns(sheet, date) {
  const tail = sheet.average ? ['Средний балл', 'Макс. балл', 'Результат, %'] : ['Результат теста', 'Макс. балл', 'Результат теста, %'];
  // Выгрузка — за один день: у Daily test (средние по ученику) своей даты нет — это и есть день выгрузки.
  return [
    { name: 'Дата', value: r => serialOf(r.date || date), format: DATE },
    { name: 'Ученик', value: r => r.student }, { name: 'Преподаватель', value: r => r.teacher },
    { name: 'Группа', value: r => String(r.group) }, { name: 'Уровень', value: r => r.level },
    ...sheet.info.filter(([key]) => key !== 'date').map(([key, label]) => ({ name: label, value: r => r[key] })),
    ...sheet.skills.map(k => ({ name: k.name, max: k.max, value: r => (r.scores[k.id] == null ? '' : Number(r.scores[k.id])) })),
    { name: tail[0], value: r => r.total }, { name: tail[1], value: r => r.max },
    { name: tail[2], value: r => r.pct, format: PERCENT },
  ];
}
// Дата — серийным числом с форматом даты, не формулой: в русской локали таблицы =DATE(2026,12,1) — #ERROR! (разделитель «;»).
const DATE = { type: 'DATE', pattern: 'dd.mm.yyyy' }, PERCENT = { type: 'PERCENT', pattern: '0.0%' };

/** Таблицы дня из отчёта: [{ name, cols: [{ name, max, format }], rows: [[значения по cols]] }]. */
exports.tablesFromReport = (rep, date) => rep.sheets.filter(s => s.rows.length).map(s => {
  const cols = columns(s, date);
  return { name: s.name, cols: cols.map(({ value, ...c }) => c), rows: s.rows.map(r => cols.map(c => c.value(r) ?? '')) };
});

/** Номера строк (0-based, от 2 — под шапкой), где в колонке A стоит этот день: серийное число даты или текст «ДД.ММ.ГГГГ». */
function rowsOfDay(colA, date) {
  const serial = serialOf(date), text = testsExport.ruDate(date), out = [];
  colA.forEach((cell, i) => { if (i >= 2 && (cell?.[0] === serial || cell?.[0] === text)) out.push(i); });
  return out;
}

/** Подряд идущие номера строк → диапазоны [start, end) — удаляем снизу вверх, чтобы номера выше не съезжали. */
function runs(rows) {
  const out = [];
  for (const r of rows) { const last = out[out.length - 1]; if (last && last[1] === r) last[1]++; else out.push([r, r + 1]); }
  return out.reverse();
}

/**
 * Записать таблицы дня date (YYYY-MM-DD) в Google Таблицу. Строки этого дня от прошлой записи удаляются, новые встают по дате:
 * перед первой строкой с более поздней датой (день, догруженный позже, — между соседними днями), иначе — в конец листа.
 * tables — [{ name, cols: [{ name, max, format }], rows }] (tablesFromReport или из Excel). Возвращает { date, tabs: [{ tab, rows, replaced }] }.
 */
exports.write = async (date, tables) => {
  const cfg = config.gsheets;
  if (!cfg) throw new AppError(400, 'Google Таблица не настроена: задайте GSHEET_ID и ключ сервисного аккаунта в .env');
  const sheets = tables.filter(t => t.rows.length);
  if (!sheets.length) return { date, tabs: [] };

  const api = gsheets.client(cfg);
  const meta = await api.get('sheets.properties(sheetId,title,gridProperties)');
  const tabs = new Map(meta.sheets.map(s => [s.properties.title, s.properties]));

  // Новые листы: шапка в две строки (максимумы навыков и названия колонок) закреплена, как в Excel.
  const missing = sheets.filter(s => !tabs.has(s.name));
  if (missing.length) {
    const reply = await api.batchUpdate(missing.map(s => ({ addSheet: { properties: { title: s.name,
      gridProperties: { rowCount: 1000, columnCount: Math.max(26, s.cols.length), frozenRowCount: 2, frozenColumnCount: 2 } } } })));
    for (const r of reply.replies) tabs.set(r.addSheet.properties.title, r.addSheet.properties);
  }

  const ranges = sheets.flatMap(s => [gsheets.a1(s.name, '1:2'), gsheets.a1(s.name, 'A:A')]);
  const current = (await api.batchGetValues(ranges, 'UNFORMATTED_VALUE')).valueRanges;
  const requests = [], formats = [], data = [], result = [], serial = serialOf(date);

  sheets.forEach((s, i) => {
    const props = tabs.get(s.name), [top = [], header = []] = current[2 * i].values || [], colA = current[2 * i + 1].values || [];
    // Шапка: что уже есть на листе + колонки, которых нет, — справа (старые строки не съезжают).
    const names = header.map(String);
    for (const c of s.cols) if (!names.includes(c.name)) names.push(c.name);
    const maxes = names.map((n, j) => { const c = s.cols.find(x => x.name === n); return c?.max != null && c.max !== '' ? c.max : (top[j] ?? ''); });
    const index = s.cols.map(c => names.indexOf(c.name));

    // Строки этого дня от прошлой записи — удаляем (снизу вверх); место новых — перед первой более поздней датой.
    const old = rowsOfDay(colA, date), oldSet = new Set(old);
    for (const [from, to] of runs(old)) requests.push({ deleteDimension: { range: { sheetId: props.sheetId, dimension: 'ROWS', startIndex: from, endIndex: to } } });
    const left = colA.filter((_, j) => !oldSet.has(j));
    let at = left.findIndex((cell, j) => j >= 2 && typeof cell?.[0] === 'number' && cell[0] > serial);
    const n = s.rows.length;
    if (at >= 0) {
      requests.push({ insertDimension: { range: { sheetId: props.sheetId, dimension: 'ROWS', startIndex: at, endIndex: at + n }, inheritFromBefore: false } });
    } else {
      at = Math.max(2, left.length);
      const rowCount = props.gridProperties.rowCount - old.length;
      if (at + n > rowCount) requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: at + n - rowCount + 100 } });
    }
    if (names.length > props.gridProperties.columnCount) {
      requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'COLUMNS', length: names.length - props.gridProperties.columnCount } });
    }

    const body = s.rows.map(r => { const row = Array(names.length).fill(''); r.forEach((v, j) => { row[index[j]] = v ?? ''; }); return row; });
    data.push({ range: gsheets.a1(s.name, 'A1'), values: [maxes, names] }, { range: gsheets.a1(s.name, `A${at + 1}`), values: body });
    formats.push({ repeatCell: { range: { sheetId: props.sheetId, startRowIndex: 1, endRowIndex: 2 },
      cell: { userEnteredFormat: { textFormat: { bold: true }, wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat(textFormat.bold,wrapStrategy)' } });
    s.cols.forEach((c, j) => {
      if (!c.format) return;
      formats.push({ repeatCell: { range: { sheetId: props.sheetId, startRowIndex: at, endRowIndex: at + n, startColumnIndex: index[j], endColumnIndex: index[j] + 1 },
        cell: { userEnteredFormat: { numberFormat: c.format } }, fields: 'userEnteredFormat.numberFormat' } });
    });
    result.push({ tab: s.name, rows: n, replaced: old.length });
  });

  if (requests.length) await api.batchUpdate(requests);
  await api.batchUpdateValues(data);
  await api.batchUpdate(formats);
  return { date, tabs: result };
};

/** Тесты за день date из базы → Google Таблица (крон). */
exports.run = async date => {
  if (!config.gsheets) throw new AppError(400, 'Google Таблица не настроена: задайте GSHEET_ID и ключ сервисного аккаунта в .env');
  return exports.write(date, exports.tablesFromReport(await testsExport.report(date, date, {}), date));
};

exports.DATE = DATE;
exports.PERCENT = PERCENT;
exports._serialOf = serialOf;
