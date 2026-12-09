(function (global) {
  'use strict';

  const {
    getTodayStr,
    addDays,
    timeToMinutes,
    minutesToTime,
    formatDurationMinutes,
    escapeHtml
  } = global.TaskFlowUtils;

  let nowIntervalId = null;

  function renderMiniTimeline(containerEl, state, callbacks) {
    const { activeNav, tasks, settings } = state;
    const forcedDay = callbacks.targetDay || null;

    const isToday = forcedDay
      ? forcedDay === 'today'
      : (activeNav.type === 'smart' && activeNav.id === 'today');
    const isTomorrow = forcedDay
      ? forcedDay === 'tomorrow'
      : (activeNav.type === 'smart' && activeNav.id === 'tomorrow');

    if (!isToday && !isTomorrow) {
      containerEl.classList.add('hidden');
      containerEl.innerHTML = '';
      stopNowUpdater();
      return;
    }

    containerEl.classList.remove('hidden');

    const targetDate = isToday ? getTodayStr() : addDays(getTodayStr(), 1);
    const isExtended = settings.timelineRange === 'extended';
    const isCollapsed = Boolean(settings.timelineCollapsed);
    const rangeStartHour = isExtended ? 0 : 7;
    const rangeEndHour = isExtended ? 24 : 20;
    const rangeStartMin = rangeStartHour * 60;
    const rangeEndMin = rangeEndHour * 60;
    const totalRangeMin = rangeEndMin - rangeStartMin;

    // Gather timed tasks for targetDate (respecting showCompletedInLists)
    const dayTimedTasks = tasks.filter((t) => {
      if (t.dueDate !== targetDate) return false;
      if (!settings.showCompletedInLists && t.completed) return false;
      if (t.isAllDay || !t.startTime) return false;
      return timeToMinutes(t.startTime) !== null;
    });

    let totalDurationMin = 0;
    let earlyCount = 0;
    let lateCount = 0;
    const visibleBlocks = [];

    dayTimedTasks.forEach((task) => {
      const startMin = timeToMinutes(task.startTime);
      let endMin = timeToMinutes(task.endTime);
      if (endMin === null || endMin <= startMin) {
        endMin = Math.min(1440, startMin + 30);
      }
      totalDurationMin += (endMin - startMin);

      if (endMin <= rangeStartMin) {
        earlyCount += 1;
        return;
      }
      if (startMin >= rangeEndMin) {
        lateCount += 1;
        return;
      }

      const clampedStart = Math.max(rangeStartMin, startMin);
      const clampedEnd = Math.min(rangeEndMin, endMin);
      visibleBlocks.push({
        task,
        startMin: clampedStart,
        endMin: clampedEnd
      });
    });

    // Sort & assign 2 lanes for overlapping tasks
    visibleBlocks.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    const laneEnds = [0, 0];
    let hasSecondLane = false;

    visibleBlocks.forEach((blk) => {
      if (blk.startMin >= laneEnds[0]) {
        blk.lane = 0;
        laneEnds[0] = blk.endMin;
      } else if (blk.startMin >= laneEnds[1]) {
        blk.lane = 1;
        laneEnds[1] = blk.endMin;
        hasSecondLane = true;
      } else {
        const chosen = laneEnds[0] <= laneEnds[1] ? 0 : 1;
        blk.lane = chosen;
        laneEnds[chosen] = Math.max(laneEnds[chosen], blk.endMin);
        if (chosen === 1) hasSecondLane = true;
      }
    });

    const trackHeight = hasSecondLane ? 68 : 38;
    const durationText = totalDurationMin > 0 ? formatDurationMinutes(totalDurationMin) : '0分';

    // Build hour ticks (always 1-hour steps, numbers only)
    const ticksHtml = [];
    const gridLinesHtml = [];

    for (let h = rangeStartHour; h <= rangeEndHour; h += 1) {
      const pct = ((h * 60 - rangeStartMin) / totalRangeMin) * 100;
      const edgeClass = h === rangeStartHour ? 'is-edge-start' : (h === rangeEndHour ? 'is-edge-end' : '');
      ticksHtml.push(
        `<span class="timeline-tick ${edgeClass}" style="left:${pct}%">${h}</span>`
      );
      if (h > rangeStartHour && h < rangeEndHour) {
        const noonClass = h === 12 ? 'is-noon' : '';
        gridLinesHtml.push(`<div class="timeline-grid-line ${noonClass}" style="left:${pct}%"></div>`);
      }
    }

    // Build blocks HTML
    const blocksHtml = visibleBlocks.map((blk) => {
      const leftPct = ((blk.startMin - rangeStartMin) / totalRangeMin) * 100;
      const rawWidthPct = ((blk.endMin - blk.startMin) / totalRangeMin) * 100;
      const widthPct = Math.max(rawWidthPct, 2.2);
      const topPx = blk.lane === 0 ? 6 : 36;

      const listColor = callbacks.getTaskBlockStyle(blk.task);
      const classes = [
        'timeline-block',
        blk.task.completed ? 'is-completed' : '',
        blk.task.isWaiting ? 'is-waiting' : ''
      ].filter(Boolean).join(' ');

      const timeLabel = escapeHtml(blk.task.startTime + (blk.task.endTime ? `-${blk.task.endTime}` : ''));

      return `
        <button
          type="button"
          class="${classes}"
          data-timeline-task-id="${escapeHtml(blk.task.id)}"
          style="left:${leftPct}%;width:${widthPct}%;top:${topPx}px;background:${listColor.bg};border-color:${listColor.border};color:${listColor.text};"
          title="${escapeHtml(blk.task.title)} (${timeLabel})"
        >
          <span class="timeline-block-title">${escapeHtml(blk.task.title)}</span>
        </button>
      `;
    }).join('');

    // Current time red vertical line (only on Today)
    const nowPosPct = isToday ? getCurrentTimePercent(rangeStartMin, rangeEndMin) : null;
    const nowLineHtml = nowPosPct !== null
      ? `<div class="timeline-now-line" style="left:${nowPosPct}%"></div>`
      : '';

    const earlyBadge = earlyCount > 0 ? `<span class="timeline-out-badge">早朝 ${earlyCount}件</span>` : '';
    const lateBadge = lateCount > 0 ? `<span class="timeline-out-badge">深夜 ${lateCount}件</span>` : '';

    containerEl.classList.toggle('is-collapsed', isCollapsed);

    const bodyHtml = isCollapsed
      ? ''
      : (dayTimedTasks.length === 0 && !isToday
        ? '<div class="timeline-empty-msg">時間指定のあるタスクはまだありません</div>'
        : `<div class="timeline-scroll-wrap">
            <div class="timeline-canvas ${isExtended ? 'is-extended' : ''}">
              <div class="timeline-axis">${ticksHtml.join('')}</div>
              ${nowLineHtml}
              <div class="timeline-tracks" style="height:${trackHeight}px">
                ${gridLinesHtml.join('')}
                ${blocksHtml}
              </div>
            </div>
          </div>`);

    containerEl.innerHTML = `
      <div class="timeline-top-bar">
        <div class="timeline-title-wrap">
          <button type="button" class="timeline-collapse-btn js-timeline-collapse-toggle" aria-expanded="${!isCollapsed}" title="${isCollapsed ? 'タイムラインを展開' : 'タイムラインを折りたたむ'}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
            <span class="timeline-title">タイムライン</span>
          </button>
          <span class="timeline-summary">${dayTimedTasks.length}件/${escapeHtml(durationText)}</span>
          <div class="timeline-out-badges">${earlyBadge}${lateBadge}</div>
        </div>
        ${isCollapsed ? '' : `
          <button type="button" class="chip-mini js-timeline-range-toggle" title="表示時間帯を切り替え">
            ${isExtended ? '0-24' : '7-19'}
          </button>
        `}
      </div>
      ${bodyHtml}
    `;

    // Wire events
    const collapseToggle = containerEl.querySelector('.js-timeline-collapse-toggle');
    if (collapseToggle && callbacks.onToggleCollapse) {
      collapseToggle.addEventListener('click', () => callbacks.onToggleCollapse());
    }

    const quickToggle = containerEl.querySelector('.js-timeline-range-toggle');
    if (quickToggle) {
      quickToggle.addEventListener('click', () => callbacks.onToggleRange());
    }

    containerEl.querySelectorAll('[data-timeline-task-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const taskId = btn.getAttribute('data-timeline-task-id');
        if (taskId) callbacks.onSelectTask(taskId);
      });
    });

    const tracksEl = containerEl.querySelector('.timeline-tracks');
    if (tracksEl && callbacks.onSelectEmptySlot) {
      tracksEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-timeline-task-id]')) return;
        const rect = tracksEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const clickedMin = rangeStartMin + ratio * totalRangeMin;
        const slotStartHour = Math.min(23, Math.floor(clickedMin / 60));
        const startMin = slotStartHour * 60;
        const endMin = Math.min(1439, startMin + 60);
        callbacks.onSelectEmptySlot({
          dueDate: targetDate,
          startTime: minutesToTime(startMin),
          endTime: minutesToTime(endMin)
        });
      });
    }

    if (isToday) {
      startNowUpdater(rangeStartMin, rangeEndMin);
    } else if (!forcedDay) {
      stopNowUpdater();
    }

    // Default scroll position to 5:00 when in 0-24 mode
    const scrollWrap = containerEl.querySelector('.timeline-scroll-wrap');
    if (scrollWrap && isExtended && containerEl.dataset.appliedRange !== settings.timelineRange) {
      scrollWrap.scrollLeft = (scrollWrap.scrollWidth * 5) / 24;
    }
    containerEl.dataset.appliedRange = settings.timelineRange;
  }

  function getCurrentTimePercent(rangeStartMin, rangeEndMin) {
    const now = new Date();
    const curMin = now.getHours() * 60 + now.getMinutes();
    if (curMin < rangeStartMin || curMin > rangeEndMin) return null;
    return ((curMin - rangeStartMin) / (rangeEndMin - rangeStartMin)) * 100;
  }

  function startNowUpdater(rangeStartMin, rangeEndMin) {
    stopNowUpdater();
    nowIntervalId = setInterval(() => {
      const lines = document.querySelectorAll('.timeline-now-line');
      if (lines.length === 0) return;
      const pct = getCurrentTimePercent(rangeStartMin, rangeEndMin);
      lines.forEach((line) => {
        if (pct === null) {
          line.style.display = 'none';
        } else {
          line.style.display = 'block';
          line.style.left = `${pct}%`;
        }
      });
    }, 30000);
  }

  function stopNowUpdater() {
    if (nowIntervalId !== null) {
      clearInterval(nowIntervalId);
      nowIntervalId = null;
    }
  }

  global.TaskFlowTimeline = {
    renderMiniTimeline
  };
})(window);