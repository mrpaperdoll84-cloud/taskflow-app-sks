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

  let nowIntervalId = null;
  let currentCompactHours = false;
  let savedScrollTop = null;
  let savedScrollLeft = null;
  let hasSavedScroll = false;
  let isRestoringScroll = false;
  let skipNextPreRenderCapture = false;
  let restoreRafId = null;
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
    if (value === 'week') return 'week';
    const num = Number(value);
    return [1, 3, 4, 5, 7].includes(num) ? num : 7;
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

  function remapScrollForCompactChange(prevCompact, nextCompact) {
    if (!hasSavedScroll || savedScrollTop === null) return;
    const anchorMin = yToMinutes(savedScrollTop, prevCompact);
    savedScrollTop = Math.round(minutesToY(anchorMin, nextCompact));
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
    const navUnit = (dayCount === 7 || dayCount === 'week') ? '週' : `${dayCount}日`;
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
    const monthTitle = formatMonthTitle(dates);
    const filterLabel = getFilterLabel(state);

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

    weekTasks.forEach((task) => {
      const startMin = (!task.isAllDay && task.startTime) ? timeToMinutes(task.startTime) : null;
      if (startMin !== null) {
        let endMin = timeToMinutes(task.endTime);
        if (endMin === null || endMin <= startMin) {
          endMin = Math.min(TOTAL_MINUTES, startMin + 30);
        }
        timedMap.get(task.dueDate).push({ task, startMin, endMin });
      } else {
        allDayMap.get(task.dueDate).push(task);
      }
    });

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
        return `
          <button
            type="button"
            class="${chipClasses}"
            data-vcal-task-id="${escapeHtml(task.id)}"
            style="background:${style.bg};border-color:${style.border};color:${style.text};"
            title="${escapeHtml(task.title)}"
          >${escapeHtml(task.title)}</button>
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
    for (let h = 0; h < 24; h += 1) {
      const topPx = minutesToY(h * 60, compactHours);
      let label = '';
      if (h > 0) {
        if (!compactHours || (h >= EARLY_END_HOUR && h <= LATE_START_HOUR) || h === 2 || h === 4 || h === 22) {
          label = `${h}:00`;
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
        const minHeightPx = compactHours && (startMin < EARLY_END_HOUR * 60 || startMin >= LATE_START_HOUR * 60)
          ? 18
          : 20;
        const heightPx = Math.max(minHeightPx, rawHeightPx);
        const leftPct = (col / totalCols) * 100;
        const widthPct = (1 / totalCols) * 100;
        const style = callbacks.getTaskBlockStyle(task);

        const evClasses = [
          'vcal-event',
          task.completed ? 'is-completed' : '',
          task.isWaiting ? 'is-waiting' : '',
          heightPx < 34 ? 'is-compact' : '',
          heightPx < 22 ? 'is-tiny' : ''
        ].filter(Boolean).join(' ');

        const timeLabel = task.startTime + (task.endTime ? `-${task.endTime}` : '');

        return `
          <button
            type="button"
            class="${evClasses}"
            data-vcal-task-id="${escapeHtml(task.id)}"
            style="top:${topPx}px;height:${heightPx}px;left:calc(${leftPct}% + 1px);width:calc(${widthPct}% - 2px);background:${style.bg};border-color:${style.border};color:${style.text};"
            title="${escapeHtml(task.title)} (${escapeHtml(timeLabel)})"
          >
            <span class="vcal-event-title">${escapeHtml(task.title)}</span>
            ${heightPx >= 36 ? `<span class="vcal-event-time">${escapeHtml(timeLabel)}</span>` : ''}
          </button>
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

    const filterPillHtml = filterLabel
      ? `<span class="vcal-filter-badge">${escapeHtml(filterLabel)}</span>`
      : '';

    containerEl.innerHTML = `
      <div class="vcal-toolbar">
        <div class="vcal-nav-group">
          <button type="button" class="icon-btn vcal-nav-btn js-vcal-prev" title="前の${navUnit}" aria-label="前の${navUnit}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
          </button>
          <button type="button" class="btn btn-secondary btn-xs vcal-today-btn js-vcal-today">今日</button>
          <button type="button" class="icon-btn vcal-nav-btn js-vcal-next" title="次の${navUnit}" aria-label="次の${navUnit}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
        </div>
        <div class="vcal-month-wrap">
          <span class="vcal-month-title">${escapeHtml(monthTitle)}</span>
          ${filterPillHtml}
        </div>
      </div>

      <div class="vcal-scroll-area${isFitWidth ? ' is-fit-width' : ''}" style="--cal-days:${dates.length};--vcal-hour-height:${HOUR_HEIGHT}px;--vcal-total-height:${totalHeight}px;">
        <div class="vcal-inner">
          <div class="vcal-sticky-top">
            <div class="vcal-header-row">
              <div class="vcal-corner-cell"></div>
              <div class="vcal-days-header-grid">${dayHeadersHtml}</div>
            </div>
            <div class="vcal-allday-row">
              <div class="vcal-allday-label">終日</div>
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

    // 期間切り替え
    const basePrevStart = dates[0] || weekStartStr;
    containerEl.querySelector('.js-vcal-prev')?.addEventListener('click', () => {
      let nextStart;
      if (dayCount === 'week') {
        nextStart = addDays(getMondayStr(weekStartStr), -7);
      } else if (dayCount === 1) {
        nextStart = addDays(weekStartStr, -1);
      } else {
        nextStart = shiftCalendarDate(basePrevStart, -dayCount, hideWeekends);
      }
      callbacks.onChangeWeek(nextStart);
    });
    containerEl.querySelector('.js-vcal-next')?.addEventListener('click', () => {
      let nextStart;
      if (dayCount === 'week') {
        nextStart = addDays(getMondayStr(weekStartStr), 7);
      } else if (dayCount === 1) {
        nextStart = addDays(weekStartStr, 1);
      } else {
        nextStart = shiftCalendarDate(basePrevStart, dayCount, hideWeekends);
      }
      callbacks.onChangeWeek(nextStart);
    });
    containerEl.querySelector('.js-vcal-today')?.addEventListener('click', () => {
      callbacks.onChangeWeek(getTodayStr());
    });

    // 予定ブロック（終日・時間指定）のタップ → 既存の詳細モーダルを開く
    containerEl.querySelectorAll('[data-vcal-task-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const taskId = btn.getAttribute('data-vcal-task-id');
        if (taskId) callbacks.onSelectTask(taskId);
      });
    });

    // 終日の空き枠タップ → 終日タスク新規作成
    containerEl.querySelectorAll('[data-vcal-allday-date]').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('[data-vcal-task-id]')) return;
        const dueDate = cell.getAttribute('data-vcal-allday-date');
        if (dueDate) callbacks.onSelectEmptySlot({ dueDate });
      });
    });

    // 時間グリッドの空き枠タップ → 30分単位で1時間枠の新規作成
    containerEl.querySelectorAll('[data-vcal-date]').forEach((colEl) => {
      colEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-vcal-task-id]')) return;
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
      });
    }

    return weekTasks.length;
  }

  global.TaskFlowCalendar = {
    getMondayStr,
    getDateRangeTitle,
    saveScrollPosition,
    remapScrollForCompactChange,
    renderVerticalCalendar,
    stopNowUpdater
  };
})(window);