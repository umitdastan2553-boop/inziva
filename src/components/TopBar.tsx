import { BookMarked, ChevronDown, Maximize2, SlidersHorizontal } from 'lucide-react';
import { SittingVenue } from '../types/menzil';

export type ActivePanelType = 'atmosphere' | null;

export type SceneSelectionId = SittingVenue | 'walking';

export type AtmosphereTimeSlot = 'day' | 'sunset' | 'night';

interface TopBarProps {
  isOpen: boolean;
  defterOpen: boolean;
  zenMode: boolean;
  controlsDimmed: boolean;
  onToggleDefter: () => void;
  onToggleAtmosphere: () => void;
  onEnterZenMode: () => void;
}

export function TopBar({
  isOpen,
  defterOpen,
  zenMode,
  controlsDimmed,
  onToggleDefter,
  onToggleAtmosphere,
  onEnterZenMode,
}: TopBarProps) {
  const ghostOpacityClass = zenMode
    ? 'opacity-0 -translate-y-1.5 pointer-events-none'
    : isOpen || defterOpen
      ? 'opacity-100 translate-y-0'
      : controlsDimmed
        ? 'opacity-30 translate-y-0 hover:opacity-100 focus-within:opacity-100'
        : 'opacity-80 translate-y-0 hover:opacity-100 focus-within:opacity-100';

  return (
    <nav
      aria-label="Üst kontroller"
      aria-hidden={zenMode}
      className={`fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] sm:top-[max(1.25rem,env(safe-area-inset-top))] sm:right-[max(1.5rem,env(safe-area-inset-right))] z-50 flex items-center gap-2 transition-all duration-500 ease-out ${ghostOpacityClass}`}
    >
      <button
        type="button"
        tabIndex={zenMode ? -1 : 0}
        onClick={onToggleDefter}
        aria-expanded={defterOpen}
        aria-haspopup="dialog"
        aria-label="İnziva Defteri ve saklanan hikmetler"
        title="İnziva Defteri"
        className={`flex h-9 w-9 sm:h-[38px] sm:w-[38px] items-center justify-center rounded-2xl border backdrop-blur-xl shadow-[0_8px_28px_rgba(4,7,5,0.36)] transition-all duration-200 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
          defterOpen
            ? 'border-[#f5dfa9]/38 bg-[#121c16]/82 text-[#f4d58f]'
            : 'border-[#f5e6cc]/18 bg-[#0b130f]/52 text-[#ebd6a9]/85 hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/70 hover:text-[#fff9ee]'
        }`}
      >
        <BookMarked className="h-[14.5px] w-[14.5px] shrink-0" strokeWidth={1.65} />
      </button>

      <button
        type="button"
        tabIndex={zenMode ? -1 : 0}
        onClick={onEnterZenMode}
        aria-label="Sade Modu aç (Kısayol: S)"
        title="Sade Mod (S)"
        className="flex h-9 sm:h-[38px] items-center gap-2 rounded-2xl border border-[#f5e6cc]/18 bg-[#0b130f]/52 px-3 sm:px-3.5 text-[12.5px] font-light tracking-[0.03em] text-[#f7efe0]/88 backdrop-blur-xl shadow-[0_8px_28px_rgba(4,7,5,0.36)] hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/70 hover:text-[#fff9ee] transition-all duration-200 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
      >
        <Maximize2 className="h-[13.5px] w-[13.5px] shrink-0 text-[#ebd6a9]/82" strokeWidth={1.65} />
        <span>Sade Mod</span>
      </button>

      <button
        type="button"
        tabIndex={zenMode ? -1 : 0}
        onClick={onToggleAtmosphere}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label="Atmosfer ayarlarını aç veya kapat"
        className={`flex h-9 sm:h-[38px] items-center gap-2 rounded-2xl border px-3.5 sm:px-4 text-[12.5px] font-light tracking-[0.03em] backdrop-blur-xl shadow-[0_8px_28px_rgba(4,7,5,0.36)] transition-all duration-200 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
          isOpen
            ? 'border-[#f5dfa9]/38 bg-[#121c16]/82 text-[#fff9ee]'
            : 'border-[#f5e6cc]/18 bg-[#0b130f]/52 text-[#f7efe0]/90 hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/70 hover:text-[#fff9ee]'
        }`}
      >
        <SlidersHorizontal
          className={`h-[14px] w-[14px] shrink-0 transition-colors duration-200 ${
            isOpen ? 'text-[#f4d58f]' : 'text-[#ebd6a9]/82'
          }`}
          strokeWidth={1.65}
        />
        <span>Atmosfer</span>
        <ChevronDown
          className={`h-[14px] w-[14px] shrink-0 text-[#ebd6a9]/72 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#f4d58f]' : ''
          }`}
          strokeWidth={1.7}
        />
      </button>
    </nav>
  );
}
