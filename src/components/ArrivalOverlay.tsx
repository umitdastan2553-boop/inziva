import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Check, Moon, RefreshCw, RotateCcw, X } from 'lucide-react';
import { splitQuoteLines, WisdomQuote } from '../data/quotes';
import { FocusStyle, MENZIL_ROUTES, MenzilRoute, SittingVenueOption } from '../types/menzil';

interface ArrivalOverlayProps {
  focusStyle: FocusStyle;
  venue: SittingVenueOption;
  route: MenzilRoute;
  nextRoute: MenzilRoute;
  remainingBreakSeconds: number;
  suggestedBreakMode?: 'short_break' | 'long_break';
  longBreakInterval?: number;
  hideTimerNumbers?: boolean;
  endQuote: WisdomQuote | null;
  completedIntention?: string;
  sessionNote: string;
  isBookmarked?: boolean;
  sidebarOpen?: boolean;
  disableEscape?: boolean;
  onChangeSessionNote: (note: string) => void;
  onToggleBookmark?: (quote: WisdomQuote) => void;
  onNextQuote?: () => void;
  onDismiss?: () => void;
  onPrepareNext: () => void;
  onUseRemainingBreak: () => void;
}

function formatMMSS(totalSec: number): string {
  const clamped = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ArrivalOverlay({
  focusStyle,
  venue,
  route,
  nextRoute,
  remainingBreakSeconds,
  suggestedBreakMode = 'short_break',
  longBreakInterval = 4,
  hideTimerNumbers = false,
  endQuote,
  completedIntention = '',
  sessionNote,
  isBookmarked = false,
  sidebarOpen = false,
  disableEscape = false,
  onChangeSessionNote,
  onToggleBookmark,
  onNextQuote,
  onDismiss,
  onPrepareNext,
  onUseRemainingBreak,
}: ArrivalOverlayProps) {
  const [visible, setVisible] = useState(false);
  const dismissedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  const unmountTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const beginFadeOut = useCallback(() => {
    if (dismissedRef.current || !onDismissRef.current) return;
    dismissedRef.current = true;
    setVisible(false);
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
    }
    unmountTimerRef.current = window.setTimeout(() => {
      onDismissRef.current?.();
    }, 340);
  }, []);

  useEffect(() => {
    dismissedRef.current = false;
    const rafId = window.requestAnimationFrame(() => setVisible(true));
    return () => {
      window.cancelAnimationFrame(rafId);
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (disableEscape || !onDismiss) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape' && !dismissedRef.current) {
        e.preventDefault();
        beginFadeOut();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disableEscape, onDismiss, beginFadeOut]);

  const isSitting = focusStyle === 'sitting';
  const hasRemainingBreak = remainingBreakSeconds > 0;
  const formattedBreak = formatMMSS(remainingBreakSeconds);
  const isLongBreakNext = suggestedBreakMode === 'long_break';
  const breakModeLabel = isLongBreakNext ? 'Uzun Mola' : 'Kısa Mola';

  const quoteText = endQuote ? endQuote.text : isSitting ? venue.hikmet : route.hikmet;
  const quoteSource = endQuote
    ? endQuote.source
    : isSitting
      ? venue.hikmetSource
      : route.hikmetSource;
  const quoteLines = splitQuoteLines(quoteText);
  const isVerse = quoteLines.length > 1;
  const trimmedIntention = completedIntention.trim();

  return (
    <section
      aria-label={isSitting ? 'Tefekkür tamamlandı' : 'Durağa varış'}
      className={`fixed bottom-0 left-0 right-0 z-30 safe-bottom pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] flex justify-center pointer-events-none transition-[padding] duration-500 ${
        sidebarOpen ? 'sm:pl-[calc(278px+env(safe-area-inset-left))]' : ''
      }`}
    >
      <div
        style={{
          maxHeight: 'calc(100dvh - var(--menzil-safe-top) - var(--menzil-safe-bottom) - 24px)',
        }}
        className={`relative pointer-events-auto w-full max-w-[492px] overflow-y-auto menzil-scroll rounded-2xl border border-[#f5e6cc]/18 bg-[#0e1511]/64 backdrop-blur-xl px-5 py-4 sm:px-6 sm:py-5 shadow-[0_18px_52px_rgba(4,7,5,0.5)] text-center transition-all duration-[440ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 translate-y-2 scale-[0.985] pointer-events-none'
        }`}
      >
        {/* Clean flexbox top header row: title on left, bookmark + next wisdom + close on right (zero overlap) */}
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#f5e6cc]/10 text-left">
          <p className="min-w-0 flex-1 text-[11px] font-light tracking-[0.08em] text-[#f3d9a4]/80 leading-snug truncate">
            {isSitting
              ? `Tefekkür Tamamlandı · ${venue.label}`
              : `Durağa Varıldı · ${route.order} / ${MENZIL_ROUTES.length}`}
          </p>

          <div className="flex shrink-0 items-center gap-1.5">
            {onToggleBookmark && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleBookmark({ text: quoteText, source: quoteSource });
                }}
                aria-label={isBookmarked ? 'Hikmet Defterinden çıkar' : 'Hikmet Defterine kaydet'}
                title={isBookmarked ? 'Hikmet Defterinde kayıtlı' : 'Hikmet Defterine kaydet'}
                className={`flex min-w-[32px] min-h-[32px] h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
                  isBookmarked
                    ? 'text-[#f3cf7a] bg-[#f3cf7a]/14'
                    : 'text-[#ecd5a4]/58 hover:text-[#fff6e6] hover:bg-white/10'
                }`}
              >
                <Bookmark
                  className="h-3.5 w-3.5"
                  strokeWidth={1.65}
                  fill={isBookmarked ? 'currentColor' : 'none'}
                />
              </button>
            )}
            {onNextQuote && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNextQuote();
                }}
                aria-label="Yeni hikmet"
                title="Yeni hikmet"
                className="flex min-w-[32px] min-h-[32px] h-8 w-8 items-center justify-center rounded-lg text-[#ecd5a4]/62 hover:text-[#fff6e6] hover:bg-white/10 active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.65} />
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  beginFadeOut();
                }}
                aria-label="Kapat"
                title="Kapat"
                className="flex min-h-[32px] h-8 items-center gap-1 rounded-lg border border-[#f5e6cc]/16 bg-white/[0.06] px-2.5 text-[11.5px] font-light text-[#f3e4c6]/85 hover:border-[#f5dfa9]/36 hover:bg-white/[0.12] hover:text-[#fff8ea] active:scale-95 transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65"
              >
                <span>Kapat</span>
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Completed Niyet / Vazife display when present */}
        {trimmedIntention && (
          <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#f5dfa9]/24 bg-[#f5dfa9]/10 px-3 py-1 text-[12px] font-light text-[#fff6e6]/92">
            <Check className="h-3 w-3 shrink-0 text-[#cde0bc]" strokeWidth={2} />
            <span className="truncate">{trimmedIntention}</span>
          </div>
        )}

        {/* Non-repeating completion wisdom quote (verse-by-verse for '/' couplets) */}
        <div className="mt-3 pb-3 border-b border-[#f5e6cc]/12">
          <blockquote
            className={`font-editorial font-light text-[#fff6e6]/94 break-words ${
              isVerse
                ? 'text-[15.5px] sm:text-[18px] leading-[1.6] space-y-0.5'
                : 'text-[16px] sm:text-[18.5px] leading-[1.55]'
            }`}
          >
            {isVerse ? (
              quoteLines.map((line, idx) => (
                <span key={idx} className="block">
                  {idx === 0 ? `“${line}` : line}
                  {idx === quoteLines.length - 1 ? '”' : ''}
                </span>
              ))
            ) : (
              <span>“{quoteLines[0] ?? quoteText}”</span>
            )}
          </blockquote>
          <p className="mt-2 font-editorial italic text-[12.5px] sm:text-[13px] font-light tracking-[0.03em] text-[#ecd5a4]/72 break-words">
            — {quoteSource}
          </p>
        </div>

        {/* Destination or sanctuary serif title */}
        <h2 className="mt-3 font-editorial text-[20px] sm:text-[23px] font-light tracking-[0.03em] text-[#fff8ea]/92 leading-tight">
          {isSitting ? `${venue.label} — ${venue.subtitle}` : `${route.city} — ${route.destination}`}
        </h2>

        {/* Optional single-line "Nerede kaldım? (not)" input */}
        <div className="mt-3 text-left">
          <label
            htmlFor="menzil-session-note"
            className="block mb-1 text-[10.5px] font-light tracking-[0.04em] text-[#e7d6b7]/64"
          >
            Nerede kaldım? (isteğe bağlı not)
          </label>
          <input
            id="menzil-session-note"
            type="text"
            maxLength={120}
            value={sessionNote}
            onChange={(e) => onChangeSessionNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Ör. 42. sayfa, 3. babın başı..."
            className="w-full min-h-[38px] rounded-xl border border-[#f5e6cc]/16 bg-[#080e0b]/45 px-3 py-1.5 text-[12.5px] font-light text-[#fff8ea] placeholder:text-[#e7d6b7]/38 focus:border-[#f5dfa9]/42 focus:outline-none focus:ring-1 focus:ring-[#f5dfa9]/30 transition-colors"
          />
        </div>

        {/* Next Pomodoro Break Status */}
        <div className="mt-3 pt-2.5 border-t border-[#f5e6cc]/10">
          {hasRemainingBreak ? (
            hideTimerNumbers ? (
              <p className="text-[12px] font-light tracking-[0.03em] text-[#d6e9c4]/90">
                {isLongBreakNext
                  ? `${longBreakInterval}. odak tamamlandı · Uzun mola hazır`
                  : 'Kısa mola için hazırsın'}
              </p>
            ) : (
              <p className="text-[12px] font-light tracking-[0.03em] text-[#d6e9c4]/90 tabular-nums">
                {isLongBreakNext
                  ? `${longBreakInterval}. Odak Tamamlandı · Uzun Mola:`
                  : 'Sıradaki Mola:'}{' '}
                <span className="font-normal text-[#eef9e4]">{formattedBreak}</span>
              </p>
            )
          ) : (
            <p className="text-[12px] font-normal tracking-[0.02em] text-[#f3b98a]/92">
              Kısa mola süresi tükendi (00:00) · Doğrudan sonraki odağa geçebilirsin
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="mt-3.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
          {hasRemainingBreak && (
            <button
              type="button"
              onClick={onUseRemainingBreak}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#cde0bc]/38 bg-[#b4cfa1]/18 px-4 py-2.5 text-[12.5px] font-normal tracking-[0.03em] text-[#fff8ea] hover:border-[#cde0bc]/56 hover:bg-[#b4cfa1]/26 active:scale-[0.98] transition-all duration-200 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70"
            >
              <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              <span>
                {hideTimerNumbers
                  ? `${breakModeLabel} Başlat`
                  : `${breakModeLabel} (${formattedBreak})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onPrepareNext}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[12.5px] tracking-[0.03em] active:scale-[0.98] transition-all duration-200 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70 ${
              hasRemainingBreak
                ? 'border border-[#f5e6cc]/18 bg-transparent font-light text-[#f2e2c6]/85 hover:border-[#f5e6cc]/34 hover:bg-white/8 hover:text-[#fff8ea]'
                : 'border border-[#f5dfa9]/38 bg-[#f5dfa9]/18 font-normal text-[#fff8ea] hover:border-[#f5dfa9]/56 hover:bg-[#f5dfa9]/28'
            }`}
            title={
              isSitting
                ? `${venue.label} mekânında sonraki odak seansına geç`
                : `Sıradaki menzil: ${nextRoute.city} — ${nextRoute.destination}`
            }
          >
            {hasRemainingBreak ? (
              isSitting ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                  <span>Sonraki Odağa Geç</span>
                </>
              ) : (
                <>
                  <span>Sonraki Odağa Geç</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                </>
              )
            ) : (
              <>
                <span>Sonraki Odağa Geç</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              </>
            )}
          </button>
        </div>

        {/* Subtle footer hint */}
        <p className="mt-3 text-[11px] font-light text-[#e8d5b3]/45 truncate">
          {hasRemainingBreak
            ? 'Kalan mola hakkınla bulunduğun yerde istirahate geçebilirsin'
            : 'Bir sonraki odak turunda kısa mola süresi tam olarak yenilenir'}
        </p>
      </div>
    </section>
  );
}
