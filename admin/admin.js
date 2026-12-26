/* LTC · Админка: обзор, преподаватели и роли, замены, отметки, аудит, правила. Basic-auth на стороне сервера. */
(function () {
  const { $, $$, on, esc } = LTC;
  const main = $('#main'), root = document.getElementById('app');

  const TABS = [['overview', 'Обзор'], ['teachers', 'Преподаватели'], ['subs', 'Замены'], ['subm', 'Отметки'], ['edits', 'Исправления'], ['export', 'Выгрузка'], ['ktp', 'КТП'], ['audit', 'Аудит'], ['rules', 'Правила']];
  const STATUS = { done: ['good', '✅ В HollyHop'], pending: ['warn', '⏳ Ждёт отправки'], partial: ['warn', '⚠️ Частично'], attention: ['bad', '⚠️ Нужно внимание'] };
  const ROLE = { teacher: 'Преподаватель', coordinator: 'Координатор', director: 'Директор' };
  const ACTION = {
    save: 'Отметка сохранена', synced: 'Записано в HollyHop', retry: 'Повтор отправки', attention: 'Нужно внимание',
    edit_request: 'Запрос на исправление', edit_approved: 'Исправление одобрено', edit_rejected: 'Исправление отклонено', edit: 'Отметка исправлена',
    submission_delete: 'Отметка удалена', hh_cleanup_done: 'Тест удалён в HollyHop',
    teacher_create: 'Сотрудник добавлен', teacher_update: 'Сотрудник изменён', teacher_import: 'Импорт из HollyHop',
    substitution_add: 'Замена назначена', substitution_remove: 'Замена снята', absence_feedback: 'Обратная связь менторов',
    ktp_category_add: 'КТП: категория добавлена', ktp_category_rename: 'КТП: категория переименована', ktp_category_remove: 'КТП: категория удалена',
    ktp_topic_add: 'КТП: тема добавлена', ktp_topic_update: 'КТП: тема изменена', ktp_topic_remove: 'КТП: тема удалена', ktp_import: 'КТП: вставка из Excel',
    gsheet_daily: 'Google Таблица: тесты за день',
  };
  const chip = s => `<span class="chip ${STATUS[s]?.[0] || ''}">${esc(STATUS[s]?.[1] || s)}</span>`;
  const state = { edits: { status: 'pending', cleanup: 'pending' }, tab: 'overview', period: null, subm: { date: '', from: '', to: '', status: '', city: '', level: '', teacher: '' }, auditAction: '', q: '', roleFilter: '', ktp: { category: '', level: '' } };
  const SKILL_NAMES = { 131: { 8: 'Was present for (min)', 11: 'Homework', 9: 'Engagement', 10: 'Discipline', 17: 'Discipline/Engagement' },
    132: { 8: 'Was present for (min)', 13: 'Домашнее задание', 9: 'Активность', 10: 'Дисциплина', 18: 'Дисциплина/Активность' } };   // 17/18 — старые отметки
  const skillName = (type, id) => (SKILL_NAMES[type] || SKILL_NAMES[132])[id] || `№${id}`;
  const PERSONAL_CATS = { 1: 'Progress Test', 4: 'Final Test', 6: 'Entry test', 5: 'Revise&Check', 45: 'File Test NEF', 2: 'Quick Test NEF',
    46: 'Placement Test', 47: 'Quick test', 48: 'Language Test', 49: 'Mid-Year Test', 50: 'End-of-Year Test', 51: 'Go Getter', 52: 'Solutions' };
  const PERSONAL_SKILLS = { 1: 'Listening', 2: 'Reading', 3: 'Grammar', 4: 'Vocabulary', 5: 'Pronunciation', 6: 'Speaking', 7: 'Writing', 16: 'Practical English', 21: 'Attendance', 22: 'Communication', 23: 'Use of English' };
  const personalLabel = p => (p.personal ? `${PERSONAL_CATS[p.personal.categoryId] || p.personal.categoryId} (тип ${p.personal.testTypeId})` : '');
  const personalScores = s => (s.personalSkills ? Object.entries(s.personalSkills).map(([k, v]) => `${PERSONAL_SKILLS[k] || '№' + k}: ${v}`).join(' · ') : '—');
  const parse = v => (typeof v === 'string' ? JSON.parse(v) : v);
  /** <select> фильтра: values — [значение, подпись] или строки; пустое значение — «все». */
  const filterSelect = (id, all, values, value, attrs = '') => `<select id="${id}" ${attrs}><option value="">${esc(all)}</option>${values.map(v => {
    const [val, label] = Array.isArray(v) ? v : [v, v];
    return `<option value="${esc(val)}" ${String(val) === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('')}</select>`;
  const uniq = list => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch('/admin-api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let data = {};
    try { data = await res.json(); } catch { /* пустой ответ */ }
    if (!res.ok) throw new Error(data.error || 'Ошибка ' + res.status);
    return data;
  }

  /* ---------- Каркас ---------- */
  LTC.initTheme(null);
  $('[data-act="theme"]').innerHTML = LTC.icons.sun + LTC.icons.moon;
  $('#tabs').innerHTML = TABS.map(([id, label]) => `<button class="segbtn" role="tab" data-tab="${id}" aria-selected="false">${esc(label)}</button>`).join('');

  const views = {};
  async function show(tab) {
    state.tab = tab;
    $$('.segbtn').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    main.innerHTML = LTC.loader;
    try { await views[tab](); }
    catch (e) { main.innerHTML = `<div class="empty err">${esc(e.message)}<br><br><button class="btn ghost" data-act="reload">Повторить</button></div>`; }
  }
  on(root, 'click', '[data-tab]', el => show(el.dataset.tab));
  on(root, 'click', '[data-act="theme"]', () => LTC.toggleTheme(null));
  on(root, 'click', '[data-act="reload"]', () => show(state.tab));

  /* ---------- Период ---------- */
  const preset = name => {
    const today = LTC.localToday();
    return name === 'today' ? { preset: name, from: today, to: today }
      : name === 'week' ? { preset: name, from: LTC.addDays(today, -6), to: today }
      : { preset: 'month', from: LTC.monthStart(today), to: today };
  };
  state.period = preset('month');
  const periodBar = () => {
    const p = state.period, pill = (id, label) => `<button class="pill ${p.preset === id ? 'active' : ''}" data-preset="${id}">${label}</button>`;
    return `<div class="toolbar">${pill('today', 'Сегодня')}${pill('week', 'Неделя')}${pill('month', 'Месяц')}
      <input type="date" id="p-from" value="${p.from}"><span class="mut">—</span><input type="date" id="p-to" value="${p.to}">
      <button class="btn sm" data-act="period-go">Показать</button></div>`;
  };
  on(root, 'click', '[data-preset]', el => { state.period = preset(el.dataset.preset); show(state.tab); });
  on(root, 'click', '[data-act="period-go"]', () => {
    const f = $('#p-from').value, t = $('#p-to').value;
    if (f && t) { state.period = { preset: 'custom', from: f <= t ? f : t, to: f <= t ? t : f }; show(state.tab); }
  });
  const qs = () => `from=${state.period.from}&to=${state.period.to}`;

  /* ---------- Обзор ---------- */
  let teacherStats = [];
  state.city = '';
  const CITIES = ['Алматы', 'Астана'];
  const cityQs = () => (state.city ? `&city=${encodeURIComponent(state.city)}` : '');
  views.overview = async () => {
    const [ov, today, ts] = await Promise.all([api('/overview?' + qs() + cityQs()), api('/today?' + cityQs().slice(1)), api('/teacher-stats?' + qs() + cityQs())]);
    teacherStats = ts;
    const k = ov.kpi, s = ov.statuses, pend = today.pending || [], a = ov.attendance, pt = k.personalTests;
    main.innerHTML = `
      ${periodBar()}
      <div class="toolbar">${filterSelect('o-city', 'Все города', CITIES, state.city)}</div>
      <div class="kpi-grid wide">
        <div class="kpi"><div class="kpi-label">Занятий отмечено</div><div class="kpi-value">${k.lessonsMarked}</div><div class="kpi-sub">${k.lessons} отметок · ${k.teachersWorking} из ${k.activeTeachers} преподавателей</div></div>
        <div class="kpi" id="kpi-unmarked"><div class="kpi-label">Занятий не отмечено</div><div class="kpi-value">…</div><div class="kpi-sub">загрузка расписания HollyHop</div></div>
        <div class="kpi ${LTC.sev(k.attendanceRate)}"><div class="kpi-label">Посещаемость</div><div class="kpi-value">${LTC.pct(k.attendanceRate)}</div><div class="kpi-sub">был ${a.present} · пропуск ${a.absent}</div></div>
        <div class="kpi ${LTC.sev(pt.rate, 60, 80)}"><div class="kpi-label">Тесты ≥80%</div><div class="kpi-value">${LTC.pct(pt.rate)}</div><div class="kpi-sub">${pt.good} из ${pt.count} доп. тестов</div></div>
      </div>
      <div class="kpi-grid wide">
        ${(pt.byCategory || []).map(c => `<div class="kpi ${c.count ? LTC.sev(c.rate, 60, 80) : ''}"><div class="kpi-label">${esc(c.name)} ≥80%</div>
          <div class="kpi-value">${c.count ? LTC.pct(c.rate) : '—'}</div><div class="kpi-sub">${c.count ? `${c.good} из ${c.count} тестов` : 'тестов нет'}</div></div>`).join('')}
      </div>
      <div class="grid2">
        <div class="card"><div class="card-title">Сегодня ${today.error ? '<span class="chip warn">расписание HollyHop недоступно</span>' : `<span class="chip ${pend.length ? 'warn' : 'good'}">${today.marked} / ${today.expected}</span>`}</div>
          ${today.error ? '' : pend.length ? `<div class="msec-title">Ещё не отмечено</div>` + pend.map(g => `<div class="mrow"><span>${esc(g.name)}<br><span class="mut">${esc([g.branch, g.time].filter(Boolean).join(' · '))}</span></span><span class="v">${esc(g.teacher || '')}${g.substitution ? ' <span class="chip brand">замена</span>' : ''}</span></div>`).join('') : '<p class="hint">Все занятия отмечены</p>'}
        </div>
        <div class="card"><div class="card-title">Отметки по дням</div>${LTC.vbars(ov.byDay.slice(-31).map(d => ({ label: LTC.short(d.date), value: d.count })))}</div>
        <div class="card"><div class="card-title">Посещаемость</div>${LTC.hbars([
          { label: 'Был', value: ov.attendance.present, sev: 'sev-ok' }, { label: 'Пропуск', value: ov.attendance.absent, sev: 'sev-crit' }])}</div>
        <div class="card"><div class="card-title">Статусы записи</div>${LTC.hbars([
          { label: 'В HollyHop', value: s.done, sev: 'sev-ok' }, { label: 'Ждёт отправки', value: s.pending, sev: 'sev-warn' },
          { label: 'Частично', value: s.partial, sev: 'sev-warn' }, { label: 'Нужно внимание', value: s.attention, sev: 'sev-crit' }])}</div>
      </div>
      <div class="card"><div class="card-title">Проблемные отметки</div>
        ${ov.problems.length ? `<div class="tscroll"><table><tr><th>Дата</th><th class="left">Группа</th><th class="left">Автор</th><th class="left">Статус</th><th class="left">Ошибка</th><th></th></tr>
          ${ov.problems.map(p => `<tr><td>${esc(p.date)}</td><td class="left">${esc(p.group)}</td><td class="left">${esc(p.teacher)}</td><td class="left">${chip(p.status)}</td>
            <td class="left"><span class="mut">${esc(p.error || '')}</span></td><td class="act"><button class="btn sm" data-retry="${esc(p.key)}">Повторить</button></td></tr>`).join('')}</table></div>`
          : '<div class="empty">✅ Проблем нет</div>'}
      </div>
      <div class="card"><div class="card-title">Преподаватели за период <button class="btn ghost sm" data-act="csv-tstats" style="margin-left:auto">📥 CSV</button></div>
        <div class="tscroll"><table><tr><th>Преподаватель</th><th>Занятий</th><th>Учеников</th><th>Посещ.</th><th>В день урока</th><th>В HollyHop</th><th>Проблем</th><th>Последнее</th></tr>
          ${ts.map(x => `<tr class="${x.active ? '' : 'off'}"><td class="left"><span class="tcell-name">${esc(x.name)}</span><br><span class="mut">${esc(x.branch || '')}${x.hasTelegram ? '' : ' · нет Telegram ID'}</span></td>
            <td>${x.lessons}</td><td>${x.students}</td><td class="${LTC.sev(x.attendance)}">${LTC.pct(x.attendance)}</td><td class="${LTC.sev(x.onTime, 70, 90)}">${LTC.pct(x.onTime)}</td>
            <td>${x.done}</td><td class="${x.problems ? 'sev-crit' : ''}">${x.problems}</td><td>${esc(x.last || '—')}</td></tr>`).join('')}</table></div>
      </div>`;
  };
  // «Занятий не отмечено» — после отрисовки: расписание за период из HollyHop грузится несколько секунд.
  const paintUnmarked = async key => {
    const r = await api('/overview/unmarked?' + key).catch(e => ({ error: e.message }));
    const box = $('#kpi-unmarked');
    if (!box || box.dataset.key !== key) return;                      // ушли с вкладки или сменили фильтр
    box.className = 'kpi' + (r.error ? '' : r.unmarked ? ' sev-warn' : ' sev-ok');
    box.querySelector('.kpi-value').textContent = r.error ? '—' : r.unmarked;
    box.querySelector('.kpi-sub').textContent = r.error ? 'расписание HollyHop недоступно' : `из ${r.expected} по расписанию`;
  };
  const drawOverview = views.overview;
  views.overview = async () => {
    await drawOverview();
    const key = qs() + cityQs(), box = $('#kpi-unmarked');
    if (box) { box.dataset.key = key; paintUnmarked(key); }
  };
  on(root, 'change', '#o-city', el => { state.city = el.value; show('overview'); });
  on(root, 'click', '[data-act="csv-tstats"]', () => LTC.csv(`LTC_teachers_${state.period.from}_${state.period.to}.csv`,
    ['Преподаватель', 'Филиал', 'Занятий', 'Учеников', 'Посещаемость %', 'В день урока %', 'В HollyHop', 'Проблем', 'Последнее занятие'],
    teacherStats.map(x => [x.name, x.branch, x.lessons, x.students, x.attendance, x.onTime, x.done, x.problems, x.last])));
  on(root, 'click', '[data-retry]', async el => {
    el.disabled = true;
    try { const r = await api(`/submissions/${el.dataset.retry}/retry`, { method: 'POST' }); LTC.toast('Статус: ' + (STATUS[r.status]?.[1] || r.status), r.status === 'done' ? 'good' : 'bad'); show(state.tab); }
    catch (e) { LTC.toast(e.message, 'bad'); el.disabled = false; }
  });

  /* ---------- Преподаватели ---------- */
  let teachers = [];
  const teacherRows = () => {
    const q = state.q.toLowerCase();
    return teachers.filter(t => (!q || String(t.full_name || '').toLowerCase().includes(q)) && (!state.roleFilter || t.role === state.roleFilter));
  };
  const paintTeachers = () => {
    const list = teacherRows();
    $('#ttable').innerHTML = `<tr><th class="left">ФИО</th><th class="left">Роль</th><th class="left">Telegram ID</th><th class="left">HollyHop ID</th><th class="left">Филиал</th><th>Язык</th><th>Активен</th><th></th></tr>` +
      list.map(t => `<tr class="${t.active ? '' : 'off'}"><td class="left tcell-name">${esc(t.full_name)}</td><td class="left">${esc(ROLE[t.role])}</td>
        <td class="left">${t.telegram_id ? esc(t.telegram_id) : '<span class="err">нет</span>'}</td><td class="left">${esc(t.hollihop_id || '—')}</td><td class="left">${esc(t.branch || '')}</td>
        <td>${t.lang === 'en' ? 'EN' : 'RU'}</td><td>${t.active ? '✅' : '—'}</td><td class="act"><button class="btn ghost sm" data-edit="${t.id}">Изменить</button></td></tr>`).join('');
  };
  views.teachers = async () => {
    teachers = await api('/teachers');
    main.innerHTML = `
      <div class="toolbar">
        <button class="btn" data-act="add-teacher">+ Добавить</button>
        <button class="btn ghost" data-act="import">Подтянуть из HollyHop</button>
        <input type="search" id="tsearch" placeholder="Поиск по ФИО" value="${esc(state.q)}">
        <select id="trole"><option value="">Все роли</option>${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${state.roleFilter === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn ghost sm" data-act="xlsx-teachers" style="margin-left:auto">📥 Excel</button>
      </div>
      <p class="note">Без Telegram ID вход невозможен. Неактивные скрыты от приложения. Директору и координатору HollyHop ID не нужен — они видят разделы руководства.</p>
      <div class="card"><div class="tscroll"><table id="ttable"></table></div></div>`;
    paintTeachers();
  };
  on(root, 'input', '#tsearch', el => { state.q = el.value; paintTeachers(); });
  on(root, 'change', '#trole', el => { state.roleFilter = el.value; paintTeachers(); });
  // ID — строкой, чтобы Excel не превращал длинные Telegram ID в 1,23E+09
  on(root, 'click', '[data-act="xlsx-teachers"]', () => LTC.xlsx('LTC_staff.xlsx', ['ФИО', 'Роль', 'Telegram ID', 'HollyHop ID', 'Филиал', 'Язык', 'Активен'],
    teacherRows().map(t => [t.full_name, ROLE[t.role], t.telegram_id == null ? '' : String(t.telegram_id), t.hollihop_id == null ? '' : String(t.hollihop_id), t.branch, t.lang === 'en' ? 'EN' : 'RU', t.active ? 'да' : 'нет']), 'Сотрудники'));

  const teacherForm = t => `
    <div class="form-grid">
      <label class="full">ФИО<input id="f-name" value="${esc(t.full_name)}" placeholder="Иванова Анна"></label>
      <label>Telegram ID (число)<input id="f-tg" inputmode="numeric" value="${esc(t.telegram_id)}"></label>
      <label>HollyHop ID<input id="f-hh" value="${esc(t.hollihop_id)}"></label>
      <label>Филиал<input id="f-branch" value="${esc(t.branch)}"></label>
      <label>Роль<select id="f-role">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${t.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Язык интерфейса<select id="f-lang"><option value="ru" ${t.lang !== 'en' ? 'selected' : ''}>Local → русский</option><option value="en" ${t.lang === 'en' ? 'selected' : ''}>Foreign → English</option></select></label>
      <label class="check"><input type="checkbox" id="f-active" ${t.active ? 'checked' : ''}> активен</label>
    </div>
    <div class="row" style="margin-top:14px"><button class="btn grow" data-act="save-teacher" data-id="${t.id || 0}">Сохранить</button><button class="btn ghost" data-modal-close>Отмена</button></div>`;
  const editTeacher = id => {
    const t = teachers.find(x => x.id === id) || { lang: 'ru', active: 1, role: 'teacher' };
    LTC.modal.open(id ? 'Редактирование' : 'Новый сотрудник', teacherForm(t));
  };
  on(document.body, 'click', '[data-edit]', el => editTeacher(Number(el.dataset.edit)));
  on(document.body, 'click', '[data-act="add-teacher"]', () => editTeacher());
  on(document.body, 'click', '[data-act="save-teacher"]', async el => {
    try {
      await api('/teachers', { method: 'POST', body: {
        id: Number(el.dataset.id) || undefined, full_name: $('#f-name').value, telegram_id: $('#f-tg').value, hollihop_id: $('#f-hh').value,
        branch: $('#f-branch').value, role: $('#f-role').value, lang: $('#f-lang').value, active: $('#f-active').checked } });
      LTC.modal.close(); LTC.toast('Сохранено', 'good'); show('teachers');
    } catch (e) { LTC.toast(e.message, 'bad'); }
  });
  on(root, 'click', '[data-act="import"]', async () => {
    try { const { added } = await api('/teachers/import', { method: 'POST' }); LTC.toast(`Добавлено новых: ${added}. Они неактивны — впишите Telegram ID и включите «активен».`, 'good'); show('teachers'); }
    catch (e) { LTC.toast(e.message, 'bad'); }
  });

  /* ---------- Замены ---------- */
  // Кто занят во время выбранного занятия: { teacherId: [{group, time}] } — такого назначить нельзя.
  let subTeachers = [], busy = {}, subGroups = [], assigning = false;
  state.subsF = { city: '', level: '' };
  const busyText = list => 'занят ' + list.map(x => `${x.time} · ${x.group}`).join('; ');
  views.subs = async () => {
    const [all, subs] = await Promise.all([api('/teachers'), api('/substitutions')]);
    subTeachers = all.filter(t => t.active && t.role === 'teacher');
    busy = {};
    main.innerHTML = `
      <div class="card"><div class="card-title">Замена на дату</div>
        <p class="hint">Заменяющий увидит группу только в этот день. Если в группе два преподавателя, выберите строку того, кого заменяют: замена только на его время. В журнале фиксируется реальный автор отметки.</p>
        <div class="toolbar"><input type="date" id="s-date" value="${LTC.localToday()}"><span id="s-filters" class="row"></span></div>
        <div class="toolbar"><select id="s-group" class="grow"></select><select id="s-teacher" class="grow"></select>
        <button class="btn" data-act="add-sub" disabled>Назначить</button></div>
        <div id="s-main" class="hint"></div>
        <div id="s-busy" class="err" hidden></div></div>
      <div class="card"><div class="card-title">Последние замены</div>
        ${subs.length ? `<div class="tscroll"><table><tr><th>Дата</th><th class="left">Группа</th><th class="left">Филиал · уровень</th><th class="left">Кого заменяют</th><th class="left">Заменяет</th><th></th></tr>
          ${subs.map(x => `<tr><td>${esc(x.lesson_date)}</td><td class="left">${esc(x.group_name || x.group_id)}<br><span class="mut">${esc(x.group_id)}</span></td>
            <td class="left">${esc([x.branch, x.level].filter(Boolean).join(' · ') || '—')}</td><td class="left">${esc(x.replaces || '—')}${x.time ? `<br><span class="mut">${esc(x.time)}</span>` : ''}</td><td class="left">${esc(x.full_name)}</td>
            <td class="act"><button class="btn ghost sm" data-rm-sub="${x.id}">Убрать</button></td></tr>`).join('')}</table></div>` : '<div class="empty">Замен нет</div>'}</div>`;
    loadGroups();
  };
  async function loadGroups() {
    const select = $('#s-group'); if (!select) return;
    select.innerHTML = '<option>загрузка…</option>';
    try { subGroups = await api('/groups?date=' + $('#s-date').value); }
    catch (e) { subGroups = []; select.innerHTML = `<option value="">${esc(e.message)}</option>`; return loadBusy(); }
    const f = state.subsF;
    if (f.city && !subGroups.some(g => g.city === f.city)) f.city = '';
    if (f.level && !subGroups.some(g => g.level === f.level)) f.level = '';
    $('#s-filters').innerHTML = filterSelect('s-city', 'Все города', uniq(subGroups.map(g => g.city)), f.city)
      + filterSelect('s-level', 'Все уровни', uniq(subGroups.map(g => g.level)), f.level);
    paintSubGroups();
  }
  /** Группы дня по фильтрам города и уровня; в подписи — основной преподаватель (кого заменяют). */
  function paintSubGroups() {
    const select = $('#s-group'); if (!select) return;
    const f = state.subsF, chosen = select.value;
    const list = subGroups.filter(g => (!f.city || g.city === f.city) && (!f.level || g.level === f.level));
    // Строка — преподаватель группы со своим слотом: в группе с местным и иностранцем заменяют только одного из них.
    const rows = list.flatMap(g => (g.slots?.length ? g.slots : [{ teacherId: '', teacher: g.teacher, time: g.time }])
      .map(s => ({ value: `${g.id}|${s.teacherId}`, label: `${[g.name, g.branch, g.level, s.time].filter(Boolean).join(' · ')}${s.teacher ? ` — ${s.teacher}` : ''}` })));
    select.innerHTML = rows.length
      ? '<option value="">— выберите группу —</option>' + rows.map(r => `<option value="${esc(r.value)}">${esc(r.label)}</option>`).join('')
      : `<option value="">${subGroups.length ? 'нет групп по фильтру' : 'в этот день занятий нет'}</option>`;
    if (rows.some(r => r.value === chosen)) select.value = chosen;
    loadBusy();
  }
  /** Выбранная строка: группа и HollyHop ID заменяемого преподавателя. */
  const chosenSlot = () => {
    const [group = '', teacher = ''] = ($('#s-group')?.value || '').split('|');
    const g = subGroups.find(x => x.id === group);
    return { group, teacher, g, slot: g?.slots?.find(s => s.teacherId === teacher) || null };
  };
  /** Под списком: кого заменяют и в какое время. */
  function paintMain() {
    const box = $('#s-main'), { g, slot } = chosenSlot();
    if (box) box.textContent = g ? `Заменяют: ${(slot?.teacher || g.teacher) || 'преподаватель не указан в HollyHop'}${slot?.time ? `, ${slot.time}` : ''}` : '';
  }
  /** Занятость преподавателей на время выбранной группы: занятые помечены красным в списке. */
  async function loadBusy() {
    const select = $('#s-teacher'); if (!select) return;
    const { group, teacher } = chosenSlot(), date = $('#s-date').value, chosen = select.value;
    paintMain();
    busy = {};
    if (group) {
      try { busy = await api(`/substitutions/busy?date=${date}&group=${encodeURIComponent(group)}&teacher=${encodeURIComponent(teacher)}`); }
      catch (e) { LTC.toast('Не удалось проверить занятость: ' + e.message, 'bad'); }
    }
    if (chosenSlot().group !== group || chosenSlot().teacher !== teacher || $('#s-date')?.value !== date) return;   // пока ждали, выбрали другое
    select.innerHTML = '<option value="">— выберите заменяющего —</option>' + subTeachers.map(t => busy[t.id]
      ? `<option value="${t.id}" class="busy">${esc(t.full_name)} — ${esc(busyText(busy[t.id]))}</option>`
      : `<option value="${t.id}">${esc(t.full_name)}</option>`).join('');
    if (chosen) select.value = chosen;
    paintBusy();
  }
  /** «Назначить» доступна, только когда выбраны группа и свободный преподаватель и предыдущий запрос завершён. */
  function paintBusy() {
    const box = $('#s-busy'), select = $('#s-teacher');
    if (!box || !select) return;   // ушли с вкладки, пока ждали ответ
    const list = busy[select.value];
    box.hidden = !list;
    box.textContent = list ? `Нельзя выбрать этого преподавателя: на это время есть занятие (${busyText(list)})` : '';
    $('[data-act="add-sub"]').disabled = !!list || assigning || !$('#s-group')?.value || !select.value;
  }
  on(root, 'change', '#s-date', loadGroups);
  on(root, 'change', '#s-city', el => { state.subsF.city = el.value; paintSubGroups(); });
  on(root, 'change', '#s-level', el => { state.subsF.level = el.value; paintSubGroups(); });
  on(root, 'change', '#s-group', loadBusy);
  on(root, 'change', '#s-teacher', paintBusy);
  on(root, 'click', '[data-act="add-sub"]', async () => {
    const { group, teacher } = chosenSlot();
    if (assigning || !group || !$('#s-teacher').value || busy[$('#s-teacher').value]) return paintBusy();
    assigning = true; paintBusy();                       // повторные клики не отправляют ту же замену ещё раз
    try { await api('/substitutions', { method: 'POST', body: { group_id: group, lesson_date: $('#s-date').value, substitute_id: $('#s-teacher').value, replaced_hh_id: teacher || null } }); LTC.toast('Замена назначена', 'good'); state.subsF = { city: '', level: '' }; show('subs'); }
    catch (e) { LTC.toast(e.message, 'bad'); }
    finally { assigning = false; paintBusy(); }
  });
  on(root, 'click', '[data-rm-sub]', async el => { await api('/substitutions/' + el.dataset.rmSub, { method: 'DELETE' }); show('subs'); });

  /* ---------- Отметки ---------- */
  let submissions = [];
  const levelOf = x => parse(x.payload).level || '—', branchOf = x => x.branch || '—', cityOf = x => x.city || '—';   // старые отметки — без уровня
  views.subm = async () => {
    const f = state.subm;
    if (!f.from) { f.from = LTC.addDays(LTC.localToday(), -6); f.to = LTC.localToday(); }
    const params = new URLSearchParams({ from: f.from, to: f.to, status: f.status });
    const all = await api('/submissions?' + params);
    // Город, уровень и преподаватель — фильтры по загруженному периоду (и для таблицы, и для Excel).
    const teachers = [...new Map(all.map(x => [String(x.teacher_id), x.full_name])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
    submissions = all.filter(x => (!f.city || cityOf(x) === f.city) && (!f.level || levelOf(x) === f.level) && (!f.teacher || String(x.teacher_id) === f.teacher));
    main.innerHTML = `
      <div class="toolbar">
        <input type="date" id="m-from" value="${f.from}"><span class="mut">—</span><input type="date" id="m-to" value="${f.to}">
        <select id="m-status"><option value="">Все статусы</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${esc(v[1])}</option>`).join('')}</select>
        ${filterSelect('m-city', 'Все города', uniq([...all.map(cityOf), f.city]), f.city)}
        ${filterSelect('m-level', 'Все уровни', uniq([...all.map(levelOf), f.level]), f.level)}
        ${filterSelect('m-teacher', 'Все преподаватели', teachers, f.teacher)}
        <span class="mut">${submissions.length} записей</span>
        <button class="btn ghost sm" data-act="xlsx-subm" style="margin-left:auto">📥 Excel</button>
      </div>
      <div class="card"><div class="tscroll"><table><tr><th>Занятие</th><th class="left">Группа</th><th class="left">Филиал · уровень</th><th class="left">Автор</th><th class="left">Статус</th><th class="left">Данные</th><th></th></tr>
        ${submissions.map((x, i) => { const p = parse(x.payload); return `<tr><td>${esc(x.lesson_date)}</td>
          <td class="left">${esc(x.group_name || x.group_id)}<br><span class="mut">${esc(x.group_id)}</span></td>
          <td class="left">${esc(branchOf(x))}<br><span class="mut">${esc(levelOf(x))}</span></td><td class="left">${esc(x.full_name)}</td>
          <td class="left">${chip(x.status)}${x.last_error ? `<br><span class="mut">${esc(x.last_error)}</span>` : ''}</td>
          <td class="left"><button class="btn ghost sm" data-detail="${i}">${p.students.length} уч.${p.topic ? ' · ' + esc(p.topic.slice(0, 24)) : ''}</button></td>
          <td class="act">${x.status !== 'done' ? `<button class="btn sm" data-retry="${esc(x.idem_key)}">Повторить</button> ` : ''}<button class="btn ghost sm" data-rm-subm="${i}">Удалить отметку</button></td></tr>`; }).join('')}</table></div>
        ${submissions.length ? '' : '<div class="empty">Нет отметок за период</div>'}</div>`;
  };
  on(root, 'change', '#m-from', el => { state.subm.from = el.value; show('subm'); });
  on(root, 'change', '#m-to', el => { state.subm.to = el.value; show('subm'); });
  on(root, 'change', '#m-status', el => { state.subm.status = el.value; show('subm'); });
  on(root, 'change', '#m-city', el => { state.subm.city = el.value; show('subm'); });
  on(root, 'change', '#m-level', el => { state.subm.level = el.value; show('subm'); });
  on(root, 'change', '#m-teacher', el => { state.subm.teacher = el.value; show('subm'); });
  on(root, 'click', '[data-detail]', el => {
    const x = submissions[Number(el.dataset.detail)], p = parse(x.payload), pr = parse(x.progress) || [];
    const label = { present: 'Был', late: 'Был', absent: 'Пропуск' };      // late — старые отметки
    LTC.modal.open(`${x.group_name || x.group_id} · ${x.lesson_date}`, `
      <div class="mrow"><span class="k">Автор</span><span class="v">${esc(x.full_name)}</span></div>
      <div class="mrow"><span class="k">Сохранено</span><span class="v">${esc(x.created_at)} UTC</span></div>
      <div class="mrow"><span class="k">Тема</span><span class="v">${esc(p.topic || '—')}</span></div>
      <div class="mrow"><span class="k">Дз/Hw</span><span class="v">${esc(p.homework || '—')}</span></div>
      <div class="mrow"><span class="k">Доп. тест</span><span class="v">${esc(personalLabel(p) || '—')}</span></div>
      <div class="mrow"><span class="k">Шагов записано</span><span class="v">${pr.length}</span></div>
      <div class="mrow"><span class="k">Попыток подряд</span><span class="v">${x.attempts}</span></div>
      <div class="msec-title">Ученики (ID HollyHop)</div>
      <div class="tscroll"><table><tr><th class="left">ID</th><th class="left">ФИО</th><th class="left">Статус</th><th class="left">Тест (навык: балл)</th>${p.personal ? '<th class="left">Доп. тест</th>' : ''}<th class="left">Комментарий</th></tr>
      ${p.students.map(s => `<tr><td class="left"><span data-hh-id="${esc(s.id)}">…</span><br><span class="mut">ClientId ${esc(s.id)}</span></td><td class="left">${s.name ? esc(s.name) : `<span data-hh-name="${esc(s.id)}">…</span>`}</td><td class="left">${label[s.status]}</td><td class="left">${s.skills ? Object.entries(s.skills).map(([k, v]) => `${skillName(p.testTypeId, k)}: ${v}`).join(' · ') : '—'}</td>${p.personal ? `<td class="left">${esc(personalScores(s))}</td>` : ''}<td class="left">${esc(s.comment)}</td></tr>`).join('')}</table></div>`);
    // В отметке хранится ClientId (по нему идёт запись в HollyHop); Id ученика подтягиваем отдельно.
    api('/student-ids?clientIds=' + p.students.map(s => s.id).join(','))
      .then(ids => document.querySelectorAll('[data-hh-id]').forEach(el => { el.textContent = ids[el.dataset.hhId] ?? '—'; }))
      .catch(() => document.querySelectorAll('[data-hh-id]').forEach(el => { el.textContent = '—'; }));
    // Старые отметки ФИО не хранят — берём из состава группы в HollyHop.
    const fillNames = (names = {}) => document.querySelectorAll('[data-hh-name]').forEach(el => { el.textContent = names[el.dataset.hhName] || '—'; });
    if (p.students.some(s => !s.name)) api('/student-names?groupId=' + encodeURIComponent(x.group_id)).then(fillNames).catch(() => fillNames());
  });
  on(root, 'click', '[data-rm-subm]', el => {
    const x = submissions[Number(el.dataset.rmSubm)], at = (parse(x.payload).dateTime || '').slice(11, 16);
    const body = LTC.modal.open('Удалить отметку?', `
      <div class="mrow"><span class="k">Группа</span><span class="v">${esc(x.group_name || x.group_id)}</span></div>
      <div class="mrow"><span class="k">Урок</span><span class="v">${esc([x.lesson_date, at].filter(Boolean).join(' · '))}</span></div>
      <div class="mrow"><span class="k">Автор</span><span class="v">${esc(x.full_name)}</span></div>
      <p class="hint">Урок снова станет неотмеченным, и на него можно будет поставить замену. Начисленные за урок коины спишутся. Тесты нужно будет удалить в HollyHop вручную: они появятся в «Исправлениях». Посещаемость в HollyHop останется, пока урок не отметят заново.</p>
      <textarea id="d-reason" rows="3" maxlength="500" placeholder="Причина удаления (обязательно)" style="width:100%"></textarea>
      <div class="row" style="margin-top:14px"><button class="btn grow" id="d-go">Удалить отметку</button><button class="btn ghost" data-modal-close>Отмена</button></div>`);
    $('#d-go', body).onclick = async () => {
      const reason = $('#d-reason', body).value.trim();
      if (reason.length < 5) return LTC.toast('Укажите причину удаления', 'bad');
      $('#d-go', body).disabled = true;
      try {
        const r = await api('/submissions/' + encodeURIComponent(x.idem_key), { method: 'DELETE', body: { reason } });
        LTC.modal.close();
        LTC.toast('Отметка удалена' + (r.cleanup ? `. Тестов удалить в HollyHop вручную: ${r.cleanup}` : ''), 'good');
        show('subm');
      } catch (e) { $('#d-go', body).disabled = false; LTC.toast(e.message, 'bad'); }
    };
  });
  on(root, 'click', '[data-act="xlsx-subm"]', async el => {
    // Id учеников HollyHop по ClientId — пачками (endpoint принимает до 300 за раз); не получилось — колонка пустая.
    const clientIds = [...new Set(submissions.flatMap(x => parse(x.payload).students.map(s => String(s.id))))];
    const ids = {};
    el.disabled = true;
    try {
      for (let i = 0; i < clientIds.length; i += 300) Object.assign(ids, await api('/student-ids?clientIds=' + clientIds.slice(i, i + 300).join(',')));
    } catch { LTC.toast('Id учеников из HollyHop не получены — в Excel будет только ClientId', 'bad'); }
    el.disabled = false;
    // ID — строкой, как в выгрузке сотрудников; баллы — числами
    LTC.xlsx('LTC_submissions.xlsx', ['Дата занятия', 'Группа ID', 'Группа', 'Филиал', 'Уровень', 'Автор', 'Статус', 'Тема', 'ДЗ', 'Ученик ID', 'Ученик ClientId', 'Статус ученика', 'Присутствовал (мин), 8', 'Homework, 11', 'Домашнее задание, 13', 'Engagement / Активность, 9', 'Discipline / Дисциплина, 10', 'Discipline/Engagement (старое), 17', 'Дисциплина/Активность (старое), 18', 'Доп. тест', 'Доп. тест: баллы', 'Комментарий'],
    submissions.flatMap(x => { const p = parse(x.payload); return p.students.map(s => [x.lesson_date, String(x.group_id), x.group_name, branchOf(x), levelOf(x), x.full_name, x.status, p.topic, p.homework || '', ids[s.id] ?? '', String(s.id), s.status, s.skills?.[8], s.skills?.[11], s.skills?.[13], s.skills?.[9], s.skills?.[10], s.skills?.[17], s.skills?.[18], personalLabel(p), s.personalSkills ? personalScores(s) : '', s.comment]); }), 'Отметки');
  });

  /* ---------- Выгрузка: расписание (HollyHop), фактические отметки по дням, тесты учеников ---------- */
  /** Расчётный период по умолчанию: с 21-го числа по 20-е следующего месяца. */
  const payPeriod = () => {
    const today = LTC.localToday(), [y, m, d] = today.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1 - (d >= 21 ? 0 : 1), 21));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 20));
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
  };
  state.exp = { ...payPeriod(), kind: 'schedule', sheet: 'foreign', teacher: 'all', attTeacher: 'all', tf: { city: '', level: '', teacher: '' } };
  let expCache = {};                                     // переключение листа не перезапрашивает HollyHop
  views.export = async () => {
    const f = state.exp, schedule = f.kind === 'schedule';
    // Тесты учеников: фильтры город / уровень / преподаватель считаются на сервере — сводки и Excel по выборке.
    const filterQs = f.kind === 'tests' ? Object.entries(f.tf).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('') : '';
    const range = `from=${f.from}&to=${f.to}${filterQs}`, key = `${f.kind}:${range}`;
    // Расписание — тяжёлый запрос к HollyHop: только по кнопке «Показать», не при открытии раздела или вкладки.
    const requested = f.go; f.go = false;
    const rep = expCache[key] || (schedule && !requested ? null : (expCache[key] = await api(`/export/${f.kind}?${range}`)));
    const tests = f.kind === 'tests';
    if (rep && !tests && !rep.sheets.some(x => x.key === f.sheet)) f.sheet = rep.sheets[0].key;
    const sheet = rep && !tests && rep.sheets.find(x => x.key === f.sheet);
    // «По преподавателям» в Excel — выбранный преподаватель (по умолчанию первый из списка), с других вкладок тестов — все;
    // посещаемость — выбранная на её вкладке (по умолчанию все преподаватели).
    if (rep && tests && f.sheet === 'teachers' && !rep.byTeacher.some(t => t.id === f.teacher)) f.teacher = rep.byTeacher[0]?.id || 'all';
    if (rep && tests && !rep.attendance.scopes.some(x => x.id === f.attTeacher)) f.attTeacher = 'all';
    const teacherQs = tests ? `${f.sheet === 'teachers' ? `&resultsTeacher=${encodeURIComponent(f.teacher)}` : ''}&attendanceTeacher=${encodeURIComponent(f.attTeacher)}` : '';
    const pill = (attr, value, label, active) => `<button class="pill ${active ? 'active' : ''}" ${attr}="${value}">${esc(label)}</button>`;
    const day = d => (schedule ? `${Number(d.slice(8))}.${d.slice(5, 7)}` : String(Number(d.slice(8))));
    main.innerHTML = `
      <div class="toolbar">
        <input type="date" id="e-from" value="${f.from}"><span class="mut">—</span><input type="date" id="e-to" value="${f.to}">
        <button class="btn sm" data-act="exp-go">Показать</button>
        ${pill('data-exp-kind', 'schedule', 'Расписание', schedule)}${pill('data-exp-kind', 'submissions', 'Фактические отметки', f.kind === 'submissions')}${pill('data-exp-kind', 'tests', 'Тесты учеников', tests)}
        ${rep ? `<a class="btn ghost sm" style="margin-left:auto" href="/admin-api/export/${f.kind}?${range}&format=xlsx${teacherQs}" download>📥 Excel</a>` : ''}
      </div>
      <p class="hint">${schedule
        ? 'Уроки по расписанию HollyHop: сколько занятий по группам у преподавателя в каждый день. Ак. час — 45 минут. Ставку и ЗП заполните в Excel — ЗП посчитается формулой.'
        : tests && f.sheet === 'teachers' ? 'Средний % тестов каждого ученика преподавателя (ежедневный тест за каждый урок и доп. тесты) — в колонке своего диапазона. Только отметки из кабинета. Период — до года.'
        : tests && f.sheet === 'attendance' ? 'Сколько учеников с 1 и 2 пропусками и с долей пропусков от 15%, 30%, 50% (ученик может попасть в несколько строк). По отметкам из кабинета, только ученики, которые сейчас учатся в группе; уроки всех его групп — вместе. Период — до года.'
        : tests ? 'Результаты доп. тестов по каждому ученику (по листу на категорию) и средние баллы ежедневного теста. Только тесты, внесённые через кабинет. Период — до года.'
        : 'Уроки, которые преподаватели отметили в кабинете и отправили в HollyHop, по дням. Автор — тот, кто заполнил (в том числе на замене).'}</p>
      ${tests ? testsView(rep, f) : rep ? `<div class="toolbar">${rep.sheets.map(x => pill('data-exp-sheet', x.key, `${x.name} · ${x.rows.length}`, x.key === f.sheet)).join('')}</div>
      <div class="card"><div class="tscroll"><table class="exp">
        <tr><th>№</th><th class="left">ФИО</th><th class="left">Должность</th>${rep.days.map(d => `<th>${esc(day(d))}</th>`).join('')}<th>Уроков</th>${schedule ? '<th>Ак. часы</th>' : ''}</tr>
        ${sheet.rows.map((r, i) => `<tr><td>${i + 1}</td><td class="left">${esc(r.name)}</td><td class="left">${esc(r.position)}</td>
          ${rep.days.map(d => `<td>${r.counts[d] || ''}</td>`).join('')}<td><b>${r.lessons}</b></td>${schedule ? `<td>${r.hours}</td>` : ''}</tr>`).join('')}
      </table></div>${sheet.rows.length ? '' : '<div class="empty">Нет данных за период</div>'}</div>`
      : '<div class="card"><div class="empty">Выберите период и нажмите «Показать» — расписание загрузится из HollyHop</div></div>'}`;
  };
  /** Тесты учеников: «Отчет» по уровням или лист категории / Daily test. */
  const BANDS = [['good', '≥80%', 'sev-ok'], ['mid', '70–79%', 'sev-warn'], ['bad', '<70%', 'sev-crit']];
  const bandOf = pct => (pct >= 0.8 ? BANDS[0] : pct >= 0.7 ? BANDS[1] : BANDS[2]);
  const pct = v => `${(v * 100).toFixed(1)}%`;
  function testsView(rep, f) {
    const pill = (key, label) => `<button class="pill ${key === f.sheet ? 'active' : ''}" data-exp-sheet="${key}">${esc(label)}</button>`;
    if (!['summary', 'teachers', 'attendance'].includes(f.sheet) && !rep.sheets.some(x => x.key === f.sheet)) f.sheet = 'summary';
    const o = rep.options, tf = f.tf;
    const filters = `<div class="toolbar">${filterSelect('t-city', 'Все города', uniq([...o.cities, tf.city]), tf.city, 'data-tf="city"')}
      ${filterSelect('t-level', 'Все уровни', [...o.levels, ...(tf.level && !o.levels.includes(tf.level) ? [tf.level] : [])], tf.level, 'data-tf="level"')}
      ${filterSelect('t-teacher', 'Все преподаватели', o.teachers.map(t => [t.id, t.name]), tf.teacher, 'data-tf="teacher"')}
      ${Object.values(tf).some(Boolean) ? '<button class="btn ghost sm" data-act="tf-reset">Сбросить</button>' : ''}</div>`;
    const pills = filters + `<div class="toolbar">${pill('summary', 'Отчет')}${rep.sheets.map(x => pill(x.key, `${x.name} · ${x.rows.length}`)).join('')}${pill('teachers', `По преподавателям · ${rep.byTeacher.length}`)}${pill('attendance', 'Посещаемость')}</div>`;
    if (f.sheet === 'teachers') return pills + teachersView(rep, f);
    if (f.sheet === 'attendance') return pills + attendanceView(rep.attendance, f);
    if (f.sheet === 'summary') {
      if (!rep.summary.length) return `${pills}<div class="card"><div class="empty">Нет доп. тестов за период</div></div>`;
      return pills + rep.summary.map(b => {
        const total = b.levels.reduce((a, l) => ({ count: a.count + l.count, good: a.good + l.good, mid: a.mid + l.mid, bad: a.bad + l.bad }), { count: 0, good: 0, mid: 0, bad: 0 });
        return `<div class="card"><div class="card-title">${esc(b.name)}</div><div class="tscroll"><table class="exp">
          <tr><th class="left">Уровень</th><th>Количество сдавших</th>${BANDS.map(([, label]) => `<th>${label}</th>`).join('')}</tr>
          ${b.levels.map(l => `<tr><td class="left">${esc(l.level)}</td><td>${l.count}</td>${BANDS.map(([k]) => `<td>${l[k]}</td>`).join('')}</tr>`).join('')}
          <tr><td class="left"><b>Итого</b></td><td><b>${total.count}</b></td>${BANDS.map(([k, , cls]) => `<td class="${cls}">${total[k]} · ${total.count ? Math.round(total[k] / total.count * 100) : 0}%</td>`).join('')}</tr>
        </table></div></div>`;
      }).join('');
    }
    const sheet = rep.sheets.find(x => x.key === f.sheet);
    const info = (r, key) => (key === 'date' ? r.date.split('-').reverse().join('.') : r[key]);
    return `${pills}<div class="card"><div class="tscroll"><table class="exp">
      <tr><th>№</th><th class="left">Ученик</th><th class="left">Преподаватель</th><th class="left">Группа</th><th class="left">Уровень</th>
        ${sheet.info.map(([, label]) => `<th>${esc(label)}</th>`).join('')}
        ${sheet.skills.map(k => `<th>${esc(k.name)}${k.max != null ? `<br><span class="mut">${k.max}</span>` : ''}</th>`).join('')}
        <th>${sheet.average ? 'Средний балл' : 'Результат'}</th><th>%</th></tr>
      ${sheet.rows.map((r, i) => `<tr><td>${i + 1}</td><td class="left">${esc(r.student)}</td><td class="left">${esc(r.teacher)}</td><td class="left">${esc(r.group)}</td><td class="left">${esc(r.level)}</td>
        ${sheet.info.map(([key]) => `<td>${esc(info(r, key))}</td>`).join('')}
        ${sheet.skills.map(k => { const v = r.scores[k.id]; return `<td${Number(v) === 0 ? ' class="sev-crit"' : ''}>${v ?? ''}</td>`; }).join('')}
        <td><b>${r.total}</b> / ${r.max}</td><td class="${bandOf(r.pct)[2]}">${pct(r.pct)}</td></tr>`).join('')}
    </table></div></div>`;
  }
  /** Выпадающий список преподавателей вкладки; field — где в state.exp хранится выбор, withAll — пункт «Все преподаватели». */
  function teacherSelect(list, f, field, withAll) {
    const option = (id, name) => `<option value="${esc(id)}" ${id === f[field] ? 'selected' : ''}>${esc(name)}</option>`;
    return `<div class="toolbar"><select class="e-teacher" data-field="${field}">${withAll ? option('all', 'Все преподаватели') : ''}${list.map(t => option(t.id, t.name)).join('')}</select></div>`;
  }
  /** Тесты учеников → «По преподавателям»: ФИО ученика и средний % в колонке своего диапазона. */
  function teachersView(rep, f) {
    if (!rep.byTeacher.length) return '<div class="card"><div class="empty">Нет тестов за период</div></div>';
    const select = teacherSelect(rep.byTeacher.map(t => ({ id: t.id, name: `${t.name} · ${t.rows.length}` })), f, 'teacher', false);
    const t = rep.byTeacher.find(x => x.id === f.teacher);
    return `${select}<div class="card"><div class="card-title">${esc(t.name)}</div><div class="tscroll"><table class="exp">
      <tr><th class="left">ФИО ученика</th>${BANDS.map(([, label]) => `<th>${label}</th>`).join('')}</tr>
      ${t.rows.map(r => `<tr><td class="left">${esc(r.student)}</td>${BANDS.map(([k, , cls]) => `<td class="${k === r.band ? cls : ''}">${k === r.band ? pct(r.pct) : ''}</td>`).join('')}</tr>`).join('')}
      <tr><td class="left"><b>Учеников</b></td>${BANDS.map(([k]) => `<td><b>${t.rows.filter(r => r.band === k).length}</b></td>`).join('')}</tr>
    </table></div></div>`;
  }
  /** Тесты учеников → «Посещаемость»: критерии и количество учеников — по преподавателю или по всем; ниже — ученики с пропусками. */
  function attendanceView(att, f) {
    const select = teacherSelect(att.scopes.slice(1), f, 'attTeacher', true);
    const sc = att.scopes.find(x => x.id === f.attTeacher) || att.scopes[0];
    return `${select}<div class="card"><div class="card-title">${esc(sc.name)} · учеников ${sc.students}</div><div class="tscroll"><table class="exp">
      <tr><th class="left">Критерий</th><th>Кол-во</th></tr>
      ${att.criteria.map(([key, label]) => `<tr><td class="left">${esc(label)}</td><td><b>${sc.counts[key]}</b></td></tr>`).join('')}
    </table></div></div>
    <div class="card"><div class="card-title">Ученики с пропусками · ${sc.rows.length}</div><div class="tscroll"><table class="exp">
      <tr><th>№</th><th class="left">ФИО ученика</th><th class="left">Группы</th><th>Уроков</th><th>Пропусков</th><th>%</th><th class="left">Статус</th><th class="left">Причина</th><th>Дата ОС</th></tr>
      ${sc.rows.map((r, i) => `<tr><td>${i + 1}</td><td class="left">${esc(r.student)}</td><td class="left">${esc(r.group)}</td><td>${r.lessons}</td><td>${r.absent}</td>
        <td class="${r.rate >= 0.3 ? 'sev-crit' : r.rate >= 0.15 ? 'sev-warn' : ''}">${pct(r.rate)}</td>
        <td class="left">${esc(r.feedback?.status || '')}</td><td class="left">${esc(r.feedback?.reason || '')}</td>
        <td title="${esc(r.feedback?.mentor || '')}">${r.feedback ? new Date(r.feedback.feedbackAt).toLocaleDateString('ru-RU') : ''}</td></tr>`).join('')}
    </table></div>${sc.rows.length ? '' : '<div class="empty">Пропусков за период нет</div>'}</div>`;
  }
  on(root, 'click', '[data-act="exp-go"]', () => {
    const a = $('#e-from').value, b = $('#e-to').value;
    if (a && b) { Object.assign(state.exp, a <= b ? { from: a, to: b } : { from: b, to: a }, { go: true }); expCache = {}; show('export'); }
  });
  on(root, 'change', '[data-tf]', el => { state.exp.tf[el.dataset.tf] = el.value; show('export'); });
  on(root, 'click', '[data-act="tf-reset"]', () => { state.exp.tf = { city: '', level: '', teacher: '' }; show('export'); });
  on(root, 'click', '[data-exp-kind]', el => { state.exp.kind = el.dataset.expKind; show('export'); });
  on(root, 'click', '[data-exp-sheet]', el => { state.exp.sheet = el.dataset.expSheet; show('export'); });
  on(root, 'change', '.e-teacher', el => { state.exp[el.dataset.field] = el.value; show('export'); });

  /* ---------- КТП: категории и темы по уровням ---------- */
  // Колонки в порядке таблицы КТП — в этом же порядке вставляются строки из Excel.
  const KTP_COLS = [['num', '№'], ['week', 'Неделя'], ['day', 'День'], ['lesson', 'Урок'], ['teacher', 'Препод'], ['section', 'Секция'], ['sb_page', 'Стр.SB'],
    ['title', 'Тема / раздел книги'], ['role', 'Роль'], ['grammar', 'Грам./фокус'], ['vocabulary', 'Лексика'], ['homework', 'Домашнее задание (из книги)'], ['test_control', 'Тест/контроль']];
  let ktpCats = [], ktpLevels = [], ktpTopics = [];
  const ktpOptions = (list, value) => list.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(label)}</option>`).join('');

  views.ktp = async () => {
    [ktpCats, ktpLevels] = await Promise.all([api('/ktp/categories'), api('/ktp/levels')]);
    const f = state.ktp;
    if (!ktpCats.some(c => String(c.id) === String(f.category))) f.category = ktpCats[0] ? String(ktpCats[0].id) : '';
    if (!ktpLevels.includes(f.level)) f.level = ktpLevels[0];
    ktpTopics = f.category ? await api(`/ktp/topics?category=${f.category}&level=${encodeURIComponent(f.level)}`) : [];
    main.innerHTML = `
      <div class="card"><div class="card-title">Категории</div>
        <div class="tscroll"><table><tr><th class="left">Категория</th><th>Тем</th><th></th></tr>
          ${ktpCats.map(c => `<tr><td class="left tcell-name">${esc(c.name)} <span class="mut">#${c.id}</span></td><td>${c.topics}</td>
            <td class="act"><button class="btn ghost sm" data-ktp-rename="${c.id}">Переименовать</button> <button class="btn ghost sm" data-ktp-rmcat="${c.id}">Удалить</button></td></tr>`).join('')}</table></div>
        <div class="toolbar" style="margin-top:12px"><input id="k-newcat" class="grow" maxlength="100" placeholder="Новая категория"><button class="btn" data-act="ktp-addcat">+ Добавить</button></div>
      </div>
      <div class="card"><div class="card-title">Темы</div>
        <div class="toolbar">
          <select id="k-cat">${ktpOptions(ktpCats.map(c => [c.id, c.name]), f.category)}</select>
          <select id="k-level">${ktpOptions(ktpLevels.map(l => [l, l]), f.level)}</select>
          <span class="mut">${ktpTopics.length} тем</span>
          <button class="btn" data-act="ktp-add" style="margin-left:auto" ${f.category ? '' : 'disabled'}>+ Тема</button>
          <button class="btn ghost" data-act="ktp-paste" ${f.category ? '' : 'disabled'}>Вставить из Excel</button>
        </div>
        <p class="note">Преподаватель видит темы уровня своей группы (уровень из HollyHop: «Inter + (plus)» = Intermediate Plus). Выбранная тема подставляется в «Тему урока».</p>
        ${ktpTopics.length ? `<div class="tscroll"><table><tr>${KTP_COLS.map(([, label]) => `<th class="left">${esc(label)}</th>`).join('')}<th></th></tr>
          ${ktpTopics.map(x => `<tr>${KTP_COLS.map(([k]) => `<td class="left">${esc(x[k] ?? '')}</td>`).join('')}
            <td class="act"><button class="btn ghost sm" data-ktp-edit="${x.id}">Изменить</button> <button class="btn ghost sm" data-ktp-rm="${x.id}">✕</button></td></tr>`).join('')}</table></div>`
          : '<div class="empty">Тем для этой категории и уровня пока нет</div>'}
      </div>`;
  };
  on(root, 'change', '#k-cat', el => { state.ktp.category = el.value; show('ktp'); });
  on(root, 'change', '#k-level', el => { state.ktp.level = el.value; show('ktp'); });

  const ktpCall = async (path, opts, message) => {
    try { const r = await api(path, opts); LTC.modal.close(); if (message) LTC.toast(typeof message === 'function' ? message(r) : message, 'good'); show('ktp'); }
    catch (e) { LTC.toast(e.message, 'bad'); }
  };
  on(root, 'click', '[data-act="ktp-addcat"]', () => ktpCall('/ktp/categories', { method: 'POST', body: { name: $('#k-newcat').value } }, 'Категория добавлена'));
  on(root, 'click', '[data-ktp-rename]', el => {
    const c = ktpCats.find(x => String(x.id) === el.dataset.ktpRename);
    LTC.modal.open('Переименовать категорию', `<div class="form-grid"><label class="full">Название<input id="k-catname" maxlength="100" value="${esc(c.name)}"></label></div>
      <div class="row" style="margin-top:14px"><button class="btn grow" data-act="ktp-savecat" data-id="${c.id}">Сохранить</button><button class="btn ghost" data-modal-close>Отмена</button></div>`);
  });
  on(document.body, 'click', '[data-act="ktp-savecat"]', el => ktpCall('/ktp/categories', { method: 'POST', body: { id: Number(el.dataset.id), name: $('#k-catname').value } }, 'Сохранено'));
  on(root, 'click', '[data-ktp-rmcat]', el => {
    const c = ktpCats.find(x => String(x.id) === el.dataset.ktpRmcat);
    if (confirm(`Удалить категорию «${c.name}»?`)) ktpCall('/ktp/categories/' + c.id, { method: 'DELETE' }, 'Категория удалена');
  });

  const topicForm = x => `
    <div class="form-grid">
      <label>Категория<select id="kf-cat">${ktpOptions(ktpCats.map(c => [c.id, c.name]), x.category_id ?? state.ktp.category)}</select></label>
      <label>Уровень<select id="kf-level">${ktpOptions(ktpLevels.map(l => [l, l]), x.level ?? state.ktp.level)}</select></label>
      ${KTP_COLS.map(([k, label]) => `<label class="${['title', 'homework'].includes(k) ? 'full' : ''}">${esc(label)}${k === 'title' ? ' *' : ''}
        <input data-kf="${k}" ${k === 'num' ? 'inputmode="numeric"' : ''} value="${esc(x[k] ?? '')}"></label>`).join('')}
    </div>
    <div class="row" style="margin-top:14px"><button class="btn grow" data-act="ktp-save" data-id="${x.id || 0}">Сохранить</button><button class="btn ghost" data-modal-close>Отмена</button></div>`;
  on(root, 'click', '[data-act="ktp-add"]', () => LTC.modal.open('Новая тема', topicForm({})));
  on(root, 'click', '[data-ktp-edit]', el => LTC.modal.open('Тема КТП', topicForm(ktpTopics.find(x => String(x.id) === el.dataset.ktpEdit))));
  on(document.body, 'click', '[data-act="ktp-save"]', el => {
    const body = { id: Number(el.dataset.id) || undefined, category_id: Number($('#kf-cat').value), level: $('#kf-level').value };
    $$('[data-kf]').forEach(input => { body[input.dataset.kf] = input.value; });
    ktpCall('/ktp/topics', { method: 'POST', body }, 'Сохранено');
  });
  on(root, 'click', '[data-ktp-rm]', el => { if (confirm('Удалить тему?')) ktpCall('/ktp/topics/' + el.dataset.ktpRm, { method: 'DELETE' }); });

  // Вставка из Excel: строки через перенос, ячейки через Tab; строка заголовка (начинается с «№») пропускается.
  const pasteRows = text => text.split(/\r?\n/).filter(line => line.trim()).map(line => line.split('\t'))
    .filter(cells => !/^\s*№/.test(cells[0]));
  on(root, 'click', '[data-act="ktp-paste"]', () => {
    const cat = ktpCats.find(c => String(c.id) === state.ktp.category);
    LTC.modal.open(`Вставить из Excel · ${cat.name} · ${state.ktp.level}`, `
      <p class="hint">Скопируйте строки таблицы КТП в Excel/Google Таблицах и вставьте сюда. Порядок колонок:<br><b>${KTP_COLS.map(([, l]) => esc(l)).join(' · ')}</b></p>
      <textarea id="k-paste" rows="10" style="width:100%;font-family:ui-monospace,monospace;font-size:12px"></textarea>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:13px"><input type="checkbox" id="k-replace"> заменить все темы этой категории и уровня</label>
      <div class="row" style="margin-top:14px"><button class="btn grow" data-act="ktp-import">Загрузить</button><button class="btn ghost" data-modal-close>Отмена</button></div>`);
  });
  on(document.body, 'click', '[data-act="ktp-import"]', () => {
    const replace = $('#k-replace').checked;
    if (replace && !confirm('Текущие темы этой категории и уровня будут удалены. Продолжить?')) return;
    ktpCall('/ktp/topics/import', { method: 'POST', body: { category_id: Number(state.ktp.category), level: state.ktp.level, replace, rows: pasteRows($('#k-paste').value) } },
      r => `Добавлено тем: ${r.added}`);
  });

  /* ---------- Исправления: запросы преподавателей и тесты для ручного удаления в HollyHop ---------- */
  const EDIT_STATUS = { pending: ['warn', '⏳ Ждёт решения'], approved: ['good', '✅ Одобрен'], rejected: ['bad', '❌ Отклонён'], used: ['', '✏️ Исправлено'], expired: ['', '⌛ Срок истёк'] };
  const editChip = r => { const st = r.status === 'approved' && r.expired ? 'expired' : r.status; return `<span class="chip ${EDIT_STATUS[st]?.[0] || ''}">${esc(EDIT_STATUS[st]?.[1] || st)}</span>`; };
  const testName = (kind, type) => (kind === 'daily' ? `Ежедневный (тип ${type ?? '?'})` : `Доп. тест (тип ${type ?? '?'})`);
  views.edits = async () => {
    const f = state.edits;
    const d = await api(`/edit-requests?status=${encodeURIComponent(f.status)}&cleanup=${f.cleanup}`);
    main.innerHTML = `
      <div class="card"><div class="card-title">Запросы на исправление ${d.pending ? `<span class="chip warn">${d.pending} ждут</span>` : ''}</div>
        <div class="toolbar">${filterSelect('e-status', 'Все запросы', [['pending', 'Ждут решения'], ['approved', 'Одобренные'], ['used', 'Исправленные'], ['rejected', 'Отклонённые']], f.status)}
          <span class="mut">После одобрения у преподавателя ${d.windowHours} ч на одну правку; ему приходит сообщение в Telegram.</span></div>
        ${d.requests.length ? `<div class="tscroll"><table><tr><th>Создан (UTC)</th><th class="left">Преподаватель</th><th class="left">Группа</th><th>Урок</th><th class="left">Причина</th><th class="left">Статус</th><th></th></tr>
          ${d.requests.map(r => `<tr><td>${esc(r.created_at)}</td><td class="left">${esc(r.full_name || '—')}</td><td class="left">${esc(r.group_name || r.group_id)}</td><td>${esc(r.lesson_date)}</td>
            <td class="left">${esc(r.reason)}${r.admin_note ? `<br><span class="mut">Ответ: ${esc(r.admin_note)}</span>` : ''}</td>
            <td class="left">${editChip(r)}${r.status === 'approved' && !r.expired ? `<br><span class="mut">до ${esc(r.expires_at)}</span>` : ''}</td>
            <td class="act">${r.status === 'pending' ? `<button class="btn sm" data-edit-decide="approve" data-id="${r.id}">Одобрить</button> <button class="btn ghost sm" data-edit-decide="reject" data-id="${r.id}">Отклонить</button>` : ''}</td></tr>`).join('')}</table></div>`
          : '<div class="empty">Запросов нет</div>'}
      </div>
      <div class="card"><div class="card-title">Удалить в HollyHop вручную ${d.cleanupPending ? `<span class="chip bad">${d.cleanupPending}</span>` : ''}</div>
        <p class="hint">В API HollyHop нет метода удаления результатов теста. Когда при исправлении тест убран (ученик стал «пропуск», доп. тест удалён или заменён другим), результат остаётся в HollyHop — удалите его там вручную и отметьте здесь.</p>
        <div class="toolbar">${filterSelect('e-cleanup', 'Все', [['pending', 'Только не удалённые']], f.cleanup === 'pending' ? 'pending' : '')}</div>
        ${d.cleanup.length ? `<div class="tscroll"><table><tr><th>Урок</th><th class="left">Группа</th><th class="left">Ученик</th><th class="left">Тест</th><th>Id результата</th><th>Время теста</th><th class="left">Преподаватель</th><th></th></tr>
          ${d.cleanup.map(c => `<tr class="${c.status === 'done' ? 'off' : ''}"><td>${esc(c.lesson_date)}</td><td class="left">${esc(c.group_name || c.group_id)}</td>
            <td class="left">${esc(c.student_name || '—')}<br><span class="mut">ClientId ${esc(c.student_id)}</span></td><td class="left">${esc(testName(c.kind, c.test_type_id))}</td>
            <td>${c.result_id ? `<b>${esc(c.result_id)}</b>` : '<span class="mut">не найден — искать по ученику и дате</span>'}</td><td>${esc((c.date_time || '').replace('T', ' ').slice(0, 16))}</td>
            <td class="left">${esc(c.full_name || '—')}</td>
            <td class="act">${c.status === 'pending' ? `<button class="btn sm" data-cleanup-done="${c.id}">Удалено</button>` : `<span class="mut">${esc(c.done_at || '')}</span>`}</td></tr>`).join('')}</table></div>`
          : '<div class="empty">✅ Удалять нечего</div>'}
      </div>`;
  };
  on(root, 'change', '#e-status', el => { state.edits.status = el.value; show('edits'); });
  on(root, 'change', '#e-cleanup', el => { state.edits.cleanup = el.value || 'all'; show('edits'); });
  on(root, 'click', '[data-edit-decide]', el => {
    const approve = el.dataset.editDecide === 'approve';
    const body = LTC.modal.open(approve ? 'Одобрить исправление' : 'Отклонить запрос', `
      <p class="hint">${approve ? 'Преподаватель сможет один раз изменить отметку: тему, ДЗ, «был/пропуск», баллы, доп. тест.' : 'Преподаватель увидит причину отказа.'}</p>
      <textarea id="e-note" rows="3" maxlength="500" placeholder="Комментарий преподавателю (необязательно)" style="width:100%"></textarea>
      <div class="row" style="margin-top:14px"><button class="btn grow" id="e-go">${approve ? 'Одобрить' : 'Отклонить'}</button><button class="btn ghost" data-modal-close>Отмена</button></div>`);
    $('#e-go', body).onclick = async () => {
      $('#e-go', body).disabled = true;
      try {
        await api(`/edit-requests/${el.dataset.id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: { note: $('#e-note', body).value } });
        LTC.modal.close(); LTC.toast(approve ? 'Исправление разрешено' : 'Запрос отклонён', 'good'); show('edits');
      } catch (e) { $('#e-go', body).disabled = false; LTC.toast(e.message, 'bad'); }
    };
  });
  on(root, 'click', '[data-cleanup-done]', async el => {
    if (!confirm('Результат теста удалён в HollyHop?')) return;
    el.disabled = true;
    try { await api(`/hh-cleanup/${el.dataset.cleanupDone}/done`, { method: 'POST' }); show('edits'); }
    catch (e) { el.disabled = false; LTC.toast(e.message, 'bad'); }
  });

  /* ---------- Аудит ---------- */
  views.audit = async () => {
    const [rows, cfg] = await Promise.all([api('/audit?action=' + encodeURIComponent(state.auditAction)), api('/config')]);
    main.innerHTML = `
      <div class="toolbar"><select id="a-action"><option value="">Все действия</option>${Object.entries(ACTION).map(([k, v]) => `<option value="${k}" ${state.auditAction === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <span class="mut">Срок хранения: ${cfg.auditRetentionDays} дн. — старше удаляется автоматически. Показаны последние 300.</span></div>
      <div class="card"><div class="tscroll"><table><tr><th>Время (UTC)</th><th class="left">Кто</th><th class="left">Действие</th><th class="left">Группа</th><th>Дата</th><th class="left">Детали</th></tr>
        ${rows.map(a => `<tr><td>${esc(a.created_at)}</td><td class="left">${esc(a.full_name || a.actor || '—')}${a.actor ? `<br><span class="mut">${esc(a.actor)}</span>` : ''}</td>
          <td class="left">${esc(ACTION[a.action] || a.action)}</td><td class="left">${esc(a.group_id || '')}</td><td>${esc(a.lesson_date || '')}</td>
          <td class="left"><span class="mut">${esc(typeof a.detail === 'string' ? a.detail : JSON.stringify(a.detail))}</span></td></tr>`).join('')}</table></div>
        ${rows.length ? '' : '<div class="empty">Записей нет</div>'}</div>`;
  };
  on(root, 'change', '#a-action', el => { state.auditAction = el.value; show('audit'); });

  /* ---------- Правила (только чтение: задаются в .env) ---------- */
  views.rules = async () => {
    const c = await api('/config');
    const yes = v => (v ? 'да' : 'нет');
    main.innerHTML = `
      <div class="card"><div class="card-title">Правила ввода (разд. 5 ТЗ)</div>
        <dl class="kv">
          <dt>Ежедневный тест</dt><dd>обязателен для присутствовавших</dd>
          <dt>Типы теста HollyHop</dt><dd>Foreign (EN) → ${c.testing.testTypeIds.foreign} · Local (RU) → ${c.testing.testTypeIds.local}</dd>
          <dt>Навыки и баллы</dt><dd>${Object.entries(c.testing.skillsByType).map(([type, list]) => `<b>${type}</b>: ${list.map(k => `${esc(k.name)} (№${k.id ?? '— ID не указан'}): 0–${k.max}${k.default != null ? `, по умолч. ${k.default}` : ''}${k.pass != null ? `, порог ${k.pass}` : ''}`).join(' · ')}`).join('<br>')}</dd>
          <dt>Доп. (персональный) тест</dt><dd>по желанию, не больше одного на урок · AddEditPersonalTestResult<br>${c.personalTests.map(cat => `<b>${esc(cat.name)}</b> (кат. ${cat.id}): ${cat.types.map(x => `${esc(x.name)} — тип ${x.id}: ${x.skills.map(k => `${esc(k.name)} (№${k.id}) 0–${k.max}`).join(', ')}`).join(' | ')}`).join('<br>')}</dd>
          <dt>Тест пишется для групп</dt><dd>${c.testing.edUnitIds.length ? esc(c.testing.edUnitIds.join(', ')) : 'для всех'} <span class="mut">HH_TEST_EDUNIT_IDS</span></dd>
          <dt>Тема урока (= комментарий в HollyHop)</dt><dd>обязательна при отправке результатов</dd>
          <dt>Коины (поле ученика «Коины»)</dt><dd>ежедневный тест: (ДЗ + активность) × 2 · Progress Test, Final Test, Revise&Check, File Test NEF, Quick Test NEF: 60–80 % → +10, от 80 % → +20</dd>
          <dt>Макс. длина комментария</dt><dd>${c.rules.commentMaxLen} <span class="mut">COMMENT_MAX_LEN</span></dd>
        </dl><p class="note" style="margin-top:12px">Тесты и комментарий — только для тех, кто был на уроке. Ежедневный тест обязателен (навык 8 всегда 45); доп. тест — по выбору преподавателя, баллы вводятся тем ученикам, кто его писал. Менять — в файле .env, затем перезапустить сервер.</p></div>
      <div class="card"><div class="card-title">Система</div>
        <dl class="kv">
          <dt>Часовой пояс отдела</dt><dd>${esc(c.timezone)} <span class="mut">APP_TZ</span></dd>
          <dt>Хранение аудит-лога</dt><dd>${c.auditRetentionDays} дн. <span class="mut">AUDIT_RETENTION_DAYS</span></dd>
          <dt>Порог «убыточной» группы</dt><dd>&lt; ${c.lowFillThreshold} уч. <span class="mut">LOW_FILL_THRESHOLD</span></dd>
          <dt>Директоров из .env</dt><dd>${c.directors} <span class="mut">DIRECTOR_TG_IDS</span></dd>
          <dt>HollyHop</dt><dd>${c.mock ? '<span class="chip warn">демо-режим (HH_MOCK=1)</span>' : '<span class="chip good">боевое подключение</span>'}</dd>
        </dl></div>
      <div class="card"><div class="card-title">Как это работает (кратко)</div>
        <p class="hint">Одно «Сохранить» = тема + посещаемость каждого ученика + оценки. Повторное нажатие не создаёт дублей, сохранённую отметку изменить нельзя. При сбое сети данные ждут в телефоне; при сбое HollyHop сервер досылает недостающее каждую минуту. Если у ключа нет прав на запись — статус «Нужно внимание», кнопка «Повторить» доступна на вкладках «Обзор» и «Отметки».</p></div>`;
  };

  show('overview');
})();
