// Города для фильтров: по Id офиса (филиала) HollyHop. Офисы «Онлайн» (бывшие «Алматы») — HH_ALMATY_OFFICE_IDS
// (по умолчанию 7 Сейфуллина, 9 Орбита-Мустафина, 12 ONLINE), остальные — Астана.
const ONLINE = 'Онлайн', ASTANA = 'Астана', NONE = '—';
const onlineIds = String(process.env.HH_ALMATY_OFFICE_IDS ?? '7,9,12').split(',').map(s => s.trim()).filter(Boolean);

/** Прежние названия офисов: в старых отметках хранится название, которого в GetOffices уже нет. */
const formerOffices = new Map([['ONLINE ALMATY', '12']]);

/** Город по Id офиса HollyHop; officeId не известен — Астана. */
const of = officeId => (officeId != null && onlineIds.includes(String(officeId)) ? ONLINE : ASTANA);

/** Значение фильтра city от внешних сервисов: прежнее «Алматы» — то же, что «Онлайн». */
const fromQuery = city => { const v = String(city || ''); return v === 'Алматы' ? ONLINE : v; };

module.exports = { ONLINE, ASTANA, NONE, onlineIds, formerOffices, of, fromQuery };
