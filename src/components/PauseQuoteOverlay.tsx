import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, X } from 'lucide-react';
import { splitQuoteLines, WisdomQuote } from '../data/quotes';

interface PauseQuoteOverlayProps {
  quoteId: number;
  quote: WisdomQuote;
  sidebarOpen?: boolean;
  isBookmarked?: boolean;
  disableEscape?: boolean;
  onToggleBookmark?: () => void;
  onDismiss: () => void;
}

const CLOSE_FADE_OUT_MS = 320;

export function PauseQuoteOverlay({
  quoteId,
  quote,
  sidebarOpen = false,
  isBookmarked = false,
  disableEscape = false,
  onToggleBookmark,
  onDismiss,
}: PauseQuoteOverlayProps) {
  const [visible, setVisible] = useState(false);
  const dismissedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  const unmountTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const lines = splitQuoteLines(quote.text);
  const isVerse = lines.length > 1;

  const beginFadeOut = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
    }
    setVisible(false);
    unmountTimerRef.current = window.setTimeout(() => {
      onDismissRef.current();
    }, CLOSE_FADE_OUT_MS);
  }, []);

  // Fade in smoothly on new quote; remains visible until user explicitly clicks "Kapat" or presses Esc
  useEffect(() => {
    dismissedRef.current = false;
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    setVisible(false);

    const rafId = window.requestAnimationFrame(() => {
      setVisible(true);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [quoteId]);

  useEffect(() => {
    return () => {
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
      }
    };
  }, []);

  // Dismiss smoothly when pressing Escape
  useEffect(() => {
    if (disableEscape) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dismissedRef.current) {
        e.preventDefault();
        beginFadeOut();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disableEscape, beginFadeOut]);

  return (
    <div
      style={{ top: 'calc(var(--menzil-safe-top) + 46px)' }}
      className={`fixed left-0 right-0 z-30 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] flex justify-center pointer-events-none transition-[padding] duration-500 ${
        sidebarOpen
          ? 'sm:pl-[calc(292px+env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]'
          : 'sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]'
      }`}
    >
      <div
        role="region"
        aria-label="İstirahat sözü"
        style={{
          maxHeight: 'calc(100dvh - var(--menzil-safe-top) - var(--menzil-safe-bottom) - 56px)',
        }}
        className={`relative pointer-events-auto w-full max-w-[520px] overflow-y-auto menzil-scroll rounded-2xl border border-[#f2dca9]/22 bg-[#0d1410]/64 backdrop-blur-xl px-5 pt-12 pb-5 sm:px-10 sm:pt-12 sm:pb-6 shadow-[0_16px_46px_rgba(4,7,5,0.44)] text-center transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 -translate-y-2 scale-[0.985] pointer-events-none'
        }`}
      >
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          {onToggleBookmark && (
            <button
              type="button"
              onClick={onToggleBookmark}
              aria-label={isBookmarked ? 'Hikmet Defterinden çıkar' : 'Hikmet Defterine kaydet'}
              title={isBookmarked ? 'Kaydedildi' : 'Hikmet Defterine kaydet'}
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
          <button
            type="button"
            onClick={beginFadeOut}
            aria-label="Kapat"
            title="Kapat"
            className="flex min-h-[32px] h-8 items-center gap-1 rounded-lg border border-[#f5e6cc]/16 bg-white/[0.06] px-2.5 text-[11.5px] font-light text-[#f3e4c6]/85 hover:border-[#f5dfa9]/36 hover:bg-white/[0.12] hover:text-[#fff8ea] active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65"
          >
            <span>Kapat</span>
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <blockquote
          className={`font-editorial font-light text-[#fff7e8]/95 break-words ${
            isVerse
              ? 'text-[16px] sm:text-[18.5px] leading-[1.6] space-y-1'
              : 'text-[16.5px] sm:text-[19px] leading-[1.55]'
          }`}
        >
          {isVerse ? (
            lines.map((line, idx) => (
              <span key={idx} className="block">
                {idx === 0 ? `“${line}` : line}
                {idx === lines.length - 1 ? '”' : ''}
              </span>
            ))
          ) : (
            <span>“{lines[0] ?? quote.text}”</span>
          )}
        </blockquote>

        <p className="mt-2.5 font-editorial italic text-[12.5px] sm:text-[13.5px] font-light tracking-[0.03em] text-[#ecd5a4]/74 break-words">
          — {quote.source}
        </p>
      </div>
    </div>
  );
}
