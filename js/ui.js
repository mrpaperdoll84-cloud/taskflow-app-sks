(function (global) {
  'use strict';

  const {
    SMART_VIEWS,
    PASTEL_COLORS,
    PRIORITIES,
    RECURRENCE_LABELS
  } = global.TaskFlowConstants;
  const {
    getTodayStr,
    addDays,
    getNextMonday,
    timeToMinutes,
    minutesToTime,
    getDurationMinutes,
    formatDurationMinutes,
    formatDateLabel,
    extractDateSuggestion,
    isOverdue,
    formatBytes,
    escapeHtml
  } = global.TaskFlowUtils;
  const Storage = global.TaskFlowStorage;
  const State = global.TaskFlowState;
  const Timeline = global.TaskFlowTimeline;
  const Calendar = global.TaskFlowCalendar;

  // UI transient state
  let editingTaskId = null;
  let detailOriginalSnapshot = null;
  let detailDurationMinutes = 60; // ▼ 追加：現在の所要時間（初期値は60分）
  let editingNodeId = null;
  let pendingRestorePreview = null;
  let pendingCsvRows = [];
  let confirmCallback = null;
  let isCalendarView = false;
  let calendarWeekStart = null;
  let calendarSelectedDate = null;
  let newTaskDraft = null;
  let detailNewInitialSnapshot = null;
  let isRestoredNewDraft = false;
  let reschedulingTaskId = null;
  let suppressTaskCardClickUntil = 0;
  let activeMobileQuickMenu = null;
  let suppressMobileTabClickUntil = 0;

  // DOM References
  const el = {};

  function cacheElements() {
    el.sidebar = document.getElementById('sidebar');
    el.sidebarBackdrop = document.getElementById('sidebar-backdrop');
    el.bottomSidebarOpenBtn = document.getElementById('bottom-sidebar-open-btn');
    el.sidebarCloseBtn = document.getElementById('sidebar-close-btn');
    el.mobileTabMenuBtn = document.getElementById('mobile-tab-menu-btn');
    el.mobileTabListBtn = document.getElementById('mobile-tab-list-btn');
    el.mobileTabCalendarBtn = document.getElementById('mobile-tab-calendar-btn');
    el.mobileTabAddBtn = document.getElementById('mobile-tab-add-btn');
    el.mobileTabQuickBackdrop = document.getElementById('mobile-tab-quick-backdrop');
    el.mobileTabQuickMenu = document.getElementById('mobile-tab-quick-menu');
    el.searchInput = document.getElementById('search-input');
    el.searchClearBtn = document.getElementById('search-clear-btn');
    el.smartViewsList = document.getElementById('smart-views-list');
    el.hierarchyTree = document.getElementById('hierarchy-tree');
    el.addFolderListBtn = document.getElementById('add-folder-list-btn');
    el.openSettingsBtn = document.getElementById('open-settings-btn');

    el.mainArea = document.querySelector('.main-area');
    el.mainHeader = document.querySelector('.main-header');
    el.mainScroll = document.getElementById('main-scroll');
    el.mainViewIcon = document.getElementById('main-view-icon');
    el.mainViewTitle = document.getElementById('main-view-title');
    el.mainViewCount = document.getElementById('main-view-count');
    el.activeFilterPills = document.getElementById('active-filter-pills');
    el.toggleCardsCollapseBtn = document.getElementById('toggle-cards-collapse-btn');
    el.cardsIconVisible = document.getElementById('cards-icon-visible');
    el.cardsIconHidden = document.getElementById('cards-icon-hidden');
    el.toggleCalendarViewBtn = document.getElementById('toggle-calendar-view-btn');
    el.calIconCalendar = document.getElementById('cal-icon-calendar');
    el.calIconList = document.getElementById('cal-icon-list');
    el.headerDetailAddBtn = document.getElementById('header-detail-add-btn');

    el.backupBanner = document.getElementById('backup-banner');
    el.bannerBackupNowBtn = document.getElementById('banner-backup-now-btn');
    el.bannerBackupDismissBtn = document.getElementById('banner-backup-dismiss-btn');

    el.miniTimelineSection = document.getElementById('mini-timeline-section');
    el.calendarViewSection = document.getElementById('calendar-view-section');
    el.taskListSection = document.getElementById('task-list-section');
    el.taskListContainer = document.getElementById('task-list-container');
    el.paginationContainer = document.getElementById('pagination-container');

    el.scrollToTopBtn = document.getElementById('scroll-to-top-btn');
    el.fabAddBtn = document.getElementById('fab-add-btn');
    el.toggleSortGroupBtn = document.getElementById('toggle-sort-group-btn');
    el.sortGroupPopover = document.getElementById('sort-group-popover');
    el.groupByCurrentLabel = document.getElementById('group-by-current-label');
    el.groupByCurrentText = document.getElementById('group-by-current-text');
    el.toggleHideWeekends = document.getElementById('toggle-hide-weekends');
    el.calWeekSubLabel = document.getElementById('cal-week-sub-label');

    el.toastContainer = document.getElementById('toast-container');

    // Detail Modal
    el.taskDetailModal = document.getElementById('task-detail-modal');
    el.taskDetailModalTitle = document.getElementById('task-detail-modal-title');
    el.taskDetailForm = document.getElementById('task-detail-form');
    el.detailCompleteToggle = document.getElementById('detail-complete-toggle');
    el.detailMoreBtn = document.getElementById('detail-more-btn');
    el.detailMoreMenu = document.getElementById('detail-more-menu');
    el.detailGcalBtn = document.getElementById('detail-gcal-btn');
    el.detailDuplicateBtn = document.getElementById('detail-duplicate-btn');
    el.detailDeleteBtn = document.getElementById('detail-delete-btn');
    el.detailTitle = document.getElementById('detail-title');
    el.detailDateSuggest = document.getElementById('detail-date-suggest');
    el.detailList = document.getElementById('detail-list');
    el.detailListBtn = document.getElementById('detail-list-btn');   // ▼ 追加
    el.detailListMenu = document.getElementById('detail-list-menu'); // ▼ 追加
    el.detailListDot = document.getElementById('detail-list-dot');
    el.detailListName = document.getElementById('detail-list-name');
    el.detailDueDate = document.getElementById('detail-due-date');
    el.detailClearDateBtn = document.getElementById('detail-clear-date-btn');
    el.detailAllDay = document.getElementById('detail-all-day');
    el.detailTimeFields = document.getElementById('detail-time-fields');
    el.detailStartTime = document.getElementById('detail-start-time');
    el.detailEndTime = document.getElementById('detail-end-time');
    el.detailDurationText = document.getElementById('detail-duration-text');
    el.detailPriorityBtn = document.getElementById('detail-priority-btn');
    el.detailPriorityIcon = document.getElementById('detail-priority-icon');
    el.detailPriorityGroup = document.getElementById('detail-priority-group');
    el.detailRecurrence = document.getElementById('detail-recurrence');
    el.detailRecurrenceWrap = document.getElementById('detail-recurrence-wrap');
    el.detailRecurrenceLabel = document.getElementById('detail-recurrence-label');
    el.detailWaiting = document.getElementById('detail-waiting');
    el.detailMemo = document.getElementById('detail-memo');
    el.detailAutosaveHint = document.getElementById('detail-autosave-hint');
    el.detailModalFooter = document.getElementById('detail-modal-footer');
    el.detailSaveBtn = document.getElementById('detail-save-btn');
    
    // Node Editor Modal
    el.nodeEditorModal = document.getElementById('node-editor-modal');
    el.nodeEditorTitle = document.getElementById('node-editor-title');
    el.nodeEditorForm = document.getElementById('node-editor-form');
    el.nodeDeleteBtn = document.getElementById('node-delete-btn');
    el.nodeTypeGroup = document.getElementById('node-type-group');
    el.nodeNameInput = document.getElementById('node-name-input');
    el.nodeParentGroup = document.getElementById('node-parent-group');
    el.nodeParentSelect = document.getElementById('node-parent-select');
    el.nodeHideSmartGroup = document.getElementById('node-hide-smart-group');
    el.nodeHideSmartInput = document.getElementById('node-hide-smart-input');
    el.pastelColorPicker = document.getElementById('pastel-color-picker');
    el.nodeOrderGroup = document.getElementById('node-order-group');
    el.nodeOrderPreview = document.getElementById('node-order-preview');
    el.nodeMoveUpBtn = document.getElementById('node-move-up-btn');
    el.nodeMoveDownBtn = document.getElementById('node-move-down-btn');

    // Settings Modal
    el.settingsModal = document.getElementById('settings-modal');
    el.settingShowCompleted = document.getElementById('setting-show-completed');
    el.settingAccentMode = document.getElementById('setting-accent-mode');
    el.settingListStyle = document.getElementById('setting-list-style');
    el.cleanupEligibleInfo = document.getElementById('cleanup-eligible-info');
    el.cleanupOldCompletedBtn = document.getElementById('cleanup-old-completed-btn');
    el.lastBackupDateText = document.getElementById('last-backup-date-text');
    el.exportJsonBtn = document.getElementById('export-json-btn');
    el.restoreJsonInput = document.getElementById('restore-json-input');
    el.restorePreviewPanel = document.getElementById('restore-preview-panel');
    el.restoreMetaFilename = document.getElementById('restore-meta-filename');
    el.restoreMetaDate = document.getElementById('restore-meta-date');
    el.restoreMetaTasks = document.getElementById('restore-meta-tasks');
    el.restoreMetaLists = document.getElementById('restore-meta-lists');
    el.restoreCancelBtn = document.getElementById('restore-cancel-btn');
    el.restoreConfirmBtn = document.getElementById('restore-confirm-btn');
    el.csvImportInput = document.getElementById('csv-import-input');
    el.csvTogglePasteBtn = document.getElementById('csv-toggle-paste-btn');
    el.csvPasteBox = document.getElementById('csv-paste-box');
    el.csvPasteTextarea = document.getElementById('csv-paste-textarea');
    el.csvParsePasteBtn = document.getElementById('csv-parse-paste-btn');
    el.csvPreviewPanel = document.getElementById('csv-preview-panel');
    el.csvPreviewSummary = document.getElementById('csv-preview-summary');
    el.csvPreviewList = document.getElementById('csv-preview-list');
    el.csvCancelBtn = document.getElementById('csv-cancel-btn');
    el.csvConfirmBtn = document.getElementById('csv-confirm-btn');
    el.storageUsedText = document.getElementById('storage-used-text');
    el.storageTasksText = document.getElementById('storage-tasks-text');
    el.storagePercentText = document.getElementById('storage-percent-text');
    el.storageBarFill = document.getElementById('storage-bar-fill');
    el.storageWarningBox = document.getElementById('storage-warning-box');

    // Confirm Modal
    el.confirmModal = document.getElementById('confirm-modal');
    el.confirmModalTitle = document.getElementById('confirm-modal-title');
    el.confirmModalMessage = document.getElementById('confirm-modal-message');
    el.confirmCancelBtn = document.getElementById('confirm-cancel-btn');
    el.confirmOkBtn = document.getElementById('confirm-ok-btn');

    // Reschedule Modal
    el.rescheduleModal = document.getElementById('reschedule-modal');
    el.rescheduleModalTitle = document.getElementById('reschedule-modal-title');
    el.rescheduleCurrentDate = document.getElementById('reschedule-current-date');
    el.rescheduleDateInput = document.getElementById('reschedule-date-input');
    el.rescheduleWeekdayGrid = document.getElementById('reschedule-weekday-grid');
  }

  /* =========================================================
     SVG Icons
     ========================================================= */

  function getSmartViewIcon(iconName) {
    const icons = {
      inbox: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path></svg>',
      layers: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>',
      sun: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>',
      sunrise: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 18a5 5 0 0 0-10 0"></path><line x1="12" y1="9" x2="12" y2="2"></line><line x1="4.22" y1="10.22" x2="5.64" y2="11.64"></line><line x1="1" y1="18" x2="3" y2="18"></line><line x1="21" y1="18" x2="23" y2="18"></line><line x1="18.36" y1="11.64" x2="19.78" y2="10.22"></line><line x1="23" y1="22" x2="1" y2="22"></line><polyline points="8 6 12 2 16 6"></polyline></svg>',
      calendar: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
      alert: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
      'check-circle': '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
    };
    return icons[iconName] || '';
  }

  function getEyeOffIconHtml(size = 12) {
    return `<span class="hidden-list-eye-icon" title="スマートビューから非表示のリスト" aria-label="非表示リスト"><svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg></span>`;
  }

  /* =========================================================
     Toast Notifications
     ========================================================= */

  function showToast(message, options = {}) {
    const toast = document.createElement('div');
    toast.className = 'toast';

    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    toast.appendChild(textSpan);

    if (options.undoAction) {
      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'toast-undo-btn';
      undoBtn.textContent = '取り消し';
      undoBtn.addEventListener('click', () => {
        options.undoAction();
        toast.remove();
      });
      toast.appendChild(undoBtn);
    }

    el.toastContainer.innerHTML = '';
    el.toastContainer.appendChild(toast);

    const duration = options.duration || (options.undoAction ? 5000 : 2800);
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, duration);
  }

  /* =========================================================
     Confirm Dialog
     ========================================================= */

  function openConfirm(title, message, okLabel, onConfirm) {
    el.confirmModalTitle.textContent = title;
    el.confirmModalMessage.textContent = message;
    el.confirmOkBtn.textContent = okLabel || '削除する';
    confirmCallback = onConfirm;
    el.confirmModal.classList.remove('hidden');
  }

  function closeConfirm() {
    el.confirmModal.classList.add('hidden');
    confirmCallback = null;
  }

  function resetViewportScroll() {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    setTimeout(() => {
      window.scrollTo(0, 0);
    }, 100);
  }
  /* =========================================================
     Sidebar Open/Close & Swipe Gestures
     ========================================================= */

  function updateMobileTabBar() {
    const isMenuOpen = Boolean(el.sidebar?.classList.contains('open'));
    const isListActive = !isMenuOpen && !isCalendarView;
    const isCalendarActive = !isMenuOpen && isCalendarView;

    if (el.mobileTabMenuBtn) {
      el.mobileTabMenuBtn.classList.toggle('is-active', isMenuOpen);
      el.mobileTabMenuBtn.setAttribute('aria-pressed', String(isMenuOpen));
    }
    if (el.mobileTabListBtn) {
      el.mobileTabListBtn.classList.toggle('is-active', isListActive);
      el.mobileTabListBtn.setAttribute('aria-pressed', String(isListActive));
    }
    if (el.mobileTabCalendarBtn) {
      el.mobileTabCalendarBtn.classList.toggle('is-active', isCalendarActive);
      el.mobileTabCalendarBtn.setAttribute('aria-pressed', String(isCalendarActive));
    }
  }

  function openSidebar() {
    el.sidebar.classList.add('open');
    el.sidebarBackdrop.classList.add('open');
    updateMobileTabBar();
  }

  function closeSidebar() {
    el.sidebar.classList.remove('open');
    el.sidebarBackdrop.classList.remove('open');
    updateMobileTabBar();
  }

  /* =========================================================
     Modal Top-Bar Slide Down to Close
     ========================================================= */

  function closeModalWithSlide(overlayEl, onAfterClose) {
    if (!overlayEl || overlayEl.classList.contains('hidden')) return;
    if (overlayEl.dataset.closing === '1') return;

    overlayEl.dataset.closing = '1';
    const sheet = overlayEl.querySelector('.modal-sheet');
    overlayEl.classList.add('is-closing');

    setTimeout(() => {
      overlayEl.classList.remove('is-closing');
      delete overlayEl.dataset.closing;
      if (sheet) {
        sheet.style.transform = '';
        sheet.style.transition = '';
      }
      if (onAfterClose) {
        onAfterClose();
      } else {
        overlayEl.classList.add('hidden');
      }
    }, 200);
  }

  function setupModalTopSwipeClose(overlayEl, onCloseAction) {
    const sheet = overlayEl?.querySelector('.modal-sheet');
    if (!sheet) return;

    let startY = 0;
    let startX = 0;
    let currentDeltaY = 0;
    let isDragging = false;

    sheet.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      // 上部のハンドルバー、またはヘッダー領域（ボタン操作を除く）を触ったときだけ反応
      const inTopBar = e.target.closest('.sheet-handle, .modal-header');
      const isInteractive = e.target.closest('button, input, select, textarea');
      if (!inTopBar || isInteractive) return;

      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      currentDeltaY = 0;
      isDragging = true;
      sheet.style.transition = 'none';
    }, { passive: true });

    sheet.addEventListener('touchmove', (e) => {
      if (!isDragging || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      // 横移動より縦移動が大きく、下方向（dy > 0）に引いている場合のみ追従
      if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
        currentDeltaY = dy;
        sheet.style.transform = `translateY(${dy}px)`;
      }
    }, { passive: true });

    const finishDrag = () => {
      if (!isDragging) return;
      isDragging = false;

      if (currentDeltaY > 55) {
        // 55px以上下にスライドしたら、そのまま下に抜けて閉じる
        closeModalWithSlide(overlayEl, onCloseAction);
      } else {
        // 引き量が足りない場合は元の位置へ戻す
        sheet.style.transition = 'transform 0.18s ease';
        sheet.style.transform = '';
        setTimeout(() => {
          sheet.style.transition = '';
        }, 180);
      }
      currentDeltaY = 0;
    };

    sheet.addEventListener('touchend', finishDrag, { passive: true });
    sheet.addEventListener('touchcancel', finishDrag, { passive: true });
  }

  /* =========================================================
     Render Functions
     ========================================================= */

  function updateScrollToTopVisibility() {
    if (!el.scrollToTopBtn || !el.mainScroll) return;
    if (isCalendarView) {
      el.scrollToTopBtn.classList.add('hidden');
      return;
    }
    const state = State.getState();
    const isNext7View = state.activeNav.type === 'smart' && state.activeNav.id === 'next7';
    const shouldShow = isNext7View && el.mainScroll.scrollTop > 250;
    el.scrollToTopBtn.classList.toggle('hidden', !shouldShow);
  }

  function renderAll() {
    const state = State.getState();
    renderSidebar(state);
    renderMainHeader(state);
    renderBackupBanner(state);
    el.mainScroll?.classList.toggle('is-calendar-view', isCalendarView);
    if (isCalendarView) {
      el.miniTimelineSection.classList.add('hidden');
      el.taskListSection?.classList.add('hidden');
      el.calendarViewSection?.classList.remove('hidden');
      renderCalendar(state);
    } else {
      Calendar.stopNowUpdater();
      el.calendarViewSection?.classList.add('hidden');
      el.taskListSection?.classList.remove('hidden');
      renderTimeline(state);
      renderTasks(state);
    }
    renderFabControls(state);
    updateMobileTabBar();
    updateScrollToTopVisibility();
    if (!el.settingsModal.classList.contains('hidden')) {
      renderSettingsModalContent(state);
    }
  }

  function renderSidebar(state) {
    const counts = State.getSidebarCounts();

    // Sync search input & clear button safely
    if (document.activeElement !== el.searchInput && el.searchInput.value !== state.searchQuery) {
      el.searchInput.value = state.searchQuery || '';
    }
    el.searchClearBtn.classList.toggle('hidden', !(state.searchQuery && state.searchQuery.length > 0));

    // Render Smart Views
    el.smartViewsList.innerHTML = SMART_VIEWS.map((view) => {
      const isActive = state.activeNav.type === 'smart' && state.activeNav.id === view.id;
      const count = counts.smart[view.id] ?? 0;
      return `
        <li>
          <button type="button" class="nav-item-btn ${isActive ? 'active' : ''}" data-nav-type="smart" data-nav-id="${view.id}">
            <span class="nav-item-left">
              ${getSmartViewIcon(view.icon)}
              <span class="nav-item-label">${escapeHtml(view.label)}</span>
            </span>
            <span class="nav-count">${count}</span>
          </button>
        </li>
      `;
    }).join('');

    // Render Hierarchy Tree (Folders + Lists)
    const roots = State.getRootNodes();
    el.hierarchyTree.innerHTML = roots.map((node) => {
      const color = State.getColorById(node.colorId);
      if (node.type === 'folder') {
        const isActive = state.activeNav.type === 'folder' && state.activeNav.id === node.id;
        const folderCount = counts.folders[node.id] ?? 0;
        const children = State.getChildLists(node.id);
        const expanded = node.expanded !== false;

        const childrenHtml = expanded ? `
          <ul class="folder-children">
            ${children.map((child) => renderListRow(child, true, state.activeNav, counts.lists[child.id] ?? 0)).join('')}
          </ul>
        ` : '';

        return `
          <li class="folder-row">
            <div class="folder-header-row ${isActive ? 'active' : ''}">
              <button type="button" class="folder-toggle-btn ${expanded ? '' : 'collapsed'}" data-toggle-folder="${escapeHtml(node.id)}" aria-label="フォルダ開閉">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
              <button type="button" class="node-select-btn" data-nav-type="folder" data-nav-id="${escapeHtml(node.id)}">
                <span class="folder-icon-badge" style="background:${color.bg};color:${color.text};">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"></path>
                  </svg>
                </span>
                <span class="nav-item-label">${escapeHtml(node.name)}</span>
                <span class="nav-count">${folderCount}</span>
              </button>
              <div class="node-actions-wrap">
                <button type="button" class="node-edit-btn" data-edit-node="${escapeHtml(node.id)}" title="編集" aria-label="${escapeHtml(node.name)}を編集">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                  </svg>
                </button>
              </div>
            </div>
            ${childrenHtml}
          </li>
        `;
      }
      return `<li>${renderListRow(node, false, state.activeNav, counts.lists[node.id] ?? 0)}</li>`;
    }).join('');
  }

  function renderListRow(listNode, isChild, activeNav, count) {
    const isActive = activeNav.type === 'list' && activeNav.id === listNode.id;
    const color = State.getColorById(listNode.colorId);
    const eyeIconHtml = listNode.hideFromSmartViews ? getEyeOffIconHtml(13) : '';
    return `
      <div class="list-item-row ${isChild ? 'is-child' : 'is-root'} ${isActive ? 'active' : ''}">
        <button type="button" class="node-select-btn" data-nav-type="list" data-nav-id="${escapeHtml(listNode.id)}">
          <span class="color-swatch-dot" style="background:${color.bg};border-color:${color.border};"></span>
          <span class="nav-item-label">${escapeHtml(listNode.name)}</span>
          ${eyeIconHtml}
          <span class="nav-count">${count}</span>
        </button>
        <div class="node-actions-wrap">
          <button type="button" class="node-edit-btn" data-edit-node="${escapeHtml(listNode.id)}" title="編集" aria-label="${escapeHtml(listNode.name)}を編集">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  function ensureCalendarWeekStart(state) {
    if (!calendarWeekStart) {
      const baseDate = (state.activeNav.type === 'smart' && state.activeNav.id === 'tomorrow')
        ? addDays(getTodayStr(), 1)
        : getTodayStr();
      calendarWeekStart = baseDate;
    }
    return calendarWeekStart;
  }

  function renderMainHeader(state) {
    el.mainHeader?.classList.toggle('is-calendar-mode', isCalendarView);
    el.mainViewTitle.classList.toggle('is-cal-range', isCalendarView);
    el.mainViewCount?.classList.toggle('hidden', isCalendarView);
    if (isCalendarView) {
      const startStr = ensureCalendarWeekStart(state);
      el.mainViewTitle.textContent = Calendar.getDateRangeTitle(startStr, state);
      el.mainViewTitle.setAttribute('role', 'button');
      el.mainViewTitle.setAttribute('tabindex', '0');
      el.mainViewTitle.setAttribute('title', 'タップして今日に戻る');
    } else {
      el.mainViewTitle.removeAttribute('role');
      el.mainViewTitle.removeAttribute('tabindex');
      el.mainViewTitle.removeAttribute('title');
      const filtered = State.getFilteredAndSortedTasks();
      el.mainViewTitle.textContent = State.getActiveViewTitle();
      el.mainViewCount.textContent = `${filtered.length}件`;
    }

    if (el.mainViewIcon) {
      let iconHtml = '';
      if (isCalendarView) {
        iconHtml = getSmartViewIcon('calendar');
      } else if (state.activeNav.type === 'smart') {
        const activeSmart = SMART_VIEWS.find((v) => v.id === state.activeNav.id);
        iconHtml = activeSmart ? getSmartViewIcon(activeSmart.icon) : '';
      } else if (state.activeNav.type === 'folder') {
        const folderNode = State.getNodeById(state.activeNav.id);
        if (folderNode) {
          const color = State.getColorById(folderNode.colorId);
          iconHtml = `<span class="folder-icon-badge" style="background:${color.bg};color:${color.text};"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"></path></svg></span>`;
        }
      } else if (state.activeNav.type === 'list') {
        const listNode = State.getNodeById(state.activeNav.id);
        if (listNode) {
          const color = State.getColorById(listNode.colorId);
          iconHtml = `<span class="color-swatch-dot" style="background:${color.bg};border-color:${color.border};"></span>`;
        }
      }
      el.mainViewIcon.innerHTML = iconHtml;
      el.mainViewIcon.classList.toggle('hidden', !iconHtml);
    }

    const pills = [];
    if (state.searchQuery && state.searchQuery.trim()) {
      pills.push(`
        <span class="filter-pill">
          検索: "${escapeHtml(state.searchQuery.trim())}"
          <button type="button" id="header-clear-search-btn" aria-label="検索解除" style="font-weight:700;">×</button>
        </span>
      `);
    }
    el.activeFilterPills.innerHTML = pills.join('');
    const clearSearchInline = document.getElementById('header-clear-search-btn');
    if (clearSearchInline) {
      clearSearchInline.addEventListener('click', () => {
        el.searchInput.value = '';
        State.setSearchQuery('');
      });
    }

    const isNext7View = state.activeNav.type === 'smart' && state.activeNav.id === 'next7';
    if (el.toggleCardsCollapseBtn) {
      el.toggleCardsCollapseBtn.classList.toggle('hidden', isCalendarView || !isNext7View);
      const isCardsCollapsed = Boolean(state.settings.cardsCollapsed);
      el.toggleCardsCollapseBtn.setAttribute('aria-pressed', String(isCardsCollapsed));
      el.toggleCardsCollapseBtn.classList.toggle('is-active', isCardsCollapsed);
      el.toggleCardsCollapseBtn.title = isCardsCollapsed ? 'タスクカードを表示' : 'タスクカードを非表示';
      el.cardsIconVisible?.classList.toggle('hidden', isCardsCollapsed);
      el.cardsIconHidden?.classList.toggle('hidden', !isCardsCollapsed);
    }

    if (el.toggleCalendarViewBtn) {
      el.toggleCalendarViewBtn.classList.toggle('is-active', isCalendarView);
      el.toggleCalendarViewBtn.setAttribute('aria-pressed', String(isCalendarView));
      el.toggleCalendarViewBtn.title = isCalendarView ? 'タスク一覧に戻る' : '週間カレンダーに切り替え';
      el.calIconCalendar?.classList.toggle('hidden', isCalendarView);
      el.calIconList?.classList.toggle('hidden', !isCalendarView);
    }
  }

  function renderBackupBanner(state) {
    const show = Storage.shouldShowBackupBanner(state);
    el.backupBanner.classList.toggle('hidden', !show);
  }

  function renderTimeline(state) {
    Timeline.renderMiniTimeline(el.miniTimelineSection, state, {
      getTaskBlockStyle: (task) => {
        const listNode = task.listId ? State.getNodeById(task.listId) : null;
        if (listNode) {
          return State.getColorById(listNode.colorId);
        }
        return { bg: '#E0E7FF', border: '#A5B4FC', text: '#3730A3' };
      },
      onToggleCollapse: () => {
        State.updateSettings({ timelineCollapsed: !state.settings.timelineCollapsed });
      },
      onSelectTask: (taskId) => {
        openDetailModal(taskId);
      },
      onSelectEmptySlot: (slot) => {
        openDetailModal(null, slot);
      }
    });
  }

  let calSlideAnimTimer = null;

  function shiftCalendarPeriod(direction, usePageStep = false) {
    const state = State.getState();
    calendarWeekStart = Calendar.shiftStartDate(ensureCalendarWeekStart(state), state, direction, usePageStep);
    if (state.settings.calendarDays === 'month') {
      calendarSelectedDate = null;
    }
    renderAll();

    if (el.calendarViewSection) {
      el.calendarViewSection.classList.remove('cal-slide-next', 'cal-slide-prev');
      void el.calendarViewSection.offsetWidth;
      el.calendarViewSection.classList.add(direction > 0 ? 'cal-slide-next' : 'cal-slide-prev');

      if (calSlideAnimTimer !== null) {
        clearTimeout(calSlideAnimTimer);
      }
      calSlideAnimTimer = window.setTimeout(() => {
        el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
        calSlideAnimTimer = null;
      }, 300);
    }
  }

  function renderCalendar(state) {
    if (!el.calendarViewSection) return;
    ensureCalendarWeekStart(state);
    const getTaskBlockStyle = (task) => {
      const listNode = task.listId ? State.getNodeById(task.listId) : null;
      if (listNode) {
        return State.getColorById(listNode.colorId);
      }
      return { bg: '#E0E7FF', border: '#A5B4FC', text: '#3730A3' };
    };
    const onToggleComplete = (taskId) => {
      const res = State.toggleTaskCompletion(taskId);
      if (res) {
        const msg = res.completed
          ? (res.generatedNextTask ? 'タスクを完了し、次回分を作成しました' : 'タスクを完了しました')
          : 'タスクを未完了に戻しました';
        showToast(msg, {
          undoAction: () => {
            State.undoLastCompletion();
            showToast('操作を取り消しました', { duration: 1200 });
          }
        });
      }
    };

    if (state.settings.calendarDays === 'month') {
      Calendar.renderMonthCalendar(el.calendarViewSection, state, calendarWeekStart, calendarSelectedDate, {
        getTaskBlockStyle,
        onSelectTask: (taskId) => {
          openDetailModal(taskId);
        },
        onToggleComplete,
        onSelectDate: (dateStr) => {
          calendarSelectedDate = dateStr;
          const d = dateStr.slice(0, 7);
          if (calendarWeekStart && calendarWeekStart.slice(0, 7) !== d) {
            calendarWeekStart = Calendar.getMonthStartStr(dateStr);
          }
          renderAll();
        },
        onOpenDayView: (dateStr) => {
          calendarWeekStart = dateStr;
          calendarSelectedDate = dateStr;
          State.updateSettings({ calendarDays: 'week' });
        }
      });
      return;
    }

    Calendar.renderVerticalCalendar(el.calendarViewSection, state, calendarWeekStart, {
      getTaskBlockStyle,
      onSelectTask: (taskId) => {
        openDetailModal(taskId);
      },
      onToggleComplete,
      onToggleCompactHours: (target) => {
        const prevCompact = Boolean(State.getState().settings.calendarCompactHours);
        const nextCompact = !prevCompact;
        Calendar.saveScrollPosition(el.calendarViewSection);
        Calendar.remapScrollForCompactChange(prevCompact, nextCompact, target);
        State.updateSettings({ calendarCompactHours: nextCompact });
      },
      onSelectEmptySlot: (slot) => {
        openDetailModal(null, slot);
      },
      onMoveDragStart: () => {
        el.sortGroupPopover?.classList.add('hidden');
      },
      onEdgePageShift: (direction) => {
        shiftCalendarPeriod(direction, true);
      },
      onResizeTask: (taskId, { startTime, endTime }) => {
        const task = State.getState().tasks.find((t) => t.id === taskId);
        if (!task || !task.dueDate || task.isAllDay) return;
        if (!startTime || !endTime) return;

        const startMin = timeToMinutes(startTime);
        const endMin = timeToMinutes(endTime);
        if (startMin === null || endMin === null || endMin <= startMin) return;
        if (task.startTime === startTime && task.endTime === endTime) return;

        State.updateTask(taskId, {
          isAllDay: false,
          startTime,
          endTime
        });
      },
      onMoveTask: (taskId, { dueDate, isAllDay, startTime, endTime }) => {
        const task = State.getState().tasks.find((t) => t.id === taskId);
        if (!task || !dueDate) return;

        if (isAllDay) {
          const alreadyAllDay = Boolean(task.isAllDay) || !task.startTime;
          if (task.dueDate === dueDate && alreadyAllDay) return;
          State.updateTask(taskId, {
            dueDate,
            isAllDay: true,
            startTime: null,
            endTime: null
          });
          return;
        }

        if (!startTime || !endTime) return;
        const startMin = timeToMinutes(startTime);
        const endMin = timeToMinutes(endTime);
        if (startMin === null || endMin === null || endMin <= startMin) return;
        if (
          task.dueDate === dueDate
          && !task.isAllDay
          && task.startTime === startTime
          && task.endTime === endTime
        ) {
          return;
        }

        State.updateTask(taskId, {
          dueDate,
          isAllDay: false,
          startTime,
          endTime
        });
      }
    });
  }

  function scrollToAndHighlightTask(taskId, { scroll = true } = {}) {
    if (scroll) {
      State.ensureTaskVisibleInPagination(taskId);
    }
    const card = el.taskListContainer.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
    if (!card) return;
    if (scroll) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    card.classList.remove('is-highlighted');
    void card.offsetWidth;
    card.classList.add('is-highlighted');
    setTimeout(() => card.classList.remove('is-highlighted'), 600);
  }

  function renderTasks(state) {
    el.taskListContainer.classList.toggle('is-flat-list', state.settings.listStyle === 'flat');
    const allFiltered = State.getFilteredAndSortedTasks();
    const limit = State.getVisibleLimit();
    const visibleTasks = allFiltered.slice(0, limit);
    const isNext7View = state.activeNav.type === 'smart' && state.activeNav.id === 'next7';
    const isAllView = state.activeNav.type === 'smart' && state.activeNav.id === 'all';
    const isSearching = Boolean(state.searchQuery && state.searchQuery.trim());

    if (allFiltered.length === 0 && !(isNext7View && !isSearching)) {
      el.taskListContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">✓</div>
          <div class="empty-state-title">表示するタスクがありません</div>
          <div class="empty-state-sub">${state.searchQuery ? '検索条件を変更するか、' : ''}右下の「＋」ボタンから新しいタスクを追加できます</div>
        </div>
      `;
      el.paginationContainer.classList.add('hidden');
      el.paginationContainer.innerHTML = '';
      return;
    }

    let groups = State.groupTasks(visibleTasks);

    // 「次の7日」表示中（検索時以外）は、タスクが0件の日も含めて今日〜6日後の7日分すべてを表示する
    if (isNext7View && !isSearching && state.settings.groupBy === 'date') {
      const todayStr = getTodayStr();
      const groupMap = new Map(groups.map((g) => [g.key, g]));
      const rebuiltGroups = [];

      if (groupMap.has('overdue')) {
        rebuiltGroups.push(groupMap.get('overdue'));
      }

      for (let i = 0; i <= 6; i += 1) {
        const dateStr = addDays(todayStr, i);
        if (state.settings.hideWeekends) {
          const [y, m, d] = dateStr.split('-').map(Number);
          const dow = new Date(y, m - 1, d).getDay();
          if (dow === 0 || dow === 6) continue;
        }
        const key = i === 0 ? 'today' : (i === 1 ? 'tomorrow' : dateStr);
        if (groupMap.has(key)) {
          rebuiltGroups.push(groupMap.get(key));
        } else {
          const title = i === 0 ? '今日' : (i === 1 ? '明日' : formatDateLabel(dateStr));
          rebuiltGroups.push({ key, title, isOverdue: false, tasks: [] });
        }
      }
      groups = rebuiltGroups;
    }

    const isSimple = state.settings.viewMode === 'simple';
    const isCardsCollapsed = isNext7View && Boolean(state.settings.cardsCollapsed);
    const todayStr = getTodayStr();

    el.taskListContainer.innerHTML = groups.map((group) => {
      if (isCardsCollapsed && group.isOverdue) {
        return '';
      }

      const isOverdueCollapsible = (isNext7View || isAllView) && group.isOverdue;
      const isCollapsed = isOverdueCollapsible && Boolean(state.settings.overdueCollapsed);

      const headerHtml = group.title ? (
        isOverdueCollapsible
          ? `<div class="task-group-header">
              <button type="button" class="task-group-collapse-btn js-overdue-collapse-toggle" aria-expanded="${!isCollapsed}" title="${isCollapsed ? '遅延タスクを展開' : '遅延タスクを折りたたむ'}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
                <span class="task-group-title is-overdue">${escapeHtml(group.title)}</span>
              </button>
              <span class="task-group-count is-overdue">${group.tasks.length}</span>
            </div>`
          : `<div class="task-group-header">
              <span class="task-group-title ${group.isOverdue ? 'is-overdue' : ''}">${escapeHtml(group.title)}</span>
              ${group.isHiddenList ? getEyeOffIconHtml(13) : ''}
              <span class="task-group-count">${group.tasks.length}</span>
            </div>`
      ) : '';

      // 「次の7日」表示中、遅延グループ以外の全7日分にタイムライン枠を挿入
      let groupTimelineDate = null;
      if (isNext7View && !group.isOverdue) {
        if (group.key === 'today') groupTimelineDate = todayStr;
        else if (group.key === 'tomorrow') groupTimelineDate = addDays(todayStr, 1);
        else if (/^\d{4}-\d{2}-\d{2}$/.test(group.key)) groupTimelineDate = group.key;
      }

      const groupTimelineHtml = groupTimelineDate
        ? `<div class="mini-timeline-section group-timeline-section" data-group-timeline-date="${groupTimelineDate}"></div>`
        : '';

      const isTimeSort = state.settings.sortBy === 'time_asc' || state.settings.sortBy === 'time_desc';
      const isDateContext = state.settings.groupBy === 'date'
        || (state.activeNav.type === 'smart' && (state.activeNav.id === 'today' || state.activeNav.id === 'tomorrow'));
      const shouldShowDivider = isTimeSort && isNext7View && isDateContext && group.key !== 'unscheduled' && group.key !== 'overdue';

      let cardsHtml = '';
      if (!isCollapsed && !isCardsCollapsed) {
        let prevIsTimed = null;
        cardsHtml = group.tasks.map((task) => {
          const isTimed = Boolean(task.dueDate && !task.isAllDay && task.startTime);
          const dividerHtml = (shouldShowDivider && prevIsTimed === true && !isTimed)
            ? '<div class="task-time-divider" aria-hidden="true"><span>終日</span></div>'
            : '';
          prevIsTimed = isTimed;
          return dividerHtml + renderTaskCard(task, state, isSimple);
        }).join('');
      }

      return `
        <div class="task-group ${isCollapsed ? 'is-collapsed' : ''}">
          ${headerHtml}
          ${groupTimelineHtml}
          ${(isCollapsed || isCardsCollapsed || cardsHtml === '') ? '' : `<div class="task-group-cards">${cardsHtml}</div>`}
        </div>
      `;
    }).join('');

    // 遅延グループの折りたたみ切り替え
    el.taskListContainer.querySelectorAll('.js-overdue-collapse-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        State.updateSettings({ overdueCollapsed: !state.settings.overdueCollapsed });
      });
    });

    // 挿入した7日分のタイムライン枠の中にタイムバーを描画する
    if (isNext7View) {
      el.taskListContainer.querySelectorAll('[data-group-timeline-date]').forEach((timelineEl) => {
        const targetDate = timelineEl.getAttribute('data-group-timeline-date');
        Timeline.renderMiniTimeline(timelineEl, state, {
          targetDate,
          getTaskBlockStyle: (task) => {
            const listNode = task.listId ? State.getNodeById(task.listId) : null;
            if (listNode) {
              return State.getColorById(listNode.colorId);
            }
            return { bg: '#E0E7FF', border: '#A5B4FC', text: '#3730A3' };
          },
          onToggleCollapse: () => {
            State.updateSettings({ timelineCollapsed: !state.settings.timelineCollapsed });
          },
          onSelectTask: (taskId) => {
            openDetailModal(taskId);
          },
          onSelectEmptySlot: (slot) => {
            openDetailModal(null, slot);
          }
        });
      });
    }

    // Pagination controls
    const remaining = allFiltered.length - visibleTasks.length;
    if (remaining > 0) {
      const nextStep = Math.min(50, remaining);
      el.paginationContainer.classList.remove('hidden');
      el.paginationContainer.innerHTML = `
        <button type="button" id="btn-show-more" class="btn btn-secondary btn-sm">さらに表示 (+${nextStep}件)</button>
        <button type="button" id="btn-show-all" class="btn btn-indigo-soft btn-sm">すべて表示 (残り${remaining}件)</button>
      `;
      document.getElementById('btn-show-more').addEventListener('click', () => State.showMoreTasks());
      document.getElementById('btn-show-all').addEventListener('click', () => State.showAllTasks(allFiltered.length));
    } else {
      el.paginationContainer.classList.add('hidden');
      el.paginationContainer.innerHTML = '';
    }
  }

function renderTaskCard(task, state, isSimple) {
        const listNode = task.listId ? State.getNodeById(task.listId) : null;
        const listColor = listNode ? State.getColorById(listNode.colorId) : null;
        const prio = PRIORITIES[task.priority] || PRIORITIES.none;

        // 左端アクセントバーの色
        let accentColor = prio.color;
        if (state.settings.leftBarColorMode === 'list') {
            accentColor = listColor ? listColor.border : '#CBD5E1';
        }

        const overdue = isOverdue(task);
        const todayStr = getTodayStr();
        const isToday = task.dueDate === todayStr;

        // 優先度フラグアイコン（優先度なしの場合もグレーで常時表示）
        const prioFlagHtml = `<span class="title-prio-flag ${prio.badgeClass}" title="優先度:${prio.label}" aria-label="優先度:${prio.label}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
            <line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" stroke-width="2.2"></line>
          </svg>
        </span>`;

        // リスト表示（丸ドット＋テキスト＋非表示リスト時は目の斜線アイコン）
        const hiddenEyeHtml = listNode?.hideFromSmartViews ? getEyeOffIconHtml(12) : '';
        const listBadgeHtml = listNode
            ? `<span class="meta-badge meta-badge-list" style="color:${listColor.text};"><span class="meta-list-dot" style="background:${listColor.border};"></span>${escapeHtml(listNode.name)}${hiddenEyeHtml}</span>`
            : `<span class="meta-badge meta-badge-list"><span class="meta-list-dot"></span>INBOX</span>`;

        // 日程・時間表示（所要時間は非表示）
        let dateBadgeHtml = '';
        if (task.dueDate || (!task.isAllDay && task.startTime)) {
            const dateText = task.dueDate ? formatDateLabel(task.dueDate) : '';
            let timeText = '';
            if (!task.isAllDay && task.startTime) {
                timeText = task.endTime ? `${task.startTime}〜${task.endTime}` : task.startTime;
            }
            const badgeClass = overdue ? 'meta-badge-overdue' : (isToday ? 'meta-badge-today' : '');
            dateBadgeHtml = `
        <span class="meta-badge meta-badge-date ${badgeClass}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
          ${dateText ? `<span>${escapeHtml(dateText)}</span>` : ''}
          ${timeText ? `<span class="meta-time-range">${escapeHtml(timeText)}</span>` : ''}
        </span>
      `;
        } else {
            dateBadgeHtml = `
        <span class="meta-badge meta-badge-date is-unset">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
          ${isSimple ? '' : '<span>日付なし</span>'}
        </span>
      `;
        }

        // 繰り返し表示
        const recurBadgeHtml = task.recurrence && task.recurrence !== 'none'
            ? `<span class="meta-badge meta-badge-recur" title="${escapeHtml(RECURRENCE_LABELS[task.recurrence] || '')}">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
          ${isSimple ? '' : escapeHtml(RECURRENCE_LABELS[task.recurrence] || '')}
        </span>`
            : '';

        // 依頼中表示（詳細表示のときだけ、繰り返しの後ろに配置）
        const waitingBadgeHtml = task.isWaiting
            ? `<span class="meta-badge meta-badge-waiting" title="依頼中" aria-label="依頼中">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
            <circle cx="8.5" cy="7" r="4"></circle>
            <polyline points="17 11 19 13 23 9"></polyline>
          </svg>
        </span>`
            : '';

        const memoHtml = (!isSimple && task.memo)
            ? `<div class="task-card-memo">${escapeHtml(task.memo)}</div>`
            : '';

        const cardClasses = [
            'task-card',
            isSimple ? 'mode-simple' : 'mode-detailed',
            task.isWaiting ? 'is-waiting' : '',
            task.completed ? 'is-completed' : ''
        ].filter(Boolean).join(' ');

        return `
      <article class="${cardClasses}" data-task-id="${escapeHtml(task.id)}" tabindex="0">
        <div class="task-card-accent" style="background:${accentColor};"></div>
        <button type="button" class="task-check-btn ${task.completed ? 'checked' : ''}" data-action="toggle-complete" data-task-id="${escapeHtml(task.id)}" aria-label="${task.completed ? '未完了に戻す' : '完了にする'}">
          ${task.completed ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </button>
        <div class="task-card-body">
          <div class="task-card-top">
            <div class="task-card-title-row">
              ${prioFlagHtml}
              <span class="task-card-title">${escapeHtml(task.title)}</span>
            </div>
          </div>
          ${memoHtml}
          <div class="task-card-meta">
            ${listBadgeHtml}
            ${dateBadgeHtml}
            ${recurBadgeHtml}
            ${waitingBadgeHtml}
          </div>
        </div>
      </article>
    `;
    }

  function renderFabControls(state) {
    const groupLabels = {
      none: 'なし',
      date: '日付',
      list: 'リスト',
      priority: '優先度'
    };
    const currentGroup = state.settings.groupBy || 'date';

    el.sortGroupPopover.querySelectorAll('[data-group]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-group') === currentGroup);
    });

    if (el.groupByCurrentText) {
      el.groupByCurrentText.textContent = groupLabels[currentGroup] || '日付';
    }

    const sortBy = state.settings.sortBy || 'time_asc';
    el.sortGroupPopover.querySelectorAll('[data-sort]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-sort') === sortBy);
    });

    el.sortGroupPopover.querySelectorAll('[data-view-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view-mode') === (state.settings.viewMode || 'detailed'));
    });

    if (el.settingShowCompleted) {
      el.settingShowCompleted.checked = Boolean(state.settings.showCompletedInLists);
    }
    if (el.toggleHideWeekends) {
      el.toggleHideWeekends.checked = !state.settings.hideWeekends;
    }
    if (el.sortGroupPopover) {
      el.sortGroupPopover.classList.toggle('is-calendar-mode', isCalendarView);
      const rawCalDays = state.settings.calendarDays;
      const currentCalDays = (rawCalDays === 'week' || rawCalDays === 'month') ? rawCalDays : String(Number(rawCalDays) || 7);
      el.sortGroupPopover.querySelectorAll('[data-cal-days]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-cal-days') === currentCalDays);
      });
      if (el.calWeekSubLabel) {
        el.calWeekSubLabel.textContent = state.settings.hideWeekends
          ? '月〜金'
          : '月〜日';
      }
    }
  }

  /* =========================================================
     List Dropdown Population (Tree Menu)
     ========================================================= */

  function renderTreeListMenu(menuEl, selectedListId) {
    const roots = State.getRootNodes();
    const items = [];

    items.push(`
      <button type="button" class="custom-list-option ${!selectedListId ? 'active' : ''}" data-select-list-id="">
        <span class="color-swatch-dot" style="background:#e2e8f0;border-color:#cbd5e1;"></span>
        <span class="custom-list-option-label">INBOX（未分類）</span>
      </button>
    `);

    roots.forEach((node) => {
      const color = State.getColorById(node.colorId);
      if (node.type === 'folder') {
        const children = State.getChildLists(node.id);
        if (children.length === 0) return;

        items.push(`
          <div class="custom-list-folder-header">
            <span class="folder-icon-badge" style="background:${color.bg};color:${color.text};">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"></path>
              </svg>
            </span>
            <span>${escapeHtml(node.name)}</span>
          </div>
        `);

        children.forEach((child) => {
          const childColor = State.getColorById(child.colorId);
          const isActive = selectedListId === child.id;
          const childEyeHtml = child.hideFromSmartViews ? getEyeOffIconHtml(12) : '';
          items.push(`
            <button type="button" class="custom-list-option is-child ${isActive ? 'active' : ''}" data-select-list-id="${escapeHtml(child.id)}">
              <span class="color-swatch-dot" style="background:${childColor.bg};border-color:${childColor.border};"></span>
              <span class="custom-list-option-label">${escapeHtml(child.name)}</span>
              ${childEyeHtml}
            </button>
          `);
        });
      } else {
        const isActive = selectedListId === node.id;
        const nodeEyeHtml = node.hideFromSmartViews ? getEyeOffIconHtml(12) : '';
        items.push(`
          <button type="button" class="custom-list-option ${isActive ? 'active' : ''}" data-select-list-id="${escapeHtml(node.id)}">
            <span class="color-swatch-dot" style="background:${color.bg};border-color:${color.border};"></span>
            <span class="custom-list-option-label">${escapeHtml(node.name)}</span>
            ${nodeEyeHtml}
          </button>
        `);
      }
    });

    menuEl.innerHTML = items.join('');
  }

  function applyListSelectionUI(inputEl, dotEl, nameEl, menuEl, listId) {
    const val = listId || '';
    inputEl.value = val;
    const listNode = val ? State.getNodeById(val) : null;

    if (listNode) {
      const color = State.getColorById(listNode.colorId);
      dotEl.style.background = color.border;
      nameEl.textContent = listNode.name;
      nameEl.style.color = color.text;
    } else {
      dotEl.style.background = 'var(--text-muted)';
      nameEl.textContent = 'INBOX（未分類）';
      nameEl.style.color = 'var(--text-secondary)';
    }

    if (menuEl) {
      renderTreeListMenu(menuEl, val);
    }
  }

  function closeDetailMoreMenu() {
    el.detailMoreMenu?.classList.add('hidden');
    el.detailMoreBtn?.setAttribute('aria-expanded', 'false');
  }

  function closeAllCustomListMenus() {
    el.detailListMenu?.classList.add('hidden');
    el.detailListBtn?.setAttribute('aria-expanded', 'false');
    closeDetailMoreMenu();
  }

  function getDefaultContextListAndDate() {
    const state = State.getState();
    const { type, id } = state.activeNav;
    let listId = '';
    let dueDate = '';

    if (type === 'list') {
      listId = id;
    } else if (type === 'folder') {
      const children = State.getChildLists(id);
      if (children.length > 0) listId = children[0].id;
    } else if (type === 'smart') {
      if (id === 'today') dueDate = getTodayStr();
      else if (id === 'tomorrow') dueDate = addDays(getTodayStr(), 1);
    }
    return { listId, dueDate };
  }

  /* =========================================================
     New Task Draft
     ========================================================= */

  function clearNewTaskDraft() {
    newTaskDraft = null;
  }

  function collectRawDetailDraftPayload() {
    return {
      ...collectDetailFormPayload(),
      title: el.detailTitle.value
    };
  }

  function saveDetailNewDraft() {
    const payload = collectRawDetailDraftPayload();
    const currentSnap = JSON.stringify(payload);
    const hasContent = payload.title.trim() !== '' || payload.memo.trim() !== '';
    if (!isRestoredNewDraft && !hasContent && currentSnap === detailNewInitialSnapshot) {
      return;
    }
    newTaskDraft = {
      mode: 'detail',
      payload
    };
  }

  function handleTaskAddButtonClick() {
    const draft = newTaskDraft;
    clearNewTaskDraft();

    if (draft) {
      openDetailModal(null, draft.payload, { restoredFromDraft: true });
      return;
    }
    openDetailModal(null);
  }

  function syncDetailDateChips() {
    const today = getTodayStr();
    const tomorrow = addDays(today, 1);
    const nextMonday = getNextMonday(today);
    const val = el.detailDueDate.value;
    el.taskDetailModal.querySelectorAll('[data-detail-date]').forEach((btn) => {
      const mode = btn.getAttribute('data-detail-date');
      const active = (mode === 'today' && val === today)
        || (mode === 'tomorrow' && val === tomorrow)
        || (mode === 'next_monday' && val === nextMonday);
      btn.classList.toggle('active', active);
    });
  }

  // ▼ ここから追加
  function renderDateSuggestionBar(inputEl, suggestEl, currentDateVal) {
    if (!inputEl || !suggestEl) return;
    const suggestion = extractDateSuggestion(inputEl.value);
    if (!suggestion || suggestion.dateStr === currentDateVal) {
      suggestEl.classList.add('hidden');
      suggestEl.innerHTML = '';
      return;
    }

    suggestEl.innerHTML = `
      <button
        type="button"
        class="date-suggest-chip"
        data-apply-suggest-date="${escapeHtml(suggestion.dateStr)}"
        data-cleaned-title="${escapeHtml(suggestion.cleanedTitle)}"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
        <span>${escapeHtml(suggestion.label)}</span>
      </button>
    `;
    suggestEl.classList.remove('hidden');
  }

  function clearDateSuggestionBar(suggestEl) {
    if (!suggestEl) return;
    suggestEl.classList.add('hidden');
    suggestEl.innerHTML = '';
  }
  // ▲ ここまで追加

  /* =========================================================
     Detail Add / Edit Modal (with Backdrop Auto-Save)
     ========================================================= */

  function openDetailModal(taskId = null, prefill = null, { restoredFromDraft = false } = {}) {
    editingTaskId = taskId;
    detailOriginalSnapshot = null;
    detailNewInitialSnapshot = null;
    isRestoredNewDraft = !taskId && Boolean(restoredFromDraft);

    if (taskId) {
      const task = State.getState().tasks.find((t) => t.id === taskId);
      if (!task) return;

      el.detailCompleteToggle.classList.remove('hidden');
      el.detailCompleteToggle.classList.toggle('checked', task.completed);
      el.detailCompleteToggle.innerHTML = task.completed
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
        : '';

      el.detailDuplicateBtn.classList.remove('hidden');
      el.detailDeleteBtn.classList.remove('hidden');
      el.detailAutosaveHint?.classList.add('hidden');
      el.detailModalFooter.classList.remove('hidden');
      el.detailSaveBtn.textContent = '保存';

      el.detailTitle.value = task.title;
      applyListSelectionUI(el.detailList, el.detailListDot, el.detailListName, el.detailListMenu, task.listId || '');
      closeAllCustomListMenus();
      // ▼ 変更：リスケジュール画面から日付が引き継がれていればそちらを優先
      el.detailDueDate.value = prefill?.dueDate !== undefined ? (prefill.dueDate || '') : (task.dueDate || '');
      el.detailAllDay.checked = Boolean(task.isAllDay);
      el.detailStartTime.value = task.startTime || '';
      el.detailEndTime.value = task.endTime || '';
      setDetailPriority(task.priority || 'none');
      el.detailRecurrence.value = task.recurrence || 'none';
      el.detailWaiting.checked = Boolean(task.isWaiting);
      el.detailMemo.value = task.memo || '';

      syncDetailTimeVisibility();
      detailDurationMinutes = getDurationMinutes(task.startTime, task.endTime) || 60;
      // ▼ 変更：引き継いだ日付も「変更あり」として自動保存されるよう元のタスク状態で記憶
      detailOriginalSnapshot = JSON.stringify({
        title: task.title.trim(),
        listId: task.listId || null,
        dueDate: task.dueDate || null,
        isAllDay: !task.dueDate || Boolean(task.isAllDay),
        startTime: (!task.dueDate || task.isAllDay) ? null : (task.startTime || null),
        endTime: (!task.dueDate || task.isAllDay) ? null : (task.endTime || null),
        priority: task.priority || 'none',
        recurrence: task.recurrence || 'none',
        isWaiting: Boolean(task.isWaiting),
        memo: task.memo || ''
      });
    } else {
      // ▼ 追加：新規追加時は60分にリセット
      detailDurationMinutes = 60;
      const defaults = getDefaultContextListAndDate();
      el.detailCompleteToggle.classList.add('hidden');
      el.detailDuplicateBtn.classList.add('hidden');
      el.detailDeleteBtn.classList.add('hidden');
      el.detailAutosaveHint?.classList.add('hidden');
      el.detailModalFooter.classList.remove('hidden');
      el.detailSaveBtn.textContent = 'タスクを作成';

      el.detailTitle.value = prefill?.title || '';
      const initListId = prefill?.listId !== undefined ? prefill.listId : defaults.listId;
      applyListSelectionUI(el.detailList, el.detailListDot, el.detailListName, el.detailListMenu, initListId);
      closeAllCustomListMenus();
      el.detailDueDate.value = prefill?.dueDate !== undefined ? prefill.dueDate : defaults.dueDate;
      const hasPrefillTime = Boolean(prefill?.startTime);
      el.detailAllDay.checked = !hasPrefillTime;
      el.detailStartTime.value = prefill?.startTime || '09:00';
      el.detailEndTime.value = prefill?.endTime || '10:00';
      detailDurationMinutes = hasPrefillTime
        ? (getDurationMinutes(el.detailStartTime.value, el.detailEndTime.value) || 60)
        : 60;
      setDetailPriority(prefill?.priority || 'none');
      el.detailRecurrence.value = prefill?.recurrence || 'none';
      el.detailWaiting.checked = Boolean(prefill?.isWaiting);
      el.detailMemo.value = prefill?.memo || '';
      syncDetailTimeVisibility();
      detailNewInitialSnapshot = JSON.stringify(collectRawDetailDraftPayload());
    }
    syncDetailRecurrenceChip();
    renderDateSuggestionBar(el.detailTitle, el.detailDateSuggest, el.detailDueDate.value); //
    el.taskDetailModal.classList.remove('hidden');
    if (!taskId) {
      setTimeout(() => el.detailTitle.focus(), 60);
    }
  }

  function updateDetailListDisplay() {
    applyListSelectionUI(el.detailList, el.detailListDot, el.detailListName, el.detailListMenu, el.detailList.value);
  }

  function setDetailPriority(priority) {
    const key = PRIORITIES[priority] ? priority : 'none';
    el.detailPriorityGroup.querySelectorAll('[data-priority]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-priority') === key);
    });

    el.detailPriorityBtn.dataset.currentPriority = key;
    el.detailPriorityIcon.setAttribute('fill', key === 'none' ? 'none' : 'currentColor');
  }

  function getSelectedDetailPriority() {
    const active = el.detailPriorityGroup.querySelector('.priority-menu-item.active');
    return active ? active.getAttribute('data-priority') : 'none';
  }

  function syncDetailTimeVisibility() {
    const hasDate = Boolean(el.detailDueDate.value);
    el.detailDueDate.parentElement?.classList.toggle('is-empty', !hasDate);
    if (!hasDate) {
      el.detailAllDay.checked = true;
    }
    el.detailAllDay.disabled = false;

    const isAllDay = el.detailAllDay.checked;
    el.detailTimeFields.classList.toggle('is-disabled', isAllDay);
    el.detailStartTime.disabled = isAllDay;
    el.detailEndTime.disabled = isAllDay;
    el.taskDetailModal.querySelectorAll('[data-duration-preset]').forEach((btn) => {
      btn.disabled = isAllDay;
    });

    if (!isAllDay) {
      if (!el.detailStartTime.value) el.detailStartTime.value = '09:00';
      if (!el.detailEndTime.value) el.detailEndTime.value = '10:00';
    }
    updateDurationPreview();
    syncDetailDateChips();
  }

  function syncDetailRecurrenceChip() {
    if (!el.detailRecurrence || !el.detailRecurrenceWrap || !el.detailRecurrenceLabel) return;
    const val = el.detailRecurrence.value || 'none';
    const isActive = val !== 'none';
    el.detailRecurrenceWrap.classList.toggle('is-active', isActive);
    el.detailRecurrenceLabel.textContent = isActive ? (RECURRENCE_LABELS[val] || val) : '';
  }

  function updateDurationPreview() {
    if (!el.detailDurationText) return;
    const dur = getDurationMinutes(el.detailStartTime.value, el.detailEndTime.value);
    if (!dur) {
      el.detailDurationText.textContent = '--';
      return;
    }
    const h = Math.floor(dur / 60);
    const m = dur % 60;
    if (h > 0 && m === 30) {
      el.detailDurationText.textContent = `${h}.5h`;
    } else if (h > 0 && m > 0) {
      el.detailDurationText.textContent = `${h}h${m}m`;
    } else if (h > 0) {
      el.detailDurationText.textContent = `${h}h`;
    } else {
      el.detailDurationText.textContent = `${m}m`;
    }
  }

  function collectDetailFormPayload() {
    const hasDate = Boolean(el.detailDueDate.value);
    const isAllDay = !hasDate || el.detailAllDay.checked;
    return {
      title: el.detailTitle.value.trim(),
      listId: el.detailList.value || null,
      dueDate: el.detailDueDate.value || null,
      isAllDay,
      startTime: isAllDay ? null : (el.detailStartTime.value || null),
      endTime: isAllDay ? null : (el.detailEndTime.value || null),
      priority: getSelectedDetailPriority(),
      recurrence: el.detailRecurrence.value || 'none',
      isWaiting: el.detailWaiting.checked,
      memo: el.detailMemo.value
    };
  }

  function buildGoogleCalendarUrl(payload) {
    const title = payload.title || '無題のタスク';
    const baseDate = payload.dueDate || getTodayStr();
    const compactDate = baseDate.replace(/-/g, '');

    let datesParam = '';
    if (payload.isAllDay || !payload.startTime) {
      const nextDate = addDays(baseDate, 1).replace(/-/g, '');
      datesParam = `${compactDate}/${nextDate}`;
    } else {
      const startCompact = payload.startTime.replace(':', '') + '00';
      let endCompact = '';
      if (payload.endTime && timeToMinutes(payload.endTime) > timeToMinutes(payload.startTime)) {
        endCompact = payload.endTime.replace(':', '') + '00';
      } else {
        const fallbackEndMin = Math.min(1439, (timeToMinutes(payload.startTime) ?? 540) + 60);
        endCompact = minutesToTime(fallbackEndMin).replace(':', '') + '00';
      }
      datesParam = `${compactDate}T${startCompact}/${compactDate}T${endCompact}`;
    }

    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: datesParam,
      ctz: 'Asia/Tokyo'
    });

    if (payload.memo && payload.memo.trim()) {
      params.set('details', payload.memo.trim());
    }

    const rruleMap = {
      daily: 'RRULE:FREQ=DAILY',
      weekdays: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
      weekly: 'RRULE:FREQ=WEEKLY',
      monthly: 'RRULE:FREQ=MONTHLY'
    };
    if (rruleMap[payload.recurrence]) {
      params.set('recur', rruleMap[payload.recurrence]);
    }

    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  

  function closeDetailModal({ autoSave = false, saveDraft = false } = {}) {
    if (autoSave && editingTaskId) {
      const payload = collectDetailFormPayload();

      // 終了時刻が開始時刻以前の場合は保存せず通知する
      if (!payload.isAllDay && payload.startTime && payload.endTime) {
        if (timeToMinutes(payload.endTime) <= timeToMinutes(payload.startTime)) {
          showToast('終了時刻が開始時刻以前のため保存しませんでした');
          editingTaskId = null;
          detailOriginalSnapshot = null;
          detailNewInitialSnapshot = null;
          isRestoredNewDraft = false;
          closeAllCustomListMenus();
          el.detailPriorityGroup.classList.add('hidden');
          el.detailPriorityBtn.setAttribute('aria-expanded', 'false');
          el.taskDetailModal.classList.add('hidden');
          return;
        }
      }

      const currentSnap = JSON.stringify(payload);
      if (currentSnap !== detailOriginalSnapshot && payload.title) {
        const targetId = editingTaskId;
        State.updateTask(targetId, payload);
        showToast('変更内容を自動保存しました');
        setTimeout(() => scrollToAndHighlightTask(targetId, { scroll: false }), 50);
      }
    } else if (!editingTaskId) {
      if (saveDraft) {
        saveDetailNewDraft();
      } else {
        clearNewTaskDraft();
      }
    }
    editingTaskId = null;
    detailOriginalSnapshot = null;
    detailNewInitialSnapshot = null;
    isRestoredNewDraft = false;
    closeAllCustomListMenus();
    el.detailPriorityGroup.classList.add('hidden');
    el.detailPriorityBtn.setAttribute('aria-expanded', 'false');
    el.taskDetailModal.classList.add('hidden');
  }

  /* =========================================================
     Reschedule Modal & Swipe Left on Task Cards
     ========================================================= */

  const RESCHEDULE_WEEKDAYS = [
    { dow: 1, label: '月', cls: '' },
    { dow: 2, label: '火', cls: '' },
    { dow: 3, label: '水', cls: '' },
    { dow: 4, label: '木', cls: '' },
    { dow: 5, label: '金', cls: '' },
    { dow: 6, label: '土', cls: 'is-sat' },
    { dow: 0, label: '日', cls: 'is-sun' }
  ];

  function getUpcomingDateForWeekday(targetDow, baseDateStr) {
    const baseDate = new Date(`${baseDateStr}T00:00:00`);
    const baseDow = baseDate.getDay();
    const diff = (targetDow - baseDow + 7) % 7 || 7;
    return addDays(baseDateStr, diff);
  }

  function formatShortMonthDay(dateStr) {
    const [, m, d] = dateStr.split('-').map(Number);
    return `${m}/${d}`;
  }

  function openRescheduleModal(taskId) {
    if (!el.rescheduleModal) return;
    const task = State.getState().tasks.find((t) => t.id === taskId);
    if (!task) return;

    reschedulingTaskId = taskId;
    const todayStr = getTodayStr();
    const tomorrowStr = addDays(todayStr, 1);

    el.rescheduleModalTitle.textContent = task.title;
    if (task.dueDate) {
      el.rescheduleCurrentDate.textContent = `現在: ${formatDateLabel(task.dueDate)}`;
      el.rescheduleCurrentDate.classList.toggle('is-overdue', isOverdue(task));
    } else {
      el.rescheduleCurrentDate.textContent = '現在: 日付未設定';
      el.rescheduleCurrentDate.classList.remove('is-overdue');
    }

    el.rescheduleDateInput.value = task.dueDate || '';

    const actionDowLabels = ['日', '月', '火', '水', '木', '金', '土'];
    const formatActionSubDate = (dateStr) => {
      const dObj = new Date(`${dateStr}T00:00:00`);
      return `${formatShortMonthDay(dateStr)} ${actionDowLabels[dObj.getDay()]}`;
    };

    el.rescheduleModal.querySelectorAll('[data-reschedule-action]').forEach((btn) => {
      const action = btn.getAttribute('data-reschedule-action');
      const isCurrent = (action === 'today' && task.dueDate === todayStr)
        || (action === 'tomorrow' && task.dueDate === tomorrowStr)
        || (action === 'clear' && !task.dueDate);
      btn.classList.toggle('is-current', isCurrent);

      if (action === 'today') {
        btn.classList.add('is-date-label');
        btn.innerHTML = `<span class="reschedule-action-title">今日</span><span class="reschedule-action-date">${formatActionSubDate(todayStr)}</span>`;
      } else if (action === 'tomorrow') {
        btn.classList.add('is-date-label');
        btn.innerHTML = `<span class="reschedule-action-title">明日</span><span class="reschedule-action-date">${formatActionSubDate(tomorrowStr)}</span>`;
      }
    });

    const toLocalDateStr = (d) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const MAX_RESCHEDULE_DAYS = 30;
    const todayObj = new Date(`${todayStr}T00:00:00`);
    const todayDowFromMon = (todayObj.getDay() + 6) % 7; // 月=0 ... 日=6
    const weekGroupsMap = new Map();

    const getWeekCaption = (weekOffset) => {
      if (weekOffset === 0) return '今週';
      if (weekOffset === 1) return '来週';
      if (weekOffset === 2) return '再来週';
      return `${weekOffset}週後`;
    };

    for (let i = 1; i <= MAX_RESCHEDULE_DAYS; i += 1) {
      const d = new Date(todayObj);
      d.setDate(todayObj.getDate() + i);
      const dow = d.getDay();
      const meta = RESCHEDULE_WEEKDAYS.find((item) => item.dow === dow);
      const dateStr = toLocalDateStr(d);
      const weekOffset = Math.floor((todayDowFromMon + i) / 7);

      if (!weekGroupsMap.has(weekOffset)) {
        weekGroupsMap.set(weekOffset, []);
      }
      weekGroupsMap.get(weekOffset).push({
        dateStr,
        label: meta ? meta.label : actionDowLabels[dow],
        cls: meta ? meta.cls : '',
        isCurrent: task.dueDate === dateStr,
        ariaDate: formatDateLabel(dateStr),
      });
    }

    const renderDowBtn = ({ dateStr, label, cls, isCurrent, ariaDate }) => `
      <button
        type="button"
        class="reschedule-dow-btn ${cls} ${isCurrent ? 'is-current' : ''}"
        data-reschedule-date="${dateStr}"
        aria-label="${escapeHtml(`${label}曜日（${ariaDate}）に変更`)}"
      >
        <span class="reschedule-dow-label">${label}</span>
        <span class="reschedule-dow-date">${formatShortMonthDay(dateStr)}</span>
      </button>
    `;

    const renderWeekGroup = (title, items) => `
      <div class="reschedule-week-group">
        <div class="reschedule-week-caption">${title}</div>
        <div class="reschedule-week-row">
          ${items.map(renderDowBtn).join('')}
        </div>
      </div>
    `;

    const groupHtml = [];
    const sortedOffsets = Array.from(weekGroupsMap.keys()).sort((a, b) => a - b);
    sortedOffsets.forEach((offset, idx) => {
      if (idx > 0) {
        groupHtml.push('<div class="reschedule-week-divider" aria-hidden="true"></div>');
      }
      groupHtml.push(renderWeekGroup(getWeekCaption(offset), weekGroupsMap.get(offset)));
    });

    el.rescheduleWeekdayGrid.classList.add('is-timeline');
    el.rescheduleWeekdayGrid.innerHTML = groupHtml.join('');
    el.rescheduleWeekdayGrid.scrollLeft = 0;

    el.rescheduleModal.classList.remove('hidden');
  }

  function closeRescheduleModal() {
    reschedulingTaskId = null;
    el.rescheduleModal?.classList.add('hidden');
  }

  function applyReschedule(targetDate) {
    if (el.rescheduleModal?.dataset.closing === '1') return;
    const taskId = reschedulingTaskId;
    if (!taskId) return;

    const task = State.getState().tasks.find((t) => t.id === taskId);
    if (!task) {
      closeModalWithSlide(el.rescheduleModal, closeRescheduleModal);
      return;
    }

    const prevSchedule = {
      dueDate: task.dueDate || null,
      isAllDay: Boolean(task.isAllDay),
      startTime: task.startTime || null,
      endTime: task.endTime || null
    };

    const nextDate = targetDate || null;
    if (prevSchedule.dueDate === nextDate) {
      closeModalWithSlide(el.rescheduleModal, closeRescheduleModal);
      return;
    }

    const nextUpdates = nextDate
      ? { dueDate: nextDate }
      : { dueDate: null, isAllDay: true, startTime: null, endTime: null };

    State.updateTask(taskId, nextUpdates);
    closeModalWithSlide(el.rescheduleModal, closeRescheduleModal);

    const msg = nextDate
      ? `「${task.title}」を ${formatDateLabel(nextDate)} に変更しました`
      : `「${task.title}」の日付を解除しました`;

    showToast(msg, {
      undoAction: () => {
        State.updateTask(taskId, prevSchedule);
        showToast('元のスケジュールに戻しました', { duration: 1400 });
      }
    });
  }

  function setupTaskCardSwipeReschedule() {
    if (!el.taskListContainer) return;

    const TRIGGER_THRESHOLD = 54;
    const MAX_PULL = 80;
    let startX = 0;
    let startY = 0;
    let activeCard = null;
    let activeTaskId = null;
    let lock = null; // null | 'horizontal' | 'vertical'
    let currentOffset = 0;
    let vibrated = false;

    const resetCardVisual = (card) => {
      if (!card) return;
      card.classList.remove('is-swiping');
      card.classList.add('is-swipe-returning');
      card.style.transform = '';
      setTimeout(() => {
        card.classList.remove('is-swipe-returning', 'is-swipe-ready');
      }, 240);
    };

    el.taskListContainer.addEventListener('touchstart', (e) => {
      if (isCalendarView || e.touches.length !== 1) return;
      if (e.target.closest('.task-check-btn')) return;

      const card = e.target.closest('.task-card[data-task-id]');
      if (!card) return;

      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      activeCard = card;
      activeTaskId = card.getAttribute('data-task-id');
      lock = null;
      currentOffset = 0;
      vibrated = false;
    }, { passive: true });

    el.taskListContainer.addEventListener('touchmove', (e) => {
      if (!activeCard || e.touches.length !== 1) return;

      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (lock === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx) * 0.85 || dx > 0) {
          lock = 'vertical';
          activeCard = null;
          activeTaskId = null;
          return;
        }
        lock = 'horizontal';
        activeCard.classList.remove('is-swipe-returning');
        activeCard.classList.add('is-swiping');
      }

      if (lock !== 'horizontal') return;

      if (e.cancelable) e.preventDefault();

      const rawPull = Math.max(0, -dx);
      const damped = rawPull <= TRIGGER_THRESHOLD
        ? rawPull
        : TRIGGER_THRESHOLD + (rawPull - TRIGGER_THRESHOLD) * 0.35;
      currentOffset = Math.min(MAX_PULL, damped);
      activeCard.style.transform = `translateX(${-currentOffset}px)`;

      const isReady = rawPull >= TRIGGER_THRESHOLD;
      activeCard.classList.toggle('is-swipe-ready', isReady);
      if (isReady && !vibrated) {
        vibrated = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      } else if (!isReady) {
        vibrated = false;
      }
    }, { passive: false });

    const finishSwipe = (shouldTrigger) => {
      if (!activeCard) return;
      const card = activeCard;
      const taskId = activeTaskId;
      const wasHorizontal = lock === 'horizontal';
      const didTrigger = shouldTrigger && wasHorizontal && card.classList.contains('is-swipe-ready');

      activeCard = null;
      activeTaskId = null;
      lock = null;

      if (wasHorizontal) {
        resetCardVisual(card);
        suppressTaskCardClickUntil = Date.now() + (didTrigger ? 420 : 260);
        if (didTrigger && taskId) {
          openRescheduleModal(taskId);
        }
      }
      currentOffset = 0;
      vibrated = false;
    };

    el.taskListContainer.addEventListener('touchend', () => finishSwipe(true), { passive: true });
    el.taskListContainer.addEventListener('touchcancel', () => finishSwipe(false), { passive: true });
  }

  /* =========================================================
     Folder / List Editor Modal
     ========================================================= */

  function openNodeEditorModal(nodeId = null) {
    editingNodeId = nodeId;
    const node = nodeId ? State.getNodeById(nodeId) : null;

    el.nodeEditorTitle.textContent = node
      ? (node.type === 'folder' ? 'フォルダの編集' : 'リストの編集')
      : 'フォルダ・リストの新規作成';
    el.nodeDeleteBtn.classList.toggle('hidden', !node);
    el.nodeOrderGroup.classList.toggle('hidden', !node);
    el.nodeTypeGroup.closest('.form-group')?.classList.toggle('hidden', Boolean(node));

    const type = node ? node.type : 'list';
    setNodeType(type);
    el.nodeNameInput.value = node ? node.name : '';
    if (el.nodeHideSmartInput) {
      el.nodeHideSmartInput.checked = Boolean(node?.hideFromSmartViews);
    }

    populateParentFolderOptions(node ? node.id : null, node ? node.parentId : null);
    renderPastelColorPicker(node ? node.colorId : PASTEL_COLORS[0].id);
    renderNodeOrderPreview();

    el.nodeEditorModal.classList.remove('hidden');
    setTimeout(() => el.nodeNameInput.focus(), 60);
  }

  function renderNodeOrderPreview() {
    if (!editingNodeId || !el.nodeOrderPreview) return;
    const node = State.getNodeById(editingNodeId);
    if (!node) return;

    const parentId = node.parentId || null;
    const parentFolder = parentId ? State.getNodeById(parentId) : null;
    const siblings = parentId ? State.getChildLists(parentId) : State.getRootNodes();
    const currentIdx = siblings.findIndex((n) => n.id === editingNodeId);

    el.nodeMoveUpBtn.disabled = currentIdx <= 0;
    el.nodeMoveDownBtn.disabled = currentIdx === -1 || currentIdx >= siblings.length - 1;

    let headerHtml = '<div class="order-preview-context">トップ階層</div>';
    if (parentFolder) {
      const pColor = State.getColorById(parentFolder.colorId);
      headerHtml = `
        <div class="order-preview-context is-folder">
          <span class="folder-icon-badge" style="background:${pColor.bg};color:${pColor.text};">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"></path>
            </svg>
          </span>
          <span>${escapeHtml(parentFolder.name)}</span>
        </div>
      `;
    }

    const itemsHtml = siblings.map((item, idx) => {
      const isCurrent = item.id === editingNodeId;
      const color = State.getColorById(item.colorId);
      const displayName = isCurrent ? (el.nodeNameInput.value.trim() || item.name) : item.name;
      const iconHtml = item.type === 'folder'
        ? `<span class="folder-icon-badge" style="background:${color.bg};color:${color.text};">
             <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
               <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"></path>
             </svg>
           </span>`
        : `<span class="color-swatch-dot" style="background:${color.bg};border-color:${color.border};"></span>`;

      return `
        <div class="order-preview-item ${parentFolder ? 'is-child' : ''} ${isCurrent ? 'is-current' : ''}">
          <span class="order-preview-num">${idx + 1}</span>
          ${iconHtml}
          <span class="order-preview-name">${escapeHtml(displayName)}</span>
          ${isCurrent ? '<span class="order-preview-badge">編集中</span>' : ''}
        </div>
      `;
    }).join('');

    el.nodeOrderPreview.innerHTML = `${headerHtml}<div class="order-preview-list">${itemsHtml}</div>`;
  }

  function setNodeType(type) {
    el.nodeTypeGroup.querySelectorAll('[data-node-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-node-type') === type);
    });
    el.nodeParentGroup.classList.toggle('hidden', type === 'folder');
    el.nodeHideSmartGroup?.classList.toggle('hidden', type === 'folder');
  }

  function getSelectedNodeType() {
    const active = el.nodeTypeGroup.querySelector('.seg-btn.active');
    return active ? active.getAttribute('data-node-type') : 'list';
  }

  function populateParentFolderOptions(excludeId, selectedParentId) {
    const folders = State.getFolders().filter((f) => f.id !== excludeId);
    const opts = [`<option value="">なし（トップ階層に配置）</option>`];
    folders.forEach((f) => {
      opts.push(`<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)}</option>`);
    });
    el.nodeParentSelect.innerHTML = opts.join('');
    el.nodeParentSelect.value = selectedParentId || '';
  }

  function renderPastelColorPicker(selectedColorId) {
    el.pastelColorPicker.innerHTML = PASTEL_COLORS.map((c) => `
      <button
        type="button"
        class="pastel-swatch ${c.id === selectedColorId ? 'active' : ''}"
        data-color-id="${c.id}"
        style="background:${c.bg};border-color:${c.id === selectedColorId ? 'var(--indigo)' : c.border};"
        title="${escapeHtml(c.name)}"
        aria-label="${escapeHtml(c.name)}"
      ></button>
    `).join('');
  }

  function getSelectedPastelColorId() {
    const active = el.pastelColorPicker.querySelector('.pastel-swatch.active');
    return active ? active.getAttribute('data-color-id') : PASTEL_COLORS[0].id;
  }

  /* =========================================================
     Settings & Data Management Modal
     ========================================================= */

  function resetCsvImportUI() {
    pendingCsvRows = [];
    if (el.csvImportInput) el.csvImportInput.value = '';
    if (el.csvPasteTextarea) el.csvPasteTextarea.value = '';
    el.csvPasteBox?.classList.add('hidden');
    el.csvPreviewPanel?.classList.add('hidden');
    if (el.csvPreviewList) el.csvPreviewList.innerHTML = '';
  }

  function parseCsvLines(text) {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\n') {
        row.push(cell.trim());
        if (row.some((v) => v !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    if (cell !== '' || row.length > 0) {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
    }
    return rows;
  }

  function normalizeCsvDate(raw) {
    if (!raw) return null;
    const m = raw.replace(/\//g, '-').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  function normalizeCsvTime(raw) {
    if (!raw) return null;
    const m = raw.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  function resolvePriorityFromCsv(raw) {
    if (!raw) return 'none';
    const v = raw.toLowerCase();
    if (v === '高' || v === 'high') return 'high';
    if (v === '中' || v === 'medium') return 'medium';
    if (v === '低' || v === 'low') return 'low';
    return 'none';
  }

  function resolveListIdFromCsv(rawName) {
    if (!rawName) return null;
    const target = rawName.trim().toLowerCase();
    const lists = State.getLists();
    const exact = lists.find((l) => l.name.toLowerCase() === target);
    return exact ? exact.id : null;
  }

  function handleCsvTextLoaded(csvText) {
    const rawRows = parseCsvLines(csvText);
    if (rawRows.length === 0) {
      showToast('読み込めるデータが見つかりませんでした');
      return;
    }

    const firstCell = (rawRows[0][0] || '').toLowerCase();
    const startIdx = (firstCell === 'タイトル' || firstCell === 'title' || firstCell === 'タスク名' || firstCell === '件名') ? 1 : 0;

    const existingTasks = State.getState().tasks.filter((t) => !t.completed);
    const parsed = [];

    for (let i = startIdx; i < rawRows.length; i += 1) {
      const cols = rawRows[i];
      const title = (cols[0] || '').trim();
      if (!title) continue;

      const dueDate = normalizeCsvDate(cols[1] || '');
      const startTime = dueDate ? normalizeCsvTime(cols[2] || '') : null;
      let endTime = dueDate ? normalizeCsvTime(cols[3] || '') : null;

      if (startTime && !endTime) {
        const sMin = timeToMinutes(startTime);
        endTime = minutesToTime(Math.min(1439, sMin + 60));
      }

      const isAllDay = !dueDate || !startTime;
      const listNameRaw = cols[4] || '';
      const listId = resolveListIdFromCsv(listNameRaw);
      const priority = resolvePriorityFromCsv(cols[5] || '');
      const memo = cols[6] || '';

      let warning = '';
      if (dueDate) {
        const sameDayTasks = existingTasks.filter((t) => t.dueDate === dueDate);
        const isDuplicate = sameDayTasks.some((t) => t.title.trim() === title);
        if (isDuplicate) {
          warning = '同日に同じタイトルの予定があります';
        } else if (!isAllDay && startTime && endTime) {
          const s1 = timeToMinutes(startTime);
          const e1 = timeToMinutes(endTime);
          const overlapTask = sameDayTasks.find((t) => {
            if (t.isAllDay || !t.startTime) return false;
            const s2 = timeToMinutes(t.startTime);
            const e2 = timeToMinutes(t.endTime) || (s2 + 30);
            return s1 < e2 && e1 > s2;
          });
          if (overlapTask) {
            warning = `時間帯が重複: ${overlapTask.title}`;
          }
        }
      } else {
        const isUndatedDuplicate = existingTasks.some((t) => !t.dueDate && t.title.trim() === title);
        if (isUndatedDuplicate) {
          warning = '日付なしのタスクに同じタイトルの予定があります';
        }
      }

      parsed.push({
        checked: !warning,
        warning,
        payload: {
          title,
          dueDate,
          isAllDay,
          startTime,
          endTime,
          listId,
          priority,
          memo
        }
      });
    }

    if (parsed.length === 0) {
      showToast('有効なタスク行がありませんでした');
      return;
    }

    pendingCsvRows = parsed;
    renderCsvPreviewList();
    el.csvPreviewPanel.classList.remove('hidden');
  }

  function renderCsvPreviewList() {
    const selectedCount = pendingCsvRows.filter((r) => r.checked).length;
    el.csvPreviewSummary.textContent = `${selectedCount} / ${pendingCsvRows.length}件 選択中`;
    el.csvConfirmBtn.disabled = selectedCount === 0;

    el.csvPreviewList.innerHTML = pendingCsvRows.map((item, idx) => {
      const { title, dueDate, isAllDay, startTime, endTime, listId } = item.payload;
      const dateStr = dueDate ? formatDateLabel(dueDate) : '日付なし';
      const timeStr = (!isAllDay && startTime) ? ` ${startTime}〜${endTime || ''}` : '';
      const listNode = listId ? State.getNodeById(listId) : null;
      const listColor = listNode ? State.getColorById(listNode.colorId) : null;
      const listHtml = listNode
        ? `<span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;color:${listColor.text};font-weight:600;"><span class="meta-list-dot" style="background:${listColor.border};"></span>${escapeHtml(listNode.name)}</span>`
        : `<span style="display:inline-flex;align-items:center;gap:4px;margin-left:8px;color:var(--text-secondary);font-weight:600;"><span class="meta-list-dot"></span>INBOX（未分類）</span>`;
      return `
        <label class="csv-preview-item ${item.warning ? 'has-warning' : ''}">
          <input type="checkbox" data-csv-row-idx="${idx}" ${item.checked ? 'checked' : ''} />
          <div class="csv-preview-info">
            <div class="csv-preview-title">${escapeHtml(title)}</div>
            <div class="csv-preview-meta">${escapeHtml(dateStr + timeStr)}${listHtml}</div>
            ${item.warning ? `<div class="csv-preview-warn">⚠ ${escapeHtml(item.warning)}</div>` : ''}
          </div>
        </label>
      `;
    }).join('');
  }

  function openSettingsModal() {
    pendingRestorePreview = null;
    el.restorePreviewPanel.classList.add('hidden');
    el.restoreJsonInput.value = '';
    resetCsvImportUI();
    renderSettingsModalContent(State.getState());
    el.settingsModal.classList.remove('hidden');
  }

  function renderSettingsModalContent(state) {
    el.settingShowCompleted.checked = Boolean(state.settings.showCompletedInLists);

    el.settingAccentMode.querySelectorAll('[data-accent-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-accent-mode') === state.settings.leftBarColorMode);
    });

    el.settingListStyle?.querySelectorAll('[data-list-style]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-list-style') === (state.settings.listStyle || 'card'));
    });

    // Old completed tasks
    const oldCompleted = State.getOldCompletedTasks(30);
    el.cleanupEligibleInfo.textContent = `対象: ${oldCompleted.length}件`;
    el.cleanupOldCompletedBtn.disabled = oldCompleted.length === 0;

    // Backup date
    if (state.backupMeta?.lastBackupAt) {
      const dt = new Date(state.backupMeta.lastBackupAt);
      el.lastBackupDateText.textContent = dt.toLocaleString('ja-JP');
    } else {
      el.lastBackupDateText.textContent = '未実施';
    }

    // Storage stats
    const stats = Storage.getStorageStats(state);
    el.storageUsedText.textContent = formatBytes(stats.usedBytes);
    el.storageTasksText.textContent = `${stats.taskCount}件 (完了${stats.completedCount})`;
    el.storagePercentText.textContent = `${stats.percent}%`;
    el.storageBarFill.style.width = `${Math.max(stats.percent, 2)}%`;
    el.storageBarFill.className = `storage-bar-fill ${stats.warningLevel === 'ok' ? '' : stats.warningLevel}`;

    if (stats.warningLevel === 'danger') {
      el.storageWarningBox.className = 'storage-warning-box danger';
      el.storageWarningBox.textContent = '保存容量が上限に近づいています。JSONバックアップのうえ、古い完了タスクを削除してください。';
      el.storageWarningBox.classList.remove('hidden');
    } else if (stats.warningLevel === 'warn') {
      el.storageWarningBox.className = 'storage-warning-box';
      el.storageWarningBox.textContent = '保存容量の使用率が高くなっています。定期的な完了タスクの整理をおすすめします。';
      el.storageWarningBox.classList.remove('hidden');
    } else {
      el.storageWarningBox.classList.add('hidden');
    }
  }

  /* =========================================================
     Event Binding
     ========================================================= */

  function bindEvents() {
    // Sidebar controls
    el.bottomSidebarOpenBtn?.addEventListener('click', openSidebar);
    el.sidebarCloseBtn.addEventListener('click', closeSidebar);
    el.sidebarBackdrop.addEventListener('click', closeSidebar);

    // Mobile Bottom Tab Bar Quick Menu (Swipe-up)
    const MOBILE_QUICK_LIST_ITEMS = [
      { id: 'inbox', label: 'INBOX', icon: 'inbox' },
      { id: 'all', label: 'すべて', icon: 'layers' },
      { id: 'today', label: '今日', icon: 'sun' },
      { id: 'next7', label: '次の7日', icon: 'calendar' },
      { id: 'overdue_unscheduled', label: '未スケ・遅延', icon: 'alert' }
    ];

    const MOBILE_QUICK_CAL_ITEMS = [
      { value: '1', label: '1日' },
      { value: '3', label: '3日' },
      { value: '4', label: '4日' },
      { value: 'week', label: '週' },
      { value: 'month', label: '月' }
    ];

    let mobileQuickMenuCloseTimer = null;

    function closeMobileQuickMenu() {
      if (!el.mobileTabQuickMenu || !el.mobileTabQuickBackdrop) return;
      if (el.mobileTabQuickMenu.classList.contains('hidden')) return;
      if (el.mobileTabQuickMenu.classList.contains('is-closing')) return;

      activeMobileQuickMenu = null;
      el.mobileTabQuickBackdrop.classList.add('is-closing');
      el.mobileTabQuickMenu.classList.add('is-closing');

      clearTimeout(mobileQuickMenuCloseTimer);
      mobileQuickMenuCloseTimer = setTimeout(() => {
        el.mobileTabQuickBackdrop?.classList.remove('is-closing');
        el.mobileTabQuickMenu?.classList.remove('is-closing');
        el.mobileTabQuickBackdrop?.classList.add('hidden');
        el.mobileTabQuickMenu?.classList.add('hidden');
      }, 170);
    }

    function openMobileQuickMenu(type, anchorBtn) {
      if (!el.mobileTabQuickMenu || !el.mobileTabQuickBackdrop || !anchorBtn) return;
      clearTimeout(mobileQuickMenuCloseTimer);
      el.mobileTabQuickBackdrop.classList.remove('is-closing');
      el.mobileTabQuickMenu.classList.remove('is-closing');
      closeSidebar();
      const state = State.getState();
      activeMobileQuickMenu = type;

      if (type === 'list') {
        const counts = State.getSidebarCounts();
        el.mobileTabQuickMenu.innerHTML = MOBILE_QUICK_LIST_ITEMS.map((item) => {
          const isActive = !isCalendarView && state.activeNav.type === 'smart' && state.activeNav.id === item.id;
          const count = counts.smart[item.id] ?? 0;
          return `
            <button type="button" class="mobile-tab-quick-item ${isActive ? 'is-active' : ''}" data-quick-list-id="${item.id}" role="menuitem">
              <span class="mobile-tab-quick-item-left">
                ${getSmartViewIcon(item.icon)}
                <span>${escapeHtml(item.label)}</span>
              </span>
              <span class="mobile-tab-quick-count">${count}</span>
            </button>
          `;
        }).join('');
      } else {
        const rawCalDays = state.settings.calendarDays;
        const currentCalDays = (rawCalDays === 'week' || rawCalDays === 'month') ? rawCalDays : String(Number(rawCalDays) || 7);
        el.mobileTabQuickMenu.innerHTML = MOBILE_QUICK_CAL_ITEMS.map((item) => {
          const isActive = isCalendarView && currentCalDays === item.value;
          return `
            <button type="button" class="mobile-tab-quick-item ${isActive ? 'is-active' : ''}" data-quick-cal-days="${item.value}" role="menuitem">
              <span>${escapeHtml(item.label)}</span>
            </button>
          `;
        }).join('');
      }

      // ボタンの中央付近に配置（画面端からはみ出さないよう調整）
      el.mobileTabQuickBackdrop.classList.remove('hidden');
      el.mobileTabQuickMenu.classList.remove('hidden');
      const btnRect = anchorBtn.getBoundingClientRect();
      const menuWidth = el.mobileTabQuickMenu.offsetWidth || 164;
      const centerX = btnRect.left + btnRect.width / 2;
      const clampedLeft = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, centerX - menuWidth / 2));
      el.mobileTabQuickMenu.style.left = `${clampedLeft}px`;
    }

    function bindMobileTabSwipeUp(btn, menuType) {
      if (!btn) return;
      let startX = 0;
      let startY = 0;
      let triggered = false;

      btn.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        triggered = false;
      }, { passive: true });

      btn.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 1 || triggered) return;
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        if (dy < -22 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          triggered = true;
          if (e.cancelable) e.preventDefault();
          suppressMobileTabClickUntil = Date.now() + 380;

          if (menuType === 'list' && isCalendarView) {
            el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
            Calendar.saveScrollPosition(el.calendarViewSection);
            Calendar.stopNowUpdater();
            isCalendarView = false;
            renderAll();
          } else if (menuType === 'calendar' && !isCalendarView) {
            el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
            ensureCalendarWeekStart(State.getState());
            isCalendarView = true;
            renderAll();
          }

          openMobileQuickMenu(menuType, btn);
        }
      }, { passive: false });

      btn.addEventListener('touchend', () => {
        triggered = false;
      }, { passive: true });

      btn.addEventListener('touchcancel', () => {
        triggered = false;
      }, { passive: true });
    }

    bindMobileTabSwipeUp(el.mobileTabListBtn, 'list');
    bindMobileTabSwipeUp(el.mobileTabCalendarBtn, 'calendar');

    el.mobileTabQuickBackdrop?.addEventListener('click', closeMobileQuickMenu);

    el.mobileTabQuickMenu?.addEventListener('click', (e) => {
      const listBtn = e.target.closest('[data-quick-list-id]');
      if (listBtn) {
        const navId = listBtn.getAttribute('data-quick-list-id');
        if (isCalendarView) {
          el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
          Calendar.saveScrollPosition(el.calendarViewSection);
          Calendar.stopNowUpdater();
          isCalendarView = false;
        }
        State.setActiveNav('smart', navId);
        el.mobileTabQuickMenu.querySelectorAll('[data-quick-list-id]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.getAttribute('data-quick-list-id') === navId);
        });
        return;
      }

      const calBtn = e.target.closest('[data-quick-cal-days]');
      if (calBtn) {
        const rawNext = calBtn.getAttribute('data-quick-cal-days');
        const nextDays = (rawNext === 'week' || rawNext === 'month') ? rawNext : Number(rawNext);
        const rawPrev = State.getState().settings.calendarDays;
        const prevDays = (rawPrev === 'week' || rawPrev === 'month') ? rawPrev : (Number(rawPrev) || 7);
        if (!calendarWeekStart) {
          calendarWeekStart = getTodayStr();
        }
        if (nextDays === 'month' && !calendarSelectedDate) {
          calendarSelectedDate = calendarWeekStart;
        }
        if (nextDays !== prevDays) {
          if (nextDays === 'month' && prevDays !== 'month') {
            Calendar.saveScrollPosition(el.calendarViewSection);
          }
          isCalendarView = true;
          State.updateSettings({ calendarDays: nextDays });
        } else if (!isCalendarView) {
          isCalendarView = true;
          renderAll();
        }
        el.mobileTabQuickMenu.querySelectorAll('[data-quick-cal-days]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.getAttribute('data-quick-cal-days') === rawNext);
        });
      }
    });

    // Mobile Bottom Tab Bar controls
    el.mobileTabMenuBtn?.addEventListener('click', () => {
      closeMobileQuickMenu();
      if (el.sidebar?.classList.contains('open')) {
        closeSidebar();
      } else {
        openSidebar();
      }
    });

    el.mobileTabListBtn?.addEventListener('click', () => {
      if (Date.now() < suppressMobileTabClickUntil) return;
      closeMobileQuickMenu();
      closeSidebar();
      if (isCalendarView) {
        el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
        Calendar.saveScrollPosition(el.calendarViewSection);
        Calendar.stopNowUpdater();
        isCalendarView = false;
        renderAll();
      }
    });

    el.mobileTabCalendarBtn?.addEventListener('click', () => {
      if (Date.now() < suppressMobileTabClickUntil) return;
      closeMobileQuickMenu();
      closeSidebar();
      if (!isCalendarView) {
        el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
        ensureCalendarWeekStart(State.getState());
        isCalendarView = true;
        renderAll();
      }
    });

    el.mobileTabAddBtn?.addEventListener('click', () => {
      closeMobileQuickMenu();
      closeSidebar();
      handleTaskAddButtonClick('detail');
    });

    // Search
    el.searchInput.addEventListener('input', (e) => {
      State.setSearchQuery(e.target.value);
    });
    el.searchClearBtn.addEventListener('click', () => {
      el.searchInput.value = '';
      State.setSearchQuery('');
      el.searchInput.focus();
    });

    // Sidebar Smart Views click delegation
    el.smartViewsList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-nav-type="smart"]');
      if (!btn) return;
      if (isCalendarView) {
        el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
        Calendar.saveScrollPosition(el.calendarViewSection);
        Calendar.stopNowUpdater();
        isCalendarView = false;
      }
      State.setActiveNav('smart', btn.getAttribute('data-nav-id'));
      closeSidebar();
    });

    // Hierarchy Tree click delegation
    el.hierarchyTree.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle-folder]');
      if (toggleBtn) {
        State.toggleFolderExpanded(toggleBtn.getAttribute('data-toggle-folder'));
        return;
      }

      const editBtn = e.target.closest('[data-edit-node]');
      if (editBtn) {
        openNodeEditorModal(editBtn.getAttribute('data-edit-node'));
        return;
      }

      const selectBtn = e.target.closest('[data-nav-type]');
      if (selectBtn) {
        if (isCalendarView) {
          el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
          Calendar.saveScrollPosition(el.calendarViewSection);
          Calendar.stopNowUpdater();
          isCalendarView = false;
        }
        State.setActiveNav(selectBtn.getAttribute('data-nav-type'), selectBtn.getAttribute('data-nav-id'));
        closeSidebar();
      }
    });

    el.addFolderListBtn.addEventListener('click', () => openNodeEditorModal(null));
    el.openSettingsBtn.addEventListener('click', () => {
      closeSidebar();
      openSettingsModal();
    });

    // Header & Banner
    el.toggleCardsCollapseBtn?.addEventListener('click', () => {
      const cur = Boolean(State.getState().settings.cardsCollapsed);
      const next = !cur;
      State.updateSettings({
        cardsCollapsed: next,
        ...(next ? { groupBy: 'date' } : {})
      });
    });

    el.toggleCalendarViewBtn?.addEventListener('click', () => {
      el.calendarViewSection?.classList.remove('cal-slide-next', 'cal-slide-prev');
      if (isCalendarView) {
        Calendar.saveScrollPosition(el.calendarViewSection);
        Calendar.stopNowUpdater();
        isCalendarView = false;
      } else {
        ensureCalendarWeekStart(State.getState());
        isCalendarView = true;
      }
      renderAll();
    });

    el.mainViewTitle?.addEventListener('click', () => {
      if (!isCalendarView) return;
      calendarWeekStart = getTodayStr();
      calendarSelectedDate = getTodayStr();
      renderAll();
    });

    el.mainViewTitle?.addEventListener('keydown', (e) => {
      if (!isCalendarView) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        calendarWeekStart = getTodayStr();
        calendarSelectedDate = getTodayStr();
        renderAll();
      }
    });

    if (el.calendarViewSection) {
      let swipeStartX = 0;
      let swipeStartY = 0;
      let swipeStartTime = 0;
      let swipeTracking = false;
      let isHorizontalSliding = false;
      let currentSlideDx = 0;
      let suppressCalendarClickUntil = 0;

      const getSlideTargets = () => Array.from(
        el.calendarViewSection.querySelectorAll('.vcal-days-header-grid, .vcal-allday-grid, .vcal-days-grid')
      );

      const applySlideTransform = (dx, withTransition = false) => {
        getSlideTargets().forEach((target) => {
          target.style.transition = withTransition ? 'transform 0.18s ease' : 'none';
          target.style.transform = dx === 0 ? '' : `translateX(${dx}px)`;
        });
      };

      const clearSlideTransform = () => {
        getSlideTargets().forEach((target) => {
          target.style.transition = '';
          target.style.transform = '';
        });
      };

      const shiftCalendarByDays = (dayDelta) => {
        if (!dayDelta) return;
        const state = State.getState();
        const dir = dayDelta > 0 ? 1 : -1;
        const steps = Math.abs(dayDelta);
        let nextStart = ensureCalendarWeekStart(state);
        for (let i = 0; i < steps; i += 1) {
          nextStart = Calendar.shiftStartDate(nextStart, state, dir, false);
        }
        calendarWeekStart = nextStart;
        renderAll();

        // 再描画後、新しく出現した日付列だけにアニメーション用クラスを付与
        const headers = el.calendarViewSection.querySelectorAll('.vcal-day-header');
        const alldayCells = el.calendarViewSection.querySelectorAll('.vcal-allday-cell');
        const dayCols = el.calendarViewSection.querySelectorAll('.vcal-day-col');
        const total = headers.length;
        if (total === 0) return;

        const revealCount = Math.min(steps, total);
        const startIdx = dir > 0 ? total - revealCount : 0;
        const endIdx = dir > 0 ? total : revealCount;
        const animClass = dir > 0 ? 'is-new-day-next' : 'is-new-day-prev';

        const animatedNodes = [];
        for (let i = startIdx; i < endIdx; i += 1) {
          [headers[i], alldayCells[i], dayCols[i]].forEach((node) => {
            if (!node) return;
            node.classList.remove('is-new-day-next', 'is-new-day-prev');
            void node.offsetWidth;
            node.classList.add(animClass);
            animatedNodes.push(node);
          });
        }

        window.setTimeout(() => {
          animatedNodes.forEach((node) => {
            node.classList.remove(animClass);
          });
        }, 480);
      };

      el.calendarViewSection.addEventListener('click', (e) => {
        if (Date.now() < suppressCalendarClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      el.calendarViewSection.addEventListener('touchstart', (e) => {
        if (!isCalendarView || e.touches.length !== 1) {
          swipeTracking = false;
          isHorizontalSliding = false;
          return;
        }
        if (e.target?.closest?.('.vcal-resize-handle, .vcal-check-btn, .vcal-event.is-resize-mode, .vcal-event.is-move-ready, .vcal-event.is-move-origin')) {
          swipeTracking = false;
          isHorizontalSliding = false;
          return;
        }
        swipeStartX = e.touches[0].clientX;
        swipeStartY = e.touches[0].clientY;
        swipeStartTime = Date.now();
        swipeTracking = true;
        isHorizontalSliding = false;
        currentSlideDx = 0;
      }, { passive: true });

      el.calendarViewSection.addEventListener('touchmove', (e) => {
        if (!swipeTracking || !isCalendarView || e.touches.length !== 1) return;
        if (el.calendarViewSection.querySelector('.vcal-scroll-area.is-event-dragging, .vcal-event.is-move-ready, .vcal-event.is-resizing')) {
          clearSlideTransform();
          swipeTracking = false;
          isHorizontalSliding = false;
          return;
        }

        const dx = e.touches[0].clientX - swipeStartX;
        const dy = e.touches[0].clientY - swipeStartY;

        if (!isHorizontalSliding) {
          if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
          if (Math.abs(dy) > Math.abs(dx) * 0.9) {
            swipeTracking = false;
            return;
          }
          isHorizontalSliding = true;
        }

        if (e.cancelable) e.preventDefault();
        currentSlideDx = dx;
        applySlideTransform(dx, false);
      }, { passive: false });

      const finishCalendarTouch = (e, cancelled = false) => {
        if (!swipeTracking || !isCalendarView) {
          swipeTracking = false;
          isHorizontalSliding = false;
          return;
        }
        const wasSliding = isHorizontalSliding;
        const touch = e.changedTouches?.[0];
        const dx = touch ? (touch.clientX - swipeStartX) : currentSlideDx;
        const dy = touch ? (touch.clientY - swipeStartY) : 0;
        const elapsed = Math.max(1, Date.now() - swipeStartTime);
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        const velocity = absX / elapsed;

        swipeTracking = false;
        isHorizontalSliding = false;
        currentSlideDx = 0;

        if (cancelled || el.calendarViewSection.querySelector('.vcal-scroll-area.is-event-dragging, .vcal-event.is-move-ready, .vcal-event.is-resizing')) {
          if (wasSliding) applySlideTransform(0, true);
          return;
        }

        if (wasSliding) {
          suppressCalendarClickUntil = Date.now() + 320;
        }

        const isFlick = absX >= 45 && velocity >= 0.45 && absX > absY * 1.4;
        if (isFlick) {
          if (el.sortGroupPopover && !el.sortGroupPopover.classList.contains('hidden')) {
            el.sortGroupPopover.classList.add('hidden');
          }
          clearSlideTransform();
          shiftCalendarPeriod(dx < 0 ? 1 : -1, true);
          return;
        }

        if (!wasSliding) return;

        const dayMode = State.getState().settings.calendarDays;
        if (dayMode === 'week' || dayMode === 'month') {
          if (absX >= 60 && absX > absY * 1.4) {
            clearSlideTransform();
            shiftCalendarPeriod(dx < 0 ? 1 : -1, true);
          } else {
            applySlideTransform(0, true);
          }
          return;
        }

        const firstCol = el.calendarViewSection.querySelector('.vcal-day-col');
        const colWidth = firstCol ? firstCol.getBoundingClientRect().width : 0;
        if (colWidth <= 0) {
          applySlideTransform(0, true);
          return;
        }

        let dayDelta = Math.round(-dx / colWidth);
        if (dayDelta === 0 && absX >= colWidth * 0.35) {
          dayDelta = dx < 0 ? 1 : -1;
        }

        if (dayDelta !== 0) {
          if (el.sortGroupPopover && !el.sortGroupPopover.classList.contains('hidden')) {
            el.sortGroupPopover.classList.add('hidden');
          }
          clearSlideTransform();
          shiftCalendarByDays(dayDelta);
        } else {
          applySlideTransform(0, true);
        }
      };

      el.calendarViewSection.addEventListener('touchend', (e) => finishCalendarTouch(e, false), { passive: true });
      el.calendarViewSection.addEventListener('touchcancel', (e) => finishCalendarTouch(e, true), { passive: true });
    }

    el.headerDetailAddBtn.addEventListener('click', () => handleTaskAddButtonClick('detail'));
    el.bannerBackupNowBtn.addEventListener('click', () => {
      State.performBackupExport();
      showToast('JSONバックアップを保存しました');
    });
    el.bannerBackupDismissBtn.addEventListener('click', () => {
      State.dismissBackupBannerToday();
    });

    // Task List delegation
    el.taskListContainer.addEventListener('click', (e) => {
      if (Date.now() < suppressTaskCardClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const checkBtn = e.target.closest('[data-action="toggle-complete"]');
      if (checkBtn) {
        e.stopPropagation();
        const taskId = checkBtn.getAttribute('data-task-id');
        const res = State.toggleTaskCompletion(taskId);
        if (res) {
          const msg = res.completed
            ? (res.generatedNextTask ? 'タスクを完了し、次回分を作成しました' : 'タスクを完了しました')
            : 'タスクを未完了に戻しました';
          showToast(msg, {
            undoAction: () => {
              State.undoLastCompletion();
              showToast('操作を取り消しました', { duration: 1200 });
            }
          });
        }
        return;
      }

      const card = e.target.closest('[data-task-id]');
      if (card) {
        openDetailModal(card.getAttribute('data-task-id'));
      }
    });

    // Bottom-right FAB Dock & Scroll-to-Top
    el.mainScroll?.addEventListener('scroll', updateScrollToTopVisibility, { passive: true });
    el.scrollToTopBtn?.addEventListener('click', () => {
      el.mainScroll?.scrollTo({ top: 0, behavior: 'smooth' });
    });

    el.fabAddBtn.addEventListener('click', () => handleTaskAddButtonClick('detail'));

    // モーダル外クリック等で閉じた後、タスク登録ボタン以外の操作をしたら下書きを破棄する
    document.addEventListener('click', (e) => {
      if (!newTaskDraft) return;
      if (!el.taskDetailModal.classList.contains('hidden')) {
        return;
      }
      if (e.target instanceof Element && e.target.closest('#fab-add-btn, #header-detail-add-btn, #mobile-tab-add-btn')) {
        return;
      }
      clearNewTaskDraft();
    }, true);

    el.toggleSortGroupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      el.sortGroupPopover.classList.toggle('hidden');
    });

    el.sortGroupPopover.addEventListener('click', (e) => {
      e.stopPropagation();
      const groupBtn = e.target.closest('[data-group]');
      if (groupBtn) {
        State.updateSettings({ groupBy: groupBtn.getAttribute('data-group') });
        return;
      }
      const sortBtn = e.target.closest('[data-sort]');
      if (sortBtn) {
        State.updateSettings({ sortBy: sortBtn.getAttribute('data-sort') });
        return;
      }
      const viewModeBtn = e.target.closest('[data-view-mode]');
      if (viewModeBtn) {
        State.updateSettings({ viewMode: viewModeBtn.getAttribute('data-view-mode') });
        return;
      }
      const calDaysBtn = e.target.closest('[data-cal-days]');
      if (calDaysBtn) {
        const rawNext = calDaysBtn.getAttribute('data-cal-days');
        const nextDays = (rawNext === 'week' || rawNext === 'month') ? rawNext : Number(rawNext);
        const rawPrev = State.getState().settings.calendarDays;
        const prevDays = (rawPrev === 'week' || rawPrev === 'month') ? rawPrev : (Number(rawPrev) || 7);
        if (nextDays !== prevDays) {
          if (nextDays === 'month' && prevDays !== 'month') {
            Calendar.saveScrollPosition(el.calendarViewSection);
          }
          if (!calendarWeekStart) {
            calendarWeekStart = getTodayStr();
          }
          if (nextDays === 'month' && !calendarSelectedDate) {
            calendarSelectedDate = calendarWeekStart;
          }
          State.updateSettings({ calendarDays: nextDays });
        }
        return;
      }
    });

    el.toggleHideWeekends?.addEventListener('change', (e) => {
      State.updateSettings({ hideWeekends: !e.target.checked });
    });

    document.addEventListener('click', (e) => {
      if (!isCalendarView || el.sortGroupPopover.classList.contains('hidden')) return;
      if (el.sortGroupPopover.contains(e.target) || el.toggleSortGroupBtn.contains(e.target)) {
        return;
      }
      if (e.target.closest?.('.vcal-event, .vcal-allday-chip')) {
        el.sortGroupPopover.classList.add('hidden');
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      el.sortGroupPopover.classList.add('hidden');
    }, true);

    document.addEventListener('click', (e) => {
      if (!el.sortGroupPopover.classList.contains('hidden')
          && !el.sortGroupPopover.contains(e.target)
          && !el.toggleSortGroupBtn.contains(e.target)) {
        el.sortGroupPopover.classList.add('hidden');
      }
    });

    // Detail Modal Events
    el.taskDetailModal.querySelectorAll('[data-detail-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-detail-date');
        const today = getTodayStr();
        if (mode === 'today') el.detailDueDate.value = today;
        else if (mode === 'tomorrow') el.detailDueDate.value = addDays(today, 1);
        else if (mode === 'next_monday') el.detailDueDate.value = getNextMonday(today);
        syncDetailTimeVisibility();
        renderDateSuggestionBar(el.detailTitle, el.detailDateSuggest, el.detailDueDate.value);
      });
    });

    el.detailAllDay.addEventListener('change', () => {
      if (!el.detailAllDay.checked && !el.detailDueDate.value) {
        el.detailDueDate.value = getTodayStr();
      }
      syncDetailTimeVisibility();
    });
    el.detailDueDate.addEventListener('change', () => {
      syncDetailTimeVisibility();
      renderDateSuggestionBar(el.detailTitle, el.detailDateSuggest, el.detailDueDate.value);
    });

    el.detailRecurrence.addEventListener('change', () => {
      syncDetailRecurrenceChip();
    });

    el.detailTitle.addEventListener('input', () => {
      renderDateSuggestionBar(el.detailTitle, el.detailDateSuggest, el.detailDueDate.value);
    });

    el.detailDateSuggest.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apply-suggest-date]');
      if (!btn) return;
      el.detailDueDate.value = btn.getAttribute('data-apply-suggest-date');
      el.detailTitle.value = btn.getAttribute('data-cleaned-title') ?? '';
      syncDetailTimeVisibility();
      clearDateSuggestionBar(el.detailDateSuggest);
      el.detailTitle.focus();
    });

    // 終日状態で時間エリアをタップしたら、自動で終日を解除してタップ側の入力を活性化する（日付が空なら今日を入れる）
    el.detailTimeFields.addEventListener('click', (e) => {
      if (!el.detailAllDay.checked) return;

      const endRect = el.detailEndTime.getBoundingClientRect();
      const targetInput = e.clientX >= endRect.left ? el.detailEndTime : el.detailStartTime;

      if (!el.detailDueDate.value) {
        el.detailDueDate.value = getTodayStr();
      }
      el.detailAllDay.checked = false;
      syncDetailTimeVisibility();

      targetInput.focus();
      if (typeof targetInput.showPicker === 'function') {
        try {
          targetInput.showPicker();
        } catch {
          // ブラウザ制限で開けない環境では focus のみで継続
        }
      }
    });

    el.detailStartTime.addEventListener('change', () => {
      const startMin = timeToMinutes(el.detailStartTime.value);
      if (startMin !== null && el.detailEndTime.value) {
        el.detailEndTime.value = minutesToTime(Math.min(1439, startMin + detailDurationMinutes));
      }
      updateDurationPreview();
    });

    el.detailEndTime.addEventListener('change', () => {
      const startMin = timeToMinutes(el.detailStartTime.value);
      const endMin = timeToMinutes(el.detailEndTime.value);

      // 終了時刻が開始時刻以前になっていたら、開始時刻＋所要時間に自動補正する
      if (startMin !== null && endMin !== null && endMin <= startMin) {
        const correctedMin = Math.min(1439, startMin + (detailDurationMinutes || 60));
        el.detailEndTime.value = minutesToTime(correctedMin);
        showToast('終了時刻は開始時刻より後に設定してください（自動調整しました）');
      } else {
        const dur = getDurationMinutes(el.detailStartTime.value, el.detailEndTime.value);
        if (dur) detailDurationMinutes = dur;
      }
      updateDurationPreview();
    });
    el.detailClearDateBtn.addEventListener('click', () => {
      el.detailDueDate.value = '';
      syncDetailTimeVisibility();
    });

    // 詳細画面：リスト選択メニューの開閉と選択
    el.detailListBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.detailListMenu.classList.contains('hidden');
      closeAllCustomListMenus();
      el.detailPriorityGroup.classList.add('hidden');
      if (willOpen) {
        el.detailListMenu.classList.remove('hidden');
        el.detailListBtn.setAttribute('aria-expanded', 'true');
      }
    });

    el.detailListMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const opt = e.target.closest('[data-select-list-id]');
      if (!opt) return;
      applyListSelectionUI(el.detailList, el.detailListDot, el.detailListName, el.detailListMenu, opt.getAttribute('data-select-list-id'));
      closeAllCustomListMenus();
    });

    // メニュー外タップで閉じる
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.custom-list-select-wrap')) {
        closeAllCustomListMenus();
      }
    });

    el.detailPriorityBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = el.detailPriorityGroup.classList.toggle('hidden');
      el.detailPriorityBtn.setAttribute('aria-expanded', String(!isHidden));
    });

    el.detailPriorityGroup.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('[data-priority]');
      if (btn) {
        setDetailPriority(btn.getAttribute('data-priority'));
        el.detailPriorityGroup.classList.add('hidden');
        el.detailPriorityBtn.setAttribute('aria-expanded', 'false');
      }
    });

    el.taskDetailModal.addEventListener('click', (e) => {
      if (!el.detailPriorityGroup.classList.contains('hidden')
          && !el.detailPriorityGroup.contains(e.target)
          && !el.detailPriorityBtn.contains(e.target)) {
        el.detailPriorityGroup.classList.add('hidden');
        el.detailPriorityBtn.setAttribute('aria-expanded', 'false');
      }
    });

    el.taskDetailModal.querySelectorAll('[data-duration-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = Number(btn.getAttribute('data-duration-preset'));
        detailDurationMinutes = mins; // ▼ 追加
        const startMin = timeToMinutes(el.detailStartTime.value || '09:00') ?? 540;
        if (!el.detailStartTime.value) el.detailStartTime.value = '09:00';
        el.detailEndTime.value = minutesToTime(Math.min(1439, startMin + mins));
        updateDurationPreview();
      });
    });

    el.detailCompleteToggle.addEventListener('click', () => {
      if (!editingTaskId) return;
      const res = State.toggleTaskCompletion(editingTaskId);
      if (res) {
        el.detailCompleteToggle.classList.toggle('checked', res.completed);
        el.detailCompleteToggle.innerHTML = res.completed
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
          : '';
        // Update snapshot so backdrop close won't overwrite completion state
        const payload = collectDetailFormPayload();
        detailOriginalSnapshot = JSON.stringify(payload);
        showToast(res.completed ? 'タスクを完了しました' : 'タスクを未完了に戻しました');
      }
    });

    el.detailMoreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.detailMoreMenu.classList.contains('hidden');
      closeAllCustomListMenus();
      el.detailPriorityGroup.classList.add('hidden');
      if (willOpen) {
        el.detailMoreMenu.classList.remove('hidden');
        el.detailMoreBtn.setAttribute('aria-expanded', 'true');
      }
    });

    el.taskDetailModal.addEventListener('click', (e) => {
      if (!e.target.closest('.detail-more-wrap')) {
        closeDetailMoreMenu();
      }
    });

    el.detailGcalBtn.addEventListener('click', () => {
      closeDetailMoreMenu();
      const payload = collectDetailFormPayload();
      const url = buildGoogleCalendarUrl(payload);
      window.open(url, '_blank', 'noopener,noreferrer');
    });

    el.detailDuplicateBtn.addEventListener('click', () => {
      closeDetailMoreMenu();
      if (!editingTaskId) return;
      const duplicated = State.duplicateTask(editingTaskId);
      if (duplicated) {
        closeDetailModal({ autoSave: false });
        showToast('タスクを複製しました');
        scrollToAndHighlightTask(duplicated.id, { scroll: false });
      }
    });

    el.detailDeleteBtn.addEventListener('click', () => {
      closeDetailMoreMenu();
      if (!editingTaskId) return;
      const taskIdToDelete = editingTaskId;
      const title = el.detailTitle.value.trim() || 'このタスク';
      openConfirm('タスクの削除', `「${title}」を削除しますか？\nこの操作は取り消せません。`, '削除する', () => {
        State.deleteTask(taskIdToDelete);
        closeDetailModal({ autoSave: false });
        showToast('タスクを削除しました');
      });
    });

    el.taskDetailForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const payload = collectDetailFormPayload();
      if (!payload.title) return;

      // ▼ 追加：終了時刻が開始時刻以前になっていたら保存せず通知する
      if (!payload.isAllDay && payload.startTime && payload.endTime) {
        if (timeToMinutes(payload.endTime) <= timeToMinutes(payload.startTime)) {
          showToast('終了時刻は開始時刻より後に設定してください');
          return;
        }
      }

      if (editingTaskId) {
        const targetId = editingTaskId;
        State.updateTask(targetId, payload);
        closeDetailModal({ autoSave: false });
        showToast('タスクを更新しました');
        scrollToAndHighlightTask(targetId, { scroll: false });
      } else {
        const created = State.createTask(payload);
        closeDetailModal({ autoSave: false });
        showToast('タスクを追加しました');
        if (created) scrollToAndHighlightTask(created.id, { scroll: false });
      }
    });

    // Backdrop click handling for all modals (with Auto-Save for Task Detail Edit!)
    el.taskDetailModal.addEventListener('click', (e) => {
      if (e.target === el.taskDetailModal) {
        closeDetailModal({ autoSave: Boolean(editingTaskId), saveDraft: !editingTaskId });
      }
    });

    [el.nodeEditorModal, el.settingsModal].forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          overlay.classList.add('hidden');
        }
      });
    });

    el.rescheduleModal?.addEventListener('click', (e) => {
      if (e.target === el.rescheduleModal) {
        closeRescheduleModal();
        return;
      }
      const actionBtn = e.target.closest('[data-reschedule-action]');
      if (actionBtn) {
        const action = actionBtn.getAttribute('data-reschedule-action');
        const todayStr = getTodayStr();
        if (action === 'today') applyReschedule(todayStr);
        else if (action === 'tomorrow') applyReschedule(addDays(todayStr, 1));
        else if (action === 'clear') applyReschedule(null);
        return;
      }
      const dowBtn = e.target.closest('[data-reschedule-date]');
      if (dowBtn) {
        applyReschedule(dowBtn.getAttribute('data-reschedule-date'));
      }
    });

    el.rescheduleDateInput?.addEventListener('click', () => {
      if (typeof el.rescheduleDateInput.showPicker === 'function' && /firefox/i.test(navigator.userAgent)) {
        try {
          el.rescheduleDateInput.showPicker();
        } catch {
          // ブラウザ制限時は通常動作に委ねる
        }
      }
    });

    el.rescheduleDateInput?.addEventListener('change', () => {
      if (el.rescheduleDateInput.value) {
        applyReschedule(el.rescheduleDateInput.value);
      }
    });

    el.confirmModal.addEventListener('click', (e) => {
      if (e.target === el.confirmModal) closeConfirm();
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-close-modal');
        if (targetId === 'task-detail-modal') {
          closeDetailModal({ autoSave: false, saveDraft: false });
        } else if (targetId === 'reschedule-modal') {
          closeRescheduleModal();
        } else {
          document.getElementById(targetId)?.classList.add('hidden');
        }
      });
    });

    // Folder / List Editor Modal Events
    el.nodeTypeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-node-type]');
      if (btn) setNodeType(btn.getAttribute('data-node-type'));
    });

    el.pastelColorPicker.addEventListener('click', (e) => {
      const swatch = e.target.closest('[data-color-id]');
      if (!swatch) return;
      renderPastelColorPicker(swatch.getAttribute('data-color-id'));
    });

    el.nodeNameInput.addEventListener('input', () => {
      if (editingNodeId) renderNodeOrderPreview();
    });

    el.nodeMoveUpBtn.addEventListener('click', () => {
      if (editingNodeId && State.moveNodeOrder(editingNodeId, 'up')) {
        renderNodeOrderPreview();
        showToast('表示順を上に移動しました');
      }
    });

    el.nodeMoveDownBtn.addEventListener('click', () => {
      if (editingNodeId && State.moveNodeOrder(editingNodeId, 'down')) {
        renderNodeOrderPreview();
        showToast('表示順を下に移動しました');
      }
    });

    el.nodeDeleteBtn.addEventListener('click', () => {
      if (!editingNodeId) return;
      const node = State.getNodeById(editingNodeId);
      if (!node) return;
      const note = node.type === 'folder'
        ? '配下のリストはトップ階層へ移動します。'
        : 'このリスト内のタスクはINBOXへ移動します。';
      openConfirm('削除の確認', `「${node.name}」を削除しますか？\n${note}`, '削除する', () => {
        State.deleteNode(editingNodeId);
        el.nodeEditorModal.classList.add('hidden');
        showToast(`「${node.name}」を削除しました`);
      });
    });

    el.nodeEditorForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = el.nodeNameInput.value.trim();
      if (!name) return;
      const existingNode = editingNodeId ? State.getNodeById(editingNodeId) : null;
      const type = existingNode ? existingNode.type : getSelectedNodeType();
      const payload = {
        type,
        name,
        parentId: el.nodeParentSelect.value || null,
        colorId: getSelectedPastelColorId(),
        hideFromSmartViews: type === 'list' ? Boolean(el.nodeHideSmartInput?.checked) : false
      };

      if (editingNodeId) {
        State.updateNode(editingNodeId, payload);
        showToast(`「${name}」を更新しました`);
      } else {
        State.createNode(payload);
        showToast(`「${name}」を作成しました`);
      }
      el.nodeEditorModal.classList.add('hidden');
    });

    // Settings Modal Events
    el.settingShowCompleted.addEventListener('change', (e) => {
      State.updateSettings({ showCompletedInLists: e.target.checked });
    });

    el.settingAccentMode.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-accent-mode]');
      if (btn) State.updateSettings({ leftBarColorMode: btn.getAttribute('data-accent-mode') });
    });

    el.settingListStyle?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-list-style]');
      if (btn) State.updateSettings({ listStyle: btn.getAttribute('data-list-style') });
    });

    el.cleanupOldCompletedBtn.addEventListener('click', () => {
      const count = State.getOldCompletedTasks(30).length;
      if (count === 0) return;
      openConfirm(
        '完了タスクの一括削除',
        `30日以上前に完了した ${count}件のタスクを完全に削除しますか？\nこの操作は取り消せません。`,
        '一括削除する',
        () => {
          const deleted = State.purgeOldCompletedTasks(30);
          showToast(`${deleted}件の完了タスクを削除しました`);
        }
      );
    });

    el.exportJsonBtn.addEventListener('click', () => {
      State.performBackupExport();
      showToast('JSONバックアップを書き出しました');
    });

    el.restoreJsonInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const preview = Storage.parseBackupJson(String(reader.result || ''), file.name);
          pendingRestorePreview = preview;
          el.restoreMetaFilename.textContent = preview.fileName;
          el.restoreMetaDate.textContent = preview.exportedAt
            ? new Date(preview.exportedAt).toLocaleString('ja-JP')
            : '不明';
          el.restoreMetaTasks.textContent = `${preview.taskCount}件`;
          el.restoreMetaLists.textContent = `${preview.listCount}件`;
          el.restorePreviewPanel.classList.remove('hidden');
        } catch (err) {
          showToast(err.message || 'ファイルの読み込みに失敗しました');
        }
      };
      reader.readAsText(file);
    });

    el.restoreCancelBtn.addEventListener('click', () => {
      pendingRestorePreview = null;
      el.restorePreviewPanel.classList.add('hidden');
      el.restoreJsonInput.value = '';
    });

    el.restoreConfirmBtn.addEventListener('click', () => {
      if (!pendingRestorePreview) return;
      State.restoreFromBackup(pendingRestorePreview.data);
      pendingRestorePreview = null;
      el.restorePreviewPanel.classList.add('hidden');
      el.restoreJsonInput.value = '';
      el.settingsModal.classList.add('hidden');
      showToast('バックアップからデータを復元しました');
    });

    el.csvImportInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => handleCsvTextLoaded(String(reader.result || ''));
      reader.readAsText(file);
    });

    el.csvTogglePasteBtn?.addEventListener('click', () => {
      el.csvPasteBox.classList.toggle('hidden');
      if (!el.csvPasteBox.classList.contains('hidden')) {
        el.csvPasteTextarea.focus();
      }
    });

    el.csvParsePasteBtn?.addEventListener('click', () => {
      handleCsvTextLoaded(el.csvPasteTextarea.value);
    });

    el.csvPreviewList?.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-csv-row-idx]');
      if (!cb) return;
      const idx = Number(cb.getAttribute('data-csv-row-idx'));
      if (pendingCsvRows[idx]) {
        pendingCsvRows[idx].checked = cb.checked;
        renderCsvPreviewList();
      }
    });

    el.csvCancelBtn?.addEventListener('click', resetCsvImportUI);

    el.csvConfirmBtn?.addEventListener('click', () => {
      const targets = pendingCsvRows.filter((r) => r.checked).map((r) => r.payload);
      if (targets.length === 0) return;
      State.performBackupExport();
      const count = State.createTasksBulk(targets);
      resetCsvImportUI();
      el.settingsModal.classList.add('hidden');
      showToast(`${count}件の予定を一括登録しました`, {
        duration: 8000,
        undoAction: () => {
          const deleted = State.undoLastBulkImport();
          if (deleted > 0) showToast(`${deleted}件の一括登録を取り消しました`);
        }
      });
    });
    // Confirm Modal Events
    el.confirmCancelBtn.addEventListener('click', closeConfirm);
    el.confirmOkBtn.addEventListener('click', () => {
      const cb = confirmCallback;
      closeConfirm();
      if (cb) cb();
    });

    // Escape key closes topmost modal
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!el.confirmModal.classList.contains('hidden')) {
        closeConfirm();
      } else if (el.rescheduleModal && !el.rescheduleModal.classList.contains('hidden')) {
        closeRescheduleModal();
      } else if (!el.taskDetailModal.classList.contains('hidden')) {
        closeDetailModal({ autoSave: Boolean(editingTaskId), saveDraft: !editingTaskId });
      } else if (!el.nodeEditorModal.classList.contains('hidden')) {
        el.nodeEditorModal.classList.add('hidden');
      } else if (!el.settingsModal.classList.contains('hidden')) {
        el.settingsModal.classList.add('hidden');
      } else if (!el.sortGroupPopover.classList.contains('hidden')) {
        el.sortGroupPopover.classList.add('hidden');
      }
    });

    document.addEventListener('focusout', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        resetViewportScroll();
      }
    });
  }

  function init() {
    cacheElements();
    bindEvents();
    setupModalTopSwipeClose(el.taskDetailModal, () => {
      closeDetailModal({ autoSave: Boolean(editingTaskId), saveDraft: !editingTaskId });
    });
    setupModalTopSwipeClose(el.rescheduleModal, closeRescheduleModal);
    setupModalTopSwipeClose(el.nodeEditorModal);
    setupModalTopSwipeClose(el.settingsModal);
    setupTaskCardSwipeReschedule();
    State.subscribe(() => renderAll());
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);