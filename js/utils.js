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

  // ▼ ここから追加
  function normalizeFullWidthDigits(str) {
    return str.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  }

  function buildValidDateStr(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      return null;
    }
    return toDateStr(d);
  }

  function formatShortDateWithWeekday(dateStr) {
    const d = parseDateStr(dateStr);
    if (!d) return dateStr;
    const nowYear = new Date().getFullYear();
    const prefix = d.getFullYear() !== nowYear ? `${d.getFullYear()}/` : '';
    return `${prefix}${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS_JA[d.getDay()]})`;
  }

  function cleanRemovedDateText(originalText, matchedStr) {
    return originalText
      .replace(matchedStr, ' ')
      .replace(/[\s ]+/g, ' ')
      .trim();
  }

  function extractDateSuggestion(text) {
    if (!text || typeof text !== 'string') return null;
    const normalized = normalizeFullWidthDigits(text);
    const todayStr = getTodayStr();
    const todayDate = parseDateStr(todayStr);
    const todayYear = todayDate.getFullYear();
    const todayMonth = todayDate.getMonth() + 1;
    const todayDow = todayDate.getDay();

    // 1. ○月○日（例: 3月15日、12月5日）
    const mdMatch = normalized.match(/(\d{1,2}月\d{1,2}日)の?/);
    if (mdMatch) {
      const nums = mdMatch[1].match(/(\d{1,2})月(\d{1,2})日/);
      const m = Number(nums[1]);
      const d = Number(nums[2]);
      let candidate = buildValidDateStr(todayYear, m, d);
      if (candidate && candidate < todayStr) {
        candidate = buildValidDateStr(todayYear + 1, m, d);
      }
      if (candidate) {
        const rawMatch = text.slice(mdMatch.index, mdMatch.index + mdMatch[0].length);
        return {
          dateStr: candidate,
          label: formatShortDateWithWeekday(candidate),
          cleanedTitle: cleanRemovedDateText(text, rawMatch)
        };
      }
    }

    // 1.5. M/D（例: 12/23、1/15、１／１５）
    const slashMatch = normalized.match(/(?<![\d\/／])(\d{1,2})[\/／](\d{1,2})(?![\d\/／])の?/);
    if (slashMatch) {
      const m = Number(slashMatch[1]);
      const d = Number(slashMatch[2]);
      let candidate = buildValidDateStr(todayYear, m, d);
      if (candidate && candidate < todayStr) {
        candidate = buildValidDateStr(todayYear + 1, m, d);
      }
      if (candidate) {
        const rawMatch = text.slice(slashMatch.index, slashMatch.index + slashMatch[0].length);
        return {
          dateStr: candidate,
          label: formatShortDateWithWeekday(candidate),
          cleanedTitle: cleanRemovedDateText(text, rawMatch)
        };
      }
    }

    // 2. 来週＋曜日（例: 来週月曜、来週の火曜日）
    const nextWeekDowMatch = normalized.match(/来週の?([月火水木金土日])(?:曜日?|曜)の?/);
    if (nextWeekDowMatch) {
      const targetDow = WEEKDAYS_JA.indexOf(nextWeekDowMatch[1]);
      if (targetDow !== -1) {
        const diffToUpcoming = (targetDow - todayDow + 7) % 7 || 7;
        const totalDiff = targetDow === todayDow ? diffToUpcoming : diffToUpcoming + 7;
        const candidate = addDays(todayStr, totalDiff);
        const rawMatch = text.slice(nextWeekDowMatch.index, nextWeekDowMatch.index + nextWeekDowMatch[0].length);
        return {
          dateStr: candidate,
          label: formatShortDateWithWeekday(candidate),
          cleanedTitle: cleanRemovedDateText(text, rawMatch)
        };
      }
    }

    // 3. 明後日 / 明日 / 今日
    const relMatch = normalized.match(/(明後日|明日|今日)の?/);
    if (relMatch) {
      const word = relMatch[1];
      const offset = word === '明後日' ? 2 : (word === '明日' ? 1 : 0);
      const candidate = addDays(todayStr, offset);
      const rawMatch = text.slice(relMatch.index, relMatch.index + relMatch[0].length);
      return {
        dateStr: candidate,
        label: `${word} ${formatShortDateWithWeekday(candidate)}`,
        cleanedTitle: cleanRemovedDateText(text, rawMatch)
      };
    }

    // 4. 来週（来週の同じ曜日 = 7日後）
    const nextWeekMatch = normalized.match(/来週の?/);
    if (nextWeekMatch) {
      const candidate = addDays(todayStr, 7);
      const rawMatch = text.slice(nextWeekMatch.index, nextWeekMatch.index + nextWeekMatch[0].length);
      return {
        dateStr: candidate,
        label: `来週 ${formatShortDateWithWeekday(candidate)}`,
        cleanedTitle: cleanRemovedDateText(text, rawMatch)
      };
    }

    // 5. 曜日（例: 水曜、水曜日、(水)、（水））※今日と同じ曜日の場合は来週の同じ曜日
    const dowMatch = normalized.match(/(?:([月火水木金土日])(?:曜日?|曜)|[(（]([月火水木金土日])[)）])の?/);
    if (dowMatch) {
      const char = dowMatch[1] || dowMatch[2];
      const targetDow = WEEKDAYS_JA.indexOf(char);
      if (targetDow !== -1) {
        const diff = (targetDow - todayDow + 7) % 7 || 7;
        const candidate = addDays(todayStr, diff);
        const rawMatch = text.slice(dowMatch.index, dowMatch.index + dowMatch[0].length);
        return {
          dateStr: candidate,
          label: formatShortDateWithWeekday(candidate),
          cleanedTitle: cleanRemovedDateText(text, rawMatch)
        };
      }
    }

    // 6. △日（例: 15日、5日 ※3日間などは除外）
    const dayOnlyMatch = normalized.match(/(\d{1,2})日(?!間)の?/);
    if (dayOnlyMatch) {
      const d = Number(dayOnlyMatch[1]);
      let candidate = buildValidDateStr(todayYear, todayMonth, d);
      if (candidate && candidate < todayStr) {
        const nextMonthYear = todayMonth === 12 ? todayYear + 1 : todayYear;
        const nextMonth = todayMonth === 12 ? 1 : todayMonth + 1;
        candidate = buildValidDateStr(nextMonthYear, nextMonth, d);
      }
      if (candidate) {
        const rawMatch = text.slice(dayOnlyMatch.index, dayOnlyMatch.index + dayOnlyMatch[0].length);
        return {
          dateStr: candidate,
          label: formatShortDateWithWeekday(candidate),
          cleanedTitle: cleanRemovedDateText(text, rawMatch)
        };
      }
    }

    return null;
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
    extractDateSuggestion,
    isOverdue,
    formatBytes,
    uid,
    escapeHtml,
    deepClone
  };
})(window);
