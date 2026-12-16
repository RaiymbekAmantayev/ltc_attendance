// Персональные тесты HollyHop: метод AddEditPersonalTestResult. Пишутся вместе с обязательным ежедневным тестом (testing.js).
// Преподаватель выбирает не больше одной категории на урок; у категории с несколькими типами — ещё и тип теста.
// Набор навыков в запросе обязан совпадать с набором навыков типа теста, баллы — не выше максимума (требование HollyHop).
const k = (id, name, max) => ({ id, name, max });

const FULL = [k(1, 'Listening', 10), k(2, 'Reading', 15), k(3, 'Grammar', 40), k(4, 'Vocabulary', 40),
  k(5, 'Pronunciation', 20), k(6, 'Speaking', 15), k(7, 'Writing', 10)];
const ENTRY = [k(3, 'Grammar', 25), k(4, 'Vocabulary', 25)];
const NEF = [k(1, 'Listening', 10), k(2, 'Reading', 15), k(3, 'Grammar', 20), k(4, 'Vocabulary', 20),
  k(5, 'Pronunciation', 10), k(6, 'Speaking', 15), k(7, 'Writing', 10), k(16, 'Practical English', 5)];
// Solutions, Cumulative test (Unit 1-5 / 5-9 / 1-9); 23 — Use of English.
const CUMULATIVE = [k(3, 'Grammar', 20), k(4, 'Vocabulary', 20), k(23, 'Use of English', 10), k(1, 'Listening', 5), k(2, 'Reading', 5), k(7, 'Writing', 10)];
const YEAR = [k(4, 'Vocabulary', 15), k(3, 'Grammar', 15), k(1, 'Listening', 6), k(22, 'Communication', 8), k(2, 'Reading', 6)];

module.exports = {
  /** Поле discipline в AddEditPersonalTestResult. */
  discipline: 'Английский',

  /** id — категория теста, types — типы теста HollyHop (testTypeId) со своими навыками. */
  categories: [
    { id: 1, name: 'Progress Test', types: [
      // Attendance обязателен для HollyHop, но в отчётах не показывается и в результат не входит (report: false).
      { id: 1, name: 'Progress Test', skills: [...FULL, { ...k(21, 'Attendance', 2), report: false }] }] },
    { id: 4, name: 'Final Test', types: [
      // Тест «Общий» — testTypeId 4. Раньше по ошибке слали 1 (это Progress Test, требует Attendance) — старые отметки читаются по legacyIds.
      { id: 4, legacyIds: [1], name: 'Final Test', skills: FULL },
      // Beginner English File — End of Course test: тип «beginner» (116), с Practical English 10.
      { id: 116, name: 'Beginner (End of Course)', skills: [k(1, 'Listening', 10), k(2, 'Reading', 15), k(3, 'Grammar', 30), k(4, 'Vocabulary', 40),
        k(5, 'Pronunciation', 20), k(6, 'Speaking', 15), k(7, 'Writing', 10), k(16, 'Practical English', 10)] }] },
    { id: 6, name: 'Entry test', types: [
      { id: 111, name: 'Elementary', skills: ENTRY },
      { id: 13, name: 'Pre-Intermediate', skills: ENTRY },
      { id: 112, name: 'Intermediate', skills: ENTRY },
      { id: 113, name: 'Intermediate+', skills: ENTRY },
      { id: 114, name: 'Upper-Intermediate', skills: ENTRY },
      { id: 115, name: 'Advanced', skills: ENTRY }] },
    { id: 5, name: 'Revise&Check', types: [
      { id: 5, name: 'Повторение по пройденным двум главам', skills: [k(1, 'Listening', 5), k(2, 'Reading', 6), k(3, 'Grammar', 15),
        k(4, 'Vocabulary', 25), k(5, 'Pronunciation', 5), k(6, 'Speaking', 6)] },
      { id: 6, name: 'Advanced', skills: [k(1, 'Listening', 4), k(2, 'Reading', 9), k(3, 'Grammar', 20), k(4, 'Vocabulary', 30)] },
      { id: 7, name: 'Upper-Intermediate', skills: [k(1, 'Listening', 4), k(2, 'Reading', 4), k(3, 'Grammar', 15),
        k(4, 'Vocabulary', 25), k(5, 'Pronunciation', 10)] }] },
    { id: 45, name: 'File Test NEF', types: Array.from({ length: 12 }, (_, i) =>   // File 1–12 → testTypeId 137–148
      ({ id: 137 + i, name: `File ${i + 1}`, skills: NEF })) },
    { id: 2, name: 'Quick Test NEF', types: [
      { id: 2, name: 'Quick Test NEF', skills: [k(3, 'Grammar', 20), k(4, 'Vocabulary', 20), k(5, 'Pronunciation', 10)] }] },
    // Тесты с типом «Общий» в HollyHop; 22 — Communication.
    { id: 46, name: 'Placement Test', types: [
      { id: 149, name: 'Общий', skills: [k(4, 'Vocabulary', 20), k(3, 'Grammar', 20), k(22, 'Communication', 10)] }] },
    { id: 47, name: 'Quick test', types: [
      { id: 150, name: 'Общий', skills: [k(4, 'Vocabulary', 20), k(3, 'Grammar', 15)] }] },
    { id: 48, name: 'Language Test', types: [
      { id: 151, name: 'Общий', skills: [k(4, 'Vocabulary', 15), k(3, 'Grammar', 10), k(22, 'Communication', 5)] }] },
    { id: 49, name: 'Mid-Year Test', types: [
      { id: 152, name: 'Общий', skills: YEAR }] },
    { id: 50, name: 'End-of-Year Test', types: [
      { id: 153, name: 'Общий', skills: YEAR }] },
    // Go Getter: тест Check Yourself. Коины не даёт (нет в SCORED_CATEGORIES, coins.js).
    { id: 51, name: 'Go Getter', types: [
      { id: 154, name: 'Check Yourself', skills: [k(4, 'Vocabulary', 10), k(3, 'Grammar', 10), k(22, 'Communication', 5)] }] },
    // Solutions. Коины не даёт (нет в SCORED_CATEGORIES, coins.js).
    { id: 52, name: 'Solutions', types: [
      { id: 155, name: 'Short Unit Test', skills: [k(3, 'Grammar', 10), k(4, 'Vocabulary', 10)] },
      { id: 156, name: 'Progress Test', skills: [k(3, 'Grammar', 20), k(4, 'Vocabulary', 10), k(1, 'Listening', 10), k(2, 'Reading', 10), k(7, 'Writing', 10)] },
      { id: 157, name: 'Cumulative test Unit 1-5', skills: CUMULATIVE },
      { id: 158, name: 'Cumulative test Unit 5-9', skills: CUMULATIVE },
      { id: 159, name: 'Cumulative test Unit 1-9', skills: CUMULATIVE }] },
  ],

  /** Результат для отчётов: сумма баллов и максимум без навыков с report: false. */
  score(type, values) {
    const hidden = new Set(type.skills.filter(s => s.report === false).map(s => String(s.id)));
    const total = Object.entries(values || {}).filter(([id]) => !hidden.has(String(id)))
      .reduce((a, [, v]) => a + Number(v || 0), 0);
    return { total, max: type.skills.filter(s => s.report !== false).reduce((a, s) => a + s.max, 0) };
  },

  /** Тип теста категории (в т.ч. по прежнему id из legacyIds) или null, если такой пары нет. */
  find(categoryId, testTypeId) {
    const id = Number(testTypeId);
    const category = this.categories.find(c => c.id === Number(categoryId));
    const type = category && category.types.find(t => t.id === id || (t.legacyIds || []).includes(id));
    return type ? { category, type } : null;
  },
};
