(function (global) {
  'use strict';

  const STORAGE_KEY = 'taskflow_app_data_v1';
  const STORAGE_LIMIT_BYTES = 5 * 1024 * 1024; // 5MB standard localStorage quota
  const PAGE_SIZE = 50;

  // 12 Pastel Colors for Folders & Task Lists
  const PASTEL_COLORS = [
    { id: 'lavender', name: 'ラベンダー', bg: '#E0E7FF', border: '#A5B4FC', text: '#3730A3' },
    { id: 'rose', name: 'ローズ', bg: '#FFE4E6', border: '#FDA4AF', text: '#9F1239' },
    { id: 'peach', name: 'ピーチ', bg: '#FFEDD5', border: '#FDBA74', text: '#9A3412' },
    { id: 'butter', name: 'バター', bg: '#FEF3C7', border: '#FCD34D', text: '#92400E' },
    { id: 'lemon', name: 'レモン', bg: '#FEF9C3', border: '#FDE047', text: '#854D0E' },
    { id: 'mint', name: 'ミント', bg: '#D1FAE5', border: '#6EE7B7', text: '#065F46' },
    { id: 'aqua', name: 'アクア', bg: '#CFFAFE', border: '#67E8F9', text: '#155E75' },
    { id: 'sky', name: 'スカイ', bg: '#DBEAFE', border: '#93C5FD', text: '#1E40AF' },
    { id: 'periwinkle', name: 'ペリウィンクル', bg: '#EDE9FE', border: '#C4B5FD', text: '#5B21B6' },
    { id: 'orchid', name: 'オーキッド', bg: '#FAE8FF', border: '#F0ABFC', text: '#86198F' },
    { id: 'sage', name: 'セージ', bg: '#ECFCCB', border: '#BEF264', text: '#3F6212' },
    { id: 'cloud', name: 'クラウド', bg: '#E2E8F0', border: '#CBD5E1', text: '#334155' }
  ];

  const SMART_VIEWS = [
    { id: 'inbox', label: 'INBOX', icon: 'inbox' },
    { id: 'all', label: 'すべてのタスク', icon: 'layers' },
    { id: 'today', label: '今日', icon: 'sun' },
    { id: 'tomorrow', label: '明日', icon: 'sunrise' },
    { id: 'next7', label: '次の7日', icon: 'calendar' },
    { id: 'overdue_unscheduled', label: '遅延と未スケジュール', icon: 'alert' },
    { id: 'completed', label: '完了済みタスク', icon: 'check-circle' }
  ];

  const PRIORITIES = {
    high: { id: 'high', label: '高', color: '#EF4444', rank: 3, badgeClass: 'priority-badge-high' },
    medium: { id: 'medium', label: '中', color: '#EAB308', rank: 2, badgeClass: 'priority-badge-medium' },
    low: { id: 'low', label: '低', color: '#3B82F6', rank: 1, badgeClass: 'priority-badge-low' },
    none: { id: 'none', label: 'なし', color: '#CBD5E1', rank: 0, badgeClass: 'priority-badge-none' }
  };

  const RECURRENCE_LABELS = {
    none: '繰り返しなし',
    daily: '毎日',
    weekdays: '平日',
    weekly: '毎週',
    monthly: '毎月'
  };

  const DEFAULT_SETTINGS = {
    showCompletedInLists: false,
    leftBarColorMode: 'priority', // 'priority' | 'list'
    listStyle: 'card', // 'card' | 'flat'
    timelineRange: 'normal', // 'normal' (7-19h) | 'extended' (0-24h)
    viewMode: 'detailed', // 'detailed' | 'simple'
    groupBy: 'date', // 'none' | 'date' | 'list' | 'priority'
    sortBy: 'time_asc', // 'time_asc' | 'time_desc' | 'priority_desc' | 'priority_asc'
    overdueCollapsed: true,
    hideWeekends: false,
    calendarDays: 7,
    calendarCompactHours: false
  };

  function toLocalDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function offsetDateStr(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return toLocalDateStr(d);
  }

  function createSeedData() {
    const today = offsetDateStr(0);
    const tomorrow = offsetDateStr(1);
    const in3Days = offsetDateStr(3);
    const yesterday = offsetDateStr(-1);
    const nowIso = new Date().toISOString();

    const nodes = [
      { id: 'folder-work', type: 'folder', name: '仕事', parentId: null, colorId: 'sky', order: 0, expanded: true },
      { id: 'list-sales', type: 'list', name: '営業関連', parentId: 'folder-work', colorId: 'peach', order: 0 },
      { id: 'list-meeting', type: 'list', name: '会議・打ち合わせ', parentId: 'folder-work', colorId: 'lavender', order: 1 },
      { id: 'list-project-a', type: 'list', name: 'プロジェクトA', parentId: 'folder-work', colorId: 'aqua', order: 2 },

      { id: 'folder-private', type: 'folder', name: 'プライベート', parentId: null, colorId: 'mint', order: 1, expanded: true },
      { id: 'list-shopping', type: 'list', name: '買い物', parentId: 'folder-private', colorId: 'lemon', order: 0 },
      { id: 'list-family', type: 'list', name: '家族の予定', parentId: 'folder-private', colorId: 'rose', order: 1 },

      { id: 'list-other', type: 'list', name: 'その他（単独リスト）', parentId: null, colorId: 'cloud', order: 2 }
    ];

    const tasks = [
      {
        id: 'task-seed-1',
        title: '朝会・進捗確認ミーティング',
        listId: 'list-meeting',
        dueDate: today,
        isAllDay: false,
        startTime: '09:30',
        endTime: '10:30',
        priority: 'high',
        recurrence: 'weekdays',
        isWaiting: false,
        memo: '今週のリリーススケジュールと課題を共有する',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-2',
        title: 'プロジェクトA 仕様書レビュー依頼',
        listId: 'list-project-a',
        dueDate: today,
        isAllDay: false,
        startTime: '10:00',
        endTime: '11:30',
        priority: 'medium',
        recurrence: 'none',
        isWaiting: true,
        memo: '開発チームからのフィードバック待ち',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-3',
        title: 'クライアント提案資料の送付',
        listId: 'list-sales',
        dueDate: today,
        isAllDay: false,
        startTime: '14:00',
        endTime: '15:30',
        priority: 'high',
        recurrence: 'none',
        isWaiting: false,
        memo: '見積もり金額の最終チェックをしてから送信',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-4',
        title: '日用品と食材の買い出し',
        listId: 'list-shopping',
        dueDate: today,
        isAllDay: true,
        startTime: null,
        endTime: null,
        priority: 'low',
        recurrence: 'none',
        isWaiting: false,
        memo: '牛乳、コーヒー豆、洗剤',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-5',
        title: '定例営業ミーティング',
        listId: 'list-meeting',
        dueDate: tomorrow,
        isAllDay: false,
        startTime: '11:00',
        endTime: '12:00',
        priority: 'medium',
        recurrence: 'weekly',
        isWaiting: false,
        memo: '来月の目標数値について確認',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-6',
        title: '週末の家族旅行プラン確認',
        listId: 'list-family',
        dueDate: in3Days,
        isAllDay: true,
        startTime: null,
        endTime: null,
        priority: 'low',
        recurrence: 'none',
        isWaiting: false,
        memo: '宿泊先の予約番号を控えておく',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-7',
        title: '経費精算書の提出',
        listId: 'list-other',
        dueDate: yesterday,
        isAllDay: true,
        startTime: null,
        endTime: null,
        priority: 'high',
        recurrence: 'monthly',
        isWaiting: false,
        memo: '領収書PDFを添付する',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'task-seed-8',
        title: '新しく読みたい技術書をリストアップ',
        listId: null, // INBOX
        dueDate: null, // 未設定
        isAllDay: true,
        startTime: null,
        endTime: null,
        priority: 'none',
        recurrence: 'none',
        isWaiting: false,
        memo: '',
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      }
    ];

    return {
      version: 1,
      activeNav: { type: 'smart', id: 'today' },
      searchQuery: '',
      nodes,
      tasks,
      settings: { ...DEFAULT_SETTINGS },
      backupMeta: {
        lastBackupDate: null,
        lastBackupAt: null,
        bannerDismissedDate: null
      }
    };
  }

  global.TaskFlowConstants = {
    STORAGE_KEY,
    STORAGE_LIMIT_BYTES,
    PAGE_SIZE,
    PASTEL_COLORS,
    SMART_VIEWS,
    PRIORITIES,
    RECURRENCE_LABELS,
    DEFAULT_SETTINGS,
    createSeedData
  };
})(window);
