// Крон: каждый день в GSHEET_DAILY_AT (по умолчанию 23:30, пояс APP_TZ — Asia/Almaty, UTC+5) дописывает тесты за этот день
// в Google Таблицу (services/gsheetDailyService). Проверка раз в минуту; выгруженный день отмечается в аудите (gsheet_daily),
// поэтому после перезапуска день не выгружается повторно, а пропущенный (сервер лежал в 23:30) — догоняется:
// до 23:30 цель — вчерашний день, после — сегодняшний.
const config = require('../config/env');
const Audit = require('../models/auditModel');
const daily = require('../services/gsheetDailyService');
const { todayIso, addDays } = require('../lib/date');

const RETRY_MS = 15 * 60 * 1000;                         // после ошибки (Google недоступен) — повтор через 15 минут
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

let done = null, retryAt = 0, running = false;

/** День, который к этому моменту уже должен быть выгружен. */
exports.targetDay = (now = new Date()) => {
  const today = todayIso(now), time = timeFormat.format(now);
  return time >= config.gsheets.dailyAt ? today : addDays(today, -1);
};

/** Один шаг крона: выгрузить целевой день, если ещё не выгружен. */
exports.tick = async (now = new Date()) => {
  if (running || Date.now() < retryAt) return null;
  const day = exports.targetDay(now);
  if (day === done) return null;
  running = true;
  try {
    if (await Audit.has('gsheet_daily', day)) { done = day; return null; }
    const result = await daily.run(day);
    await Audit.log(null, 'gsheet_daily', null, day, { tabs: result.tabs }, 'cron');
    console.log(`gsheet: тесты за ${day} выгружены — ${result.tabs.map(t => `${t.tab}: ${t.rows}`).join(', ') || 'нет тестов'}`);
    done = day;
    return result;
  } catch (error) {
    console.error(`gsheet: выгрузка за ${day} не удалась — ${error.message}`);
    retryAt = Date.now() + RETRY_MS;
    return null;
  } finally { running = false; }
};

exports.start = () => {
  if (!config.gsheets || !config.gsheets.daily) return null;
  console.log(`gsheet: ежедневная выгрузка тестов в ${config.gsheets.dailyAt} (${config.timezone})`);
  setTimeout(() => exports.tick(), 30 * 1000).unref();            // после старта — догнать пропущенный день
  return setInterval(() => exports.tick(), 60 * 1000);
};

exports._reset = () => { done = null; retryAt = 0; running = false; };
