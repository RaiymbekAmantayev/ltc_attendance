const { query } = require('../config/db');

/** actor — кто совершил действие: преподаватель (teacherId) либо строка вроде 'admin' / 'tg:123'. */
exports.log = (teacherId, action, groupId, date, detail = {}, actor = null) => query(
  'INSERT INTO audit_log (teacher_id, actor, action, group_id, lesson_date, detail) VALUES (?,?,?,?,?,?)',
  [teacherId, actor, action, groupId || null, date || null, JSON.stringify(detail)]);

exports.latest = ({ limit = 300, action } = {}) => query(
  `SELECT a.*, t.full_name FROM audit_log a LEFT JOIN teachers t ON t.id = a.teacher_id
   ${action ? 'WHERE a.action = ?' : ''} ORDER BY a.id DESC LIMIT ?`, action ? [action, limit] : [limit]);

/** Есть ли запись action за день date (lesson_date) — например, выгрузка в Google Таблицу за этот день уже была. */
exports.has = async (action, date) =>
  (await query('SELECT 1 FROM audit_log WHERE action = ? AND lesson_date = ? LIMIT 1', [action, date])).length > 0;

/** Время последней записи action (часы БД, строкой 'YYYY-MM-DD HH:MM:SS') — или null. */
exports.lastAt = async (action, actor = null) => {
  const [row] = await query(`SELECT DATE_FORMAT(MAX(created_at), '%Y-%m-%d %H:%i:%s') at FROM audit_log WHERE action = ?${actor ? ' AND actor = ?' : ''}`,
    actor ? [action, actor] : [action]);
  return row?.at || null;
};

/** Дни (lesson_date, 'YYYY-MM-DD') с записями action в периоде. */
exports.daysWith = async (action, from, to) => new Set((await query(
  `SELECT DISTINCT DATE_FORMAT(lesson_date, '%Y-%m-%d') d FROM audit_log WHERE action = ? AND lesson_date BETWEEN ? AND ?`,
  [action, from, to])).map(r => r.d));

/** Дни уроков (lesson_date) в периоде, по которым с момента since (часы БД) появились записи action. */
exports.lessonDatesSince = async (action, since, from, to) => (await query(
  `SELECT DISTINCT DATE_FORMAT(lesson_date, '%Y-%m-%d') d FROM audit_log
   WHERE action = ? AND created_at >= ? AND lesson_date BETWEEN ? AND ? ORDER BY d`, [action, since, from, to])).map(r => r.d);

exports.purgeOlderThan = days =>
  query('DELETE FROM audit_log WHERE created_at < NOW() - INTERVAL ? DAY', [days]);
