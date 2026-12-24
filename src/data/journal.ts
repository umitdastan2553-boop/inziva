import { FocusStyle } from '../types/menzil';
import { MenzilTasksStore, normalizeTasksStore } from './dailyVazife';

export type QuoteCategory = 'start' | 'pause' | 'end';

export interface CompletedSessionRecord {
  id: string;
  completedAt: number; // epoch ms
  dateKey: string; // local YYYY-MM-DD
  workDurationSec: number;
  usedBreakSec: number;
  focusStyle: FocusStyle;
  venueOrRouteId: string;
  venueOrRouteLabel: string;
  intention: string;
  note: string;
}

export interface FavoriteQuoteRecord {
  id: string;
  text: string;
  source: string;
  category: QuoteCategory;
  savedAt: number;
}

export interface IntentionMetaStore {
  recentIntentions: string[]; // up to 5 most recent distinct intentions
  lastNoteByIntention: Record<string, string>; // normalized key -> last saved note
}

export interface JournalBackupPayload {
  version: 1;
  exportedAt: string;
  sessions: CompletedSessionRecord[];
  favorites: FavoriteQuoteRecord[];
  intentionMeta: IntentionMetaStore;
  tasksStore?: MenzilTasksStore;
}

const SESSIONS_STORAGE_KEY = 'menzil_history_v1';
const LEGACY_SESSIONS_STORAGE_KEY = 'menzil_sefer_journal_v1';
const FAVORITES_STORAGE_KEY = 'menzil_saved_quotes_v1';
const LEGACY_FAVORITES_STORAGE_KEY = 'menzil_favorite_quotes_v1';
const INTENTION_META_STORAGE_KEY = 'menzil_intentions_meta_v1';

export const DEFAULT_SESSION_INTENTION = 'Tefekkür';

const MAX_RECENT_INTENTIONS = 5;

export function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeIntentionKey(intention: string): string {
  return intention.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
}

export function makeQuoteFavoriteId(text: string, source: string): string {
  return `${text.trim()}||${source.trim()}`;
}

/**
 * Normalizes legacy persisted venue labels (e.g. "Mağara" or "Mağara İçi")
 * to "Dağ İnzivası" without mutating internal storage keys or splitting past stats.
 */
export function normalizeVenueOrRouteLabel(
  rawLabel: string | undefined,
  venueOrRouteId?: string
): string {
  if (venueOrRouteId === 'magara') return 'Dağ İnzivası';
  if (venueOrRouteId === 'col_inzivasi') return 'Çöl';
  const trimmed = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  if (!trimmed) return 'İnziva';
  const lower = trimmed.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
  if (
    lower === 'mağara' ||
    lower === 'mağara içi' ||
    lower === 'magara' ||
    lower === 'magara ici'
  ) {
    return 'Dağ İnzivası';
  }
  if (lower === 'çöl inzivası' || lower === 'col inzivasi') {
    return 'Çöl';
  }
  return trimmed;
}

export function formatMinutesHuman(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} dk`;
  if (m === 0) return `${h} sa`;
  return `${h} sa ${m} dk`;
}

// ============================================================================
// SAFE LOCALSTORAGE READ / WRITE HELPERS (wrapped in try/catch)
// ============================================================================
export function loadJournalSessions(): CompletedSessionRecord[] {
  try {
    const raw =
      window.localStorage.getItem(SESSIONS_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CompletedSessionRecord => {
        return (
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.completedAt === 'number' &&
          Number.isFinite(item.completedAt) &&
          typeof item.workDurationSec === 'number'
        );
      })
      .map((item) => ({
        id: item.id,
        completedAt: item.completedAt,
        dateKey:
          typeof item.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey)
            ? item.dateKey
            : toLocalDateKey(item.completedAt),
        workDurationSec: Math.max(0, Math.round(item.workDurationSec)),
        usedBreakSec:
          typeof item.usedBreakSec === 'number' && Number.isFinite(item.usedBreakSec)
            ? Math.max(0, Math.round(item.usedBreakSec))
            : 0,
        focusStyle: item.focusStyle === 'sitting' ? ('sitting' as const) : ('walking' as const),
        venueOrRouteId: typeof item.venueOrRouteId === 'string' ? item.venueOrRouteId : 'yesi',
        venueOrRouteLabel: normalizeVenueOrRouteLabel(
          item.venueOrRouteLabel,
          typeof item.venueOrRouteId === 'string' ? item.venueOrRouteId : undefined
        ),
        intention: typeof item.intention === 'string' ? item.intention.trim() : '',
        note: typeof item.note === 'string' ? item.note.trim() : '',
      }))
      .sort((a, b) => b.completedAt - a.completedAt);
  } catch {
    return [];
  }
}

export function saveJournalSessions(sessions: CompletedSessionRecord[]): void {
  try {
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota or private mode restrictions gracefully
  }
}

export function loadFavoriteQuotes(): FavoriteQuoteRecord[] {
  try {
    const raw =
      window.localStorage.getItem(FAVORITES_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is FavoriteQuoteRecord => {
        return (
          item &&
          typeof item === 'object' &&
          typeof item.text === 'string' &&
          typeof item.source === 'string'
        );
      })
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : makeQuoteFavoriteId(item.text, item.source),
        text: item.text.trim(),
        source: item.source.trim(),
        category:
          item.category === 'start' || item.category === 'pause' || item.category === 'end'
            ? item.category
            : 'end',
        savedAt:
          typeof item.savedAt === 'number' && Number.isFinite(item.savedAt)
            ? item.savedAt
            : Date.now(),
      }))
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function saveFavoriteQuotes(favorites: FavoriteQuoteRecord[]): void {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function loadIntentionMeta(): IntentionMetaStore {
  try {
    const raw = window.localStorage.getItem(INTENTION_META_STORAGE_KEY);
    if (!raw) return { recentIntentions: [], lastNoteByIntention: {} };
    const parsed = JSON.parse(raw) as Partial<IntentionMetaStore>;
    const recent: string[] = [];
    const seen = new Set<string>();
    if (Array.isArray(parsed?.recentIntentions)) {
      for (const item of parsed.recentIntentions) {
        if (typeof item === 'string') {
          const trimmed = item.trim();
          const key = normalizeIntentionKey(trimmed);
          if (trimmed && !seen.has(key)) {
            seen.add(key);
            recent.push(trimmed);
            if (recent.length >= MAX_RECENT_INTENTIONS) break;
          }
        }
      }
    }
    const notes: Record<string, string> = {};
    if (parsed?.lastNoteByIntention && typeof parsed.lastNoteByIntention === 'object') {
      for (const [k, v] of Object.entries(parsed.lastNoteByIntention)) {
        if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
          notes[normalizeIntentionKey(k)] = v.trim();
        }
      }
    }
    return { recentIntentions: recent, lastNoteByIntention: notes };
  } catch {
    return { recentIntentions: [], lastNoteByIntention: {} };
  }
}

export function saveIntentionMeta(meta: IntentionMetaStore): void {
  try {
    window.localStorage.setItem(INTENTION_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors gracefully
  }
}

export function updateRecentIntentionsList(
  current: string[],
  intention: string
): string[] {
  const trimmed = intention.trim();
  if (!trimmed) return current;
  const key = normalizeIntentionKey(trimmed);
  const filtered = current.filter((item) => normalizeIntentionKey(item) !== key);
  return [trimmed, ...filtered].slice(0, MAX_RECENT_INTENTIONS);
}

export function getLastNoteForIntention(
  meta: IntentionMetaStore,
  intention: string
): string | null {
  const key = normalizeIntentionKey(intention);
  if (!key) return null;
  const note = meta.lastNoteByIntention[key];
  return note && note.trim() ? note.trim() : null;
}

// ============================================================================
// ANALYTICS & DAILY SERIES COMPUTATION
// ============================================================================
export interface DailyBarPoint {
  dateKey: string;
  shortLabel: string;
  minutes: number;
  sessions: number;
  isToday: boolean;
}

export interface IntentionBreakdownItem {
  label: string;
  minutes: number;
  sessions: number;
}

export interface PlaceBreakdownItem {
  label: string;
  minutes: number;
  sessions: number;
}

export interface JournalStatsSummary {
  todayMinutes: number;
  todaySessions: number;
  totalFocusMinutes: number;
  totalSessions: number;
  streakDays: number;
  topPlaceLabel: string;
  topPlaceCount: number;
  weeklyBars: DailyBarPoint[];
  monthlyBars: DailyBarPoint[];
  intentionBreakdown: IntentionBreakdownItem[];
  placeBreakdown: PlaceBreakdownItem[];
}

const TR_WEEKDAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

function buildDailySeries(
  sessions: CompletedSessionRecord[],
  daysCount: number
): DailyBarPoint[] {
  const map = new Map<string, { sec: number; count: number }>();
  for (const s of sessions) {
    const prev = map.get(s.dateKey) ?? { sec: 0, count: 0 };
    prev.sec += s.workDurationSec;
    prev.count += 1;
    map.set(s.dateKey, prev);
  }

  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayKey = toLocalDateKey(today.getTime());

  const bars: DailyBarPoint[] = [];
  for (let offset = daysCount - 1; offset >= 0; offset--) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const key = toLocalDateKey(d.getTime());
    const entry = map.get(key);
    const label =
      daysCount <= 7
        ? TR_WEEKDAYS[d.getDay()]
        : `${d.getDate()}`;
    bars.push({
      dateKey: key,
      shortLabel: label,
      minutes: entry ? Math.round(entry.sec / 60) : 0,
      sessions: entry ? entry.count : 0,
      isToday: key === todayKey,
    });
  }
  return bars;
}

function computeStreakDays(sessions: CompletedSessionRecord[]): number {
  if (sessions.length === 0) return 0;
  const activeDates = new Set<string>();
  for (const s of sessions) {
    activeDates.add(s.dateKey);
  }

  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  const todayKey = toLocalDateKey(cursor.getTime());

  // If no session completed today yet, allow streak to continue from yesterday
  if (!activeDates.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
    if (!activeDates.has(toLocalDateKey(cursor.getTime()))) {
      return 0;
    }
  }

  let streak = 0;
  while (activeDates.has(toLocalDateKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
    if (streak > 3650) break;
  }
  return streak;
}

export function computeJournalStats(sessions: CompletedSessionRecord[]): JournalStatsSummary {
  let totalSec = 0;
  let todaySec = 0;
  let todaySessions = 0;
  const todayKey = toLocalDateKey(Date.now());
  const placeMap = new Map<string, { label: string; sec: number; count: number }>();
  const intentionMap = new Map<string, { label: string; sec: number; count: number }>();

  for (const s of sessions) {
    totalSec += s.workDurationSec;
    if (s.dateKey === todayKey) {
      todaySec += s.workDurationSec;
      todaySessions += 1;
    }

    const place = normalizeVenueOrRouteLabel(s.venueOrRouteLabel, s.venueOrRouteId);
    const prevPlace = placeMap.get(place);
    if (prevPlace) {
      prevPlace.sec += s.workDurationSec;
      prevPlace.count += 1;
    } else {
      placeMap.set(place, { label: place, sec: s.workDurationSec, count: 1 });
    }

    const effectiveIntention = s.intention.trim() || DEFAULT_SESSION_INTENTION;
    const key = normalizeIntentionKey(effectiveIntention);
    const existing = intentionMap.get(key);
    if (existing) {
      existing.sec += s.workDurationSec;
      existing.count += 1;
    } else {
      intentionMap.set(key, {
        label: effectiveIntention,
        sec: s.workDurationSec,
        count: 1,
      });
    }
  }

  const placeBreakdown: PlaceBreakdownItem[] = Array.from(placeMap.values())
    .map((item) => ({
      label: item.label,
      minutes: Math.max(1, Math.round(item.sec / 60)),
      sessions: item.count,
    }))
    .sort((a, b) => b.sessions - a.sessions || b.minutes - a.minutes)
    .slice(0, 6);

  const topPlaceLabel = placeBreakdown[0]?.label ?? '—';
  const topPlaceCount = placeBreakdown[0]?.sessions ?? 0;

  const intentionBreakdown: IntentionBreakdownItem[] = Array.from(intentionMap.values())
    .map((item) => ({
      label: item.label,
      minutes: Math.max(1, Math.round(item.sec / 60)),
      sessions: item.count,
    }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 8);

  return {
    todayMinutes: Math.round(todaySec / 60),
    todaySessions,
    totalFocusMinutes: Math.round(totalSec / 60),
    totalSessions: sessions.length,
    streakDays: computeStreakDays(sessions),
    topPlaceLabel,
    topPlaceCount,
    weeklyBars: buildDailySeries(sessions, 7),
    monthlyBars: buildDailySeries(sessions, 30),
    intentionBreakdown,
    placeBreakdown,
  };
}

// ============================================================================
// JSON BACKUP / RESTORE & UTF-8 BOM CSV EXPORT
// ============================================================================
function triggerBlobDownload(blob: Blob, filename: string): void {
  try {
    // On Capacitor Android WebView, `<a download>` is often ignored unless native Share sheet is used
    const isNative = Boolean(
      typeof window !== 'undefined' &&
        (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
          ?.isNativePlatform?.()
    );
    if (isNative && typeof File !== 'undefined' && typeof navigator !== 'undefined' && navigator.share) {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        void navigator.share({ title: filename, files: [file] }).catch(() => {
          // User cancelled share sheet — do not throw
        });
        return;
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    // Ignore download errors gracefully
  }
}

export function downloadJournalBackupJson(
  sessions: CompletedSessionRecord[],
  favorites: FavoriteQuoteRecord[],
  intentionMeta: IntentionMetaStore,
  tasksStore?: MenzilTasksStore
): void {
  const payload: JournalBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    sessions,
    favorites,
    intentionMeta,
    ...(tasksStore ? { tasksStore } : {}),
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const dateStamp = toLocalDateKey(Date.now());
  triggerBlobDownload(blob, `inziva-yedek-${dateStamp}.json`);
}

export function parseJournalBackupJson(
  rawText: string
): { ok: true; data: JournalBackupPayload } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as Partial<JournalBackupPayload>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Geçersiz yedek dosyası biçimi.' };
    }
    const normalizedTasks = parsed.tasksStore ? normalizeTasksStore(parsed.tasksStore) : null;
    if (!Array.isArray(parsed.sessions) && !Array.isArray(parsed.favorites) && !normalizedTasks) {
      return { ok: false, error: 'Bu dosyada Vazife veya Hikmet Defteri verisi bulunamadı.' };
    }

    const sessions: CompletedSessionRecord[] = Array.isArray(parsed.sessions)
      ? parsed.sessions
          .filter(
            (item): item is CompletedSessionRecord =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof item.completedAt === 'number' &&
              Number.isFinite(item.completedAt) &&
              typeof item.workDurationSec === 'number'
          )
          .map((item, idx) => ({
            id: typeof item.id === 'string' ? item.id : `imp_${item.completedAt}_${idx}`,
            completedAt: item.completedAt,
            dateKey:
              typeof item.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey)
                ? item.dateKey
                : toLocalDateKey(item.completedAt),
            workDurationSec: Math.max(0, Math.round(item.workDurationSec)),
            usedBreakSec:
              typeof item.usedBreakSec === 'number' && Number.isFinite(item.usedBreakSec)
                ? Math.max(0, Math.round(item.usedBreakSec))
                : 0,
            focusStyle: item.focusStyle === 'sitting' ? 'sitting' : 'walking',
            venueOrRouteId: typeof item.venueOrRouteId === 'string' ? item.venueOrRouteId : 'yesi',
            venueOrRouteLabel: normalizeVenueOrRouteLabel(
              item.venueOrRouteLabel,
              typeof item.venueOrRouteId === 'string' ? item.venueOrRouteId : undefined
            ),
            intention: typeof item.intention === 'string' ? item.intention.trim() : '',
            note: typeof item.note === 'string' ? item.note.trim() : '',
          }))
      : [];

    const favorites: FavoriteQuoteRecord[] = Array.isArray(parsed.favorites)
      ? parsed.favorites
          .filter(
            (item): item is FavoriteQuoteRecord =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof item.text === 'string' &&
              typeof item.source === 'string'
          )
          .map((item) => ({
            id: typeof item.id === 'string' ? item.id : makeQuoteFavoriteId(item.text, item.source),
            text: item.text.trim(),
            source: item.source.trim(),
            category:
              item.category === 'start' || item.category === 'pause' || item.category === 'end'
                ? item.category
                : 'end',
            savedAt:
              typeof item.savedAt === 'number' && Number.isFinite(item.savedAt)
                ? item.savedAt
                : Date.now(),
          }))
      : [];

    const recentIntentions: string[] = [];
    const seen = new Set<string>();
    if (Array.isArray(parsed.intentionMeta?.recentIntentions)) {
      for (const raw of parsed.intentionMeta.recentIntentions) {
        if (typeof raw === 'string' && raw.trim()) {
          const key = normalizeIntentionKey(raw);
          if (!seen.has(key)) {
            seen.add(key);
            recentIntentions.push(raw.trim());
            if (recentIntentions.length >= MAX_RECENT_INTENTIONS) break;
          }
        }
      }
    }

    const lastNoteByIntention: Record<string, string> = {};
    if (
      parsed.intentionMeta?.lastNoteByIntention &&
      typeof parsed.intentionMeta.lastNoteByIntention === 'object'
    ) {
      for (const [k, v] of Object.entries(parsed.intentionMeta.lastNoteByIntention)) {
        if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
          lastNoteByIntention[normalizeIntentionKey(k)] = v.trim();
        }
      }
    }

    return {
      ok: true,
      data: {
        version: 1,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
        sessions,
        favorites,
        intentionMeta: { recentIntentions, lastNoteByIntention },
        ...(normalizedTasks ? { tasksStore: normalizedTasks } : {}),
      },
    };
  } catch {
    return { ok: false, error: 'Dosya okunamadı. Lütfen geçerli bir JSON yedeği seçin.' };
  }
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadJournalCsv(sessions: CompletedSessionRecord[]): void {
  const headers = [
    'Tarih',
    'Saat',
    'Odaklanma (dk)',
    'Kullanılan Mola (dk)',
    'Mod',
    'Mekân / Rota',
    'Niyet',
    'Nerede Kaldım Notu',
  ];

  const rows = sessions.map((s) => {
    const d = new Date(s.completedAt);
    const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const focusMin = Math.round((s.workDurationSec / 60) * 10) / 10;
    const breakMin = Math.round((s.usedBreakSec / 60) * 10) / 10;
    const modeLabel = s.focusStyle === 'sitting' ? 'Oturma (Tefekkür)' : 'Yürüyüş';
    return [
      s.dateKey,
      timeStr,
      focusMin,
      breakMin,
      modeLabel,
      normalizeVenueOrRouteLabel(s.venueOrRouteLabel, s.venueOrRouteId),
      s.intention,
      s.note,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // UTF-8 BOM (\uFEFF) ensures Turkish characters open cleanly in Microsoft Excel & Google Sheets
  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const dateStamp = toLocalDateKey(Date.now());
  triggerBlobDownload(blob, `inziva-vazife-defteri-${dateStamp}.csv`);
}
