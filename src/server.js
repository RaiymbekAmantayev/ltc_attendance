const { port, host, hollihop } = require('./config/env');
const app = require('./app');
const { pool } = require('./config/db');
const { startBot } = require('./bot/bot');
const { startRetryWorker } = require('./jobs/retryWorker');

const server = app.listen(port, host, () => console.log(`LTC cabinet on ${host || ''}:${port}${hollihop.mock ? ' (HH_MOCK: демо-режим HollyHop)' : ''}`));
if (process.env.BOT_DISABLED === '1') console.log('bot: отключён (BOT_DISABLED=1)');
else startBot().catch(error => console.error('bot:', error));
const worker = startRetryWorker();
const gsheetCron = require('./jobs/gsheetDaily').start();       // null — Google Таблица не настроена

// Аккуратная остановка: дать завершиться запросам и закрыть соединения с БД.
const shutdown = () => { clearInterval(worker); clearInterval(gsheetCron); server.close(() => pool.end().finally(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
