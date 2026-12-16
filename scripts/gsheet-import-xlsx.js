// Догрузка в Google Таблицу из Excel-выгрузки «Тесты учеников» за один день (когда крон не сработал, а база на сервере недоступна).
//   node scripts/gsheet-import-xlsx.js "C:\...\LTC_tests_2026-12-03_2026-12-03.xlsx" [ещё файлы…]
// Файл — выгрузка админки за один день (в имени LTC_tests_<день>_<день>). Листы тестов (категории и Daily test) приводятся
// к формату таблицы (первая колонка — дата, без №) и встают по дате между соседними днями; строки этого дня, если были, заменяются.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Audit = require('../src/models/auditModel');
const daily = require('../src/services/gsheetDailyService');
const { pool } = require('../src/config/db');

const SKIP = ['Отчет', 'По преподавателям', 'Посещаемость', 'Пропуски учеников'];   // сводки — не листы тестов

/** Файлы zip (как пишет src/lib/xlsx.js: размеры в локальных заголовках): имя → текст. */
function unzip(buf) {
  const files = {};
  for (let i = 0; buf.readUInt32LE(i) === 0x04034b50;) {
    const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18), nameLen = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const name = buf.toString('utf8', i + 30, i + 30 + nameLen), start = i + 30 + nameLen + extra, raw = buf.subarray(start, start + size);
    files[name] = (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
    i = start + size;
  }
  return files;
}

const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const colIndex = ref => [...ref.replace(/\d+/g, '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Лист: массив строк, значения — числа или строки. */
function readSheet(xml) {
  const rows = [];
  for (const [, r, body] of xml.matchAll(/<row r="(\d+)"[^>]*>(.*?)<\/row>/gs)) {
    const row = [];
    for (const [, ref, attrs, inner] of body.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      if (!inner) continue;
      const t = inner.match(/<t[^>]*>(.*?)<\/t>/s), v = inner.match(/<v>(.*?)<\/v>/s);
      row[colIndex(ref)] = t ? unxml(t[1]) : v ? (/t="s"/.test(attrs) ? v[1] : Number(v[1])) : '';
    }
    rows[Number(r) - 1] = row;
  }
  return rows;
}

/** Книга → [{ name, rows }] в порядке листов. */
function readBook(file) {
  const files = unzip(fs.readFileSync(file));
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet [^>]*name="([^"]+)"/g)].map(m => unxml(m[1]));
  return names.map((name, i) => ({ name, rows: readSheet(files[`xl/worksheets/sheet${i + 1}.xml`] || '') }));
}

/** Лист Excel → таблица дня: дата первой колонкой вместо №, своя колонка «Дата» уходит (она та же), % — процентом. */
function toTable(sheet, day) {
  const [maxRow = [], header = [], ...body] = sheet.rows;
  const keep = header.map((h, j) => j).filter(j => header[j] && header[j] !== '№' && header[j] !== 'Дата');
  const dateCol = header.indexOf('Дата');
  const rows = body.filter(r => r && r.some(v => v !== '' && v != null)).map(r => {
    if (dateCol >= 0 && r[dateCol] && r[dateCol] !== `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`) {
      throw new Error(`«${sheet.name}»: строка за ${r[dateCol]}, а файл — за ${day}. Нужна выгрузка ровно за один день.`);
    }
    return [daily._serialOf(day), ...keep.map(j => r[j] ?? '')];
  });
  return {
    name: sheet.name,
    cols: [{ name: 'Дата', format: daily.DATE }, ...keep.map(j => ({ name: String(header[j]), max: maxRow[j] ?? '', ...(/%$/.test(header[j]) ? { format: daily.PERCENT } : {}) }))],
    rows,
  };
}

(async () => {
  const dry = process.argv.includes('--dry');                        // --dry — только показать, что будет записано
  const files = process.argv.slice(2).filter(a => a !== '--dry');
  if (!files.length) throw new Error('Укажите файл(ы) выгрузки: node scripts/gsheet-import-xlsx.js <файл.xlsx> …');
  for (const file of files) {
    const m = path.basename(file).match(/(\d{4}-\d\d-\d\d)_(\d{4}-\d\d-\d\d)/);
    if (!m || m[1] !== m[2]) throw new Error(`${path.basename(file)}: нужна выгрузка за один день (LTC_tests_<день>_<день>.xlsx)`);
    const day = m[1];
    const tables = readBook(file).filter(s => !SKIP.includes(s.name)).map(s => toTable(s, day));
    if (dry) {
      for (const t of tables) console.log(`${day} · ${t.name}: ${t.rows.length} строк\n  ${t.cols.map(c => c.name + (c.max !== '' && c.max != null ? `(${c.max})` : '')).join(' | ')}\n  ${JSON.stringify(t.rows[0])}`);
      continue;
    }
    const result = await daily.write(day, tables);
    // Аудит — по возможности: таблица уже записана, а база (локальная) может быть выключена.
    await Audit.log(null, 'gsheet_daily', null, day, { tabs: result.tabs, source: path.basename(file) }, 'script')
      .catch(error => console.warn(`  (аудит не записан: ${error.code || error.message})`));
    console.log(`${day}: ${result.tabs.map(t => `${t.tab} ${t.rows}${t.replaced ? ` (заменено ${t.replaced})` : ''}`).join(', ') || 'нет тестов'}`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
