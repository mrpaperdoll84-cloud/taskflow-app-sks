(function (global) {
  'use strict';

  const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

  function toDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getTodayStr() {
    return toDateStr(new Date());
  }

  function parseDateStr(dateStr) {
    if (!dateStr) return null;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
  }

  function addDays(dateStr, days) {
    const d = parseDateStr(dateStr) || new Date();
    d.setDate(d.getDate() + days);
    return toDateStr(d);
  }

  function getNextMonday(fromDateStr) {
    const base = parseDateStr(fromDateStr) || parseDateStr(getTodayStr());
    const day = base.getDay(); // 0=Sun, 1=Mon, ...
    const diff = day === 0 ? 1 : 8 - day;
    base.setDate(base.getDate() + diff);
    return toDateStr(base);
  }

  function getNextRecurrenceDate(currentDateStr, recurrence) {
    const baseStr = currentDateStr || getTodayStr();
    const base = parseDateStr(baseStr) || parseDateStr(getTodayStr());

    if (recurrence === 'daily') {
      base.setDate(base.getDate() + 1);
      return toDateStr(base);
    }

    if (recurrence === 'weekdays') {
      const dow = base.getDay();
      if (dow === 5) base.setDate(base.getDate() + 3); // Fri -> Mon
      else if (dow === 6) base.setDate(base.getDate() + 2); // Sat -> Mon
      else base.setDate(base.getDate() + 1); // Sun-Thu -> next day
      return toDateStr(base);
    }

    if (recurrence === 'weekly') {
      base.setDate(base.getDate() + 7);
      return toDateStr(base);
    }

    if (recurrence === 'monthly') {
      const originalDay = base.getDate();
      const targetMonth = base.getMonth() + 1;
      const targetYear = base.getFullYear() + Math.floor(targetMonth / 12);
      const normalizedMonth = targetMonth % 12;
      const lastDayOfTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
      const clampedDay = Math.min(originalDay, lastDayOfTargetMonth);
      return toDateStr(new Date(targetYear, normalizedMonth, clampedDay));
    }

    return currentDateStr;
  }

  function timeToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const [h, m] = timeStr.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function minutesToTime(totalMinutes) {
    const clamped = ((totalMinutes % 1440) + 1440) % 1440;
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function getDurationMinutes(startTime, endTime) {
    const s = timeToMinutes(startTime);
    const e = timeToMinutes(endTime);
    if (s === null || e === null) return null;
    if (e <= s) return null;
    return e - s;
  }

  function formatDurationMinutes(mins) {
    if (!mins || mins <= 0) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}時間${m}分`;
    if (h > 0) return `${h}時間`;
    return `${m}分`;
  }

  function formatDateLabel(dateStr) {
    if (!dateStr) return '日付未設定';
    const today = getTodayStr();
    const tomorrow = addDays(today, 1);
    const yesterday = addDays(today, -1);

    if (dateStr === today) return '今日';
    if (dateStr === tomorrow) return '明日';
    if (dateStr === yesterday) return '昨日';

    const d = parseDateStr(dateStr);
    if (!d) return dateStr;
    const nowYear = new Date().getFullYear();
    const prefix = d.getFullYear() !== nowYear ? `${d.getFullYear()}/` : '';
    return `${prefix}${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS_JA[d.getDay()]})`;
  }

  function isOverdue(task) {
    if (!task.dueDate || task.completed) return false;
    return task.dueDate < getTodayStr();
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  global.TaskFlowUtils = {
    toDateStr,
    getTodayStr,
    parseDateStr,
    addDays,
    getNextMonday,
    getNextRecurrenceDate,
    timeToMinutes,
    minutesToTime,
    getDurationMinutes,
    formatDurationMinutes,
    formatDateLabel,
    isOverdue,
    formatBytes,
    uid,
    escapeHtml,
    deepClone
  };
})(window);
