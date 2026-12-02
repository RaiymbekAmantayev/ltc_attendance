// Ручная выгрузка тестов за день(и) в Google Таблицу — как ежедневный крон (jobs/gsheetDaily).
//   node scripts/gsheet-daily.js                         — сегодня
//   node scripts/gsheet-daily.js 2026-11-30              — один день
//   node scripts/gsheet-daily.js 2026-11-01 2026-11-30   — каждый день периода (догрузить историю)
// Строки дня, уже выгруженного раньше, заменяются, а не дублируются.
const Audit = require('../src/models/auditModel');
const daily = require('../src/services/gsheetDailyService');
const { pool } = require('../src/config/db');
const { isDate, todayIso, addDays } = require('../src/lib/date');

(async () => {
  const [from = todayIso(), to = from] = process.argv.slice(2);
  if (!isDate(from) || !isDate(to) || from > to) throw new Error('Даты — в виде ГГГГ-ММ-ДД: [с] [по]');
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const result = await daily.run(day);
    await Audit.log(null, 'gsheet_daily', null, day, { tabs: result.tabs, manual: true }, 'script');
    console.log(`${day}: ${result.tabs.map(t => `${t.tab} ${t.rows}${t.replaced ? ` (заменено ${t.replaced})` : ''}`).join(', ') || 'нет тестов'}`);
    if (day < to && result.tabs.length) await new Promise(r => setTimeout(r, 3000));   // лимит Google — 60 запросов в минуту
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
