(function (global) {
  'use strict';

  const { PAGE_SIZE, PRIORITIES, PASTEL_COLORS, DEFAULT_SETTINGS } = global.TaskFlowConstants;
  const {
    getTodayStr,
    addDays,
    getNextRecurrenceDate,
    timeToMinutes,
    formatDateLabel,
    uid,
    deepClone
  } = global.TaskFlowUtils;
  const Storage = global.TaskFlowStorage;

  let state = Storage.loadState();
  let visibleLimit = PAGE_SIZE;
  let lastUndoAction = null;
  const listeners = new Set();

  function notify() {
    Storage.saveState(state);
    listeners.forEach((fn) => fn(state));
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getState() {
    return state;
  }

  function getVisibleLimit() {
    return visibleLimit;
  }

  function resetVisibleLimit() {
    visibleLimit = PAGE_SIZE;
  }

  function showMoreTasks() {
    visibleLimit += PAGE_SIZE;
    listeners.forEach((fn) => fn(state));
  }

  function showAllTasks(total) {
    visibleLimit = Math.max(PAGE_SIZE, total);
    listeners.forEach((fn) => fn(state));
  }

  function ensureTaskVisibleInPagination(taskId) {
    const filtered = getFilteredAndSortedTasks();
    const idx = filtered.findIndex((t) => t.id === taskId);
    if (idx >= visibleLimit) {
      visibleLimit = idx + 10;
      listeners.forEach((fn) => fn(state));
    }
  }

  /* =========================================================
     Helpers for Nodes (Folders & Lists)
     ========================================================= */

  function getColorById(colorId) {
    return PASTEL_COLORS.find((c) => c.id === colorId) || PASTEL_COLORS[0];
  }

  function getNodeById(id) {
    return state.nodes.find((n) => n.id === id) || null;
  }

  function getFolders() {
    return state.nodes
      .filter((n) => n.type === 'folder')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  function getLists() {
    return state.nodes
      .filter((n) => n.type === 'list')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  function getRootNodes() {
    return state.nodes
      .filter((n) => !n.parentId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  function getChildLists(folderId) {
    return state.nodes
      .filter((n) => n.type === 'list' && n.parentId === folderId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  function getOrderedListsForSelect() {
    const result = [];
    const roots = getRootNodes();
    roots.forEach((node) => {
      if (node.type === 'folder') {
        const children = getChildLists(node.id);
        children.forEach((child) => {
          result.push({
            id: child.id,
            label: `${node.name} / ${child.name}`,
            colorId: child.colorId,
            hideFromSmartViews: Boolean(child.hideFromSmartViews)
          });
        });
      } else {
        result.push({
          id: node.id,
          label: node.name,
          colorId: node.colorId,
          hideFromSmartViews: Boolean(node.hideFromSmartViews)
        });
      }
    });
    return result;
  }

  function normalizeOrders(parentId) {
    const siblings = state.nodes
      .filter((n) => (n.parentId || null) === (parentId || null))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    siblings.forEach((n, idx) => {
      n.order = idx;
    });
  }

  /* =========================================================
     Navigation & Search
     ========================================================= */

  function setActiveNav(type, id) {
    state.activeNav = { type, id };
    visibleLimit = PAGE_SIZE;
    notify();
  }

  function setSearchQuery(query) {
    state.searchQuery = query;
    visibleLimit = PAGE_SIZE;
    notify();
  }

  function toggleFolderExpanded(folderId) {
    const folder = getNodeById(folderId);
    if (folder && folder.type === 'folder') {
      folder.expanded = !folder.expanded;
      notify();
    }
  }

  /* =========================================================
     Filtering, Counting, Sorting, Grouping
     ========================================================= */

  function matchesSmartView(task, viewId, todayStr) {
    const tomorrowStr = addDays(todayStr, 1);
    const next7EndStr = addDays(todayStr, 6);

    switch (viewId) {
      case 'inbox':
        return !task.listId;
      case 'all':
        return true;
      case 'today':
        return task.dueDate === todayStr;
      case 'tomorrow':
        return task.dueDate === tomorrowStr;
      case 'next7':
        return Boolean(
          task.dueDate && (
            (task.dueDate >= todayStr && task.dueDate <= next7EndStr) ||
            (!task.completed && task.dueDate < todayStr)
          )
        );
      case 'overdue_unscheduled':
        return !task.dueDate || (!task.completed && task.dueDate < todayStr);
      case 'completed':
        return Boolean(task.completed);
      default:
        return true;
    }
  }

  function getSidebarCounts() {
    const todayStr = getTodayStr();
    const smart = {
      inbox: 0,
      all: 0,
      today: 0,
      tomorrow: 0,
      next7: 0,
      overdue_unscheduled: 0,
      completed: 0
    };
    const hiddenListIds = new Set(
      state.nodes.filter((n) => n.type === 'list' && n.hideFromSmartViews).map((n) => n.id)
    );
    const lists = {};

    state.tasks.forEach((task) => {
      const isHiddenList = Boolean(task.listId && hiddenListIds.has(task.listId));

      if (task.completed) {
        if (!isHiddenList) smart.completed += 1;
        return;
      }
      smart.all += 1;
      if (!task.listId) smart.inbox += 1;
      if (!isHiddenList) {
        if (matchesSmartView(task, 'today', todayStr)) smart.today += 1;
        if (matchesSmartView(task, 'tomorrow', todayStr)) smart.tomorrow += 1;
        if (matchesSmartView(task, 'next7', todayStr)) smart.next7 += 1;
        if (matchesSmartView(task, 'overdue_unscheduled', todayStr)) smart.overdue_unscheduled += 1;
      }

      if (task.listId) {
        lists[task.listId] = (lists[task.listId] || 0) + 1;
      }
    });

    const folders = {};
    getFolders().forEach((folder) => {
      const children = getChildLists(folder.id);
      folders[folder.id] = children.reduce((sum, child) => sum + (lists[child.id] || 0), 0);
    });

    return { smart, lists, folders };
  }

  function getActiveViewTitle() {
    const { type, id } = state.activeNav;
    if (type === 'smart') {
      const found = global.TaskFlowConstants.SMART_VIEWS.find((v) => v.id === id);
      return found ? found.label : 'タスク';
    }
    const node = getNodeById(id);
    if (node) return node.name;
    return '今日';
  }

  function sortTasks(tasks, sortBy) {
    const arr = [...tasks];
    arr.sort((a, b) => {
      if (sortBy === 'priority_desc' || sortBy === 'priority_asc') {
        const ra = PRIORITIES[a.priority]?.rank ?? 0;
        const rb = PRIORITIES[b.priority]?.rank ?? 0;
        if (ra !== rb) {
          return sortBy === 'priority_desc' ? rb - ra : ra - rb;
        }
        // Fallback to time_asc on tie
        return compareByDateTime(a, b, 'asc');
      }
      return compareByDateTime(a, b, sortBy === 'time_desc' ? 'desc' : 'asc');
    });
    return arr;
  }

  function compareByDateTime(a, b, dir) {
    // Tasks without dueDate ALWAYS appear after dated tasks
    if (!a.dueDate && b.dueDate) return 1;
    if (a.dueDate && !b.dueDate) return -1;

    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return dir === 'asc'
        ? a.dueDate.localeCompare(b.dueDate)
        : b.dueDate.localeCompare(a.dueDate);
    }

    // Same date (or both undated): timed tasks before all-day tasks
    const aTimed = Boolean(a.dueDate && !a.isAllDay && a.startTime);
    const bTimed = Boolean(b.dueDate && !b.isAllDay && b.startTime);
    if (aTimed && !bTimed) return -1;
    if (!aTimed && bTimed) return 1;

    if (aTimed && bTimed) {
      const ma = timeToMinutes(a.startTime) ?? 0;
      const mb = timeToMinutes(b.startTime) ?? 0;
      if (ma !== mb) return dir === 'asc' ? ma - mb : mb - ma;
    }

    const ra = PRIORITIES[a.priority]?.rank ?? 0;
    const rb = PRIORITIES[b.priority]?.rank ?? 0;
    if (ra !== rb) return rb - ra;

    return (a.createdAt || '').localeCompare(b.createdAt || '');
  }

  function getFilteredAndSortedTasks() {
    const todayStr = getTodayStr();
    const { type, id } = state.activeNav;
    const query = (state.searchQuery || '').trim().toLowerCase();
    const isCompletedView = type === 'smart' && id === 'completed';

    let childListIds = null;
    if (type === 'folder') {
      childListIds = new Set(getChildLists(id).map((c) => c.id));
    }

    const hiddenListIds = new Set(
      state.nodes.filter((n) => n.type === 'list' && n.hideFromSmartViews).map((n) => n.id)
    );

    const filtered = state.tasks.filter((task) => {
      if (!isCompletedView && !state.settings.showCompletedInLists && task.completed) {
        return false;
      }

      let navMatch = true;
      if (type === 'smart') {
        if (id !== 'all' && task.listId && hiddenListIds.has(task.listId)) {
          return false;
        }
        navMatch = matchesSmartView(task, id, todayStr);
      } else if (type === 'list') {
        navMatch = task.listId === id;
      } else if (type === 'folder') {
        navMatch = Boolean(task.listId && childListIds.has(task.listId));
      }
      if (!navMatch) return false;

      // 土日非表示がオンの場合、今日・明日ビュー以外で土曜(6)・日曜(0)のタスクを除外
      const isSingleDayView = type === 'smart' && (id === 'today' || id === 'tomorrow');
      if (state.settings.hideWeekends && !isSingleDayView && task.dueDate) {
        const [y, m, d] = task.dueDate.split('-').map(Number);
        const dayOfWeek = new Date(y, m - 1, d).getDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) return false;
      }

      if (query) {
        return (task.title || '').toLowerCase().includes(query);
      }
      return true;
    });

    return sortTasks(filtered, state.settings.sortBy);
  }

  function groupTasks(tasks) {
    const groupBy = state.settings.groupBy || 'none';
    if (groupBy === 'none') {
      return [{ key: 'all', title: null, isOverdue: false, tasks }];
    }

    if (groupBy === 'date') {
      const todayStr = getTodayStr();
      const tomorrowStr = addDays(todayStr, 1);
      const next7EndStr = addDays(todayStr, 6);

      const buckets = {
        overdue: { key: 'overdue', title: '遅延', isOverdue: true, tasks: [] },
        today: { key: 'today', title: '今日', isOverdue: false, tasks: [] },
        tomorrow: { key: 'tomorrow', title: '明日', isOverdue: false, tasks: [] }
      };

      // 明後日（2日後）〜7日目（6日後）までの枠を1日ずつ作成
      for (let i = 2; i <= 6; i += 1) {
        const dateStr = addDays(todayStr, i);
        buckets[dateStr] = {
          key: dateStr,
          title: formatDateLabel(dateStr),
          isOverdue: false,
          tasks: []
        };
      }

      buckets.later = { key: 'later', title: 'それ以降', isOverdue: false, tasks: [] };
      buckets.unscheduled = { key: 'unscheduled', title: '未設定', isOverdue: false, tasks: [] };

      tasks.forEach((task) => {
        if (!task.dueDate) {
          buckets.unscheduled.tasks.push(task);
        } else if (!task.completed && task.dueDate < todayStr) {
          buckets.overdue.tasks.push(task);
        } else if (task.dueDate === todayStr) {
          buckets.today.tasks.push(task);
        } else if (task.dueDate === tomorrowStr) {
          buckets.tomorrow.tasks.push(task);
        } else if (buckets[task.dueDate]) {
          buckets[task.dueDate].tasks.push(task);
        } else if (task.dueDate < todayStr) {
          // Completed task with past date when showCompletedInLists is on
          buckets.later.tasks.push(task);
        } else {
          buckets.later.tasks.push(task);
        }
      });

      return Object.values(buckets).filter((b) => b.tasks.length > 0);
    }

    if (groupBy === 'list') {
      const orderedLists = getOrderedListsForSelect();
      const map = new Map();
      orderedLists.forEach((l) => {
        map.set(l.id, {
          key: l.id,
          title: l.label,
          isOverdue: false,
          isHiddenList: Boolean(l.hideFromSmartViews),
          tasks: []
        });
      });
      map.set('__inbox__', {
        key: '__inbox__',
        title: 'INBOX（未分類）',
        isOverdue: false,
        isHiddenList: false,
        tasks: []
      });

      tasks.forEach((task) => {
        const key = task.listId && map.has(task.listId) ? task.listId : '__inbox__';
        map.get(key).tasks.push(task);
      });

      return Array.from(map.values()).filter((b) => b.tasks.length > 0);
    }

    if (groupBy === 'priority') {
      const buckets = {
        high: { key: 'high', title: '優先度：高', isOverdue: false, tasks: [] },
        medium: { key: 'medium', title: '優先度：中', isOverdue: false, tasks: [] },
        low: { key: 'low', title: '優先度：低', isOverdue: false, tasks: [] },
        none: { key: 'none', title: '優先度：なし', isOverdue: false, tasks: [] }
      };
      tasks.forEach((task) => {
        const key = buckets[task.priority] ? task.priority : 'none';
        buckets[key].tasks.push(task);
      });
      return Object.values(buckets).filter((b) => b.tasks.length > 0);
    }

    return [{ key: 'all', title: null, isOverdue: false, tasks }];
  }

  /* =========================================================
     Task CRUD & Actions
     ========================================================= */

  function createTask(payload) {
    const nowIso = new Date().toISOString();
    const isAllDay = payload.isAllDay !== undefined ? Boolean(payload.isAllDay) : (!payload.startTime && !payload.endTime);
    const task = {
      id: uid('task'),
      title: (payload.title || '').trim() || '無題のタスク',
      listId: payload.listId || null,
      dueDate: payload.dueDate || null,
      isAllDay,
      startTime: isAllDay ? null : (payload.startTime || null),
      endTime: isAllDay ? null : (payload.endTime || null),
      priority: PRIORITIES[payload.priority] ? payload.priority : 'none',
      recurrence: payload.recurrence || 'none',
      isWaiting: Boolean(payload.isWaiting),
      memo: payload.memo || '',
      completed: Boolean(payload.completed),
      completedAt: payload.completed ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.tasks.unshift(task);
    notify();
    return task;
  }

  function createTasksBulk(payloads) {
    if (!Array.isArray(payloads) || payloads.length === 0) return 0;
    const nowIso = new Date().toISOString();
    const createdTasks = payloads.map((payload, idx) => {
      const isAllDay = payload.isAllDay !== undefined
        ? Boolean(payload.isAllDay)
        : (!payload.startTime && !payload.endTime);
      return {
        id: `${uid('task')}-${idx}`,
        title: (payload.title || '').trim() || '無題のタスク',
        listId: payload.listId || null,
        dueDate: payload.dueDate || null,
        isAllDay,
        startTime: isAllDay ? null : (payload.startTime || null),
        endTime: isAllDay ? null : (payload.endTime || null),
        priority: PRIORITIES[payload.priority] ? payload.priority : 'none',
        recurrence: payload.recurrence || 'none',
        isWaiting: Boolean(payload.isWaiting),
        memo: payload.memo || '',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      };
    });
    state.tasks.unshift(...createdTasks);
    lastBulkCreatedIds = createdTasks.map((t) => t.id);
    notify();
    return createdTasks.length;
  }

  let lastBulkCreatedIds = [];

  function undoLastBulkImport() {
    if (lastBulkCreatedIds.length === 0) return 0;
    const targetIds = new Set(lastBulkCreatedIds);
    const before = state.tasks.length;
    state.tasks = state.tasks.filter((t) => !targetIds.has(t.id));
    lastBulkCreatedIds = [];
    const deleted = before - state.tasks.length;
    if (deleted > 0) notify();
    return deleted;
  }

  function updateTask(taskId, updates) {
    const idx = state.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return null;

    const current = state.tasks[idx];
    const nowIso = new Date().toISOString();
    const nextIsAllDay = updates.isAllDay !== undefined ? Boolean(updates.isAllDay) : current.isAllDay;
    const nextCompleted = updates.completed !== undefined ? Boolean(updates.completed) : current.completed;

    let completedAt = current.completedAt;
    if (nextCompleted && !current.completed) completedAt = nowIso;
    if (!nextCompleted) completedAt = null;

    const updated = {
      ...current,
      ...updates,
      title: updates.title !== undefined ? (updates.title.trim() || current.title) : current.title,
      isAllDay: nextIsAllDay,
      startTime: nextIsAllDay ? null : (updates.startTime !== undefined ? updates.startTime : current.startTime),
      endTime: nextIsAllDay ? null : (updates.endTime !== undefined ? updates.endTime : current.endTime),
      completed: nextCompleted,
      completedAt,
      updatedAt: nowIso
    };

    state.tasks[idx] = updated;
    notify();
    return updated;
  }

  function duplicateTask(taskId) {
    const src = state.tasks.find((t) => t.id === taskId);
    if (!src) return null;
    return createTask({
      ...deepClone(src),
      title: `${src.title} (コピー)`,
      completed: false
    });
  }

  function deleteTask(taskId) {
    const before = state.tasks.length;
    state.tasks = state.tasks.filter((t) => t.id !== taskId);
    if (state.tasks.length !== before) {
      notify();
      return true;
    }
    return false;
  }

  function toggleTaskCompletion(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return null;

    const prevSnapshot = deepClone(task);
    const becomingCompleted = !task.completed;
    const nowIso = new Date().toISOString();

    task.completed = becomingCompleted;
    task.completedAt = becomingCompleted ? nowIso : null;
    task.updatedAt = nowIso;

    let generatedNextTask = null;
    if (becomingCompleted && task.recurrence && task.recurrence !== 'none') {
      const nextDate = getNextRecurrenceDate(task.dueDate, task.recurrence);
      generatedNextTask = {
        id: uid('task'),
        title: task.title,
        listId: task.listId,
        dueDate: nextDate,
        isAllDay: task.isAllDay,
        startTime: task.startTime,
        endTime: task.endTime,
        priority: task.priority,
        recurrence: task.recurrence,
        isWaiting: false,
        memo: task.memo,
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      state.tasks.unshift(generatedNextTask);
    }

    lastUndoAction = {
      taskId,
      prevSnapshot,
      generatedNextTaskId: generatedNextTask ? generatedNextTask.id : null
    };

    notify();
    return {
      completed: becomingCompleted,
      task,
      generatedNextTask
    };
  }

  function undoLastCompletion() {
    if (!lastUndoAction) return false;
    const { taskId, prevSnapshot, generatedNextTaskId } = lastUndoAction;
    lastUndoAction = null;

    if (generatedNextTaskId) {
      state.tasks = state.tasks.filter((t) => t.id !== generatedNextTaskId);
    }

    const idx = state.tasks.findIndex((t) => t.id === taskId);
    if (idx !== -1) {
      state.tasks[idx] = prevSnapshot;
    } else {
      state.tasks.unshift(prevSnapshot);
    }

    notify();
    return true;
  }

  /* =========================================================
     Folder & List CRUD
     ========================================================= */

  function createNode({ type, name, parentId, colorId, hideFromSmartViews }) {
    const cleanParentId = type === 'folder' ? null : (parentId || null);
    const siblings = state.nodes.filter((n) => (n.parentId || null) === cleanParentId);
    const node = {
      id: uid(type === 'folder' ? 'folder' : 'list'),
      type,
      name: (name || '').trim() || (type === 'folder' ? '新しいフォルダ' : '新しいリスト'),
      parentId: cleanParentId,
      colorId: colorId || PASTEL_COLORS[0].id,
      order: siblings.length,
      ...(type === 'folder'
        ? { expanded: true }
        : { hideFromSmartViews: Boolean(hideFromSmartViews) })
    };
    state.nodes.push(node);
    normalizeOrders(cleanParentId);
    notify();
    return node;
  }

  function updateNode(nodeId, updates) {
    const node = getNodeById(nodeId);
    if (!node) return null;

    const oldParentId = node.parentId || null;
    const nextParentId = node.type === 'folder'
      ? null
      : (updates.parentId !== undefined ? (updates.parentId || null) : oldParentId);

    node.name = updates.name !== undefined ? (updates.name.trim() || node.name) : node.name;
    node.parentId = nextParentId;
    node.colorId = updates.colorId || node.colorId;

    if (node.type === 'folder') {
      if (node.expanded === undefined) node.expanded = true;
      delete node.hideFromSmartViews;
    } else if (updates.hideFromSmartViews !== undefined) {
      node.hideFromSmartViews = Boolean(updates.hideFromSmartViews);
    }

    if (oldParentId !== nextParentId) {
      const targetSiblings = state.nodes.filter((n) => n.id !== node.id && (n.parentId || null) === nextParentId);
      node.order = targetSiblings.length;
      normalizeOrders(oldParentId);
      normalizeOrders(nextParentId);
    }

    notify();
    return node;
  }

  function moveNodeOrder(nodeId, direction) {
    const node = getNodeById(nodeId);
    if (!node) return false;
    const parentId = node.parentId || null;
    normalizeOrders(parentId);

    const siblings = state.nodes
      .filter((n) => (n.parentId || null) === parentId)
      .sort((a, b) => a.order - b.order);

    const idx = siblings.findIndex((n) => n.id === nodeId);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || targetIdx < 0 || targetIdx >= siblings.length) return false;

    const tempOrder = siblings[idx].order;
    siblings[idx].order = siblings[targetIdx].order;
    siblings[targetIdx].order = tempOrder;

    notify();
    return true;
  }

  function deleteNode(nodeId) {
    const node = getNodeById(nodeId);
    if (!node) return false;
    const parentId = node.parentId || null;

    if (node.type === 'folder') {
      // Move child lists to top-level safely
      state.nodes.forEach((n) => {
        if (n.parentId === nodeId) n.parentId = null;
      });
    } else {
      // Move tasks in this list to INBOX safely
      state.tasks.forEach((t) => {
        if (t.listId === nodeId) t.listId = null;
      });
    }

    state.nodes = state.nodes.filter((n) => n.id !== nodeId);
    normalizeOrders(null);
    if (parentId) normalizeOrders(parentId);

    if (state.activeNav.id === nodeId) {
      state.activeNav = { type: 'smart', id: 'today' };
    }

    notify();
    return true;
  }

  /* =========================================================
     Settings, Cleanup, Backup & Restore
     ========================================================= */

  function updateSettings(partial) {
    state.settings = { ...state.settings, ...partial };
    notify();
  }

  function getOldCompletedTasks(days = 30) {
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return state.tasks.filter((t) => {
      if (!t.completed) return false;
      const refDate = t.completedAt || t.updatedAt || t.createdAt;
      if (!refDate) return false;
      const ms = Date.parse(refDate);
      return !Number.isNaN(ms) && ms <= cutoff;
    });
  }

  function purgeOldCompletedTasks(days = 30) {
    const toDelete = new Set(getOldCompletedTasks(days).map((t) => t.id));
    if (toDelete.size === 0) return 0;
    state.tasks = state.tasks.filter((t) => !toDelete.has(t.id));
    notify();
    return toDelete.size;
  }

  function performBackupExport() {
    const today = getTodayStr();
    const payload = Storage.buildBackupPayload(state);
    Storage.triggerJsonDownload(payload, `taskflow-backup-${today}.json`);
    state.backupMeta = {
      ...state.backupMeta,
      lastBackupDate: today,
      lastBackupAt: new Date().toISOString()
    };
    notify();
  }

  function dismissBackupBannerToday() {
    state.backupMeta = {
      ...state.backupMeta,
      bannerDismissedDate: getTodayStr()
    };
    notify();
  }

  function restoreFromBackup(parsedData) {
    state.nodes = deepClone(parsedData.nodes);
    state.tasks = deepClone(parsedData.tasks);
    state.settings = { ...DEFAULT_SETTINGS, ...(parsedData.settings || {}) };
    state.activeNav = { type: 'smart', id: 'today' };
    state.searchQuery = '';
    visibleLimit = PAGE_SIZE;
    notify();
  }

  global.TaskFlowState = {
    subscribe,
    getState,
    getVisibleLimit,
    resetVisibleLimit,
    showMoreTasks,
    showAllTasks,
    ensureTaskVisibleInPagination,
    getColorById,
    getNodeById,
    getFolders,
    getLists,
    getRootNodes,
    getChildLists,
    getOrderedListsForSelect,
    setActiveNav,
    setSearchQuery,
    toggleFolderExpanded,
    getSidebarCounts,
    getActiveViewTitle,
    getFilteredAndSortedTasks,
    groupTasks,
    createTask,
    createTasksBulk,
    undoLastBulkImport,
    updateTask,
    duplicateTask,
    deleteTask,
    toggleTaskCompletion,
    undoLastCompletion,
    createNode,
    updateNode,
    moveNodeOrder,
    deleteNode,
    updateSettings,
    getOldCompletedTasks,
    purgeOldCompletedTasks,
    performBackupExport,
    dismissBackupBannerToday,
    restoreFromBackup
  };
})(window);
