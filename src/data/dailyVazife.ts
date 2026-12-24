import { toLocalDateKey } from './journal';

export interface MenzilTaskItem {
  id: string;
  name: string;
  /** Target number of Pomodoros / torches for this task (1..12) */
  targetTorches: number;
  /** Number of Pomodoros completed today for this task (resets to 0 on new local YYYY-MM-DD) */
  completedToday: number;
  createdAt: number;
}

export interface MenzilTasksStore {
  version: 1;
  /** Local YYYY-MM-DD date key corresponding to completedToday counts */
  dateKey: string;
  activeTaskId: string | null;
  tasks: MenzilTaskItem[];
}

export const MENZIL_TASKS_STORAGE_KEY = 'menzil_tasks_v1';
export const MIN_TARGET_TORCHES = 1;
export const MAX_TARGET_TORCHES = 12;
export const DEFAULT_NEW_TASK_TORCHES = 2;
const MAX_STORED_TASKS = 60;

const INITIAL_STARTER_TASKS: readonly { id: string; name: string; targetTorches: number }[] = [
  { id: 'vazife_okuma', name: 'Okuma', targetTorches: 2 },
  { id: 'vazife_dil', name: 'Dil', targetTorches: 2 },
  { id: 'vazife_tefekkur', name: 'Tefekkür', targetTorches: 1 },
];

export function clampTargetTorches(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_NEW_TASK_TORCHES;
  return Math.max(MIN_TARGET_TORCHES, Math.min(MAX_TARGET_TORCHES, Math.round(value)));
}

export function sanitizeTaskName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 48);
}

export function createStarterTasksStore(nowMs = Date.now()): MenzilTasksStore {
  const today = toLocalDateKey(nowMs);
  const tasks: MenzilTaskItem[] = INITIAL_STARTER_TASKS.map((seed, idx) => ({
    id: seed.id,
    name: seed.name,
    targetTorches: seed.targetTorches,
    completedToday: 0,
    createdAt: nowMs + idx,
  }));
  return {
    version: 1,
    dateKey: today,
    activeTaskId: tasks[0]?.id ?? null,
    tasks,
  };
}

/**
 * Validates and normalizes any untrusted/imported task store object (e.g. from localStorage
 * or JSON backup). Always enforces midnight reset if `dateKey !== today` while preserving
 * all task definitions, ordering, target torches, and active selection.
 */
export function normalizeTasksStore(
  raw: unknown,
  nowMs = Date.now()
): MenzilTasksStore | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<MenzilTasksStore>;
  if (!Array.isArray(obj.tasks)) return null;

  const today = toLocalDateKey(nowMs);
  const rawDateKey =
    typeof obj.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dateKey)
      ? obj.dateKey
      : today;
  const isSameDay = rawDateKey === today;

  const seenIds = new Set<string>();
  const tasks: MenzilTaskItem[] = [];
  for (let i = 0; i < obj.tasks.length; i++) {
    const item = obj.tasks[i] as Partial<MenzilTaskItem> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const name = typeof item.name === 'string' ? sanitizeTaskName(item.name) : '';
    if (!name) continue;
    const id =
      typeof item.id === 'string' && item.id.trim().length > 0 && !seenIds.has(item.id.trim())
        ? item.id.trim()
        : `vazife_${nowMs}_${i}`;
    seenIds.add(id);

    const targetTorches = clampTargetTorches(
      typeof item.targetTorches === 'number' ? item.targetTorches : DEFAULT_NEW_TASK_TORCHES
    );
    const completedRaw =
      typeof item.completedToday === 'number' && Number.isFinite(item.completedToday)
        ? Math.max(0, Math.min(99, Math.floor(item.completedToday)))
        : 0;

    tasks.push({
      id,
      name,
      targetTorches,
      completedToday: isSameDay ? completedRaw : 0,
      createdAt:
        typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
          ? item.createdAt
          : nowMs + i,
    });
    if (tasks.length >= MAX_STORED_TASKS) break;
  }

  let activeTaskId: string | null;
  if (obj.activeTaskId === null) {
    // Explicit Serbest (task-free) state — preserve across reloads & backups
    activeTaskId = null;
  } else if (typeof obj.activeTaskId === 'string') {
    activeTaskId = tasks.some((t) => t.id === obj.activeTaskId) ? obj.activeTaskId : null;
  } else {
    // Missing key (legacy payload) defaults to first task
    activeTaskId = tasks[0]?.id ?? null;
  }

  if (tasks.length === 0) {
    activeTaskId = null;
  }

  return {
    version: 1,
    dateKey: today,
    activeTaskId,
    tasks,
  };
}

/**
 * Ensures `completedToday` counts belong to today's local YYYY-MM-DD.
 * When midnight passes, preserves every task's name, order, targetTorches, and activeTaskId
 * (including explicit `null` Serbest mode) while resetting ONLY `completedToday` back to 0.
 */
export function ensureFreshDayTasksStore(
  store: MenzilTasksStore,
  nowMs = Date.now()
): { store: MenzilTasksStore; rolledOver: boolean } {
  const today = toLocalDateKey(nowMs);
  if (store.dateKey === today) {
    return { store, rolledOver: false };
  }
  const next: MenzilTasksStore = {
    version: 1,
    dateKey: today,
    activeTaskId:
      store.activeTaskId && store.tasks.some((t) => t.id === store.activeTaskId)
        ? store.activeTaskId
        : null,
    tasks: store.tasks.map((t) => ({
      ...t,
      completedToday: 0,
    })),
  };
  return { store: next, rolledOver: true };
}

export function loadMenzilTasksStore(nowMs = Date.now()): MenzilTasksStore {
  try {
    const raw = window.localStorage.getItem(MENZIL_TASKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const normalized = normalizeTasksStore(parsed, nowMs);
      if (normalized) {
        // Persist immediately if date rolled over at midnight
        if ((parsed as Partial<MenzilTasksStore>)?.dateKey !== normalized.dateKey) {
          saveMenzilTasksStore(normalized);
        }
        return normalized;
      }
    }
    const starter = createStarterTasksStore(nowMs);
    saveMenzilTasksStore(starter);
    return starter;
  } catch {
    return createStarterTasksStore(nowMs);
  }
}

export function saveMenzilTasksStore(store: MenzilTasksStore): void {
  try {
    const trimmed: MenzilTasksStore = {
      version: 1,
      dateKey: store.dateKey,
      activeTaskId:
        store.activeTaskId && store.tasks.some((t) => t.id === store.activeTaskId)
          ? store.activeTaskId
          : null,
      tasks: store.tasks.slice(0, MAX_STORED_TASKS),
    };
    window.localStorage.setItem(MENZIL_TASKS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private mode restrictions gracefully
  }
}
