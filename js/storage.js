(function (global) {
  'use strict';

  const { STORAGE_KEY, STORAGE_LIMIT_BYTES, DEFAULT_SETTINGS, createSeedData } = global.TaskFlowConstants;
  const { getTodayStr } = global.TaskFlowUtils;

  function normalizeState(raw) {
    const seed = createSeedData();
    if (!raw || typeof raw !== 'object') return seed;

    const settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
    const nodes = Array.isArray(raw.nodes) ? raw.nodes : seed.nodes;
    const tasks = Array.isArray(raw.tasks) ? raw.tasks : seed.tasks;
    const activeNav = raw.activeNav && raw.activeNav.type && raw.activeNav.id
      ? raw.activeNav
      : { type: 'smart', id: 'today' };
    const backupMeta = {
      lastBackupDate: raw.backupMeta?.lastBackupDate || null,
      lastBackupAt: raw.backupMeta?.lastBackupAt || null,
      bannerDismissedDate: raw.backupMeta?.bannerDismissedDate || null
    };

    return {
      version: 1,
      activeNav,
      searchQuery: typeof raw.searchQuery === 'string' ? raw.searchQuery : '',
      nodes,
      tasks,
      settings,
      backupMeta
    };
  }

  function loadState() {
    try {
      const json = localStorage.getItem(STORAGE_KEY);
      if (!json) {
        const seed = createSeedData();
        saveState(seed);
        return seed;
      }
      const parsed = JSON.parse(json);
      return normalizeState(parsed);
    } catch (err) {
      console.error('Failed to load state from localStorage:', err);
      return createSeedData();
    }
  }

  function saveState(state) {
    try {
      const serialized = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, serialized);
      return true;
    } catch (err) {
      console.error('Failed to save state to localStorage:', err);
      return false;
    }
  }

  function getByteLength(str) {
    if (typeof Blob !== 'undefined') {
      return new Blob([str]).size;
    }
    return str.length * 2;
  }

  function getStorageStats(state) {
    const serialized = JSON.stringify(state);
    const usedBytes = getByteLength(serialized);
    const percent = Math.min(100, Math.round((usedBytes / STORAGE_LIMIT_BYTES) * 1000) / 10);
    const taskCount = state.tasks.length;
    const completedCount = state.tasks.filter((t) => t.completed).length;

    let warningLevel = 'ok';
    if (percent >= 90) warningLevel = 'danger';
    else if (percent >= 70) warningLevel = 'warn';

    return {
      usedBytes,
      limitBytes: STORAGE_LIMIT_BYTES,
      percent,
      taskCount,
      completedCount,
      warningLevel
    };
  }

  function buildBackupPayload(state) {
    return {
      app: 'TaskFlow',
      version: 1,
      exportedAt: new Date().toISOString(),
      nodes: state.nodes,
      tasks: state.tasks,
      settings: state.settings
    };
  }

  function triggerJsonDownload(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function shouldShowBackupBanner(state) {
    const today = getTodayStr();
    const { lastBackupDate, bannerDismissedDate } = state.backupMeta || {};
    return lastBackupDate !== today && bannerDismissedDate !== today;
  }

  function parseBackupJson(jsonText, fileName) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('JSONの解析に失敗しました。正しいバックアップファイルを選択してください。');
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.nodes)) {
      throw new Error('バックアップ形式が正しくありません（tasks / nodes が見つかりません）。');
    }

    const listCount = parsed.nodes.filter((n) => n.type === 'list').length;
    return {
      fileName,
      exportedAt: parsed.exportedAt || null,
      taskCount: parsed.tasks.length,
      listCount,
      data: parsed
    };
  }

  global.TaskFlowStorage = {
    loadState,
    saveState,
    getStorageStats,
    buildBackupPayload,
    triggerJsonDownload,
    shouldShowBackupBanner,
    parseBackupJson
  };
})(window);
