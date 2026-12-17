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
  const TOTAL_MINUTES = 1440;

  let nowIntervalId = null;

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

  function getWeekDates(weekStartStr, hideWeekends) {
    const dates = [];
    for (let i = 0; i < 7; i += 1) {
      const dateStr = addDays(weekStartStr, i);
      const d = parseDateStr(dateStr);
      if (!d) continue;
      const dow = d.getDay();
      if (hideWeekends && (dow === 0 || dow === 6)) continue;
      dates.push(dateStr);
    }
    return dates;
  }

  function getFilterLabel(state) {
    const { type, id } = state.activeNav;
    if (type === 'list' || type === 'folder') {
      const node = (state.nodes || []).find((n) => n.id === id);
      return node ? node.name : null;
    }
    if (type === 'smart' && id === 'completed') return '完了済みのみ';
    if (type === 'smart' && id === 'all') return '非表示リスト含む';
    return null;
  }

  function filterTasksForWeek(state, dateSet) {
    const { activeNav, tasks, nodes, settings, searchQuery } = state;
    const { type, id } = activeNav;
    const isCompletedView = type === 'smart' && id === 'completed';
    const query = (searchQuery || '').trim().toLowerCase();

    let childListIds = null;
    if (type === 'folder') {
      childListIds = new Set(
        (nodes || [])
          .filter((n) => n.type === 'list' && n.parentId === id)
          .map((n) => n.id)
      );
    }

    const hiddenListIds = new Set(
      (nodes || [])
        .filter((n) => n.type === 'list' && n.hideFromSmartViews)
        .map((n) => n.id)
    );

    return (tasks || []).filter((task) => {
      if (!task.dueDate || !dateSet.has(task.dueDate)) return false;

      if (isCompletedView) {
        if (!task.completed) return false;
      } else if (!settings.showCompletedInLists && task.completed) {
        return false;
      }

      if (type === 'list') {
        if (task.listId !== id) return false;
      } else if (type === 'folder') {
        if (!task.listId || !childListIds.has(task.listId)) return false;
      } else if (type === 'smart' && id !== 'all') {
        if (task.listId && hiddenListIds.has(task.listId)) return false;
      }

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

  function getCurrentTimeTopPx() {
    const now = new Date();
    const curMin = now.getHours() * 60 + now.getMinutes();
    return (curMin / 60) * HOUR_HEIGHT;
  }

  function startNowUpdater() {
    stopNowUpdater();
    nowIntervalId = setInterval(() => {
      const line = document.querySelector('.vcal-now-line');
      if (!line) return;
      line.style.top = `${getCurrentTimeTopPx()}px`;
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
    const todayStr = getTodayStr();
    const dates = getWeekDates(weekStartStr, hideWeekends);
    const dateSet = new Set(dates);
    const monthTitle = formatMonthTitle(dates);
    const filterLabel = getFilterLabel(state);

    // 再描画前にスクロール位置を記憶
    const prevScroll = containerEl.querySelector('.vcal-scroll-area');
    const savedScrollTop = prevScroll ? prevScroll.scrollTop : null;
    const savedScrollLeft = prevScroll ? prevScroll.scrollLeft : null;
    const alreadyScrolled = containerEl.dataset.vcalScrolled === '1';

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
    const dayHeadersHtml = dates.map((dateStr) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const dayNum = d.getDate();
      const classes = [
        'vcal-day-header',
        dateStr === todayStr ? 'is-today' : '',
        dow === 6 ? 'is-sat' : '',
        dow === 0 ? 'is-sun' : ''
      ].filter(Boolean).join(' ');

      return `
        <div class="${classes}">
          <span class="vcal-day-dow">${WEEKDAYS_JA[dow]}</span>
          <span class="vcal-day-num">${dayNum}</span>
        </div>
      `;
    }).join('');

    // 終日タスク上段バンド
    const allDayCellsHtml = dates.map((dateStr) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const dayAllDay = allDayMap.get(dateStr) || [];
      const cellClasses = [
        'vcal-allday-cell',
        dateStr === todayStr ? 'is-today' : '',
        (dow === 0 || dow === 6) ? 'is-weekend' : ''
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
    for (let h = 0; h < 24; h += 1) {
      const topPx = h * HOUR_HEIGHT;
      const label = h === 0 ? '' : `${h}:00`;
      timeAxisHtml.push(`<div class="vcal-time-label" style="top:${topPx}px;">${label}</div>`);
    }

    // 罫線（1時間ごと実線＋30分点線）
    const hourLinesHtml = [];
    for (let h = 0; h < 24; h += 1) {
      const topPx = h * HOUR_HEIGHT;
      if (h > 0) {
        hourLinesHtml.push(`<div class="vcal-hour-line" style="top:${topPx}px;"></div>`);
      }
      hourLinesHtml.push(`<div class="vcal-halfhour-line" style="top:${topPx + HOUR_HEIGHT / 2}px;"></div>`);
    }
    const hourLinesJoined = hourLinesHtml.join('');

    // 各日の時間グリッド列
    let hasToday = false;
    const nowTopPx = getCurrentTimeTopPx();

    const dayColsHtml = dates.map((dateStr) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const isToday = dateStr === todayStr;
      if (isToday) hasToday = true;

      const colClasses = [
        'vcal-day-col',
        isToday ? 'is-today' : '',
        (dow === 0 || dow === 6) ? 'is-weekend' : ''
      ].filter(Boolean).join(' ');

      const laidOut = layoutDayEvents(timedMap.get(dateStr) || []);
      const eventsHtml = laidOut.map((item) => {
        const { task, startMin, endMin, col, totalCols } = item;
        const topPx = (startMin / 60) * HOUR_HEIGHT;
        const rawHeightPx = ((endMin - startMin) / 60) * HOUR_HEIGHT;
        const heightPx = Math.max(20, rawHeightPx);
        const leftPct = (col / totalCols) * 100;
        const widthPct = (1 / totalCols) * 100;
        const style = callbacks.getTaskBlockStyle(task);

        const evClasses = [
          'vcal-event',
          task.completed ? 'is-completed' : '',
          task.isWaiting ? 'is-waiting' : '',
          heightPx < 34 ? 'is-compact' : ''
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
          <button type="button" class="icon-btn vcal-nav-btn js-vcal-prev" title="前の週" aria-label="前の週">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
          </button>
          <button type="button" class="btn btn-secondary btn-xs vcal-today-btn js-vcal-today">今日</button>
          <button type="button" class="icon-btn vcal-nav-btn js-vcal-next" title="次の週" aria-label="次の週">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
        </div>
        <div class="vcal-month-wrap">
          <span class="vcal-month-title">${escapeHtml(monthTitle)}</span>
          ${filterPillHtml}
        </div>
      </div>

      <div class="vcal-scroll-area" style="--cal-days:${dates.length};--vcal-hour-height:${HOUR_HEIGHT}px;">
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

    // 週切り替え
    containerEl.querySelector('.js-vcal-prev')?.addEventListener('click', () => {
      callbacks.onChangeWeek(addDays(weekStartStr, -7));
    });
    containerEl.querySelector('.js-vcal-next')?.addEventListener('click', () => {
      callbacks.onChangeWeek(addDays(weekStartStr, 7));
    });
    containerEl.querySelector('.js-vcal-today')?.addEventListener('click', () => {
      callbacks.onChangeWeek(getMondayStr(getTodayStr()));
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
        const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const clickedMin = (y / rect.height) * TOTAL_MINUTES;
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
      startNowUpdater();
    } else {
      stopNowUpdater();
    }

    // スクロール位置の復元、または初回表示時に 7:00 付近へ移動
    const scrollArea = containerEl.querySelector('.vcal-scroll-area');
    if (scrollArea) {
      if (alreadyScrolled && savedScrollTop !== null) {
        scrollArea.scrollTop = savedScrollTop;
        scrollArea.scrollLeft = savedScrollLeft || 0;
      } else {
        requestAnimationFrame(() => {
          scrollArea.scrollTop = HOUR_HEIGHT * 7;
          containerEl.dataset.vcalScrolled = '1';
        });
      }
    }

    return weekTasks.length;
  }

  global.TaskFlowCalendar = {
    getMondayStr,
    renderVerticalCalendar,
    stopNowUpdater
  };
})(window);