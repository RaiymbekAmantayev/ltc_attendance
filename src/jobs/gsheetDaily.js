// Крон: каждый день в GSHEET_DAILY_AT (по умолчанию 23:30, пояс APP_TZ — Asia/Almaty, UTC+5) выгружает тесты в Google Таблицу
// (services/gsheetDailyService). Проверка раз в минуту. Один запуск за вечер перевыгружает:
//  • сегодняшний день;
//  • дни, где с прошлого запуска появились, исправлены или удалены отметки (урок отметили позже, тест добавили через «Исправления»):
//    иначе такие тесты в таблицу не попадали — день выгружался один раз в 23:30 своего дня;
//  • пропущенные дни за последние две недели (сервер лежал, выгрузка упала).
// Повторная выгрузка дня заменяет его строки на месте (дублей нет). Выгруженный день отмечается в аудите (gsheet_daily):
// по аудиту — и «уже запускались сегодня», и время прошлого запуска, и пропущенные дни. До 23:30 цель — вчера, после — сегодня.
const config = require('../config/env');
const Audit = require('../models/auditModel');
const Submission = require('../models/submissionModel');
const daily = require('../services/gsheetDailyService');
const { todayIso, addDays } = require('../lib/date');

const RETRY_MS = 15 * 60 * 1000;                         // после ошибки (Google недоступен) — повтор через 15 минут
const CATCH_UP_DAYS = 14;                                // пропущенные дни догоняем за две недели
const CHANGED_DAYS = 60;                                 // поздние отметки и исправления — за уроки не старше 60 дней
const FIRST_SINCE_HOURS = 48;                            // прошлого запуска нет — изменения за двое суток
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

let done = null, retryAt = 0, running = false;

/** День, который к этому моменту уже должен быть выгружен. */
exports.targetDay = (now = new Date()) => {
  const today = todayIso(now), time = timeFormat.format(now);
  return time >= config.gsheets.dailyAt ? today : addDays(today, -1);
};

/** Какие дни выгружать вместе с day: { day: причина }, по порядку дат. */
async function daysToExport(day) {
  const reasons = new Map([[day, 'день']]);
  // Изменения с прошлого запуска крона (с запасом в час — на отметки, сохранённые, пока он работал).
  const last = await Audit.lastAt('gsheet_daily', 'cron');
  const since = last ? new Date(new Date(last.replace(' ', 'T') + 'Z').getTime() - 3600e3) : new Date(Date.now() - FIRST_SINCE_HOURS * 3600e3);
  const sinceSql = since.toISOString().slice(0, 19).replace('T', ' ');
  const window = [sinceSql, addDays(day, -CHANGED_DAYS), day];
  const changed = [...await Submission.lessonDatesChangedSince(...window), ...await Audit.lessonDatesSince('submission_delete', ...window)];
  for (const d of changed) if (!reasons.has(d)) reasons.set(d, 'изменения');
  // Пропущенные: в окне нет записи о выгрузке.
  const exported = await Audit.daysWith('gsheet_daily', addDays(day, -CATCH_UP_DAYS), day);
  for (let d = addDays(day, -CATCH_UP_DAYS); d < day; d = addDays(d, 1)) if (!exported.has(d) && !reasons.has(d)) reasons.set(d, 'пропущен');
  return [...reasons].sort(([a], [b]) => a.localeCompare(b));
}

/** Один шаг крона: если целевой день ещё не выгружен — выгрузить его и всё, что изменилось или пропущено. */
exports.tick = async (now = new Date()) => {
  if (running || Date.now() < retryAt) return null;
  const day = exports.targetDay(now);
  if (day === done) return null;
  running = true;
  try {
    if (await Audit.has('gsheet_daily', day)) { done = day; return null; }
    const results = [];
    for (const [d, reason] of await daysToExport(day)) {
      const result = await daily.run(d);
      // Целевой день — последним: пока он не записан в аудит, после сбоя запуск повторится целиком.
      if (d !== day) await Audit.log(null, 'gsheet_daily', null, d, { tabs: result.tabs, reason }, 'cron');
      results.push({ ...result, reason });
    }
    const target = results.find(r => r.date === day);
    await Audit.log(null, 'gsheet_daily', null, day, { tabs: target.tabs, reason: 'день', also: results.filter(r => r.date !== day).map(r => r.date) }, 'cron');
    console.log(`gsheet: выгружено — ${results.map(r => `${r.date}${r.reason === 'день' ? '' : ` (${r.reason})`}: ${r.tabs.map(t => `${t.tab} ${t.rows}`).join(', ') || 'нет тестов'}`).join('; ')}`);
    done = day;
    return results;
  } catch (error) {
    console.error(`gsheet: выгрузка за ${day} не удалась — ${error.message}`);
    retryAt = Date.now() + RETRY_MS;
    return null;
  } finally { running = false; }
};

exports.start = () => {
  if (!config.gsheets || !config.gsheets.daily) return null;
  console.log(`gsheet: ежедневная выгрузка тестов в ${config.gsheets.dailyAt} (${config.timezone})`);
  setTimeout(() => exports.tick(), 30 * 1000).unref();            // после старта — догнать пропущенное
  return setInterval(() => exports.tick(), 60 * 1000);
};

exports._reset = () => { done = null; retryAt = 0; running = false; };
