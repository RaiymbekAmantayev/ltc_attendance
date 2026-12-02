// Ежедневная выгрузка «Тестов учеников» в Google Таблицу (GSHEET_ID) — в формате листов Excel-выгрузки:
// лист на категорию доп. теста (Progress Test, Final Test, Revise&Check, …) и Daily test. Первая колонка — дата урока.
// Каждый запуск дописывает строки за один день вниз листа; повторный запуск за тот же день сначала удаляет его строки —
// данные дня заменяются, а не дублируются. Нет листа — создаётся; новых колонок (навык) нет в шапке — дописываются справа.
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
  // Дата — серийным числом с форматом даты, не формулой: в русской локали таблицы =DATE(2026,12,1) — #ERROR! (разделитель «;»).
  return [
    { name: 'Дата', value: r => serialOf(r.date || date), format: { type: 'DATE', pattern: 'dd.mm.yyyy' } },
    { name: 'Ученик', value: r => r.student }, { name: 'Преподаватель', value: r => r.teacher },
    { name: 'Группа', value: r => String(r.group) }, { name: 'Уровень', value: r => r.level },
    ...sheet.info.filter(([key]) => key !== 'date').map(([key, label]) => ({ name: label, value: r => r[key] })),
    ...sheet.skills.map(k => ({ name: k.name, max: k.max, value: r => (r.scores[k.id] == null ? '' : Number(r.scores[k.id])) })),
    { name: tail[0], value: r => r.total }, { name: tail[1], value: r => r.max },
    { name: tail[2], value: r => r.pct, format: { type: 'PERCENT', pattern: '0.0%' } },
  ];
}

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

/** Дописать тесты за день date (YYYY-MM-DD) в Google Таблицу. Возвращает { date, tabs: [{ tab, rows, replaced }] }. */
exports.run = async date => {
  const cfg = config.gsheets;
  if (!cfg) throw new AppError(400, 'Google Таблица не настроена: задайте GSHEET_ID и ключ сервисного аккаунта в .env');
  const rep = await testsExport.report(date, date, {});
  const sheets = rep.sheets.filter(s => s.rows.length);
  if (!sheets.length) return { date, tabs: [] };

  const api = gsheets.client(cfg);
  const meta = await api.get('sheets.properties(sheetId,title,gridProperties)');
  const tabs = new Map(meta.sheets.map(s => [s.properties.title, s.properties]));

  // Новые листы: шапка в две строки (максимумы навыков и названия колонок) закреплена, как в Excel.
  const missing = sheets.filter(s => !tabs.has(s.name));
  if (missing.length) {
    const reply = await api.batchUpdate(missing.map(s => ({ addSheet: { properties: { title: s.name,
      gridProperties: { rowCount: 1000, columnCount: Math.max(26, columns(s, date).length), frozenRowCount: 2, frozenColumnCount: 2 } } } })));
    for (const r of reply.replies) tabs.set(r.addSheet.properties.title, r.addSheet.properties);
  }

  const ranges = sheets.flatMap(s => [gsheets.a1(s.name, '1:2'), gsheets.a1(s.name, 'A:A')]);
  const current = (await api.batchGetValues(ranges, 'UNFORMATTED_VALUE')).valueRanges;
  const requests = [], formats = [], data = [], result = [];

  sheets.forEach((s, i) => {
    const props = tabs.get(s.name), [top = [], header = []] = current[2 * i].values || [], colA = current[2 * i + 1].values || [];
    // Шапка: что уже есть на листе + колонки, которых нет, — справа (старые строки не съезжают).
    const cols = columns(s, date), names = header.map(String);
    for (const c of cols) if (!names.includes(c.name)) names.push(c.name);
    const maxes = names.map((n, j) => { const c = cols.find(x => x.name === n); return c?.max != null ? c.max : (top[j] ?? ''); });
    const index = new Map(cols.map(c => [c.name, names.indexOf(c.name)]));

    // Строки этого дня от прошлого запуска — удаляем (снизу вверх), новые пишем в конец листа.
    const old = rowsOfDay(colA, date);
    for (const [start, end] of runs(old)) requests.push({ deleteDimension: { range: { sheetId: props.sheetId, dimension: 'ROWS', startIndex: start, endIndex: end } } });
    const start = Math.max(2, colA.length - old.length), end = start + s.rows.length;
    const rowCount = props.gridProperties.rowCount - old.length, colCount = props.gridProperties.columnCount;
    if (end > rowCount) requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: end - rowCount + 100 } });
    if (names.length > colCount) requests.push({ appendDimension: { sheetId: props.sheetId, dimension: 'COLUMNS', length: names.length - colCount } });

    const body = s.rows.map(r => { const row = Array(names.length).fill(''); for (const c of cols) row[index.get(c.name)] = c.value(r) ?? ''; return row; });
    data.push({ range: gsheets.a1(s.name, 'A1'), values: [maxes, names] }, { range: gsheets.a1(s.name, `A${start + 1}`), values: body });
    formats.push({ repeatCell: { range: { sheetId: props.sheetId, startRowIndex: 1, endRowIndex: 2 },
      cell: { userEnteredFormat: { textFormat: { bold: true }, wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat(textFormat.bold,wrapStrategy)' } });
    for (const c of cols.filter(x => x.format)) {
      const col = index.get(c.name);
      formats.push({ repeatCell: { range: { sheetId: props.sheetId, startRowIndex: start, endRowIndex: end, startColumnIndex: col, endColumnIndex: col + 1 },
        cell: { userEnteredFormat: { numberFormat: c.format } }, fields: 'userEnteredFormat.numberFormat' } });
    }
    result.push({ tab: s.name, rows: s.rows.length, replaced: old.length });
  });

  if (requests.length) await api.batchUpdate(requests);
  await api.batchUpdateValues(data);
  await api.batchUpdate(formats);
  return { date, tabs: result };
};

exports._serialOf = serialOf;
