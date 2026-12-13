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
    const todayStr = getTodayStr();
    let targetDate = callbacks.targetDate || null;

    if (!targetDate) {
      if (callbacks.targetDay === 'today') targetDate = todayStr;
      else if (callbacks.targetDay === 'tomorrow') targetDate = addDays(todayStr, 1);
      else if (activeNav.type === 'smart' && activeNav.id === 'today') targetDate = todayStr;
      else if (activeNav.type === 'smart' && activeNav.id === 'tomorrow') targetDate = addDays(todayStr, 1);
    }

    if (!targetDate) {
      containerEl.classList.add('hidden');
      containerEl.innerHTML = '';
      delete containerEl.dataset.scrolledDate;
      stopNowUpdater();
      return;
    }

    containerEl.classList.remove('hidden');

    const isToday = targetDate === todayStr;
    const isCollapsed = Boolean(settings.timelineCollapsed);
    const rangeStartHour = 0;
    const rangeEndHour = 24;
    const rangeStartMin = 0;
    const rangeEndMin = 1440;
    const totalRangeMin = 1440;

    const hiddenListIds = new Set(
      (state.nodes || [])
        .filter((n) => n.type === 'list' && n.hideFromSmartViews)
        .map((n) => n.id)
    );

    // 対象日の時間指定タスクを取得
    const dayTimedTasks = tasks.filter((t) => {
      if (t.dueDate !== targetDate) return false;
      if (t.listId && hiddenListIds.has(t.listId)) return false;
      if (!settings.showCompletedInLists && t.completed) return false;
      if (t.isAllDay || !t.startTime) return false;
      return timeToMinutes(t.startTime) !== null;
    });

    let totalDurationMin = 0;
    const visibleBlocks = [];

    dayTimedTasks.forEach((task) => {
      const startMin = timeToMinutes(task.startTime);
      let endMin = timeToMinutes(task.endTime);
      if (endMin === null || endMin <= startMin) {
        endMin = Math.min(1440, startMin + 30);
      }
      totalDurationMin += (endMin - startMin);

      visibleBlocks.push({
        task,
        startMin: Math.max(rangeStartMin, startMin),
        endMin: Math.min(rangeEndMin, endMin)
      });
    });

    // 重なり判定（最大2レーン配置）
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

    // 1時間ごとの目盛りとグリッド線（0〜24時）
    const ticksHtml = [];
    const gridLinesHtml = [];

    for (let h = rangeStartHour; h <= rangeEndHour; h += 1) {
      const pct = ((h * 60) / totalRangeMin) * 100;
      const edgeClass = h === rangeStartHour ? 'is-edge-start' : (h === rangeEndHour ? 'is-edge-end' : '');
      ticksHtml.push(
        `<span class="timeline-tick ${edgeClass}" style="left:${pct}%">${h}</span>`
      );
      if (h > rangeStartHour && h < rangeEndHour) {
        const noonClass = h === 12 ? 'is-noon' : '';
        gridLinesHtml.push(`<div class="timeline-grid-line ${noonClass}" style="left:${pct}%"></div>`);
      }
    }

    // タスクブロックのHTML生成
    const blocksHtml = visibleBlocks.map((blk) => {
      const leftPct = (blk.startMin / totalRangeMin) * 100;
      const rawWidthPct = ((blk.endMin - blk.startMin) / totalRangeMin) * 100;
      const widthPct = Math.max(rawWidthPct, 1.4);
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

    // 現在時刻の赤線（今日のみ）
    const nowPosPct = isToday ? getCurrentTimePercent(rangeStartMin, rangeEndMin) : null;
    const nowLineHtml = nowPosPct !== null
      ? `<div class="timeline-now-line" style="left:${nowPosPct}%"></div>`
      : '';

    containerEl.classList.toggle('is-collapsed', isCollapsed);

    const bodyHtml = isCollapsed
      ? ''
      : `<div class="timeline-scroll-wrap">
          <div class="timeline-canvas">
            <div class="timeline-axis">${ticksHtml.join('')}</div>
            ${nowLineHtml}
            <div class="timeline-tracks" style="height:${trackHeight}px">
              ${gridLinesHtml.join('')}
              ${blocksHtml}
            </div>
          </div>
        </div>`;

    containerEl.innerHTML = `
      <div class="timeline-top-bar">
        <button type="button" class="timeline-summary-toggle js-timeline-collapse-toggle" aria-expanded="${!isCollapsed}" title="${isCollapsed ? 'タイムラインを展開' : 'タイムラインを折りたたむ'}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
          <span>${dayTimedTasks.length}件/${escapeHtml(durationText)}</span>
        </button>
      </div>
      ${bodyHtml}
    `;

    // イベント設定
    const collapseToggle = containerEl.querySelector('.js-timeline-collapse-toggle');
    if (collapseToggle && callbacks.onToggleCollapse) {
      collapseToggle.addEventListener('click', () => callbacks.onToggleCollapse());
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
        const clickedMin = ratio * totalRangeMin;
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
    } else if (!callbacks.targetDate && !callbacks.targetDay) {
      stopNowUpdater();
    }

    // 画面表示時、または日付（今日・明日）が切り替わった時にスクロール位置を「7:00（余白込み）」へ戻す
    const scrollWrap = containerEl.querySelector('.timeline-scroll-wrap');
    if (scrollWrap) {
      const needsScroll = containerEl.dataset.scrolledDate !== targetDate || scrollWrap.scrollWidth === 0;
      if (needsScroll) {
        requestAnimationFrame(() => {
          if (scrollWrap.scrollWidth > 0) {
            scrollWrap.scrollLeft = (scrollWrap.scrollWidth * 7.65) / 24;
            containerEl.dataset.scrolledDate = targetDate;
          }
        });
      }
    }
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