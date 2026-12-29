(function (global) {
  'use strict';

  const {
    getTodayStr,
    parseDateStr,
    addDays,
    timeToMinutes,
    minutesToTime,
    escapeHtml
  } = global.TaskFlowUtils;

  const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
  const HOUR_HEIGHT = 52; // 1時間あたりの高さ(px)。CSSの --vcal-hour-height と同じ値
  const COMPACT_HOUR_HEIGHT = 16; // 短縮時の早朝(0-6)・深夜(20-24)の1時間あたりの高さ(px)
  const EARLY_END_HOUR = 6;
  const LATE_START_HOUR = 20;
  const TOTAL_MINUTES = 1440;
  const RESIZE_STEP_MIN = 15;
  const LONG_PRESS_MS = 450;
  const LONG_PRESS_MOVE_LIMIT = 10;
  const MOVE_DRAG_THRESHOLD = 8;
  const AUTO_SCROLL_EDGE_Y = 48;
  const AUTO_SCROLL_EDGE_X = 36;
  const AUTO_SCROLL_SPEED = 10;
  const EDGE_PAGE_HOLD_MS = 500;
  const EDGE_PAGE_COOLDOWN_MS = 700;

  let nowIntervalId = null;
  let currentCompactHours = false;
  let savedScrollTop = null;
  let savedScrollLeft = null;
  let hasSavedScroll = false;
  let isRestoringScroll = false;
  let skipNextPreRenderCapture = false;
  let restoreRafId = null;
  let activeResizeTaskId = null;
  let activeLongPressTimer = null;
  let activeMoveCleanup = null;
  let activeCreateCleanup = null;
  let pendingCreateOpenTimer = null;
  let isAllDayExpanded = false;
  let persistentMoveDrag = null;
  let edgePageTimer = null;
  let edgePageDirection = 0;
  let edgePageCooldownUntil = 0;
  let isEdgePageRendering = false;

  function clearEdgePageTimer() {
    if (edgePageTimer !== null) {
      clearTimeout(edgePageTimer);
      edgePageTimer = null;
    }
    edgePageDirection = 0;
  }

  function clearPendingCreateOpenTimer() {
    if (pendingCreateOpenTimer !== null) {
      clearTimeout(pendingCreateOpenTimer);
      pendingCreateOpenTimer = null;
    }
  }

  function formatCreateDuration(startMin, endMin) {
    const clampedEnd = endMin >= TOTAL_MINUTES ? TOTAL_MINUTES - 1 : Math.round(endMin);
    const mins = Math.max(0, clampedEnd - Math.round(startMin));
    if (mins <= 0) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m === 30) return `${h}.5h`;
    if (h > 0 && m > 0) return `${h}h${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }

  function clearLongPressTimer() {
    if (activeLongPressTimer !== null) {
      clearTimeout(activeLongPressTimer);
      activeLongPressTimer = null;
    }
  }

  function getMinEventHeightPx(startMin, compactHours) {
    return (compactHours && (startMin < EARLY_END_HOUR * 60 || startMin >= LATE_START_HOUR * 60))
      ? 18
      : 20;
  }

  function formatResizeTime(min) {
    return minutesToTime(Math.max(0, Math.min(TOTAL_MINUTES - 1, Math.round(min))));
  }

  function formatAxisTime(min) {
    const clamped = Math.max(0, Math.min(TOTAL_MINUTES - 1, Math.round(min)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${h}:${String(m).padStart(2, '0')}`;
  }

  function clearResizeModeUI(containerEl) {
    activeResizeTaskId = null;
    if (!containerEl) return;
    containerEl.querySelectorAll('.vcal-event.is-resize-mode').forEach((el) => {
      el.classList.remove('is-resize-mode', 'is-resizing');
    });
    containerEl.querySelectorAll('.vcal-resize-badge').forEach((el) => el.remove());
  }
  function getMondayStr(dateStr) {
    const baseStr = dateStr || getTodayStr();
    const d = parseDateStr(baseStr) || parseDateStr(getTodayStr());
    const dow = d.getDay(); // 0=日, 1=月, ... 6=土
    const diff = dow === 0 ? -6 : 1 - dow;
    return addDays(baseStr, diff);
  }

  function formatMonthTitle(dates) {
    if (!dates || dates.length === 0) return '';
    const first = parseDateStr(dates[0]);
    const last = parseDateStr(dates[dates.length - 1]);
    if (!first || !last) return '';
    const fy = first.getFullYear();
    const fm = first.getMonth() + 1;
    const ly = last.getFullYear();
    const lm = last.getMonth() + 1;
    if (fy === ly && fm === lm) return `${fy}年${fm}月`;
    if (fy === ly) return `${fy}年${fm}月〜${lm}月`;
    return `${fy}年${fm}月〜${ly}年${lm}月`;
  }

  function normalizeCalendarDays(value) {
    if (value === 'week' || value === 'month') return value;
    const num = Number(value);
    return [1, 3, 4, 5, 7].includes(num) ? num : 7;
  }

  function getMonthStartStr(dateStr) {
    const d = parseDateStr(dateStr) || parseDateStr(getTodayStr());
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  }

  function shiftMonthStr(dateStr, delta) {
    const d = parseDateStr(dateStr) || parseDateStr(getTodayStr());
    const next = new Date(d.getFullYear(), d.getMonth() + delta, 1, 0, 0, 0, 0);
    const y = next.getFullYear();
    const m = String(next.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  }

  function formatYearMonthTitle(dateStr) {
    const d = parseDateStr(dateStr) || parseDateStr(getTodayStr());
    return `${d.getFullYear()}年${d.getMonth() + 1}月`;
  }

  function getCalendarDates(startDateStr, dayCount, hideWeekends) {
    const count = normalizeCalendarDays(dayCount);
    const dates = [];

    // 週表示は常に月曜日スタート（土日非表示ONなら月〜金の5日のみ）
    if (count === 'week') {
      const mondayStr = getMondayStr(startDateStr);
      const total = hideWeekends ? 5 : 7;
      for (let i = 0; i < total; i += 1) {
        dates.push(addDays(mondayStr, i));
      }
      return dates;
    }

    // 1日表示は土日非表示ONでも対象日をそのまま表示（空画面防止）
    if (count === 1) {
      if (parseDateStr(startDateStr)) dates.push(startDateStr);
      return dates;
    }

    // 7日表示も土日非表示ON時は土日を飛ばして7日分を取得する
    if (count === 7) {
      const baseStr = parseDateStr(startDateStr) ? startDateStr : getTodayStr();
      let offset = 0;
      while (dates.length < 7 && offset < 30) {
        const dateStr = addDays(baseStr, offset);
        offset += 1;
        const d = parseDateStr(dateStr);
        if (!d) continue;
        const dow = d.getDay();
        if (hideWeekends && (dow === 0 || dow === 6)) continue;
        dates.push(dateStr);
      }
      return dates;
    }

    // 3日・4日・5日表示（土日非表示ONなら土日を飛ばして指定日数分を集める）
    let cursor = startDateStr;
    let safety = 0;
    while (dates.length < count && safety < 30) {
      const d = parseDateStr(cursor);
      if (d) {
        const dow = d.getDay();
        if (!hideWeekends || (dow !== 0 && dow !== 6)) {
          dates.push(cursor);
        }
      }
      cursor = addDays(cursor, 1);
      safety += 1;
    }
    return dates;
  }

  function formatShortDayLabel(dateStr) {
    const d = parseDateStr(dateStr);
    if (!d) return '';
    return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS_JA[d.getDay()]})`;
  }

  function formatDateRangeTitle(dates) {
    if (!dates || dates.length === 0) return '';
    const firstLabel = formatShortDayLabel(dates[0]);
    if (dates.length === 1) return firstLabel;
    const lastLabel = formatShortDayLabel(dates[dates.length - 1]);
    return `${firstLabel}~${lastLabel}`;
  }

  function getDateRangeTitle(weekStartStr, state) {
    const hideWeekends = Boolean(state?.settings?.hideWeekends);
    const dayCount = normalizeCalendarDays(state?.settings?.calendarDays);
    if (dayCount === 'month') {
      return formatYearMonthTitle(weekStartStr);
    }
    const dates = getCalendarDates(weekStartStr, dayCount, hideWeekends);
    return formatDateRangeTitle(dates);
  }

  function shiftCalendarDate(dateStr, delta, skipWeekends) {
    if (!delta) return dateStr;
    const step = delta > 0 ? 1 : -1;
    let remaining = Math.abs(delta);
    let cursor = dateStr;
    let safety = 0;
    while (remaining > 0 && safety < 100) {
      cursor = addDays(cursor, step);
      const d = parseDateStr(cursor);
      if (d) {
        const dow = d.getDay();
        if (!skipWeekends || (dow !== 0 && dow !== 6)) {
          remaining -= 1;
        }
      }
      safety += 1;
    }
    return cursor;
  }

  function shiftStartDate(weekStartStr, state, direction, usePageStep = false) {
    const hideWeekends = Boolean(state?.settings?.hideWeekends);
    const dayCount = normalizeCalendarDays(state?.settings?.calendarDays);
    if (dayCount === 'month') {
      return shiftMonthStr(weekStartStr, direction > 0 ? 1 : -1);
    }
    const dates = getCalendarDates(weekStartStr, dayCount, hideWeekends);
    const baseStart = dates[0] || weekStartStr;

    if (dayCount === 'week') {
      return addDays(getMondayStr(weekStartStr), direction > 0 ? 7 : -7);
    }
    if (dayCount === 1) {
      return addDays(weekStartStr, direction > 0 ? 1 : -1);
    }
    const step = usePageStep ? dayCount : 1;
    return shiftCalendarDate(baseStart, direction > 0 ? step : -step, hideWeekends);
  }

  function getNavUnitLabel(state) {
    const dayCount = normalizeCalendarDays(state?.settings?.calendarDays);
    if (dayCount === 'month') return '月';
    return dayCount === 'week' ? '週' : '日';
  }

  function getFilterLabel() {
    return null;
  }

  function filterTasksForWeek(state, dateSet) {
    const { tasks, nodes, settings, searchQuery } = state;
    const query = (searchQuery || '').trim().toLowerCase();

    const hiddenListIds = new Set(
      (nodes || [])
        .filter((n) => n.type === 'list' && n.hideFromSmartViews)
        .map((n) => n.id)
    );

    return (tasks || []).filter((task) => {
      if (!task.dueDate || !dateSet.has(task.dueDate)) return false;

      if (task.listId && hiddenListIds.has(task.listId)) return false;

      if (!settings.showCompletedInLists && task.completed) return false;

      if (query) {
        return (task.title || '').toLowerCase().includes(query);
      }
      return true;
    });
  }

  // 同じ時間帯に重なった予定を横並び配置に計算する
  function layoutDayEvents(items) {
    if (items.length === 0) return [];
    const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

    const clusters = [];
    let currentCluster = [];
    let clusterMaxEnd = -1;

    sorted.forEach((item) => {
      if (currentCluster.length === 0) {
        currentCluster.push(item);
        clusterMaxEnd = item.endMin;
      } else if (item.startMin < clusterMaxEnd) {
        currentCluster.push(item);
        clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
      } else {
        clusters.push(currentCluster);
        currentCluster = [item];
        clusterMaxEnd = item.endMin;
      }
    });
    if (currentCluster.length > 0) clusters.push(currentCluster);

    const laidOut = [];
    clusters.forEach((cluster) => {
      const colEnds = [];
      cluster.forEach((item) => {
        let placedCol = colEnds.findIndex((end) => end <= item.startMin);
        if (placedCol === -1) {
          placedCol = colEnds.length;
          colEnds.push(item.endMin);
        } else {
          colEnds[placedCol] = item.endMin;
        }
        item.col = placedCol;
      });
      const totalCols = Math.max(1, colEnds.length);
      cluster.forEach((item) => {
        item.totalCols = totalCols;
        laidOut.push(item);
      });
    });

    return laidOut;
  }

  function getTotalHeight(compactHours) {
    if (!compactHours) return 24 * HOUR_HEIGHT;
    return EARLY_END_HOUR * COMPACT_HOUR_HEIGHT
      + (LATE_START_HOUR - EARLY_END_HOUR) * HOUR_HEIGHT
      + (24 - LATE_START_HOUR) * COMPACT_HOUR_HEIGHT;
  }

  function minutesToY(totalMin, compactHours) {
    const clamped = Math.max(0, Math.min(TOTAL_MINUTES, totalMin));
    if (!compactHours) {
      return (clamped / 60) * HOUR_HEIGHT;
    }
    const earlyMin = EARLY_END_HOUR * 60;
    const lateStartMin = LATE_START_HOUR * 60;
    const earlyHeight = EARLY_END_HOUR * COMPACT_HOUR_HEIGHT;
    if (clamped <= earlyMin) {
      return (clamped / 60) * COMPACT_HOUR_HEIGHT;
    }
    if (clamped <= lateStartMin) {
      return earlyHeight + ((clamped - earlyMin) / 60) * HOUR_HEIGHT;
    }
    const coreHeight = (LATE_START_HOUR - EARLY_END_HOUR) * HOUR_HEIGHT;
    return earlyHeight + coreHeight + ((clamped - lateStartMin) / 60) * COMPACT_HOUR_HEIGHT;
  }

  function yToMinutes(y, compactHours) {
    const totalHeight = getTotalHeight(compactHours);
    const clampedY = Math.max(0, Math.min(totalHeight, y));
    if (!compactHours) {
      return (clampedY / totalHeight) * TOTAL_MINUTES;
    }
    const earlyHeight = EARLY_END_HOUR * COMPACT_HOUR_HEIGHT;
    const coreHeight = (LATE_START_HOUR - EARLY_END_HOUR) * HOUR_HEIGHT;
    const lateStartY = earlyHeight + coreHeight;
    if (clampedY <= earlyHeight) {
      return (clampedY / COMPACT_HOUR_HEIGHT) * 60;
    }
    if (clampedY <= lateStartY) {
      return EARLY_END_HOUR * 60 + ((clampedY - earlyHeight) / HOUR_HEIGHT) * 60;
    }
    return LATE_START_HOUR * 60 + ((clampedY - lateStartY) / COMPACT_HOUR_HEIGHT) * 60;
  }

  function saveScrollPosition(containerEl) {
    if (!containerEl || isRestoringScroll) return;
    const scrollArea = containerEl.querySelector('.vcal-scroll-area');
    if (scrollArea && scrollArea.clientHeight > 0 && scrollArea.dataset.vcalReady === '1') {
      savedScrollTop = scrollArea.scrollTop;
      savedScrollLeft = scrollArea.scrollLeft;
      hasSavedScroll = true;
    }
  }

  function getCompactToggleBtnTop(target, compactHours) {
    if (target === 'late') {
      return compactHours
        ? (getTotalHeight(true) - 23)
        : (minutesToY(LATE_START_HOUR * 60, false) + 14);
    }
    return compactHours
      ? 3
      : (minutesToY(EARLY_END_HOUR * 60, false) - 36);
  }

  function remapScrollForCompactChange(prevCompact, nextCompact, anchorTarget = null) {
    if (!hasSavedScroll || savedScrollTop === null) return;
    if (anchorTarget === 'early' || anchorTarget === 'late') {
      const prevBtnTop = getCompactToggleBtnTop(anchorTarget, prevCompact);
      const nextBtnTop = getCompactToggleBtnTop(anchorTarget, nextCompact);
      const btnOffsetInView = prevBtnTop - savedScrollTop;
      savedScrollTop = Math.max(0, Math.round(nextBtnTop - btnOffsetInView));
    } else {
      const anchorMin = yToMinutes(savedScrollTop, prevCompact);
      savedScrollTop = Math.round(minutesToY(anchorMin, nextCompact));
    }
    skipNextPreRenderCapture = true;
  }

  function getCurrentTimeTopPx(compactHours) {
    const now = new Date();
    const curMin = now.getHours() * 60 + now.getMinutes();
    return minutesToY(curMin, compactHours);
  }

  function startNowUpdater(compactHours) {
    stopNowUpdater();
    currentCompactHours = Boolean(compactHours);
    nowIntervalId = setInterval(() => {
      const line = document.querySelector('.vcal-now-line');
      if (!line) return;
      line.style.top = `${getCurrentTimeTopPx(currentCompactHours)}px`;
    }, 30000);
  }

  function stopNowUpdater() {
    if (nowIntervalId !== null) {
      clearInterval(nowIntervalId);
      nowIntervalId = null;
    }
  }

  function renderVerticalCalendar(containerEl, state, weekStartStr, callbacks) {
    const hideWeekends = Boolean(state.settings.hideWeekends);
    const compactHours = Boolean(state.settings.calendarCompactHours);
    const totalHeight = getTotalHeight(compactHours);
    const dayCount = normalizeCalendarDays(state.settings.calendarDays);
    const todayStr = getTodayStr();
    const dates = getCalendarDates(weekStartStr, dayCount, hideWeekends);
    const isFitWidth = dayCount === 5 || dayCount === 7 || dayCount === 'week';
    
    const dateSet = new Set(dates);

    // 土日非表示で金曜と月曜が隣り合う位置を判定する
    const getWeekendGapFlags = (index) => {
      if (!hideWeekends) return { before: false, after: false };
      const curD = parseDateStr(dates[index]);
      const prevD = index > 0 ? parseDateStr(dates[index - 1]) : null;
      const nextD = index < dates.length - 1 ? parseDateStr(dates[index + 1]) : null;
      return {
        before: Boolean(curD && nextD && curD.getDay() === 5 && nextD.getDay() === 1),
        after: Boolean(curD && prevD && prevD.getDay() === 5 && curD.getDay() === 1)
      };
    };
    
    clearLongPressTimer();
    clearPendingCreateOpenTimer();
    clearEdgePageTimer();
    if (!isEdgePageRendering && typeof activeMoveCleanup === 'function') {
      activeMoveCleanup();
    }
    if (typeof activeCreateCleanup === 'function') {
      activeCreateCleanup();
    }

    // 再描画前に表示中のスクロール位置を記憶（切替補正直後は上書きしない）
    if (skipNextPreRenderCapture) {
      skipNextPreRenderCapture = false;
    } else {
      saveScrollPosition(containerEl);
    }

    const weekTasks = filterTasksForWeek(state, dateSet);
    const allDayMap = new Map();
    const timedMap = new Map();
    dates.forEach((d) => {
      allDayMap.set(d, []);
      timedMap.set(d, []);
    });

    let hasActiveResizeTask = false;
    weekTasks.forEach((task) => {
      const startMin = (!task.isAllDay && task.startTime) ? timeToMinutes(task.startTime) : null;
      if (startMin !== null) {
        let endMin = timeToMinutes(task.endTime);
        if (endMin === null || endMin <= startMin) {
          endMin = Math.min(TOTAL_MINUTES, startMin + 30);
        }
        timedMap.get(task.dueDate).push({ task, startMin, endMin });
        if (task.id === activeResizeTaskId) hasActiveResizeTask = true;
      } else {
        allDayMap.get(task.dueDate).push(task);
      }
    });
    if (activeResizeTaskId && !hasActiveResizeTask) {
      activeResizeTaskId = null;
    }

    let maxAllDayCount = 0;
    allDayMap.forEach((items) => {
      if (items.length > maxAllDayCount) maxAllDayCount = items.length;
    });
    const hasOverflowAllDay = maxAllDayCount > 4;
    const isAllDayRowExpanded = hasOverflowAllDay && isAllDayExpanded;

    // 曜日ヘッダー
    const dayHeadersHtml = dates.map((dateStr, index) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const dayNum = d.getDate();
      const gap = getWeekendGapFlags(index);
      const classes = [
        'vcal-day-header',
        dateStr === todayStr ? 'is-today' : '',
        dow === 6 ? 'is-sat' : '',
        dow === 0 ? 'is-sun' : '',
        gap.before ? 'is-before-weekend-gap' : '',
        gap.after ? 'is-after-weekend-gap' : ''
      ].filter(Boolean).join(' ');

      return `
        <div class="${classes}">
          <span class="vcal-day-dow">${WEEKDAYS_JA[dow]}</span>
          <span class="vcal-day-num">${dayNum}</span>
        </div>
      `;
    }).join('');

    // 終日タスク上段バンド
    const allDayCellsHtml = dates.map((dateStr, index) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const dayAllDay = allDayMap.get(dateStr) || [];
      const gap = getWeekendGapFlags(index);
      const cellClasses = [
        'vcal-allday-cell',
        dateStr === todayStr ? 'is-today' : '',
        (dow === 0 || dow === 6) ? 'is-weekend' : '',
        gap.before ? 'is-before-weekend-gap' : '',
        gap.after ? 'is-after-weekend-gap' : ''
      ].filter(Boolean).join(' ');

      const chipsHtml = dayAllDay.map((task) => {
        const style = callbacks.getTaskBlockStyle(task);
        const chipClasses = [
          'vcal-allday-chip',
          task.completed ? 'is-completed' : '',
          task.isWaiting ? 'is-waiting' : ''
        ].filter(Boolean).join(' ');
        const checkBtnHtml = `
          <button
            type="button"
            class="vcal-check-btn${task.completed ? ' is-checked' : ''}"
            data-vcal-check-task-id="${escapeHtml(task.id)}"
            aria-label="${task.completed ? '未完了に戻す' : '完了にする'}"
            aria-pressed="${task.completed ? 'true' : 'false'}"
          >${task.completed ? '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}</button>
        `;
        return `
          <div
            role="button"
            tabindex="0"
            class="${chipClasses}"
            data-vcal-task-id="${escapeHtml(task.id)}"
            style="background:${style.bg};border-color:${style.border};color:${style.text};"
            title="${escapeHtml(task.title)}"
          >
            ${checkBtnHtml}
            <span class="vcal-allday-title">${escapeHtml(task.title)}</span>
          </div>
        `;
      }).join('');

      return `
        <div class="${cellClasses}" data-vcal-allday-date="${escapeHtml(dateStr)}">
          ${chipsHtml}
        </div>
      `;
    }).join('');

    // 左端の時間軸（0〜23時）
    const timeAxisHtml = [];
    if (compactHours) {
      const earlyH = EARLY_END_HOUR * COMPACT_HOUR_HEIGHT;
      const lateTop = minutesToY(LATE_START_HOUR * 60, true);
      const lateH = (24 - LATE_START_HOUR) * COMPACT_HOUR_HEIGHT;
      timeAxisHtml.push(`<div class="vcal-axis-compact-zone" style="top:0;height:${earlyH}px;"></div>`);
      timeAxisHtml.push(`<div class="vcal-axis-compact-zone" style="top:${lateTop}px;height:${lateH}px;"></div>`);
    }
    const compactToggleIcon = compactHours
      ? '<svg width="12" height="14" viewBox="0 0 12 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="2.5 5 6 1.5 9.5 5"></polyline><polyline points="2.5 9 6 12.5 9.5 9"></polyline></svg>'
      : '<svg width="12" height="14" viewBox="0 0 12 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="2.5 1.8 6 5.2 9.5 1.8"></polyline><polyline points="2.5 12.2 6 8.8 9.5 12.2"></polyline></svg>';
    const compactToggleLabel = compactHours ? '早朝・深夜を展開' : '早朝・深夜を縮小';
    const earlyBtnTop = getCompactToggleBtnTop('early', compactHours);
    const lateBtnTop = getCompactToggleBtnTop('late', compactHours);
    timeAxisHtml.push(
      `<button type="button" class="vcal-compact-toggle-btn${compactHours ? ' is-compact' : ''}" data-vcal-toggle-compact="early" style="top:${earlyBtnTop}px;" title="${compactToggleLabel}" aria-label="${compactToggleLabel}" aria-pressed="${compactHours ? 'true' : 'false'}">${compactToggleIcon}</button>`
    );
    timeAxisHtml.push(
      `<button type="button" class="vcal-compact-toggle-btn${compactHours ? ' is-compact' : ''}" data-vcal-toggle-compact="late" style="top:${lateBtnTop}px;" title="${compactToggleLabel}" aria-label="${compactToggleLabel}" aria-pressed="${compactHours ? 'true' : 'false'}">${compactToggleIcon}</button>`
    );
    for (let h = 0; h < 24; h += 1) {
      const topPx = minutesToY(h * 60, compactHours);
      let label = '';
      if (h > 0) {
        if (!compactHours || (h >= EARLY_END_HOUR && h <= LATE_START_HOUR) || h === 2 || h === 4 || h === 22) {
          label = `${h}`;
        }
      }
      if (!label) continue;
      const isBoundary = compactHours && (h === EARLY_END_HOUR || h === LATE_START_HOUR);
      const isCompactTick = compactHours && (h < EARLY_END_HOUR || h > LATE_START_HOUR);
      const labelClass = [
        'vcal-time-label',
        isBoundary ? 'is-zone-boundary' : '',
        isCompactTick ? 'is-compact-tick' : ''
      ].filter(Boolean).join(' ');
      timeAxisHtml.push(`<div class="${labelClass}" style="top:${topPx}px;">${label}</div>`);
    }

    // 罫線（1時間ごと実線＋通常時間帯のみ30分点線）
    const hourLinesHtml = [];
    if (compactHours) {
      const earlyH = EARLY_END_HOUR * COMPACT_HOUR_HEIGHT;
      const lateTop = minutesToY(LATE_START_HOUR * 60, true);
      const lateH = (24 - LATE_START_HOUR) * COMPACT_HOUR_HEIGHT;
      hourLinesHtml.push(`<div class="vcal-compact-zone" style="top:0;height:${earlyH}px;"></div>`);
      hourLinesHtml.push(`<div class="vcal-compact-zone" style="top:${lateTop}px;height:${lateH}px;"></div>`);
    }
    for (let h = 0; h < 24; h += 1) {
      const topPx = minutesToY(h * 60, compactHours);
      const isCompactZone = compactHours && (h < EARLY_END_HOUR || h >= LATE_START_HOUR);
      const isBoundary = compactHours && (h === EARLY_END_HOUR || h === LATE_START_HOUR);
      if (h > 0) {
        const lineClass = [
          'vcal-hour-line',
          isCompactZone ? 'is-compact-hour' : '',
          isBoundary ? 'is-zone-boundary' : ''
        ].filter(Boolean).join(' ');
        hourLinesHtml.push(`<div class="${lineClass}" style="top:${topPx}px;"></div>`);
      }
      if (!isCompactZone) {
        hourLinesHtml.push(`<div class="vcal-halfhour-line" style="top:${topPx + HOUR_HEIGHT / 2}px;"></div>`);
      }
    }
    const hourLinesJoined = hourLinesHtml.join('');

    // 各日の時間グリッド列
    let hasToday = false;
    const nowTopPx = getCurrentTimeTopPx(compactHours);

    const dayColsHtml = dates.map((dateStr, index) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const isToday = dateStr === todayStr;
      if (isToday) hasToday = true;
      const gap = getWeekendGapFlags(index);

      const colClasses = [
        'vcal-day-col',
        isToday ? 'is-today' : '',
        (dow === 0 || dow === 6) ? 'is-weekend' : '',
        gap.before ? 'is-before-weekend-gap' : '',
        gap.after ? 'is-after-weekend-gap' : ''
      ].filter(Boolean).join(' ');

      const laidOut = layoutDayEvents(timedMap.get(dateStr) || []);
      const eventsHtml = laidOut.map((item) => {
        const { task, startMin, endMin, col, totalCols } = item;
        const topPx = minutesToY(startMin, compactHours);
        const bottomPx = minutesToY(endMin, compactHours);
        const rawHeightPx = bottomPx - topPx;
        const minHeightPx = getMinEventHeightPx(startMin, compactHours);
        const heightPx = Math.max(minHeightPx, rawHeightPx);
        const leftPct = (col / totalCols) * 100;
        const widthPct = (1 / totalCols) * 100;
        const style = callbacks.getTaskBlockStyle(task);
        const isResizeMode = activeResizeTaskId === task.id;

        const evClasses = [
          'vcal-event',
          task.completed ? 'is-completed' : '',
          task.isWaiting ? 'is-waiting' : '',
          heightPx < 34 ? 'is-compact' : '',
          heightPx < 22 ? 'is-tiny' : '',
          isResizeMode ? 'is-resize-mode' : ''
        ].filter(Boolean).join(' ');

        const timeLabel = task.startTime + (task.endTime ? `-${task.endTime}` : '');

        return `
          <div
            role="button"
            tabindex="0"
            class="${evClasses}"
            data-vcal-task-id="${escapeHtml(task.id)}"
            data-start-min="${startMin}"
            data-end-min="${endMin}"
            style="top:${topPx}px;height:${heightPx}px;left:calc(${leftPct}% + 1px);width:calc(${widthPct}% - 2px);background:${style.bg};border-color:${style.border};color:${style.text};"
            title="${escapeHtml(task.title)} (${escapeHtml(timeLabel)})"
          >
            <span class="vcal-resize-handle vcal-resize-handle-top" data-resize-edge="start" aria-hidden="true"></span>
            <button
              type="button"
              class="vcal-check-btn${task.completed ? ' is-checked' : ''}"
              data-vcal-check-task-id="${escapeHtml(task.id)}"
              aria-label="${task.completed ? '未完了に戻す' : '完了にする'}"
              aria-pressed="${task.completed ? 'true' : 'false'}"
            >${task.completed ? '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}</button>
            <div class="vcal-event-content">
              <span class="vcal-event-title">${escapeHtml(task.title)}</span>
              ${heightPx >= 36 ? `<span class="vcal-event-time">${escapeHtml(timeLabel)}</span>` : ''}
            </div>
            <span class="vcal-resize-handle vcal-resize-handle-bottom" data-resize-edge="end" aria-hidden="true"></span>
          </div>
        `;
      }).join('');

      const nowLineHtml = isToday
        ? `<div class="vcal-now-line" style="top:${nowTopPx}px;"></div>`
        : '';

      return `
        <div class="${colClasses}" data-vcal-date="${escapeHtml(dateStr)}">
          ${hourLinesJoined}
          ${eventsHtml}
          ${nowLineHtml}
        </div>
      `;
    }).join('');

    containerEl.innerHTML = `
      <div class="vcal-scroll-area${isFitWidth ? ' is-fit-width' : ''}" style="--cal-days:${dates.length};--vcal-hour-height:${HOUR_HEIGHT}px;--vcal-total-height:${totalHeight}px;">
        <div class="vcal-inner">
          <div class="vcal-sticky-top">
            <div class="vcal-header-row">
              <div class="vcal-corner-cell"></div>
              <div class="vcal-days-header-grid">${dayHeadersHtml}</div>
            </div>
            <div class="vcal-allday-row${isAllDayRowExpanded ? ' is-expanded' : ''}">
              ${hasOverflowAllDay
                ? `<button type="button" class="vcal-allday-label is-toggleable" aria-expanded="${isAllDayRowExpanded ? 'true' : 'false'}" aria-label="${isAllDayRowExpanded ? '終日タスクを折りたたむ' : '終日タスクをすべて表示'}"><span>終日</span><span class="vcal-allday-toggle-icon" aria-hidden="true">${isAllDayRowExpanded ? '▴' : '▾'}</span></button>`
                : '<div class="vcal-allday-label">終日</div>'}
              <div class="vcal-allday-grid">${allDayCellsHtml}</div>
            </div>
          </div>
          <div class="vcal-body">
            <div class="vcal-time-axis">${timeAxisHtml.join('')}</div>
            <div class="vcal-days-grid">${dayColsHtml}</div>
          </div>
        </div>
      </div>
    `;

    const scrollAreaEl = containerEl.querySelector('.vcal-scroll-area');
    const daysGridEl = containerEl.querySelector('.vcal-days-grid');
    const timeAxisEl = containerEl.querySelector('.vcal-time-axis');
    const stickyTopEl = containerEl.querySelector('.vcal-sticky-top');
    const dayColEls = Array.from(containerEl.querySelectorAll('.vcal-day-col'));
    const allDayCellEls = Array.from(containerEl.querySelectorAll('.vcal-allday-cell'));
    const allDayRowEl = containerEl.querySelector('.vcal-allday-row');
    const allDayToggleBtnEl = containerEl.querySelector('.vcal-allday-label.is-toggleable');
    let longPressState = null;

    const setAllDayExpandedUI = (expanded) => {
      isAllDayExpanded = Boolean(expanded);
      if (allDayRowEl) {
        allDayRowEl.classList.toggle('is-expanded', hasOverflowAllDay && isAllDayExpanded);
      }
      if (allDayToggleBtnEl) {
        allDayToggleBtnEl.setAttribute('aria-expanded', isAllDayExpanded ? 'true' : 'false');
        allDayToggleBtnEl.setAttribute(
          'aria-label',
          isAllDayExpanded ? '終日タスクを折りたたむ' : '終日タスクをすべて表示'
        );
        const iconEl = allDayToggleBtnEl.querySelector('.vcal-allday-toggle-icon');
        if (iconEl) iconEl.textContent = isAllDayExpanded ? '▴' : '▾';
      }
    };

    allDayToggleBtnEl?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (activeResizeTaskId) {
        clearResizeModeUI(containerEl);
        return;
      }
      setAllDayExpandedUI(!isAllDayExpanded);
    });

    containerEl.querySelectorAll('[data-vcal-toggle-compact]').forEach((btn) => {
      ['pointerdown', 'touchstart', 'touchend', 'touchcancel'].forEach((type) => {
        btn.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        if (typeof callbacks.onToggleCompactHours === 'function') {
          callbacks.onToggleCompactHours(btn.getAttribute('data-vcal-toggle-compact'));
        }
      });
    });
    let activeMoveDrag = null;
    let suppressNextClick = false;
    let suppressClearTimer = null;
    let suppressSwipeUntil = 0;

    const getStickyBottom = () => {
      if (stickyTopEl) return stickyTopEl.getBoundingClientRect().bottom;
      return scrollAreaEl ? scrollAreaEl.getBoundingClientRect().top : 0;
    };

    const cancelLongPress = () => {
      clearLongPressTimer();
      longPressState = null;
    };

    const armSuppressClick = () => {
      suppressNextClick = true;
      if (suppressClearTimer !== null) {
        clearTimeout(suppressClearTimer);
        suppressClearTimer = null;
      }
    };

    const scheduleSuppressClear = () => {
      if (suppressClearTimer !== null) clearTimeout(suppressClearTimer);
      suppressClearTimer = setTimeout(() => {
        suppressNextClick = false;
        suppressClearTimer = null;
      }, 300);
    };

    const consumeSuppressClick = () => {
      if (!suppressNextClick) return false;
      suppressNextClick = false;
      if (suppressClearTimer !== null) {
        clearTimeout(suppressClearTimer);
        suppressClearTimer = null;
      }
      return true;
    };

    const clearDropHighlights = () => {
      dayColEls.forEach((col) => col.classList.remove('is-drop-target'));
      allDayCellEls.forEach((cell) => cell.classList.remove('is-drop-target'));
    };

    const stopAutoScroll = (drag) => {
      if (drag.autoScrollRafId !== null) {
        cancelAnimationFrame(drag.autoScrollRafId);
        drag.autoScrollRafId = null;
      }
    };

    const cleanupMoveDrag = () => {
      if (!activeMoveDrag) return;
      const drag = activeMoveDrag;
      activeMoveDrag = null;
      if (persistentMoveDrag === drag) persistentMoveDrag = null;
      activeMoveCleanup = null;

      clearEdgePageTimer();
      stopAutoScroll(drag);
      document.removeEventListener('pointermove', drag.onPointerMove);
      document.removeEventListener('pointerup', drag.onPointerUp);
      document.removeEventListener('pointercancel', drag.onPointerCancel);

      if (drag.captureEl) {
        try { drag.captureEl.releasePointerCapture(drag.pointerId); } catch (_) {}
      }

      if (drag.eventEl) {
        drag.eventEl.classList.remove('is-move-ready', 'is-move-origin');
      }
      scrollAreaEl?.classList.remove('is-event-dragging');
      if (drag.ghostEl) drag.ghostEl.remove();
      if (drag.allDayGhostEl) drag.allDayGhostEl.remove();
      if (drag.axisTimeEl) drag.axisTimeEl.remove();
      clearDropHighlights();
    };

    const findTargetCol = (clientX) => {
      if (dayColEls.length === 0) return null;
      for (let i = 0; i < dayColEls.length; i += 1) {
        const rect = dayColEls[i].getBoundingClientRect();
        if (clientX >= rect.left && clientX <= rect.right) {
          return { colEl: dayColEls[i], colIndex: i, rect };
        }
      }
      const firstRect = dayColEls[0].getBoundingClientRect();
      if (clientX < firstRect.left) {
        return { colEl: dayColEls[0], colIndex: 0, rect: firstRect };
      }
      const lastIdx = dayColEls.length - 1;
      return { colEl: dayColEls[lastIdx], colIndex: lastIdx, rect: dayColEls[lastIdx].getBoundingClientRect() };
    };

    const ensureGhostEl = (drag) => {
      if (drag.ghostEl || !daysGridEl) return;
      const ghost = document.createElement('div');
      ghost.className = 'vcal-event-ghost';
      ghost.style.background = drag.styleBg;
      ghost.style.borderColor = drag.styleBorder;
      ghost.style.color = drag.styleColor;
      if (drag.isWaiting) ghost.classList.add('is-waiting');
      if (drag.isCompleted) ghost.classList.add('is-completed');

      const titleClone = document.createElement('span');
      titleClone.className = 'vcal-event-title';
      titleClone.textContent = drag.title;
      ghost.appendChild(titleClone);

      const timeSpan = document.createElement('span');
      timeSpan.className = 'vcal-event-time';
      ghost.appendChild(timeSpan);

      const badge = document.createElement('span');
      badge.className = 'vcal-resize-badge';
      ghost.appendChild(badge);

      daysGridEl.appendChild(ghost);
      drag.ghostEl = ghost;
      drag.ghostTimeEl = timeSpan;
      drag.ghostBadgeEl = badge;
    };

    const ensureAxisTimeEl = (drag) => {
      if (drag.axisTimeEl || !timeAxisEl) return;
      const label = document.createElement('div');
      label.className = 'vcal-axis-drag-time';
      timeAxisEl.appendChild(label);
      drag.axisTimeEl = label;
    };

    const ensureAllDayGhostEl = (drag) => {
      if (drag.allDayGhostEl) return;
      const ghost = document.createElement('div');
      ghost.className = 'vcal-allday-drag-ghost';
      if (drag.isWaiting) ghost.classList.add('is-waiting');
      if (drag.isCompleted) ghost.classList.add('is-completed');
      ghost.style.position = 'fixed';
      ghost.style.zIndex = '9999';
      ghost.style.pointerEvents = 'none';
      ghost.style.boxSizing = 'border-box';
      ghost.style.padding = '3px 6px';
      ghost.style.borderRadius = '6px';
      ghost.style.borderWidth = '1px';
      ghost.style.borderStyle = 'solid';
      ghost.style.fontSize = '11px';
      ghost.style.fontWeight = '600';
      ghost.style.lineHeight = '1.2';
      ghost.style.overflow = 'visible';
      ghost.style.boxShadow = '0 6px 16px rgba(15, 23, 42, 0.22)';
      ghost.style.opacity = '0.96';
      ghost.style.background = drag.styleBg;
      ghost.style.borderColor = drag.styleBorder;
      ghost.style.color = drag.styleColor;

      const labelSpan = document.createElement('span');
      labelSpan.textContent = drag.title;
      labelSpan.style.display = 'block';
      labelSpan.style.overflow = 'hidden';
      labelSpan.style.textOverflow = 'ellipsis';
      labelSpan.style.whiteSpace = 'nowrap';
      ghost.appendChild(labelSpan);

      const badge = document.createElement('span');
      badge.className = 'vcal-allday-drag-badge';
      badge.style.position = 'absolute';
      badge.style.padding = '2px 6px';
      badge.style.borderRadius = '999px';
      badge.style.background = '#1e293b';
      badge.style.color = '#ffffff';
      badge.style.fontSize = '10px';
      badge.style.fontWeight = '700';
      badge.style.lineHeight = '1.2';
      badge.style.whiteSpace = 'nowrap';
      badge.style.boxShadow = '0 2px 6px rgba(15, 23, 42, 0.25)';
      ghost.appendChild(badge);

      document.body.appendChild(ghost);
      drag.allDayGhostEl = ghost;
      drag.allDayGhostBadgeEl = badge;
    };

    const updateMovePosition = (drag, clientX, clientY) => {
      const found = findTargetCol(clientX);
      if (!found) return;
      const { colEl, colIndex, rect } = found;
      const targetDate = colEl.getAttribute('data-vcal-date');
      if (!targetDate) return;

      const stickyBottom = getStickyBottom();
      if (clientY <= stickyBottom) {
        const targetAllDayCell = allDayCellEls.find(
          (cell) => cell.getAttribute('data-vcal-allday-date') === targetDate
        ) || allDayCellEls[colIndex];
        if (!targetAllDayCell) return;

        drag.curMode = 'allday';
        drag.curDate = targetDate;

        clearDropHighlights();
        targetAllDayCell.classList.add('is-drop-target');
        if (drag.ghostEl) drag.ghostEl.style.display = 'none';
        if (drag.axisTimeEl) drag.axisTimeEl.style.display = 'none';

        ensureAllDayGhostEl(drag);
        const cellRect = targetAllDayCell.getBoundingClientRect();
        const ghostWidth = Math.max(40, cellRect.width - 4);
        const ghostLeft = Math.max(2, Math.min(window.innerWidth - ghostWidth - 2, cellRect.left + 2));
        const ghostTop = cellRect.top + 3;

        drag.allDayGhostEl.style.display = '';
        drag.allDayGhostEl.style.left = `${ghostLeft}px`;
        drag.allDayGhostEl.style.top = `${ghostTop}px`;
        drag.allDayGhostEl.style.width = `${ghostWidth}px`;

        if (drag.allDayGhostBadgeEl) {
          const badgeText = targetDate !== drag.origDate
            ? `${formatShortDayLabel(targetDate)} 終日`
            : '終日';
          drag.allDayGhostBadgeEl.textContent = badgeText;
          drag.allDayGhostBadgeEl.style.top = ghostTop < 28 ? 'calc(100% + 4px)' : '-22px';
          if (colIndex === 0) {
            drag.allDayGhostBadgeEl.style.left = '0';
            drag.allDayGhostBadgeEl.style.right = 'auto';
            drag.allDayGhostBadgeEl.style.transform = 'none';
          } else if (colIndex === dayColEls.length - 1) {
            drag.allDayGhostBadgeEl.style.left = 'auto';
            drag.allDayGhostBadgeEl.style.right = '0';
            drag.allDayGhostBadgeEl.style.transform = 'none';
          } else {
            drag.allDayGhostBadgeEl.style.left = '50%';
            drag.allDayGhostBadgeEl.style.right = 'auto';
            drag.allDayGhostBadgeEl.style.transform = 'translateX(-50%)';
          }
        }
        return;
      }

      drag.curMode = 'timed';
      if (!drag.allowUpAutoScroll && clientY > stickyBottom + AUTO_SCROLL_EDGE_Y) {
        drag.allowUpAutoScroll = true;
      }
      if (drag.allDayGhostEl) drag.allDayGhostEl.style.display = 'none';

      const newTopPx = clientY - drag.pointerOffsetY - rect.top;
      const rawStart = yToMinutes(newTopPx, compactHours);
      const snappedStart = Math.round(rawStart / RESIZE_STEP_MIN) * RESIZE_STEP_MIN;
      const maxStart = Math.max(
        0,
        Math.floor((TOTAL_MINUTES - drag.durationMin) / RESIZE_STEP_MIN) * RESIZE_STEP_MIN
      );
      const curStart = Math.max(0, Math.min(maxStart, snappedStart));
      const curEnd = Math.min(TOTAL_MINUTES, curStart + drag.durationMin);

      drag.curDate = targetDate;
      drag.curStart = curStart;
      drag.curEnd = curEnd;

      clearDropHighlights();
      colEl.classList.add('is-drop-target');

      ensureGhostEl(drag);
      if (!drag.ghostEl) return;
      drag.ghostEl.style.display = '';

      const topPx = minutesToY(curStart, compactHours);
      const bottomPx = minutesToY(curEnd, compactHours);
      const heightPx = Math.max(getMinEventHeightPx(curStart, compactHours), bottomPx - topPx);

      drag.ghostEl.style.top = `${topPx}px`;
      drag.ghostEl.style.height = `${heightPx}px`;
      drag.ghostEl.style.left = `${colEl.offsetLeft + 1}px`;
      drag.ghostEl.style.width = `${Math.max(0, colEl.offsetWidth - 2)}px`;
      drag.ghostEl.classList.toggle('is-compact', heightPx < 34);
      drag.ghostEl.classList.toggle('is-tiny', heightPx < 22);

      const timeText = `${formatResizeTime(curStart)}-${formatResizeTime(curEnd)}`;
      if (drag.ghostTimeEl) {
        drag.ghostTimeEl.style.display = heightPx >= 36 ? '' : 'none';
        drag.ghostTimeEl.textContent = timeText;
      }
      if (drag.ghostBadgeEl) {
        drag.ghostBadgeEl.style.display = 'none';
      }
      ensureAxisTimeEl(drag);
      if (drag.axisTimeEl) {
        drag.axisTimeEl.style.display = '';
        drag.axisTimeEl.style.top = `${topPx}px`;
        drag.axisTimeEl.textContent = formatAxisTime(curStart);
      }
    };

    const getEdgePageDirection = (drag) => {
      if (!scrollAreaEl) return 0;
      const scrollRect = scrollAreaEl.getBoundingClientRect();
      const leftEdge = scrollRect.left + 32;
      const canScrollHoriz = scrollAreaEl.scrollWidth > scrollAreaEl.clientWidth + 1;

      if (drag.lastClientX < leftEdge + AUTO_SCROLL_EDGE_X) {
        if (!canScrollHoriz || scrollAreaEl.scrollLeft <= 1) {
          return -1;
        }
        return 0;
      }
      if (drag.lastClientX > scrollRect.right - AUTO_SCROLL_EDGE_X) {
        if (!canScrollHoriz || scrollAreaEl.scrollLeft >= scrollAreaEl.scrollWidth - scrollAreaEl.clientWidth - 1) {
          return 1;
        }
        return 0;
      }
      return 0;
    };

    const scheduleEdgePageShift = (drag) => {
      if (activeMoveDrag !== drag || !drag.hasMoved || typeof callbacks.onEdgePageShift !== 'function') {
        clearEdgePageTimer();
        return;
      }
      const dir = getEdgePageDirection(drag);
      if (dir === 0) {
        clearEdgePageTimer();
        return;
      }
      if (edgePageTimer !== null && edgePageDirection === dir) {
        return;
      }
      clearEdgePageTimer();
      edgePageDirection = dir;
      const cooldownRemain = Math.max(0, edgePageCooldownUntil - Date.now());
      const delay = Math.max(EDGE_PAGE_HOLD_MS, cooldownRemain);
      edgePageTimer = setTimeout(() => {
        edgePageTimer = null;
        edgePageDirection = 0;
        if (persistentMoveDrag !== drag || !drag.hasMoved) return;
        if (getEdgePageDirection(drag) !== dir) return;

        edgePageCooldownUntil = Date.now() + EDGE_PAGE_COOLDOWN_MS;
        isEdgePageRendering = true;
        try {
          callbacks.onEdgePageShift(dir);
        } finally {
          isEdgePageRendering = false;
        }
      }, delay);
    };

    const stepAutoScroll = (drag) => {
      if (activeMoveDrag !== drag || !drag.hasMoved || !scrollAreaEl) {
        stopAutoScroll(drag);
        return;
      }
      const scrollRect = scrollAreaEl.getBoundingClientRect();
      const stickyBottom = getStickyBottom();
      const leftEdge = scrollRect.left + 32;

      let scrollDy = 0;
      let scrollDx = 0;

      if (drag.curMode !== 'allday') {
        if (drag.allowUpAutoScroll && drag.lastClientY < stickyBottom + AUTO_SCROLL_EDGE_Y) {
          scrollDy = -AUTO_SCROLL_SPEED;
        } else if (drag.lastClientY > scrollRect.bottom - AUTO_SCROLL_EDGE_Y) {
          scrollDy = AUTO_SCROLL_SPEED;
        }
      }

      if (scrollAreaEl.scrollWidth > scrollAreaEl.clientWidth) {
        if (drag.lastClientX < leftEdge + AUTO_SCROLL_EDGE_X) {
          scrollDx = -AUTO_SCROLL_SPEED;
        } else if (drag.lastClientX > scrollRect.right - AUTO_SCROLL_EDGE_X) {
          scrollDx = AUTO_SCROLL_SPEED;
        }
      }

      if (scrollDy === 0 && scrollDx === 0) {
        stopAutoScroll(drag);
        scheduleEdgePageShift(drag);
        return;
      }

      const prevTop = scrollAreaEl.scrollTop;
      const prevLeft = scrollAreaEl.scrollLeft;
      if (scrollDy !== 0) scrollAreaEl.scrollTop += scrollDy;
      if (scrollDx !== 0) scrollAreaEl.scrollLeft += scrollDx;

      if (scrollAreaEl.scrollTop !== prevTop || scrollAreaEl.scrollLeft !== prevLeft) {
        clearEdgePageTimer();
        updateMovePosition(drag, drag.lastClientX, drag.lastClientY);
        drag.autoScrollRafId = requestAnimationFrame(() => stepAutoScroll(drag));
      } else {
        stopAutoScroll(drag);
        scheduleEdgePageShift(drag);
      }
    };

    const ensureAutoScroll = (drag) => {
      if (drag.autoScrollRafId === null && drag.hasMoved) {
        drag.autoScrollRafId = requestAnimationFrame(() => stepAutoScroll(drag));
      }
    };

    const attachMoveDragListeners = (drag) => {
      if (drag.onPointerMove) {
        document.removeEventListener('pointermove', drag.onPointerMove);
      }
      if (drag.onPointerUp) {
        document.removeEventListener('pointerup', drag.onPointerUp);
      }
      if (drag.onPointerCancel) {
        document.removeEventListener('pointercancel', drag.onPointerCancel);
      }

      drag.onPointerMove = (e) => {
        if (activeMoveDrag !== drag || e.pointerId !== drag.pointerId) return;
        e.preventDefault();
        e.stopPropagation();

        drag.lastClientX = e.clientX;
        drag.lastClientY = e.clientY;

        if (!drag.hasMoved) {
          const dx = Math.abs(e.clientX - drag.startClientX);
          const dy = Math.abs(e.clientY - drag.startClientY);
          if (dx < MOVE_DRAG_THRESHOLD && dy < MOVE_DRAG_THRESHOLD) return;
          drag.hasMoved = true;
          if (drag.eventEl) {
            drag.eventEl.classList.remove('is-move-ready');
            drag.eventEl.classList.add('is-move-origin');
          }
          if (drag.origIsAllDay && isAllDayExpanded) {
            setAllDayExpandedUI(false);
          }
          if (typeof callbacks.onMoveDragStart === 'function') {
            callbacks.onMoveDragStart(drag.taskId);
          }
        }

        updateMovePosition(drag, e.clientX, e.clientY);
        ensureAutoScroll(drag);
        scheduleEdgePageShift(drag);
      };

      const finishDrag = (e, shouldCommit) => {
        if (activeMoveDrag !== drag || e.pointerId !== drag.pointerId) return;
        e.stopPropagation();
        const taskId = drag.taskId;
        const origEventEl = drag.eventEl;
        const moved = drag.hasMoved;
        const origIsAllDayVal = drag.origIsAllDay;
        const origDateVal = drag.origDate;
        const origStartVal = drag.origStart;
        const origEndVal = drag.origEnd;
        const curModeVal = drag.curMode;
        const curDateVal = drag.curDate;
        const curStartVal = drag.curStart;
        const curEndVal = drag.curEnd;

        cleanupMoveDrag();
        suppressSwipeUntil = Date.now() + 350;
        scheduleSuppressClear();

        if (!shouldCommit) return;

        if (!moved) {
          if (!origIsAllDayVal && origEventEl) {
            clearResizeModeUI(containerEl);
            activeResizeTaskId = taskId;
            origEventEl.classList.add('is-resize-mode');
          }
          return;
        }

        if (typeof callbacks.onMoveTask !== 'function') return;

        if (curModeVal === 'allday') {
          const changed = !origIsAllDayVal || curDateVal !== origDateVal;
          if (changed) {
            callbacks.onMoveTask(taskId, {
              dueDate: curDateVal,
              isAllDay: true,
              startTime: null,
              endTime: null
            });
          }
          return;
        }

        const nextStartStr = formatResizeTime(curStartVal);
        const nextEndStr = formatResizeTime(curEndVal);
        const changed = origIsAllDayVal
          || curDateVal !== origDateVal
          || nextStartStr !== formatResizeTime(origStartVal)
          || nextEndStr !== formatResizeTime(origEndVal);

        if (changed) {
          callbacks.onMoveTask(taskId, {
            dueDate: curDateVal,
            isAllDay: false,
            startTime: nextStartStr,
            endTime: nextEndStr
          });
        }
      };

      drag.onPointerUp = (e) => finishDrag(e, true);
      drag.onPointerCancel = (e) => finishDrag(e, false);

      activeMoveDrag = drag;
      persistentMoveDrag = drag;
      activeMoveCleanup = cleanupMoveDrag;

      document.addEventListener('pointermove', drag.onPointerMove, { passive: false });
      document.addEventListener('pointerup', drag.onPointerUp);
      document.addEventListener('pointercancel', drag.onPointerCancel);
    };

    const startMoveDrag = (eventEl, taskId, pressInfo, isAllDay = false) => {
      const origIsAllDay = Boolean(isAllDay);
      const origDate = origIsAllDay
        ? eventEl.closest('[data-vcal-allday-date]')?.getAttribute('data-vcal-allday-date')
        : eventEl.closest('[data-vcal-date]')?.getAttribute('data-vcal-date');
      if (!origDate) return false;

      let origStart = null;
      let origEnd = null;
      let durationMin = 60;
      let pointerOffsetY = 0;

      if (!origIsAllDay) {
        origStart = Number(eventEl.getAttribute('data-start-min'));
        origEnd = Number(eventEl.getAttribute('data-end-min'));
        if (!Number.isFinite(origStart) || !Number.isFinite(origEnd)) return false;
        const eventRect = eventEl.getBoundingClientRect();
        durationMin = Math.max(1, origEnd - origStart);
        pointerOffsetY = Math.max(0, Math.min(eventRect.height, pressInfo.lastY - eventRect.top));
      }

      const titleEl = eventEl.querySelector('.vcal-event-title, .vcal-allday-title');
      const taskTitle = titleEl ? titleEl.textContent : (eventEl.textContent || '').trim();

      const drag = {
        taskId,
        title: taskTitle,
        pointerId: pressInfo.pointerId,
        captureEl: containerEl,
        eventEl,
        styleBg: eventEl.style.background,
        styleBorder: eventEl.style.borderColor,
        styleColor: eventEl.style.color,
        isWaiting: eventEl.classList.contains('is-waiting'),
        isCompleted: eventEl.classList.contains('is-completed'),
        origIsAllDay,
        origDate,
        origStart,
        origEnd,
        curMode: origIsAllDay ? 'allday' : 'timed',
        curDate: origDate,
        curStart: origStart,
        curEnd: origEnd,
        durationMin,
        startClientX: pressInfo.lastX,
        startClientY: pressInfo.lastY,
        lastClientX: pressInfo.lastX,
        lastClientY: pressInfo.lastY,
        pointerOffsetY,
        hasMoved: false,
        ghostEl: null,
        ghostTimeEl: null,
        ghostBadgeEl: null,
        axisTimeEl: null,
        allDayGhostEl: null,
        allDayGhostBadgeEl: null,
        autoScrollRafId: null,
        allowUpAutoScroll: !origIsAllDay,
        onPointerMove: null,
        onPointerUp: null,
        onPointerCancel: null
      };

      edgePageCooldownUntil = 0;
      eventEl.classList.add('is-move-ready');
      scrollAreaEl?.classList.add('is-event-dragging');
      try { containerEl.setPointerCapture(drag.pointerId); } catch (_) {}

      attachMoveDragListeners(drag);
      return true;
    };

    // エッジ遷移による再描画時は進行中のドラッグを新しいDOMへ引き継ぐ
    if (isEdgePageRendering && persistentMoveDrag) {
      const drag = persistentMoveDrag;
      stopAutoScroll(drag);
      drag.ghostEl = null;
      drag.ghostTimeEl = null;
      drag.ghostBadgeEl = null;
      drag.axisTimeEl = null;

      // updateMovePosition で rect.top が 0:00 基準にならないよう、先にスクロール位置を同期復元する
      if (scrollAreaEl) {
        const edgeTargetTop = hasSavedScroll && savedScrollTop !== null
          ? savedScrollTop
          : minutesToY(7 * 60, compactHours);
        const edgeTargetLeft = isFitWidth
          ? 0
          : (hasSavedScroll && savedScrollLeft !== null ? savedScrollLeft : 0);
        isRestoringScroll = true;
        scrollAreaEl.scrollTop = edgeTargetTop;
        scrollAreaEl.scrollLeft = edgeTargetLeft;
        scrollAreaEl.dataset.vcalReady = '1';
        isRestoringScroll = false;
      }

      const selector = drag.origIsAllDay
        ? `.vcal-allday-chip[data-vcal-task-id="${CSS.escape(drag.taskId)}"]`
        : `.vcal-event[data-vcal-task-id="${CSS.escape(drag.taskId)}"]`;
      drag.eventEl = containerEl.querySelector(selector);
      if (drag.eventEl) {
        drag.eventEl.classList.add(drag.hasMoved ? 'is-move-origin' : 'is-move-ready');
      }

      scrollAreaEl?.classList.add('is-event-dragging');
      attachMoveDragListeners(drag);
      if (drag.hasMoved) {
        updateMovePosition(drag, drag.lastClientX, drag.lastClientY);
        ensureAutoScroll(drag);
        scheduleEdgePageShift(drag);
      }
    }

    scrollAreaEl?.addEventListener('scroll', cancelLongPress, { passive: true });

    // 終日チップのタップ・長押しドラッグ移動（下部へドロップで1時間予定化）
    containerEl.querySelectorAll('.vcal-allday-chip').forEach((btn) => {
      const taskId = btn.getAttribute('data-vcal-task-id');
      if (!taskId) return;

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
      });

      btn.addEventListener('touchstart', (e) => {
        if (activeMoveDrag && activeMoveDrag.taskId === taskId) {
          e.stopPropagation();
        }
      }, { passive: true });

      btn.addEventListener('touchmove', (e) => {
        if (activeMoveDrag && activeMoveDrag.taskId === taskId) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, { passive: false });

      ['touchend', 'touchcancel'].forEach((type) => {
        btn.addEventListener(type, (e) => {
          if ((activeMoveDrag && activeMoveDrag.taskId === taskId)
            || Date.now() < suppressSwipeUntil) {
            e.stopPropagation();
          }
        }, { passive: true });
      });

      btn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('.vcal-check-btn')) return;
        cancelLongPress();
        if (activeMoveDrag) cleanupMoveDrag();
        longPressState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY
        };

        activeLongPressTimer = setTimeout(() => {
          const pressInfo = longPressState;
          activeLongPressTimer = null;
          longPressState = null;
          if (!pressInfo) return;

          clearResizeModeUI(containerEl);
          armSuppressClick();
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(25);
          }
          startMoveDrag(btn, taskId, pressInfo, true);
        }, LONG_PRESS_MS);
      });

      btn.addEventListener('pointermove', (e) => {
        if (!longPressState || e.pointerId !== longPressState.pointerId) return;
        longPressState.lastX = e.clientX;
        longPressState.lastY = e.clientY;
        const dx = Math.abs(e.clientX - longPressState.startX);
        const dy = Math.abs(e.clientY - longPressState.startY);
        if (dx > LONG_PRESS_MOVE_LIMIT || dy > LONG_PRESS_MOVE_LIMIT) {
          cancelLongPress();
        }
      });

      const finishAllDayLongPress = (e) => {
        if (longPressState && e.pointerId === longPressState.pointerId) {
          cancelLongPress();
        }
        if (suppressNextClick && !activeMoveDrag) {
          scheduleSuppressClear();
        }
      };

      btn.addEventListener('pointerup', finishAllDayLongPress);
      btn.addEventListener('pointercancel', finishAllDayLongPress);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.target.closest('.vcal-check-btn')) return;
        if (activeMoveDrag) return;
        if (consumeSuppressClick()) return;
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        callbacks.onSelectTask(taskId);
      });

      btn.addEventListener('keydown', (e) => {
        if (e.target !== btn) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (activeResizeTaskId) {
            clearResizeModeUI(containerEl);
            return;
          }
          callbacks.onSelectTask(taskId);
        }
      });
    });

    // 時間指定タスクのタップ・長押し伸縮モード・上下ハンドルドラッグ
    containerEl.querySelectorAll('.vcal-event').forEach((eventEl) => {
      const taskId = eventEl.getAttribute('data-vcal-task-id');
      if (!taskId) return;

      eventEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
      });

      // 伸縮モード中・長押し移動モード中のカード上でのスクロールや横スワイプ（日付移動）を防ぐ
      eventEl.addEventListener('touchstart', (e) => {
        if (activeResizeTaskId === taskId || (activeMoveDrag && activeMoveDrag.taskId === taskId)) {
          e.stopPropagation();
        }
      }, { passive: true });

      eventEl.addEventListener('touchmove', (e) => {
        if (activeResizeTaskId === taskId) {
          e.stopPropagation();
          return;
        }
        if (activeMoveDrag && activeMoveDrag.taskId === taskId) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, { passive: false });

      ['touchend', 'touchcancel'].forEach((type) => {
        eventEl.addEventListener(type, (e) => {
          if (activeResizeTaskId === taskId
            || (activeMoveDrag && activeMoveDrag.taskId === taskId)
            || Date.now() < suppressSwipeUntil) {
            e.stopPropagation();
          }
        }, { passive: true });
      });

      eventEl.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('.vcal-resize-handle, .vcal-check-btn')) return;
        if (activeResizeTaskId === taskId) return;

        cancelLongPress();
        if (activeMoveDrag) cleanupMoveDrag();
        longPressState = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY
        };

        activeLongPressTimer = setTimeout(() => {
          const pressInfo = longPressState;
          activeLongPressTimer = null;
          longPressState = null;
          if (!pressInfo) return;

          clearResizeModeUI(containerEl);
          armSuppressClick();
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(25);
          }
          const started = startMoveDrag(eventEl, taskId, pressInfo);
          if (!started) {
            activeResizeTaskId = taskId;
            eventEl.classList.add('is-resize-mode');
          }
        }, LONG_PRESS_MS);
      });

      eventEl.addEventListener('pointermove', (e) => {
        if (!longPressState || e.pointerId !== longPressState.pointerId) return;
        longPressState.lastX = e.clientX;
        longPressState.lastY = e.clientY;
        const dx = Math.abs(e.clientX - longPressState.startX);
        const dy = Math.abs(e.clientY - longPressState.startY);
        if (dx > LONG_PRESS_MOVE_LIMIT || dy > LONG_PRESS_MOVE_LIMIT) {
          cancelLongPress();
        }
      });

      const finishLongPressPointer = (e) => {
        if (longPressState && e.pointerId === longPressState.pointerId) {
          cancelLongPress();
        }
        if (suppressNextClick && !activeMoveDrag) {
          scheduleSuppressClear();
        }
      };

      eventEl.addEventListener('pointerup', finishLongPressPointer);
      eventEl.addEventListener('pointercancel', finishLongPressPointer);

      eventEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.target.closest('.vcal-resize-handle, .vcal-check-btn')) return;
        if (activeMoveDrag) return;
        if (consumeSuppressClick()) return;
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        callbacks.onSelectTask(taskId);
      });

      eventEl.addEventListener('keydown', (e) => {
        if (e.target !== eventEl) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (activeResizeTaskId) {
            clearResizeModeUI(containerEl);
            return;
          }
          callbacks.onSelectTask(taskId);
        } else if (e.key === 'Escape' && activeResizeTaskId) {
          clearResizeModeUI(containerEl);
        }
      });

      eventEl.querySelectorAll('.vcal-resize-handle').forEach((handleEl) => {
        const edge = handleEl.getAttribute('data-resize-edge');

        handleEl.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
        });

        handleEl.addEventListener('touchstart', (e) => {
          e.stopPropagation();
        }, { passive: true });

        handleEl.addEventListener('touchmove', (e) => {
          e.preventDefault();
          e.stopPropagation();
        }, { passive: false });

        handleEl.addEventListener('touchend', (e) => {
          e.stopPropagation();
        }, { passive: true });

        handleEl.addEventListener('touchcancel', (e) => {
          e.stopPropagation();
        }, { passive: true });

        let dragState = null;

        const applyVisualRange = (sMin, eMin, badgeEl) => {
          const nextTop = minutesToY(sMin, compactHours);
          const nextBottom = minutesToY(eMin, compactHours);
          const nextHeight = Math.max(getMinEventHeightPx(sMin, compactHours), nextBottom - nextTop);
          eventEl.style.top = `${nextTop}px`;
          eventEl.style.height = `${nextHeight}px`;
          eventEl.classList.toggle('is-compact', nextHeight < 34);
          eventEl.classList.toggle('is-tiny', nextHeight < 22);
          const timeText = `${formatResizeTime(sMin)}-${formatResizeTime(eMin)}`;
          const timeEl = eventEl.querySelector('.vcal-event-time');
          if (timeEl) timeEl.textContent = timeText;
          if (badgeEl) {
            badgeEl.textContent = timeText;
            badgeEl.classList.toggle('is-badge-bottom', nextTop < 28);
          }
        };

        handleEl.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (activeResizeTaskId !== taskId) return;
          e.preventDefault();
          e.stopPropagation();
          cancelLongPress();

          const origStart = Number(eventEl.getAttribute('data-start-min'));
          const origEnd = Number(eventEl.getAttribute('data-end-min'));
          if (!Number.isFinite(origStart) || !Number.isFinite(origEnd)) return;

          const badgeEl = document.createElement('span');
          badgeEl.className = 'vcal-resize-badge';
          eventEl.appendChild(badgeEl);
          eventEl.classList.add('is-resizing');

          dragState = {
            pointerId: e.pointerId,
            startClientY: e.clientY,
            origStart,
            origEnd,
            curStart: origStart,
            curEnd: origEnd,
            startTopPx: minutesToY(origStart, compactHours),
            startBottomPx: minutesToY(origEnd, compactHours),
            badgeEl
          };

          applyVisualRange(origStart, origEnd, badgeEl);
          try { handleEl.setPointerCapture(e.pointerId); } catch (_) {}
        });

        handleEl.addEventListener('pointermove', (e) => {
          if (!dragState || e.pointerId !== dragState.pointerId) return;
          e.preventDefault();
          e.stopPropagation();

          const deltaY = e.clientY - dragState.startClientY;
          if (edge === 'start') {
            const rawMin = yToMinutes(dragState.startTopPx + deltaY, compactHours);
            const snapped = Math.round(rawMin / RESIZE_STEP_MIN) * RESIZE_STEP_MIN;
            const maxStart = Math.max(0, dragState.origEnd - RESIZE_STEP_MIN);
            dragState.curStart = Math.max(0, Math.min(maxStart, snapped));
          } else {
            const rawMin = yToMinutes(dragState.startBottomPx + deltaY, compactHours);
            const snapped = Math.round(rawMin / RESIZE_STEP_MIN) * RESIZE_STEP_MIN;
            const minEnd = Math.min(TOTAL_MINUTES, dragState.origStart + RESIZE_STEP_MIN);
            dragState.curEnd = Math.max(minEnd, Math.min(TOTAL_MINUTES, snapped));
          }

          applyVisualRange(dragState.curStart, dragState.curEnd, dragState.badgeEl);
        });

        const endDrag = (e, shouldCommit) => {
          if (!dragState || e.pointerId !== dragState.pointerId) return;
          e.stopPropagation();
          try { handleEl.releasePointerCapture(e.pointerId); } catch (_) {}

          const finished = dragState;
          dragState = null;
          finished.badgeEl.remove();
          eventEl.classList.remove('is-resizing');

          const nextStartStr = formatResizeTime(finished.curStart);
          const nextEndStr = formatResizeTime(finished.curEnd);
          const changed = nextStartStr !== formatResizeTime(finished.origStart)
            || nextEndStr !== formatResizeTime(finished.origEnd);

          if (shouldCommit && changed) {
            eventEl.setAttribute('data-start-min', String(finished.curStart));
            eventEl.setAttribute('data-end-min', String(finished.curEnd));
            clearResizeModeUI(containerEl);
            if (typeof callbacks.onResizeTask === 'function') {
              callbacks.onResizeTask(taskId, {
                startTime: nextStartStr,
                endTime: nextEndStr
              });
            }
          } else {
            applyVisualRange(finished.origStart, finished.origEnd, null);
          }
        };

        handleEl.addEventListener('pointerup', (e) => endDrag(e, true));
        handleEl.addEventListener('pointercancel', (e) => endDrag(e, false));
      });
    });

    // 終日チップ・時間指定カード左端の完了チェックボタン
    containerEl.querySelectorAll('.vcal-check-btn').forEach((checkBtn) => {
      const taskId = checkBtn.getAttribute('data-vcal-check-task-id');
      if (!taskId) return;

      checkBtn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        cancelLongPress();
      });

      ['touchstart', 'touchend', 'touchcancel'].forEach((type) => {
        checkBtn.addEventListener(type, (e) => {
          e.stopPropagation();
        }, { passive: true });
      });

      checkBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activeMoveDrag) return;
        if (consumeSuppressClick()) return;
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        if (typeof callbacks.onToggleComplete === 'function') {
          callbacks.onToggleComplete(taskId);
        }
      });
    });

    // 終日の空き枠タップ → 終日タスク新規作成（伸縮モード中は解除のみ）
    containerEl.querySelectorAll('[data-vcal-allday-date]').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('[data-vcal-task-id]')) return;
        if (consumeSuppressClick()) return;
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        const dueDate = cell.getAttribute('data-vcal-allday-date');
        if (dueDate) callbacks.onSelectEmptySlot({ dueDate });
      });
    });

    // 時間グリッドの空き枠タップ / 長押しスライドで所要時間を伸縮して新規作成
    let activeCreateDrag = null;

    const stopCreateAutoScroll = (drag) => {
      if (drag.autoScrollRafId !== null) {
        cancelAnimationFrame(drag.autoScrollRafId);
        drag.autoScrollRafId = null;
      }
    };

    const cleanupCreateDrag = () => {
      if (!activeCreateDrag) return;
      const drag = activeCreateDrag;
      activeCreateDrag = null;
      activeCreateCleanup = null;

      stopCreateAutoScroll(drag);
      document.removeEventListener('pointermove', drag.onPointerMove);
      document.removeEventListener('pointerup', drag.onPointerUp);
      document.removeEventListener('pointercancel', drag.onPointerCancel);

      try { drag.colEl.releasePointerCapture(drag.pointerId); } catch (_) {}

      drag.colEl.style.userSelect = '';
      drag.colEl.style.webkitUserSelect = '';
      scrollAreaEl?.classList.remove('is-event-dragging');
      if (drag.ghostEl) drag.ghostEl.remove();
      if (drag.axisTimeEl) drag.axisTimeEl.remove();
    };

    const updateCreatePosition = (drag, clientY) => {
      const colRect = drag.colEl.getBoundingClientRect();
      if (colRect.height <= 0) return;

      const pointerMin = yToMinutes(clientY - colRect.top, compactHours);
      const deltaMin = pointerMin - drag.startPointerMin;
      const rawEnd = drag.anchorEndMin + deltaMin;
      const snappedEnd = Math.round(rawEnd / RESIZE_STEP_MIN) * RESIZE_STEP_MIN;
      const minEnd = Math.min(TOTAL_MINUTES, drag.anchorStartMin + RESIZE_STEP_MIN);
      const curEnd = Math.max(minEnd, Math.min(TOTAL_MINUTES, snappedEnd));

      drag.curEnd = curEnd;

      if (!drag.ghostEl) return;
      const topPx = minutesToY(drag.anchorStartMin, compactHours);
      const bottomPx = minutesToY(curEnd, compactHours);
      const heightPx = Math.max(getMinEventHeightPx(drag.anchorStartMin, compactHours), bottomPx - topPx);

      drag.ghostEl.style.top = `${topPx}px`;
      drag.ghostEl.style.height = `${heightPx}px`;
      drag.ghostEl.style.left = `${drag.colEl.offsetLeft + 1}px`;
      drag.ghostEl.style.width = `${Math.max(0, drag.colEl.offsetWidth - 2)}px`;

      const startStr = formatResizeTime(drag.anchorStartMin);
      const endStr = formatResizeTime(curEnd);
      const durStr = formatCreateDuration(drag.anchorStartMin, curEnd);
      const rangeText = durStr ? `${startStr}-${endStr} (${durStr})` : `${startStr}-${endStr}`;

      if (drag.ghostTitleEl) {
        drag.ghostTitleEl.style.display = heightPx >= 24 ? '' : 'none';
      }
      if (drag.ghostBadgeEl) {
        drag.ghostBadgeEl.textContent = rangeText;
        const showBelow = (colRect.top + topPx) - getStickyBottom() < 28;
        drag.ghostBadgeEl.style.top = showBelow ? 'calc(100% + 4px)' : '-24px';
        if (drag.colIndex === 0) {
          drag.ghostBadgeEl.style.left = '0';
          drag.ghostBadgeEl.style.right = 'auto';
          drag.ghostBadgeEl.style.transform = 'none';
        } else if (drag.colIndex === dayColEls.length - 1) {
          drag.ghostBadgeEl.style.left = 'auto';
          drag.ghostBadgeEl.style.right = '0';
          drag.ghostBadgeEl.style.transform = 'none';
        } else {
          drag.ghostBadgeEl.style.left = '50%';
          drag.ghostBadgeEl.style.right = 'auto';
          drag.ghostBadgeEl.style.transform = 'translateX(-50%)';
        }
      }
      if (drag.axisTimeEl) {
        drag.axisTimeEl.style.top = `${bottomPx}px`;
        drag.axisTimeEl.textContent = formatAxisTime(curEnd);
      }
    };

    const stepCreateAutoScroll = (drag) => {
      if (activeCreateDrag !== drag || !scrollAreaEl) {
        stopCreateAutoScroll(drag);
        return;
      }
      const scrollRect = scrollAreaEl.getBoundingClientRect();
      const stickyBottom = getStickyBottom();
      let scrollDy = 0;

      if (drag.lastClientY < stickyBottom + AUTO_SCROLL_EDGE_Y) {
        scrollDy = -AUTO_SCROLL_SPEED;
      } else if (drag.lastClientY > scrollRect.bottom - AUTO_SCROLL_EDGE_Y) {
        scrollDy = AUTO_SCROLL_SPEED;
      }

      if (scrollDy === 0) {
        stopCreateAutoScroll(drag);
        return;
      }

      const prevTop = scrollAreaEl.scrollTop;
      scrollAreaEl.scrollTop += scrollDy;

      if (scrollAreaEl.scrollTop !== prevTop) {
        updateCreatePosition(drag, drag.lastClientY);
        drag.autoScrollRafId = requestAnimationFrame(() => stepCreateAutoScroll(drag));
      } else {
        stopCreateAutoScroll(drag);
      }
    };

    const ensureCreateAutoScroll = (drag) => {
      if (drag.autoScrollRafId === null) {
        drag.autoScrollRafId = requestAnimationFrame(() => stepCreateAutoScroll(drag));
      }
    };

    const startCreateDrag = (colEl, colIndex, pressInfo) => {
      const dueDate = colEl.getAttribute('data-vcal-date');
      if (!dueDate) return false;
      const colRect = colEl.getBoundingClientRect();
      if (colRect.height <= 0) return false;

      if (typeof window.getSelection === 'function') {
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();
      }

      const startPointerMin = yToMinutes(pressInfo.startY - colRect.top, compactHours);
      const anchorStartMin = Math.max(0, Math.min(1410, Math.floor(startPointerMin / 30) * 30));
      const anchorEndMin = Math.min(TOTAL_MINUTES, anchorStartMin + 60);

      const ghost = document.createElement('div');
      ghost.className = 'vcal-create-ghost';
      ghost.style.position = 'absolute';
      ghost.style.zIndex = '15';
      ghost.style.boxSizing = 'border-box';
      ghost.style.padding = '3px 6px';
      ghost.style.borderRadius = '8px';
      ghost.style.border = '2px solid #4f46e5';
      ghost.style.background = 'rgba(79, 70, 229, 0.16)';
      ghost.style.color = '#3730a3';
      ghost.style.fontSize = '11px';
      ghost.style.fontWeight = '700';
      ghost.style.lineHeight = '1.25';
      ghost.style.pointerEvents = 'none';
      ghost.style.overflow = 'visible';
      ghost.style.boxShadow = '0 4px 12px rgba(79, 70, 229, 0.22)';

      const titleSpan = document.createElement('span');
      titleSpan.textContent = '新規タスク';
      titleSpan.style.display = 'block';
      titleSpan.style.overflow = 'hidden';
      titleSpan.style.textOverflow = 'ellipsis';
      titleSpan.style.whiteSpace = 'nowrap';
      ghost.appendChild(titleSpan);

      const badge = document.createElement('span');
      badge.style.position = 'absolute';
      badge.style.zIndex = '20';
      badge.style.padding = '2px 7px';
      badge.style.borderRadius = '999px';
      badge.style.background = '#1e293b';
      badge.style.color = '#ffffff';
      badge.style.fontSize = '10px';
      badge.style.fontWeight = '700';
      badge.style.lineHeight = '1.25';
      badge.style.whiteSpace = 'nowrap';
      badge.style.boxShadow = '0 2px 6px rgba(15, 23, 42, 0.28)';
      ghost.appendChild(badge);

      daysGridEl?.appendChild(ghost);

      let axisTimeEl = null;
      if (timeAxisEl) {
        axisTimeEl = document.createElement('div');
        axisTimeEl.className = 'vcal-axis-drag-time';
        timeAxisEl.appendChild(axisTimeEl);
      }

      const drag = {
        pointerId: pressInfo.pointerId,
        colEl,
        colIndex,
        dueDate,
        startPointerMin,
        anchorStartMin,
        anchorEndMin,
        curEnd: anchorEndMin,
        lastClientY: pressInfo.lastY,
        ghostEl: ghost,
        ghostTitleEl: titleSpan,
        ghostBadgeEl: badge,
        axisTimeEl,
        autoScrollRafId: null
      };

      drag.onPointerMove = (e) => {
        if (activeCreateDrag !== drag || e.pointerId !== drag.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        drag.lastClientY = e.clientY;
        updateCreatePosition(drag, e.clientY);
        ensureCreateAutoScroll(drag);
      };

      const finishCreateDrag = (e, shouldCommit) => {
        if (activeCreateDrag !== drag || e.pointerId !== drag.pointerId) return;
        e.stopPropagation();

        const targetDate = drag.dueDate;
        const startMinVal = drag.anchorStartMin;
        const endMinVal = drag.curEnd;

        cleanupCreateDrag();
        suppressSwipeUntil = Date.now() + 350;
        scheduleSuppressClear();

        if (!shouldCommit) return;

        clearPendingCreateOpenTimer();
        pendingCreateOpenTimer = setTimeout(() => {
          pendingCreateOpenTimer = null;
          if (!containerEl.isConnected || !containerEl.querySelector('.vcal-scroll-area')) return;
          callbacks.onSelectEmptySlot({
            dueDate: targetDate,
            startTime: formatResizeTime(startMinVal),
            endTime: formatResizeTime(endMinVal)
          });
        }, 80);
      };

      drag.onPointerUp = (e) => finishCreateDrag(e, true);
      drag.onPointerCancel = (e) => finishCreateDrag(e, false);

      activeCreateDrag = drag;
      activeCreateCleanup = cleanupCreateDrag;

      colEl.style.userSelect = 'none';
      colEl.style.webkitUserSelect = 'none';
      scrollAreaEl?.classList.add('is-event-dragging');
      try { colEl.setPointerCapture(drag.pointerId); } catch (_) {}

      updateCreatePosition(drag, pressInfo.startY);
      document.addEventListener('pointermove', drag.onPointerMove, { passive: false });
      document.addEventListener('pointerup', drag.onPointerUp);
      document.addEventListener('pointercancel', drag.onPointerCancel);
      return true;
    };

    containerEl.querySelectorAll('[data-vcal-date]').forEach((colEl, colIndex) => {
      colEl.addEventListener('contextmenu', (e) => {
        if (!e.target.closest('[data-vcal-task-id]')) {
          e.preventDefault();
        }
      });

      colEl.addEventListener('touchmove', (e) => {
        if (activeCreateDrag && activeCreateDrag.colEl === colEl) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, { passive: false });

      ['touchend', 'touchcancel'].forEach((type) => {
        colEl.addEventListener(type, (e) => {
          if ((activeCreateDrag && activeCreateDrag.colEl === colEl)
            || Date.now() < suppressSwipeUntil) {
            e.stopPropagation();
          }
        }, { passive: true });
      });

      colEl.addEventListener('pointerdown', (e) => {
        if (e.isPrimary === false) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('[data-vcal-task-id], .vcal-resize-handle, .vcal-check-btn')) return;
        if (activeResizeTaskId) return;

        const popoverEl = document.getElementById('sort-group-popover');
        if (popoverEl && !popoverEl.classList.contains('hidden')) return;

        cancelLongPress();
        if (activeMoveDrag) cleanupMoveDrag();
        if (activeCreateDrag) cleanupCreateDrag();

        longPressState = {
          kind: 'create',
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY
        };

        activeLongPressTimer = setTimeout(() => {
          const pressInfo = longPressState;
          activeLongPressTimer = null;
          longPressState = null;
          if (!pressInfo || pressInfo.kind !== 'create') return;

          clearResizeModeUI(containerEl);
          armSuppressClick();
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(25);
          }
          startCreateDrag(colEl, colIndex, pressInfo);
        }, LONG_PRESS_MS);
      });

      colEl.addEventListener('pointermove', (e) => {
        if (!longPressState || longPressState.kind !== 'create' || e.pointerId !== longPressState.pointerId) return;
        longPressState.lastX = e.clientX;
        longPressState.lastY = e.clientY;
        const dx = Math.abs(e.clientX - longPressState.startX);
        const dy = Math.abs(e.clientY - longPressState.startY);
        if (dx > LONG_PRESS_MOVE_LIMIT || dy > LONG_PRESS_MOVE_LIMIT) {
          cancelLongPress();
        }
      });

      const finishCreateLongPress = (e) => {
        if (longPressState && longPressState.kind === 'create' && e.pointerId === longPressState.pointerId) {
          cancelLongPress();
        }
        if (suppressNextClick && !activeMoveDrag && !activeCreateDrag) {
          scheduleSuppressClear();
        }
      };

      colEl.addEventListener('pointerup', finishCreateLongPress);
      colEl.addEventListener('pointercancel', finishCreateLongPress);

      colEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-vcal-task-id]')) return;
        if (consumeSuppressClick()) return;
        if (activeResizeTaskId) {
          clearResizeModeUI(containerEl);
          return;
        }
        const rect = colEl.getBoundingClientRect();
        if (rect.height <= 0) return;
        const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const clickedMin = yToMinutes(yRatio * totalHeight, compactHours);
        const startMin = Math.max(0, Math.min(1410, Math.floor(clickedMin / 30) * 30));
        const endMin = Math.min(1439, startMin + 60);
        const dueDate = colEl.getAttribute('data-vcal-date');
        callbacks.onSelectEmptySlot({
          dueDate,
          startTime: minutesToTime(startMin),
          endTime: minutesToTime(endMin)
        });
      });
    });

    // 現在時刻線
    if (hasToday) {
      startNowUpdater(compactHours);
    } else {
      stopNowUpdater();
    }

    // スクロール位置の復元、または初回表示時に 7:00 付近へ移動
    const scrollArea = containerEl.querySelector('.vcal-scroll-area');
    if (scrollArea) {
      if (restoreRafId !== null) {
        cancelAnimationFrame(restoreRafId);
        restoreRafId = null;
      }
      isRestoringScroll = true;
      const targetTop = hasSavedScroll && savedScrollTop !== null
        ? savedScrollTop
        : minutesToY(7 * 60, compactHours);
      const targetLeft = isFitWidth
        ? 0
        : (hasSavedScroll && savedScrollLeft !== null ? savedScrollLeft : 0);

      scrollArea.addEventListener('scroll', () => {
        if (isRestoringScroll || scrollArea.clientHeight <= 0) return;
        savedScrollTop = scrollArea.scrollTop;
        savedScrollLeft = scrollArea.scrollLeft;
        hasSavedScroll = true;
      }, { passive: true });

      restoreRafId = requestAnimationFrame(() => {
        restoreRafId = null;
        if (scrollArea !== containerEl.querySelector('.vcal-scroll-area')) {
          isRestoringScroll = false;
          return;
        }
        scrollArea.scrollTop = targetTop;
        scrollArea.scrollLeft = targetLeft;
        scrollArea.dataset.vcalReady = '1';
        savedScrollTop = scrollArea.scrollTop;
        savedScrollLeft = scrollArea.scrollLeft;
        hasSavedScroll = true;
        isRestoringScroll = false;
        if (activeMoveDrag && activeMoveDrag.hasMoved) {
          updateMovePosition(activeMoveDrag, activeMoveDrag.lastClientX, activeMoveDrag.lastClientY);
        }
      });
    }

    return weekTasks.length;
  }

  function getMonthGridWeeks(anchorDateStr, hideWeekends) {
    const monthStartStr = getMonthStartStr(anchorDateStr);
    const monthStart = parseDateStr(monthStartStr);
    const targetMonth = monthStart.getMonth();
    const targetYear = monthStart.getFullYear();
    const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    const monthEndStr = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    const gridStartStr = getMondayStr(monthStartStr);
    const lastWeekMonStr = getMondayStr(monthEndStr);
    const weeks = [];
    let cursorMon = gridStartStr;

    for (let w = 0; w < 6; w += 1) {
      const row = [];
      let hasInMonth = false;
      const cols = hideWeekends ? 5 : 7;
      for (let i = 0; i < cols; i += 1) {
        const ds = addDays(cursorMon, i);
        const d = parseDateStr(ds);
        if (d.getMonth() === targetMonth && d.getFullYear() === targetYear) {
          hasInMonth = true;
        }
        row.push({
          dateStr: ds,
          dayNum: d.getDate(),
          dow: d.getDay(),
          isOtherMonth: d.getMonth() !== targetMonth || d.getFullYear() !== targetYear
        });
      }
      if (!hideWeekends || hasInMonth) {
        weeks.push(row);
      }
      if (cursorMon >= lastWeekMonStr) break;
      cursorMon = addDays(cursorMon, 7);
    }

    return { weeks, monthStartStr, targetYear, targetMonth };
  }

  function sortAgendaTasks(tasks) {
    return [...tasks].sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const aTimed = !a.isAllDay && Boolean(a.startTime);
      const bTimed = !b.isAllDay && Boolean(b.startTime);
      if (aTimed && !bTimed) return -1;
      if (!aTimed && bTimed) return 1;
      if (aTimed && bTimed) {
        return (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0);
      }
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  }

  function formatAgendaDateHeading(dateStr, todayStr) {
    const d = parseDateStr(dateStr);
    if (!d) return '';
    const base = `${d.getMonth() + 1}月${d.getDate()}日 (${WEEKDAYS_JA[d.getDay()]})`;
    if (dateStr === todayStr) return { text: base, tag: '今日' };
    if (dateStr === addDays(todayStr, 1)) return { text: base, tag: '明日' };
    if (dateStr === addDays(todayStr, -1)) return { text: base, tag: '昨日' };
    return { text: base, tag: '' };
  }

  function renderMonthCalendar(containerEl, state, anchorDateStr, selectedDateStr, callbacks) {
    stopNowUpdater();
    clearLongPressTimer();
    clearPendingCreateOpenTimer();
    clearEdgePageTimer();
    if (typeof activeMoveCleanup === 'function') activeMoveCleanup();
    if (typeof activeCreateCleanup === 'function') activeCreateCleanup();
    activeResizeTaskId = null;

    const hideWeekends = Boolean(state.settings.hideWeekends);
    const todayStr = getTodayStr();
    const { weeks, targetYear, targetMonth } = getMonthGridWeeks(anchorDateStr, hideWeekends);
    const dateSet = new Set();
    weeks.forEach((row) => row.forEach((cell) => dateSet.add(cell.dateStr)));

    const activeSelectedDate = (selectedDateStr && dateSet.has(selectedDateStr))
      ? selectedDateStr
      : (dateSet.has(todayStr) ? todayStr : `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-01`);

    const monthTasks = filterTasksForWeek(state, dateSet);
    const tasksByDate = new Map();
    dateSet.forEach((ds) => tasksByDate.set(ds, []));
    monthTasks.forEach((task) => {
      if (tasksByDate.has(task.dueDate)) {
        tasksByDate.get(task.dueDate).push(task);
      }
    });

    const weekdayCols = hideWeekends ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 0];
    const weekdayHeaderHtml = weekdayCols.map((dow) => {
      const cls = [
        'mcal-weekday',
        dow === 6 ? 'is-sat' : '',
        dow === 0 ? 'is-sun' : ''
      ].filter(Boolean).join(' ');
      return `<div class="${cls}">${WEEKDAYS_JA[dow]}</div>`;
    }).join('');

    const cellsHtml = weeks.map((row) => row.map((cell) => {
      const dayTasks = sortAgendaTasks(tasksByDate.get(cell.dateStr) || []);
      const isToday = cell.dateStr === todayStr;
      const isSelected = cell.dateStr === activeSelectedDate;
      const cellClasses = [
        'mcal-day-cell',
        cell.isOtherMonth ? 'is-other-month' : '',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : '',
        cell.dow === 6 ? 'is-sat' : '',
        cell.dow === 0 ? 'is-sun' : ''
      ].filter(Boolean).join(' ');

      const maxDots = 3;
      const dots = dayTasks.slice(0, maxDots).map((task) => {
        const style = callbacks.getTaskBlockStyle(task);
        const dotColor = style.border || style.text || '#6366f1';
        return `<span class="mcal-dot${task.completed ? ' is-completed' : ''}" style="background:${dotColor};"></span>`;
      }).join('');
      const moreCount = dayTasks.length - maxDots;
      const moreHtml = moreCount > 0 ? `<span class="mcal-dot-more">+${moreCount}</span>` : '';

      return `
        <button
          type="button"
          class="${cellClasses}"
          data-mcal-date="${escapeHtml(cell.dateStr)}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
          aria-label="${escapeHtml(cell.dateStr)} ${dayTasks.length}件"
        >
          <span class="mcal-day-num">${cell.dayNum}</span>
          <span class="mcal-dot-row" aria-hidden="true">${dots}${moreHtml}</span>
        </button>
      `;
    }).join('')).join('');

    const selectedTasks = sortAgendaTasks(tasksByDate.get(activeSelectedDate) || []);
    const headingInfo = formatAgendaDateHeading(activeSelectedDate, todayStr);
    const agendaListHtml = selectedTasks.length === 0
      ? '<div class="mcal-agenda-empty">予定はありません</div>'
      : selectedTasks.map((task) => {
          const style = callbacks.getTaskBlockStyle(task);
          const dotColor = style.border || style.text || '#6366f1';
          const timeText = (!task.isAllDay && task.startTime)
            ? (task.endTime ? `${task.startTime}-${task.endTime}` : task.startTime)
            : '終日';
          const rowClasses = [
            'mcal-agenda-item',
            task.completed ? 'is-completed' : '',
            task.isWaiting ? 'is-waiting' : ''
          ].filter(Boolean).join(' ');
          return `
            <div class="${rowClasses}" data-mcal-task-id="${escapeHtml(task.id)}" role="button" tabindex="0">
              <button
                type="button"
                class="mcal-check-btn${task.completed ? ' is-checked' : ''}"
                data-mcal-check-task-id="${escapeHtml(task.id)}"
                aria-label="${task.completed ? '未完了に戻す' : '完了にする'}"
                aria-pressed="${task.completed ? 'true' : 'false'}"
              >${task.completed ? '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}</button>
              <span class="mcal-agenda-dot" style="background:${dotColor};" aria-hidden="true"></span>
              <span class="mcal-agenda-title">${escapeHtml(task.title)}</span>
              <span class="mcal-agenda-time${timeText === '終日' ? ' is-allday' : ''}">${escapeHtml(timeText)}</span>
            </div>
          `;
        }).join('');

    const colCount = hideWeekends ? 5 : 7;
    containerEl.innerHTML = `
      <div class="mcal-wrap">
        <div class="mcal-grid-card">
          <div class="mcal-weekdays" style="--mcal-cols:${colCount};">${weekdayHeaderHtml}</div>
          <div class="mcal-days-grid" style="--mcal-cols:${colCount};">${cellsHtml}</div>
        </div>
        <div class="mcal-agenda">
          <div class="mcal-agenda-header">
            <div class="mcal-agenda-date-wrap">
              <span class="mcal-agenda-date">${escapeHtml(headingInfo.text)}</span>
              ${headingInfo.tag ? `<span class="mcal-agenda-tag">${escapeHtml(headingInfo.tag)}</span>` : ''}
              <span class="mcal-agenda-count">${selectedTasks.length}件</span>
            </div>
            <div class="mcal-agenda-actions">
              <button type="button" class="mcal-open-day-btn" data-mcal-open-day="${escapeHtml(activeSelectedDate)}" title="この日を時間軸で開く">
                <span>時間軸で見る</span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
              </button>
            </div>
          </div>
          <div class="mcal-agenda-list">${agendaListHtml}</div>
        </div>
      </div>
    `;

    containerEl.querySelectorAll('[data-mcal-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ds = btn.getAttribute('data-mcal-date');
        if (!ds) return;
        if (typeof callbacks.onSelectDate === 'function') {
          callbacks.onSelectDate(ds);
        }
      });
    });

    containerEl.querySelector('[data-mcal-open-day]')?.addEventListener('click', (e) => {
      const ds = e.currentTarget.getAttribute('data-mcal-open-day');
      if (ds && typeof callbacks.onOpenDayView === 'function') {
        callbacks.onOpenDayView(ds);
      }
    });

    containerEl.querySelectorAll('[data-mcal-check-task-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const taskId = btn.getAttribute('data-mcal-check-task-id');
        if (taskId && typeof callbacks.onToggleComplete === 'function') {
          callbacks.onToggleComplete(taskId);
        }
      });
    });

    containerEl.querySelectorAll('[data-mcal-task-id]').forEach((row) => {
      const taskId = row.getAttribute('data-mcal-task-id');
      if (!taskId) return;
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-mcal-check-task-id]')) return;
        callbacks.onSelectTask(taskId);
      });
      row.addEventListener('keydown', (e) => {
        if (e.target !== row) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          callbacks.onSelectTask(taskId);
        }
      });
    });

    return monthTasks.length;
  }

  global.TaskFlowCalendar = {
    getMondayStr,
    getMonthStartStr,
    getDateRangeTitle,
    shiftStartDate,
    getNavUnitLabel,
    saveScrollPosition,
    remapScrollForCompactChange,
    renderVerticalCalendar,
    renderMonthCalendar,
    stopNowUpdater
  };
})(window);