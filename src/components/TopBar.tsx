import { memo } from 'react';
import { BookMarked, ChevronDown, Maximize2, RotateCw, SlidersHorizontal } from 'lucide-react';
import { SittingVenue } from '../types/menzil';

export type ActivePanelType = 'atmosphere' | null;

export type SceneSelectionId = SittingVenue | 'walking';

export type AtmosphereTimeSlot = 'day' | 'sunset' | 'night';

interface TopBarProps {
  isOpen: boolean;
  defterOpen: boolean;
  sidebarOpen: boolean;
  zenMode: boolean;
  controlsDimmed: boolean;
  showOrientationToggle?: boolean;
  onToggleOrientation?: () => void;
  onToggleDefter: () => void;
  onToggleAtmosphere: () => void;
  onEnterZenMode: () => void;
}

export const TopBar = memo(function TopBar({
  isOpen,
  defterOpen,
  sidebarOpen,
  zenMode,
  controlsDimmed,
  showOrientationToggle = false,
  onToggleOrientation,
  onToggleDefter,
  onToggleAtmosphere,
  onEnterZenMode,
}: TopBarProps) {
  const ghostOpacityClass = zenMode
    ? 'opacity-0 pointer-events-none'
    : isOpen || defterOpen
      ? 'opacity-100'
      : controlsDimmed
        ? 'opacity-30 hover:opacity-100 focus-within:opacity-100'
        : 'opacity-85 hover:opacity-100 focus-within:opacity-100';

  const mobileSidebarHideClass = sidebarOpen ? 'max-md:opacity-0 max-md:pointer-events-none' : '';

  return (
    <nav
      aria-label="Üst kontroller"
      aria-hidden={zenMode}
      style={{
        paddingTop: 'var(--menzil-safe-top)',
      }}
      className={`fixed top-0 right-[max(12px,env(safe-area-inset-right))] sm:right-[max(24px,env(safe-area-inset-right))] z-40 flex items-center gap-1.5 sm:gap-2 transition-opacity duration-300 ${ghostOpacityClass} ${mobileSidebarHideClass}`}
    >
      {showOrientationToggle && onToggleOrientation && (
        <button
          type="button"
          tabIndex={zenMode ? -1 : 0}
          onClick={onToggleOrientation}
          aria-label="Yatay tam sahne görünümünü aç veya kapat"
          title="Yatay / Dikey Görünüm"
          className="flex h-9 w-9 sm:h-[38px] sm:w-[38px] items-center justify-center rounded-2xl border border-[#f5e6cc]/18 bg-[#0b130f]/58 text-[#ebd6a9]/88 backdrop-blur-md shadow-[0_8px_24px_rgba(4,7,5,0.34)] hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/75 hover:text-[#fff9ee] transition-colors duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
        >
          <RotateCw className="h-[14.5px] w-[14.5px] shrink-0" strokeWidth={1.65} />
        </button>
      )}

      <button
        type="button"
        tabIndex={zenMode ? -1 : 0}
        onClick={onToggleDefter}
        aria-expanded={defterOpen}
        aria-haspopup="dialog"
        aria-label="İnziva Defteri ve saklanan hikmetler"
        title="İnziva Defteri"
        className={`flex h-9 w-9 sm:h-[38px] sm:w-[38px] items-center justify-center rounded-2xl border backdrop-blur-md shadow-[0_8px_24px_rgba(4,7,5,0.34)] transition-colors duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
          defterOpen
            ? 'border-[#f5dfa9]/38 bg-[#121c16]/82 text-[#f4d58f]'
            : 'border-[#f5e6cc]/18 bg-[#0b130f]/58 text-[#ebd6a9]/88 hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/75 hover:text-[#fff9ee]'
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
        className="flex h-9 sm:h-[38px] items-center gap-1.5 sm:gap-2 rounded-2xl border border-[#f5e6cc]/18 bg-[#0b130f]/58 px-2.5 sm:px-3.5 text-[12px] sm:text-[12.5px] font-light tracking-[0.03em] text-[#f7efe0]/90 backdrop-blur-md shadow-[0_8px_24px_rgba(4,7,5,0.34)] hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/75 hover:text-[#fff9ee] transition-colors duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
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
        className={`flex h-9 sm:h-[38px] items-center gap-1.5 sm:gap-2 rounded-2xl border px-3 sm:px-4 text-[12px] sm:text-[12.5px] font-light tracking-[0.03em] backdrop-blur-md shadow-[0_8px_24px_rgba(4,7,5,0.34)] transition-colors duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
          isOpen
            ? 'border-[#f5dfa9]/38 bg-[#121c16]/82 text-[#fff9ee]'
            : 'border-[#f5e6cc]/18 bg-[#0b130f]/58 text-[#f7efe0]/90 hover:border-[#f5dfa9]/28 hover:bg-[#101a14]/75 hover:text-[#fff9ee]'
        }`}
      >
        <SlidersHorizontal
          className={`h-[14px] w-[14px] shrink-0 transition-colors duration-150 ${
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
});
