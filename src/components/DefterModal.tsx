import { useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Bookmark,
  Calendar,
  Compass,
  Download,
  FileSpreadsheet,
  Flame,
  NotebookPen,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MenzilTasksStore } from '../data/dailyVazife';
import {
  CompletedSessionRecord,
  computeJournalStats,
  downloadJournalBackupJson,
  downloadJournalCsv,
  FavoriteQuoteRecord,
  formatMinutesHuman,
  IntentionMetaStore,
  JournalBackupPayload,
  normalizeVenueOrRouteLabel,
  parseJournalBackupJson,
  QuoteCategory,
} from '../data/journal';
import { splitQuoteLines } from '../data/quotes';
import { hapticTick } from '../utils/nativeBridge';
import { playPaperRustle } from '../utils/uiSounds';

interface DefterModalProps {
  isOpen: boolean;
  sessions: CompletedSessionRecord[];
  favorites: FavoriteQuoteRecord[];
  intentionMeta: IntentionMetaStore;
  tasksStore: MenzilTasksStore;
  onRemoveFavorite: (id: string) => void;
  onImportBackup: (payload: JournalBackupPayload) => void;
  onClose: () => void;
}

type DefterTab = 'sefer' | 'hikmet';
type ChartRange = 'weekly' | 'monthly';
type QuoteFilter = 'all' | QuoteCategory;

const CATEGORY_LABELS: Record<QuoteCategory, string> = {
  start: 'Başlangıç',
  pause: 'Duraklatma',
  end: 'Bitiş',
};

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day}.${month} · ${hh}:${mm}`;
}

export function DefterModal({
  isOpen,
  sessions,
  favorites,
  intentionMeta,
  tasksStore,
  onRemoveFavorite,
  onImportBackup,
  onClose,
}: DefterModalProps) {
  const [activeTab, setActiveTab] = useState<DefterTab>('sefer');
  const [chartRange, setChartRange] = useState<ChartRange>('weekly');
  const [quoteFilter, setQuoteFilter] = useState<QuoteFilter>('all');
  const [statusNotice, setStatusNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => computeJournalStats(sessions), [sessions]);

  const filteredFavorites = useMemo(() => {
    if (quoteFilter === 'all') return favorites;
    return favorites.filter((f) => f.category === quoteFilter);
  }, [favorites, quoteFilter]);

  if (!isOpen) return null;

  const activeBars = chartRange === 'weekly' ? stats.weeklyBars : stats.monthlyBars;
  const maxBarMinutes = Math.max(15, ...activeBars.map((b) => b.minutes));
  const rangeTotalMinutes = activeBars.reduce((acc, b) => acc + b.minutes, 0);
  const selectedBar = selectedBarKey
    ? activeBars.find((b) => b.dateKey === selectedBarKey) ?? null
    : null;

  const maxIntentionMin = Math.max(
    1,
    ...stats.intentionBreakdown.map((item) => item.minutes)
  );
  const maxPlaceMin = Math.max(
    1,
    ...stats.placeBreakdown.map((item) => item.minutes)
  );

  const handleDownloadJson = () => {
    downloadJournalBackupJson(sessions, favorites, intentionMeta, tasksStore);
    setStatusNotice({ tone: 'ok', text: 'JSON yedeği indirildi.' });
  };

  const handleDownloadCsv = () => {
    if (sessions.length === 0) {
      setStatusNotice({ tone: 'err', text: 'Dışa aktarılacak kayıtlı vazife henüz yok.' });
      return;
    }
    downloadJournalCsv(sessions);
    setStatusNotice({ tone: 'ok', text: 'CSV dosyası (UTF-8) indirildi.' });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = parseJournalBackupJson(content);
      if (result.ok === false) {
        setStatusNotice({ tone: 'err', text: result.error });
        return;
      }
      onImportBackup(result.data);
      const taskCount = result.data.tasksStore?.tasks.length ?? 0;
      const summaryParts = [
        `${result.data.sessions.length} kayıt`,
        `${result.data.favorites.length} söz`,
        ...(result.data.tasksStore ? [`${taskCount} vazife`] : []),
      ];
      setStatusNotice({
        tone: 'ok',
        text: `Yedek yüklendi (${summaryParts.join(', ')}).`,
      });
    };
    reader.onerror = () => {
      setStatusNotice({ tone: 'err', text: 'Dosya okunurken bir sorun oluştu.' });
    };
    reader.readAsText(file, 'utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040806]/58 backdrop-blur-sm pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:pt-[max(1.25rem,env(safe-area-inset-top))] sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Vazife ve Hikmet Defteri"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[560px] max-h-[min(88dvh,calc(100dvh-max(1.5rem,env(safe-area-inset-top)+env(safe-area-inset-bottom)+1rem)))] flex-col overflow-hidden rounded-2xl border border-[#f2dca9]/22 bg-[#0d1410]/88 backdrop-blur-2xl shadow-[0_24px_70px_rgba(2,5,4,0.68)]"
      >
        {/* Notebook Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#f2dca9]/14 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookMarked className="h-4.5 w-4.5 shrink-0 text-[#f2cf84]" strokeWidth={1.6} />
            <div className="min-w-0">
              <h2 className="font-editorial text-[19px] sm:text-[21px] font-light tracking-[0.04em] text-[#fff7e8] leading-tight truncate">
                İnziva Defteri
              </h2>
              <p className="text-[11px] font-light text-[#e7d6b7]/55 truncate">
                Çevrimdışı odak kayıtları ve saklanan hikmetler
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Defteri kapat"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#f5e6cc]/68 hover:bg-white/10 hover:text-[#fff9ee] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Two-Tab Switcher */}
        <div className="border-b border-[#f2dca9]/10 px-4 py-2.5 sm:px-5">
          <div
            role="tablist"
            aria-label="Defter sekmeleri"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#f5e6cc]/12 bg-[#080e0b]/45 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sefer'}
              onClick={() => {
                if (activeTab !== 'sefer') {
                  hapticTick();
                  playPaperRustle();
                  setActiveTab('sefer');
                }
              }}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-all cursor-pointer ${
                activeTab === 'sefer'
                  ? 'border border-[#f5dfa9]/38 bg-[#f5dfa9]/18 text-[#fff9ee] font-normal'
                  : 'border border-transparent text-[#ebd9ba]/68 hover:bg-white/[0.05] hover:text-[#fbf3e4] font-light'
              }`}
            >
              <NotebookPen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span className="truncate">İnziva Defteri</span>
              {sessions.length > 0 && (
                <span className="text-[10.5px] text-[#f3d9a2]/80 tabular-nums">
                  ({sessions.length})
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'hikmet'}
              onClick={() => {
                if (activeTab !== 'hikmet') {
                  hapticTick();
                  playPaperRustle();
                  setActiveTab('hikmet');
                }
              }}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-all cursor-pointer ${
                activeTab === 'hikmet'
                  ? 'border border-[#f5dfa9]/38 bg-[#f5dfa9]/18 text-[#fff9ee] font-normal'
                  : 'border border-transparent text-[#ebd9ba]/68 hover:bg-white/[0.05] hover:text-[#fbf3e4] font-light'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span className="truncate">Saklanan Hikmetler</span>
              {favorites.length > 0 && (
                <span className="text-[10.5px] text-[#f3d9a2]/80 tabular-nums">
                  ({favorites.length})
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Tab Content */}
        <div
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 space-y-4"
          style={{ scrollbarWidth: 'thin' }}
        >
          {/* =============================================================== */}
          {/* TAB 1: SEFER DEFTERİ                                             */}
          {/* =============================================================== */}
          {activeTab === 'sefer' && (
            <>
              {/* 4 Summary Cards (including Bugün) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[#f5dfa9]/22 bg-[#16221b]/68 px-3 py-2.5">
                  <div className="text-[10.5px] font-light tracking-[0.04em] text-[#f2dba6]/76">
                    Bugün
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-editorial text-[20px] sm:text-[22px] font-light text-[#fff8ea] leading-tight tabular-nums">
                      {formatMinutesHuman(stats.todayMinutes)}
                    </span>
                    <span className="text-[11px] font-light text-[#e7d6b7]/64 tabular-nums">
                      {stats.todaySessions} seans
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#141e18]/58 px-3 py-2.5">
                  <div className="text-[10.5px] font-light tracking-[0.04em] text-[#e7d6b7]/62">
                    Toplam Odak
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-editorial text-[20px] sm:text-[22px] font-light text-[#fff7e8] leading-tight tabular-nums">
                      {formatMinutesHuman(stats.totalFocusMinutes)}
                    </span>
                    <span className="text-[11px] font-light text-[#e7d6b7]/58 tabular-nums">
                      {stats.totalSessions} seans
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#141e18]/58 px-3 py-2.5">
                  <div className="flex items-center gap-1 text-[10.5px] font-light tracking-[0.04em] text-[#e7d6b7]/62">
                    <Flame className="h-3 w-3 text-[#f2c46d] shrink-0" strokeWidth={1.7} />
                    <span className="truncate">Günlük İstikamet Serisi</span>
                  </div>
                  <div className="mt-1 font-editorial text-[20px] sm:text-[22px] font-light text-[#fff7e8] leading-tight tabular-nums">
                    {stats.streakDays} gün
                  </div>
                </div>

                <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#141e18]/58 px-3 py-2.5">
                  <div className="flex items-center gap-1 text-[10.5px] font-light tracking-[0.04em] text-[#e7d6b7]/62">
                    <Compass className="h-3 w-3 text-[#cde0bc] shrink-0" strokeWidth={1.7} />
                    <span className="truncate">En Çok Çalışılan Mekân</span>
                  </div>
                  <div className="mt-1 font-editorial text-[17px] sm:text-[18px] font-light text-[#fff7e8] leading-tight truncate">
                    {stats.topPlaceLabel}
                  </div>
                </div>
              </div>

              {/* Weekly / Monthly Bar Chart */}
              <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#090f0c]/48 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Calendar className="h-3.5 w-3.5 text-[#f2cf84]/80 shrink-0" strokeWidth={1.6} />
                    <span className="text-[12px] font-normal text-[#fbf3e4]">
                      {chartRange === 'weekly' ? 'Son 7 Gün' : 'Son 30 Gün'}
                    </span>
                    <span className="text-[11px] font-light text-[#e7d6b7]/58 tabular-nums">
                      · {formatMinutesHuman(rangeTotalMinutes)}
                    </span>
                  </div>

                  <div className="inline-flex rounded-lg border border-[#f5e6cc]/12 bg-[#0d1511]/60 p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setChartRange('weekly');
                        setSelectedBarKey(null);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                        chartRange === 'weekly'
                          ? 'bg-[#f5dfa9]/22 text-[#fff8ea] font-normal'
                          : 'text-[#e7d6b7]/62 hover:text-[#fff8ea] font-light'
                      }`}
                    >
                      Haftalık
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChartRange('monthly');
                        setSelectedBarKey(null);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                        chartRange === 'monthly'
                          ? 'bg-[#f5dfa9]/22 text-[#fff8ea] font-normal'
                          : 'text-[#e7d6b7]/62 hover:text-[#fff8ea] font-light'
                      }`}
                    >
                      Aylık
                    </button>
                  </div>
                </div>

                {/* Lightweight SVG/CSS Bar Chart */}
                <div
                  className={`grid items-end h-[112px] pt-3 ${
                    chartRange === 'weekly' ? 'grid-cols-7 gap-2' : 'grid-cols-30 gap-[2px]'
                  }`}
                  style={
                    chartRange === 'monthly'
                      ? { gridTemplateColumns: 'repeat(30, minmax(0, 1fr))' }
                      : undefined
                  }
                >
                  {activeBars.map((bar, idx) => {
                    const pct = bar.minutes > 0 ? Math.max(8, (bar.minutes / maxBarMinutes) * 100) : 3;
                    const isPicked = selectedBarKey === bar.dateKey;
                    const showMonthlyTick =
                      chartRange === 'monthly' && (idx === 0 || idx === 9 || idx === 19 || idx === 29);

                    return (
                      <button
                        key={bar.dateKey}
                        type="button"
                        onClick={() =>
                          setSelectedBarKey((prev) => (prev === bar.dateKey ? null : bar.dateKey))
                        }
                        title={`${bar.dateKey}: ${formatMinutesHuman(bar.minutes)} (${bar.sessions} vazife)`}
                        className="group flex h-full flex-col items-center justify-end gap-1.5 cursor-pointer focus:outline-none"
                      >
                        <div className="relative flex w-full flex-1 items-end justify-center">
                          <div
                            className={`w-full rounded-t-sm transition-all duration-300 ${
                              bar.minutes > 0
                                ? isPicked
                                  ? 'bg-[#fff0c4]'
                                  : bar.isToday
                                    ? 'bg-gradient-to-t from-[#d89352] to-[#f7da96]'
                                    : 'bg-gradient-to-t from-[#a97843]/78 to-[#ebd093]/88 group-hover:to-[#fff0c4]'
                                : 'bg-[#f5e6cc]/12'
                            }`}
                            style={{ height: `${pct}%` }}
                          />
                        </div>

                        <span
                          className={`text-[9.5px] leading-none tabular-nums ${
                            bar.isToday
                              ? 'text-[#f6dfa8] font-normal'
                              : 'text-[#e7d6b7]/52 font-light'
                          }`}
                        >
                          {chartRange === 'weekly' ? bar.shortLabel : showMonthlyTick ? bar.shortLabel : '\u00A0'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedBar && (
                  <div className="mt-2.5 flex items-center justify-between border-t border-[#f5e6cc]/10 pt-2 text-[11px] font-light text-[#f3dfb8]/84">
                    <span>{selectedBar.dateKey}</span>
                    <span className="tabular-nums">
                      {formatMinutesHuman(selectedBar.minutes)} · {selectedBar.sessions} vazife
                    </span>
                  </div>
                )}
              </div>

              {/* Venue Breakdown */}
              {stats.placeBreakdown.length > 0 && (
                <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#090f0c]/42 p-3.5">
                  <div className="mb-2.5 text-[12px] font-normal text-[#fbf3e4]">
                    Mekânlara Göre Dağılım
                  </div>
                  <div className="space-y-2.5">
                    {stats.placeBreakdown.map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="truncate font-light text-[#f8eedb]/90">
                            {item.label}
                          </span>
                          <span className="shrink-0 tabular-nums text-[#cde0bc]/84 font-light">
                            {formatMinutesHuman(item.minutes)} · {item.sessions}
                          </span>
                        </div>
                        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#f5e6cc]/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#7ca57b]/78 to-[#cde0bc]/90"
                            style={{
                              width: `${Math.max(6, (item.minutes / maxPlaceMin) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Intention Breakdown */}
              {stats.intentionBreakdown.length > 0 && (
                <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#090f0c]/42 p-3.5">
                  <div className="mb-2.5 text-[12px] font-normal text-[#fbf3e4]">
                    Niyetlere Göre Dağılım
                  </div>
                  <div className="space-y-2.5">
                    {stats.intentionBreakdown.map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="truncate font-light text-[#f8eedb]/90">
                            {item.label}
                          </span>
                          <span className="shrink-0 tabular-nums text-[#f0d59c]/82 font-light">
                            {formatMinutesHuman(item.minutes)}
                          </span>
                        </div>
                        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#f5e6cc]/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#c78b4b]/75 to-[#f3d48c]/90"
                            style={{
                              width: `${Math.max(6, (item.minutes / maxIntentionMin) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Completed Sessions */}
              <div className="rounded-xl border border-[#f5e6cc]/12 bg-[#090f0c]/42 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[12px] font-normal text-[#fbf3e4]">Son Vazifeler</span>
                  <span className="text-[10.5px] font-light text-[#e7d6b7]/52">
                    En son {Math.min(12, sessions.length)} kayıt
                  </span>
                </div>

                {sessions.length === 0 ? (
                  <p className="py-5 text-center font-editorial italic text-[14px] text-[#e7d6b7]/56">
                    Henüz tamamlanmış bir vazife kaydı yok. İlk vazifeni tamamladığında burada
                    belirecektir.
                  </p>
                ) : (
                  <div className="divide-y divide-[#f5e6cc]/10">
                    {sessions.slice(0, 12).map((s) => {
                      const focusMin = Math.max(1, Math.round(s.workDurationSec / 60));
                      const breakMin = Math.round(s.usedBreakSec / 60);
                      const placeLabel = normalizeVenueOrRouteLabel(
                        s.venueOrRouteLabel,
                        s.venueOrRouteId
                      );
                      return (
                        <div key={s.id} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[#fff6e6]/92">
                                <span className="font-normal truncate">
                                  {s.intention || placeLabel}
                                </span>
                                {s.intention && (
                                  <span className="text-[10.5px] font-light text-[#e7d6b7]/58">
                                    · {placeLabel}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[10.5px] font-light text-[#e7d6b7]/54 tabular-nums">
                                {formatShortDateTime(s.completedAt)}
                                {breakMin > 0 ? ` · Mola ${breakMin} dk` : ''}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-md border border-[#f5dfa9]/22 bg-[#f5dfa9]/10 px-2 py-0.5 text-[11px] font-light text-[#f5dda8] tabular-nums">
                              {focusMin} dk
                            </span>
                          </div>
                          {s.note && (
                            <p className="mt-1 font-editorial italic text-[12.5px] text-[#d9e7cd]/78 break-words">
                              Not: “{s.note}”
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* =============================================================== */}
          {/* TAB 2: HİKMET DEFTERİ (FAVORİ SÖZLER)                           */}
          {/* =============================================================== */}
          {activeTab === 'hikmet' && (
            <>
              {/* Category Filter Chips */}
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Söz kategorisi filtresi"
              >
                {(
                  [
                    { id: 'all', label: 'Tümü' },
                    { id: 'start', label: 'Başlangıç' },
                    { id: 'pause', label: 'Duraklatma' },
                    { id: 'end', label: 'Bitiş' },
                  ] as const
                ).map((cat) => {
                  const active = quoteFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setQuoteFilter(cat.id)}
                      className={`min-h-[34px] rounded-lg px-3 py-1 text-[11.5px] transition-colors cursor-pointer ${
                        active
                          ? 'border border-[#f5dfa9]/40 bg-[#f5dfa9]/18 text-[#fff8ea] font-normal'
                          : 'border border-[#f5e6cc]/12 bg-white/[0.03] text-[#ebd9ba]/68 hover:bg-white/[0.08] font-light'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {filteredFavorites.length === 0 ? (
                <div className="rounded-xl border border-[#f5e6cc]/10 bg-[#090f0c]/36 px-4 py-8 text-center">
                  <Bookmark
                    className="mx-auto h-6 w-6 text-[#f2cf84]/42 mb-2.5"
                    strokeWidth={1.4}
                  />
                  <p className="font-editorial text-[16px] font-light text-[#fbf3e4]/84">
                    {favorites.length === 0
                      ? 'Henüz saklanan hikmet yok'
                      : 'Bu kategoride kayıtlı hikmet bulunmuyor'}
                  </p>
                  <p className="mt-1.5 text-[11.5px] font-light text-[#e7d6b7]/55 max-w-[320px] mx-auto leading-relaxed">
                    Başlangıç, duraklatma veya bitiş kartlarındaki yer imi ikonuna dokunarak kalbe
                    dokunan sözleri buraya kaydedebilirsin.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredFavorites.map((fav) => {
                    const lines = splitQuoteLines(fav.text);
                    const isVerse = lines.length > 1;
                    return (
                      <article
                        key={fav.id}
                        className="rounded-xl border border-[#f2dca9]/16 bg-[#131d17]/62 px-4 py-3.5"
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <span className="rounded-md border border-[#f5e6cc]/14 bg-[#0a110d]/55 px-2 py-0.5 text-[10px] font-light tracking-[0.04em] text-[#ecd5a4]/78">
                            {CATEGORY_LABELS[fav.category]}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemoveFavorite(fav.id)}
                            aria-label="Favorilerden çıkar"
                            title="Listeden çıkar"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#e7d6b7]/48 hover:bg-white/10 hover:text-[#f5c49f] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                          </button>
                        </div>

                        <blockquote
                          className={`font-editorial font-light text-[#fff7e8]/94 break-words ${
                            isVerse
                              ? 'text-[15.5px] leading-[1.6] space-y-0.5'
                              : 'text-[16px] leading-[1.55]'
                          }`}
                        >
                          {isVerse ? (
                            lines.map((line, i) => (
                              <span key={i} className="block">
                                {i === 0 ? `“${line}` : line}
                                {i === lines.length - 1 ? '”' : ''}
                              </span>
                            ))
                          ) : (
                            <span>“{lines[0] ?? fav.text}”</span>
                          )}
                        </blockquote>

                        <p className="mt-2 font-editorial italic text-[12px] font-light text-[#ecd5a4]/72">
                          — {fav.source}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer: Backup JSON Export/Import & UTF-8 BOM CSV Export */}
        <div className="border-t border-[#f2dca9]/12 bg-[#0a110d]/72 px-4 py-3 sm:px-5">
          {statusNotice && (
            <p
              className={`mb-2 text-center text-[11px] font-light ${
                statusNotice.tone === 'ok' ? 'text-[#cde2ba]' : 'text-[#f2be7a]'
              }`}
            >
              {statusNotice.text}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadJson}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-light text-[#f3e5cb]/88 hover:bg-white/[0.1] hover:text-[#fff9ee] transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                <span>Yedek İndir</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-light text-[#f3e5cb]/88 hover:bg-white/[0.1] hover:text-[#fff9ee] transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                <span>Yedek Yükle</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
                aria-label="JSON yedeği seç"
              />
            </div>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#f5dfa9]/28 bg-[#f5dfa9]/12 px-2.5 py-1.5 text-[11px] font-light text-[#fff6e6] hover:bg-[#f5dfa9]/20 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span>CSV Dışa Aktar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
