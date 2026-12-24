import { FormEvent, memo, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  Check,
  Eye,
  EyeOff,
  Menu,
  Minus,
  Moon,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_NEW_TASK_TORCHES,
  MAX_TARGET_TORCHES,
  MenzilTaskItem,
  MIN_TARGET_TORCHES,
} from '../data/dailyVazife';
import { MinimalTorchIcon } from './MinimalTorchIcon';
import {
  FocusStyle,
  PomodoroMode,
  SkyTimeMode,
  TimerStatus,
} from '../types/menzil';

import { LiveTimerClock } from '../engine/steppeScene';

interface TimerSidebarProps {
  focusStyle: FocusStyle;
  pomodoroMode: PomodoroMode;
  completedFocusInCycle: number;
  longBreakInterval: number;
  suggestedBreakMode: 'short_break' | 'long_break';
  focusDurationMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  timingRef: { current: LiveTimerClock };
  remainingSeconds: number;
  focusPausedSeconds: number;
  effectiveShortBreakSeconds: number;
  suggestedBreakSeconds: number;
  progress: number;
  status: TimerStatus;
  skyTimeMode: SkyTimeMode;
  realTimePeriodLabel: string;
  sidebarOpen: boolean;
  controlsDimmed: boolean;
  zenMode: boolean;
  hideTimerNumbers: boolean;
  tasks: MenzilTaskItem[];
  activeTaskId: string | null;
  justLitTorch: { taskId: string; index: number } | null;
  journalSessionCount: number;
  favoriteQuoteCount: number;
  onAddTask: (name: string, targetTorches: number) => void;
  onUpdateTask: (id: string, name: string, targetTorches: number) => void;
  onSelectTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onOpenDefter: () => void;
  onToggleSidebar: () => void;
  onToggleHideTimerNumbers: () => void;
  onSelectPomodoroMode: (mode: PomodoroMode) => void;
  onChangeFocusMinutes: (minutes: number) => void;
  onChangeShortBreakMinutes: (minutes: number) => void;
  onChangeLongBreakMinutes: (minutes: number) => void;
  onStartOrPause: () => void;
  onStartSuggestedBreak: () => void;
  onSkipSession: () => void;
  onReset: () => void;
  onAdvanceNext?: () => void;
}

const POMODORO_MODES: readonly { id: PomodoroMode; label: string }[] = [
  { id: 'focus', label: 'Odak' },
  { id: 'short_break', label: 'Kısa Mola' },
  { id: 'long_break', label: 'Uzun Mola' },
];

function formatTimeParts(totalSec: number): { mins: string; secs: string } {
  const clamped = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return {
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
  };
}

function formatMMSS(totalSec: number): string {
  const { mins, secs } = formatTimeParts(totalSec);
  return `${mins}:${secs}`;
}

function readLiveRemainingSeconds(
  timingRef: { current: LiveTimerClock },
  fallbackSeconds: number,
  status: TimerStatus
): number {
  const clock = timingRef.current;
  if (status === 'running' && clock.isRunning && clock.targetEndTimeMs !== null) {
    return Math.max(0, Math.ceil((clock.targetEndTimeMs - Date.now()) / 1000));
  }
  return Math.max(0, Math.ceil(fallbackSeconds));
}

function readLiveProgress(
  timingRef: { current: LiveTimerClock },
  fallbackProgress: number,
  status: TimerStatus
): number {
  const clock = timingRef.current;
  if (
    status === 'running' &&
    clock.isRunning &&
    clock.targetEndTimeMs !== null &&
    clock.totalSeconds > 0
  ) {
    const leftSec = Math.max(0, (clock.targetEndTimeMs - Date.now()) / 1000);
    return Math.max(0, Math.min(1, (clock.totalSeconds - leftSec) / clock.totalSeconds));
  }
  return Math.max(0, Math.min(1, fallbackProgress));
}

/**
 * Isolated leaf timer text: updates DOM textContent directly on 1-second ticks
 * while running so neither App, SceneStage, TopBar, nor the mini HUD container
 * re-renders or re-rasters its backdrop-blur layer on Android WebView.
 */
const LiveTimerDigits = memo(function LiveTimerDigits({
  timingRef,
  fallbackSeconds,
  status,
  className,
}: {
  timingRef: { current: LiveTimerClock };
  fallbackSeconds: number;
  status: TimerStatus;
  className: string;
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const initialText = formatMMSS(readLiveRemainingSeconds(timingRef, fallbackSeconds, status));

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;
    let lastSec = readLiveRemainingSeconds(timingRef, fallbackSeconds, status);
    el.textContent = formatMMSS(lastSec);

    if (status !== 'running') return;
    const id = window.setInterval(() => {
      const nextSec = readLiveRemainingSeconds(timingRef, fallbackSeconds, status);
      if (nextSec !== lastSec && spanRef.current) {
        lastSec = nextSec;
        spanRef.current.textContent = formatMMSS(nextSec);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [timingRef, fallbackSeconds, status]);

  return (
    <span ref={spanRef} className={className} aria-live="off">
      {initialText}
    </span>
  );
});

/**
 * Isolated GPU-composited progress bar: updates `transform: scaleX(...)` directly
 * on a ref during running sessions with zero React re-renders or width reflows.
 */
const LiveTimerProgressBar = memo(function LiveTimerProgressBar({
  timingRef,
  fallbackProgress,
  status,
  isBreakMode,
  trackClassName,
  ariaLabel,
}: {
  timingRef: { current: LiveTimerClock };
  fallbackProgress: number;
  status: TimerStatus;
  isBreakMode: boolean;
  trackClassName: string;
  ariaLabel?: string;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const initialProg = readLiveProgress(timingRef, fallbackProgress, status);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const apply = (p: number) => {
      el.style.transform = `scaleX(${Math.max(0, Math.min(1, p)).toFixed(4)})`;
    };
    apply(readLiveProgress(timingRef, fallbackProgress, status));

    if (status !== 'running') return;
    const id = window.setInterval(() => {
      apply(readLiveProgress(timingRef, fallbackProgress, status));
    }, 300);
    return () => window.clearInterval(id);
  }, [timingRef, fallbackProgress, status]);

  return (
    <div
      className={trackClassName}
      role={ariaLabel ? 'progressbar' : undefined}
      aria-valuemin={ariaLabel ? 0 : undefined}
      aria-valuemax={ariaLabel ? 100 : undefined}
      aria-label={ariaLabel}
    >
      <div
        ref={barRef}
        className={`h-full w-full origin-left rounded-full ${
          isBreakMode
            ? 'bg-gradient-to-r from-[#8eb68c]/86 via-[#c9deb4]/94 to-[#f6f1d8]/98'
            : 'bg-gradient-to-r from-[#d89352]/84 via-[#f2ce81]/94 to-[#fff2cc]/98'
        }`}
        style={{
          transform: `scaleX(${initialProg.toFixed(4)})`,
          backfaceVisibility: 'hidden',
        }}
      />
    </div>
  );
});

/**
 * Memoized task torch strip completely decoupled from timer ticks and unrelated HUD updates.
 * Guarantees torches keep stable keys and smooth, uninterrupted flame breathing on Android WebView.
 */
const TaskTorchStrip = memo(function TaskTorchStrip({
  taskId,
  slotCount,
  completedToday,
  overflowCount = 0,
  justLitIndex = null,
  size,
  ariaLabel,
  className,
}: {
  taskId: string;
  slotCount: number;
  completedToday: number;
  overflowCount?: number;
  justLitIndex?: number | null;
  size: 'xs' | 'sm' | 'md';
  ariaLabel: string;
  className: string;
}) {
  return (
    <div
      role="img"
      aria-label={ariaLabel}
      title={ariaLabel}
      className={className}
      style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
    >
      {Array.from({ length: slotCount }).map((_, idx) => {
        const lit = idx < completedToday;
        const isNewlyLit = justLitIndex === idx;
        return (
          <span
            key={`${taskId}-torch-${idx}`}
            className={`inline-flex items-end justify-center ${
              isNewlyLit ? 'menzil-torch-ignite' : ''
            }`}
          >
            <MinimalTorchIcon lit={lit} size={size} staggerIndex={idx} />
          </span>
        );
      })}
      {overflowCount > 0 && (
        <span className="ml-0.5 text-[9.5px] font-light tabular-nums text-[#ebd9ba]/58 leading-none">
          +{overflowCount}
        </span>
      )}
    </div>
  );
});

function getStageLabel(
  pomodoroMode: PomodoroMode,
  progress: number,
  status: TimerStatus,
  skyTimeMode: SkyTimeMode,
  realTimePeriodLabel: string,
  focusStyle: FocusStyle
): string {
  if (pomodoroMode === 'short_break') {
    if (status === 'paused') return 'Kısa Mola · Duraklatıldı';
    if (status === 'running') return 'Kısa Mola · İstirahat';
    return 'Kısa Mola';
  }
  if (pomodoroMode === 'long_break') {
    if (status === 'paused') return 'Uzun Mola · Duraklatıldı';
    if (status === 'running') return 'Uzun Mola · İstirahat';
    return 'Uzun Mola';
  }
  if (status === 'paused') return 'Duraklatıldı · İstirahat';

  if (focusStyle === 'sitting') {
    if (status === 'completed') return 'Vazife Tamamlandı';
    return '';
  }
  if (status === 'completed') return 'Durağa Varıldı';
  if (progress >= 0.75) return 'Ufuk Göründü';
  if (skyTimeMode === 'real_time') return realTimePeriodLabel;
  if (skyTimeMode === 'sunset') return 'Gün Batımı';
  if (skyTimeMode === 'night') return 'Sakin Gece';
  if (skyTimeMode === 'fixed_day') return 'Berrak Gündüz';
  if (progress < 0.24) return 'Seher';
  if (progress < 0.56) return 'Şafak';
  return 'Gündüz';
}

export const TimerSidebar = memo(function TimerSidebar({
  focusStyle,
  pomodoroMode,
  completedFocusInCycle,
  longBreakInterval,
  suggestedBreakMode,
  focusDurationMinutes,
  shortBreakMinutes,
  longBreakMinutes,
  timingRef,
  remainingSeconds,
  focusPausedSeconds,
  effectiveShortBreakSeconds,
  suggestedBreakSeconds,
  progress,
  status,
  skyTimeMode,
  realTimePeriodLabel,
  sidebarOpen,
  controlsDimmed,
  zenMode,
  hideTimerNumbers,
  tasks,
  activeTaskId,
  justLitTorch,
  journalSessionCount,
  favoriteQuoteCount,
  onAddTask,
  onUpdateTask,
  onSelectTask,
  onDeleteTask,
  onOpenDefter,
  onToggleSidebar,
  onToggleHideTimerNumbers,
  onSelectPomodoroMode,
  onChangeFocusMinutes,
  onChangeShortBreakMinutes,
  onChangeLongBreakMinutes,
  onStartOrPause,
  onStartSuggestedBreak,
  onSkipSession,
  onReset,
  onAdvanceNext,
}: TimerSidebarProps) {
  const isSittingFocus = focusStyle === 'sitting';
  const isBreakMode = pomodoroMode !== 'focus';
  const isRunning = status === 'running';
  const isPaused = status === 'paused';
  const isIdle = status === 'idle';
  const isCompleted = status === 'completed';
  const canEditTimerDigits = isIdle || isPaused;

  // Direct click-to-edit state on main timer digits (1–180 dk)
  const [isEditingMinutes, setIsEditingMinutes] = useState<boolean>(false);
  const [minuteEditDraft, setMinuteEditDraft] = useState<string>(String(focusDurationMinutes));
  const minuteInputRef = useRef<HTMLInputElement | null>(null);
  const skipMinuteBlurCommitRef = useRef<boolean>(false);

  // Unified editable task form state (add + inline edit)
  const [isAddFormOpen, setIsAddFormOpen] = useState<boolean>(false);
  const [newTaskName, setNewTaskName] = useState<string>('');
  const [newTaskTarget, setNewTaskTarget] = useState<number>(DEFAULT_NEW_TASK_TORCHES);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editNameDraft, setEditNameDraft] = useState<string>('');
  const [editTargetDraft, setEditTargetDraft] = useState<number>(DEFAULT_NEW_TASK_TORCHES);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  const activeDefaultMinutes =
    pomodoroMode === 'focus'
      ? focusDurationMinutes
      : pomodoroMode === 'short_break'
        ? shortBreakMinutes
        : longBreakMinutes;

  useEffect(() => {
    if (!canEditTimerDigits && isEditingMinutes) {
      setIsEditingMinutes(false);
    }
  }, [canEditTimerDigits, isEditingMinutes]);

  useEffect(() => {
    setIsEditingMinutes(false);
  }, [pomodoroMode]);

  useEffect(() => {
    if (isEditingMinutes && minuteInputRef.current) {
      minuteInputRef.current.focus();
      minuteInputRef.current.select();
    }
  }, [isEditingMinutes]);

  const beginEditMinutes = () => {
    if (!canEditTimerDigits) return;
    skipMinuteBlurCommitRef.current = false;
    setMinuteEditDraft(String(activeDefaultMinutes));
    setIsEditingMinutes(true);
  };

  const commitEditMinutes = () => {
    if (skipMinuteBlurCommitRef.current) {
      skipMinuteBlurCommitRef.current = false;
      setIsEditingMinutes(false);
      return;
    }
    const parsed = parseInt(minuteEditDraft.trim(), 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(1, Math.min(180, parsed));
      if (pomodoroMode === 'focus') {
        onChangeFocusMinutes(clamped);
      } else if (pomodoroMode === 'short_break') {
        onChangeShortBreakMinutes(clamped);
      } else {
        onChangeLongBreakMinutes(clamped);
      }
    }
    setIsEditingMinutes(false);
  };

  const cancelEditMinutes = () => {
    skipMinuteBlurCommitRef.current = true;
    setIsEditingMinutes(false);
    setMinuteEditDraft(String(activeDefaultMinutes));
  };

  useEffect(() => {
    if (isAddFormOpen && addInputRef.current) {
      addInputRef.current.focus();
    }
  }, [isAddFormOpen]);

  useEffect(() => {
    if (editingTaskId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingTaskId]);

  useEffect(() => {
    if (editingTaskId && !tasks.some((t) => t.id === editingTaskId)) {
      setEditingTaskId(null);
    }
  }, [editingTaskId, tasks]);

  const handleAddTaskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskName.trim();
    if (!trimmed) return;
    onAddTask(trimmed, newTaskTarget);
    setNewTaskName('');
    setNewTaskTarget(DEFAULT_NEW_TASK_TORCHES);
    setIsAddFormOpen(false);
  };

  const beginEditTask = (task: MenzilTaskItem) => {
    setIsAddFormOpen(false);
    if (task.id !== activeTaskId) {
      onSelectTask(task.id);
    }
    setEditingTaskId(task.id);
    setEditNameDraft(task.name);
    setEditTargetDraft(task.targetTorches);
  };

  const commitEditTask = (e?: FormEvent) => {
    e?.preventDefault();
    if (!editingTaskId) return;
    const trimmed = editNameDraft.trim();
    if (trimmed) {
      onUpdateTask(editingTaskId, trimmed, editTargetDraft);
    }
    setEditingTaskId(null);
    setEditNameDraft('');
  };

  const cancelEditTask = () => {
    setEditingTaskId(null);
    setEditNameDraft('');
  };

  const { mins, secs } = formatTimeParts(remainingSeconds);
  const suggestedBreakFormatted = formatMMSS(suggestedBreakSeconds);
  const suggestedBreakLabel =
    suggestedBreakMode === 'long_break' ? 'Uzun Mola' : 'Kısa Mola';
  const shortBreakDepletedOnComplete =
    isCompleted && suggestedBreakMode === 'short_break' && suggestedBreakSeconds === 0;

  const stageLabel = getStageLabel(
    pomodoroMode,
    progress,
    status,
    skyTimeMode,
    realTimePeriodLabel,
    focusStyle
  );

  const safeInterval = Math.max(2, Math.min(8, longBreakInterval));
  const cycleFilledDots = Math.min(safeInterval, Math.max(0, completedFocusInCycle));
  const currentFocusRound =
    cycleFilledDots >= safeInterval ? 1 : cycleFilledDots + 1;
  const remainingUntilLongBreak = Math.max(0, safeInterval - currentFocusRound);

  const cycleStatusText = (() => {
    if (pomodoroMode === 'long_break') {
      return 'Uzun Mola • Yeni döngü başlıyor';
    }
    if (pomodoroMode === 'short_break') {
      const nextFocusNum = Math.min(safeInterval, cycleFilledDots + 1);
      return `Kısa Mola • Sıradaki: ${nextFocusNum}. Odak`;
    }
    if (isCompleted) {
      return cycleFilledDots >= safeInterval
        ? `${safeInterval} / ${safeInterval}. Odak tamamlandı • Uzun Mola hazır`
        : `${cycleFilledDots} / ${safeInterval}. Odak tamamlandı • Kısa Mola`;
    }
    if (remainingUntilLongBreak === 0) {
      return `${currentFocusRound} / ${safeInterval}. Odak • Bu seans sonrası Uzun Mola`;
    }
    return `${currentFocusRound} / ${safeInterval}. Odak • Uzun molaya ${remainingUntilLongBreak} odak kaldı`;
  })();

  const hasShortBreakDeduction = focusPausedSeconds > 0;
  const shortBreakDepleted = effectiveShortBreakSeconds === 0;

  const handleAdvanceOrReset = () => {
    if (!isSittingFocus && onAdvanceNext) {
      onAdvanceNext();
    } else {
      onReset();
    }
  };

  const dimmedClass =
    controlsDimmed && isRunning
      ? 'opacity-55 hover:opacity-100 focus-within:opacity-100'
      : 'opacity-100';

  const activeTask = activeTaskId
    ? (tasks.find((t) => t.id === activeTaskId) ?? null)
    : null;
  const activeTaskSlots = activeTask
    ? Math.max(activeTask.targetTorches, activeTask.completedToday)
    : 0;
  const collapsedVisibleTorchCount = Math.min(8, activeTaskSlots);
  const collapsedOverflowTorchCount = Math.max(0, activeTaskSlots - collapsedVisibleTorchCount);
  const activeTorchSummaryLabel = activeTask
    ? `${activeTask.name}: ${activeTask.completedToday} / ${activeTask.targetTorches} meşale`
    : 'Serbest vakit — meşale hedefi olmadan odaklan';

  return (
    <>
      {/* Sade Mod (Zen) Overlay: ONLY crisp timer, thin progress hairline & minimal cycle indicator */}
      <div
        aria-label="Sade mod zamanlayıcı"
        aria-hidden={!zenMode}
        style={{ bottom: 'var(--menzil-safe-bottom)' }}
        className={`fixed left-[max(14px,env(safe-area-inset-left))] sm:left-[max(18px,env(safe-area-inset-left))] z-20 pointer-events-none select-none transition-opacity duration-300 ${
          zenMode ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="space-y-2.5">
          {!hideTimerNumbers && (
            <div className="space-y-2">
              <LiveTimerDigits
                timingRef={timingRef}
                fallbackSeconds={remainingSeconds}
                status={status}
                className={`block timer-digits min-w-[4.8ch] text-[42px] sm:text-[52px] font-light tracking-[0.06em] leading-none [text-shadow:0_2px_10px_rgba(4,8,6,0.78),0_4px_26px_rgba(4,8,6,0.68)] ${
                  isPaused
                    ? 'text-[#fcf6ea]/76'
                    : isBreakMode
                      ? 'text-[#eef6e6]/94'
                      : 'text-[#fcf6ea]/95'
                }`}
              />

              <LiveTimerProgressBar
                timingRef={timingRef}
                fallbackProgress={progress}
                status={status}
                isBreakMode={isBreakMode}
                trackClassName="h-[2px] w-44 sm:w-52 overflow-hidden rounded-full bg-[#0b130f]/28 shadow-[0_1px_10px_rgba(4,7,5,0.62)]"
              />
            </div>
          )}

          {/* Subtle Pause Deduction note in Sade Mod if paused during focus */}
          {pomodoroMode === 'focus' && isPaused && (
            <p className="text-[11.5px] font-light tabular-nums text-[#f5dfb0]/92 [text-shadow:0_2px_10px_rgba(4,8,6,0.84),0_1px_4px_rgba(4,8,6,0.72)]">
              {shortBreakDepleted
                ? 'Kısa mola süresi tükendi (00:00)'
                : `Duraklatıldı (-${formatMMSS(focusPausedSeconds)}) • Kalan Kısa Mola: ${formatMMSS(effectiveShortBreakSeconds)}`}
            </p>
          )}

          {/* Minimal Long Break Cycle Indicator (dots + short Turkish status text) */}
          <div className="space-y-1.5">
            <div
              className="flex items-center gap-1.5"
              aria-label={`Uzun mola döngüsü: ${cycleFilledDots} bölü ${safeInterval}`}
            >
              {Array.from({ length: safeInterval }).map((_, dotIdx) => {
                const isFilled = pomodoroMode === 'long_break' || dotIdx < cycleFilledDots;
                const isCurrent =
                  pomodoroMode === 'focus' && !isCompleted && dotIdx === currentFocusRound - 1;
                return (
                  <span
                    key={`zen-dot-${dotIdx}`}
                    className={`h-2 w-2 rounded-full ${
                      isFilled
                        ? 'bg-[#f4d48c] shadow-[0_0_8px_rgba(244,212,140,0.75),0_1px_4px_rgba(4,8,6,0.65)]'
                        : isCurrent
                          ? 'border border-[#f4d48c]/95 bg-[#f4d48c]/34 shadow-[0_0_6px_rgba(244,212,140,0.4),0_1px_4px_rgba(4,8,6,0.55)]'
                          : 'border border-[#f5e6cc]/48 bg-[#0b130f]/22 shadow-[0_1px_3px_rgba(4,8,6,0.45)]'
                    }`}
                  />
                );
              })}
            </div>
            <p className="text-[12px] font-light tracking-[0.02em] text-[#f5e7cb]/88 [text-shadow:0_2px_10px_rgba(4,8,6,0.85),0_1px_4px_rgba(4,8,6,0.72)]">
              {cycleStatusText}
            </p>
          </div>
        </div>
      </div>

      {/* Collapsed state: compact, rock-steady bottom-left floating timer HUD clear of Android nav bar */}
      {!sidebarOpen && (
        <div
          aria-hidden={zenMode}
          style={{
            contain: 'layout style',
            transform: 'translateZ(0)',
            bottom: 'var(--menzil-safe-bottom)',
          }}
          className={`fixed left-[max(10px,env(safe-area-inset-left))] z-20 flex max-w-[calc(100vw-20px-env(safe-area-inset-left)-env(safe-area-inset-right))] items-center gap-1.5 rounded-2xl border border-[#f5e6cc]/16 bg-[#0b130f]/58 backdrop-blur-md px-2.5 py-1.5 shadow-[0_8px_24px_rgba(4,8,6,0.34)] transition-opacity duration-300 ${
            zenMode ? 'opacity-0 pointer-events-none' : dimmedClass
          }`}
        >
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Vazife panelini aç"
            className="flex min-w-0 flex-col items-start pr-0.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 rounded-lg"
          >
            {stageLabel && (
              <span className="font-editorial italic text-[10px] tracking-[0.05em] text-[#f3dfb8]/78 leading-none">
                {stageLabel}
              </span>
            )}
            {!hideTimerNumbers && (
              <div className={`${stageLabel ? 'mt-0.5 ' : ''}flex items-baseline gap-1.5 min-w-0`}>
                <LiveTimerDigits
                  timingRef={timingRef}
                  fallbackSeconds={remainingSeconds}
                  status={status}
                  className="inline-block timer-digits min-w-[4.7ch] text-[20px] sm:text-[22px] font-light tracking-[0.04em] leading-none text-[#fcf6ea] [text-shadow:0_2px_10px_rgba(5,9,7,0.5)]"
                />
                <span className="text-[9px] font-light tabular-nums leading-none whitespace-nowrap text-[#e8d9bc]/54">
                  {cycleFilledDots}/{safeInterval}
                </span>
              </div>
            )}
            {activeTask ? (
              <>
                <span className="mt-0.5 max-w-[108px] sm:max-w-[132px] truncate text-[9.5px] font-light text-[#f7e8ca]/82 leading-none">
                  {activeTask.name} · {activeTask.completedToday}/{activeTask.targetTorches}
                </span>
                <TaskTorchStrip
                  taskId={activeTask.id}
                  slotCount={collapsedVisibleTorchCount}
                  completedToday={activeTask.completedToday}
                  overflowCount={collapsedOverflowTorchCount}
                  size="xs"
                  ariaLabel={activeTorchSummaryLabel}
                  className="mt-1 flex items-end gap-1"
                />
              </>
            ) : (
              <span className="mt-0.5 text-[10px] font-light text-[#e8d7b9]/58 leading-none">
                Serbest
              </span>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-1 border-l border-[#f5e6cc]/14 pl-1.5">
            <button
              type="button"
              onClick={onToggleHideTimerNumbers}
              aria-pressed={hideTimerNumbers}
              aria-label={hideTimerNumbers ? 'Süreyi göster' : 'Süreyi gizle'}
              title={hideTimerNumbers ? 'Süreyi göster' : 'Süreyi gizle'}
              className={`flex h-7 w-7 items-center justify-center rounded-xl border transition-colors duration-150 active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70 ${
                hideTimerNumbers
                  ? 'border-[#f5dfa9]/38 bg-[#f5dfa9]/16 text-[#f5d58b] hover:bg-[#f5dfa9]/24'
                  : 'border-[#f5e6cc]/14 bg-white/[0.04] text-[#ebd9ba]/78 hover:border-[#f5dfa9]/34 hover:bg-white/[0.1] hover:text-[#fff9ee]'
              }`}
            >
              {hideTimerNumbers ? (
                <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
              ) : (
                <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
              )}
            </button>

            {(isIdle || isRunning || isPaused) && (
              <button
                type="button"
                onClick={onStartOrPause}
                aria-label={
                  isRunning
                    ? 'Duraklat'
                    : isPaused
                      ? 'Devam Et'
                      : isBreakMode
                        ? 'Molayı Başlat'
                        : 'Bismillah'
                }
                title={
                  isRunning
                    ? 'Duraklat'
                    : isPaused
                      ? 'Devam Et'
                      : isBreakMode
                        ? 'Molayı Başlat'
                        : 'Bismillah'
                }
                className={`flex h-7 w-7 items-center justify-center rounded-xl border transition-colors duration-150 active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70 ${
                  isPaused || isBreakMode
                    ? 'border-[#cde0bc]/42 bg-[#b4cfa1]/20 text-[#fff8ea] hover:bg-[#b4cfa1]/30'
                    : 'border-[#f5dfa9]/34 bg-[#f5dfa9]/16 text-[#fff8ea] hover:bg-[#f5dfa9]/26'
                }`}
              >
                {isRunning ? (
                  <Pause className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
                ) : (
                  <Play className="h-3.5 w-3.5 shrink-0 translate-x-[0.5px]" strokeWidth={1.65} />
                )}
              </button>
            )}

            {hideTimerNumbers && (
              <button
                type="button"
                onClick={onReset}
                aria-label="Sayacı sıfırla"
                title="Sıfırla"
                className="flex h-7 w-7 items-center justify-center rounded-xl border border-[#f5e6cc]/16 bg-white/[0.05] text-[#f5e7ce]/84 hover:border-[#f5dfa9]/38 hover:bg-white/[0.12] hover:text-[#fff9ee] active:scale-[0.96] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Vazife panelini aç"
              title="Vazife paneli"
              className="flex h-7 w-7 items-center justify-center rounded-xl border border-[#f5e6cc]/16 bg-white/[0.05] text-[#f5e7ce]/88 hover:border-[#f5dfa9]/38 hover:bg-white/[0.12] hover:text-[#fff9ee] active:scale-[0.96] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70"
            >
              <Menu className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
            </button>
          </div>
        </div>
      )}

      {/* Mobile tap-outside dismiss scrim when expanded drawer is open */}
      {sidebarOpen && !zenMode && (
        <div
          aria-hidden="true"
          onClick={onToggleSidebar}
          className="fixed inset-0 z-[55] bg-[#050907]/32 md:hidden"
        />
      )}

      {/* Simplified Left Panel: Narrow, airy, Pomodoro & Daily Tasks ONLY — z-[60] cleanly above TopBar */}
      <aside
        aria-label="Pomodoro ve günün vazifeleri"
        aria-hidden={!sidebarOpen || zenMode}
        style={{
          top: 'var(--menzil-safe-top)',
          bottom: 'var(--menzil-safe-bottom)',
        }}
        className={`fixed left-[env(safe-area-inset-left)] z-[60] w-[min(292px,calc(100vw-20px-env(safe-area-inset-left)-env(safe-area-inset-right)))] sm:w-[290px] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarOpen && !zenMode
            ? 'translate-x-0 opacity-100 pointer-events-auto'
            : '-translate-x-[calc(100%+2.5rem)] opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex h-full w-full flex-col overflow-hidden rounded-r-2xl border-y border-r border-[#f5e6cc]/16 bg-[#0b130f]/82 backdrop-blur-xl shadow-[12px_0_40px_rgba(4,8,6,0.46)]">
          {/* Minimal Header: Brand + Defter + Independent Close (X) */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-[#f5e6cc]/10">
            <span className="font-editorial text-[20px] font-light tracking-[0.06em] text-[#fdf6e7] leading-none">
              İnziva
            </span>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenDefter}
                aria-label="Vazife ve Hikmet Defterini aç"
                title={
                  journalSessionCount > 0 || favoriteQuoteCount > 0
                    ? `Defter (${journalSessionCount} vazife · ${favoriteQuoteCount} hikmet)`
                    : 'Vazife & Hikmet Defteri'
                }
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#f3cf7a]/84 hover:bg-[#f5dfa9]/10 hover:text-[#fff6df] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
              >
                <BookMarked className="h-[16px] w-[16px]" strokeWidth={1.6} />
              </button>

              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label="Paneli kapat"
                title="Paneli kapat"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f5e6cc]/16 bg-white/[0.06] text-[#f7ebd4]/88 hover:border-[#f5dfa9]/36 hover:bg-white/[0.12] hover:text-[#fff8ea] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
              >
                <X className="h-[16px] w-[16px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Scrollable Body: Pomodoro + Daily Tasks + Visual Amber Trace + Open Breathing Space */}
          <div className="menzil-scroll flex-1 min-h-0 flex flex-col overflow-y-auto overscroll-contain px-4 py-4">
            {/* 1. POMODORO TIMER & CONTROLS */}
            <section className="shrink-0 space-y-3">
              {/* Stage label + Hide/Show eye icon */}
              <div className="flex items-center justify-between gap-2">
                {stageLabel ? (
                  <span className="font-editorial italic text-[13px] tracking-[0.05em] text-[#f3dfb8]/84 truncate">
                    {stageLabel}
                  </span>
                ) : (
                  <span aria-hidden="true" />
                )}

                <button
                  type="button"
                  onClick={onToggleHideTimerNumbers}
                  aria-pressed={hideTimerNumbers}
                  aria-label={hideTimerNumbers ? 'Süreyi göster' : 'Süreyi gizle'}
                  title={hideTimerNumbers ? 'Süreyi göster' : 'Süreyi gizle'}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-all duration-200 active:scale-[0.95] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
                    hideTimerNumbers
                      ? 'border-[#f5dfa9]/38 bg-[#f5dfa9]/16 text-[#f5d58b] hover:bg-[#f5dfa9]/24'
                      : 'border-transparent text-[#ebd9ba]/66 hover:bg-white/[0.08] hover:text-[#fff8ea]'
                  }`}
                >
                  {hideTimerNumbers ? (
                    <EyeOff className="h-4 w-4 shrink-0" strokeWidth={1.65} />
                  ) : (
                    <Eye className="h-4 w-4 shrink-0" strokeWidth={1.65} />
                  )}
                </button>
              </div>

              {/* Main Digits — Direct Click-to-Edit (1–180 dk) when idle or paused */}
              {!hideTimerNumbers && (
                <div className="space-y-2">
                  {isEditingMinutes ? (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <input
                          ref={minuteInputRef}
                          type="text"
                          inputMode="numeric"
                          value={minuteEditDraft}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
                            setMinuteEditDraft(clean);
                          }}
                          onBlur={commitEditMinutes}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEditMinutes();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelEditMinutes();
                            }
                          }}
                          aria-label="Süreyi dakika olarak düzenle (1 ile 180 arası)"
                          className="timer-digits w-[108px] rounded-xl border border-[#f5dfa9]/48 bg-[#070d0a]/68 px-3 py-1 text-center text-[36px] font-light tracking-[0.04em] leading-none text-[#fff9ee] focus:outline-none focus:ring-1 focus:ring-[#f5dfa9]/70"
                        />
                        <span className="text-[16px] font-light text-[#ebd9ba]/78">dk</span>
                      </div>
                      <p className="text-[10.5px] font-light text-[#e8d5b2]/60">
                        1–180 dk · Enter kaydet · Esc iptal
                      </p>
                    </div>
                  ) : canEditTimerDigits ? (
                    <button
                      type="button"
                      onClick={beginEditMinutes}
                      title="Düzenlemek için tıkla"
                      aria-label={`Süreyi düzenle (${mins}:${secs}, tıklayarak dakika gir)`}
                      className="group/digits flex w-full items-center justify-between gap-2 rounded-xl -mx-1.5 px-1.5 py-1 text-left transition-colors hover:bg-white/[0.05] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65"
                    >
                      <span
                        className={`timer-digits font-light text-[44px] tracking-[0.05em] leading-none [text-shadow:0_2px_16px_rgba(5,9,7,0.45)] transition-colors duration-300 ${
                          isPaused
                            ? 'text-[#fcf6ea]/70 group-hover/digits:text-[#fff9ee]'
                            : isBreakMode
                              ? 'text-[#eef6e6]'
                              : 'text-[#fcf6ea]'
                        }`}
                        aria-live="off"
                      >
                        {mins}:{secs}
                      </span>
                      <span className="flex min-w-0 flex-col items-end gap-0.5 text-right">
                        <Pencil
                          className="h-3.5 w-3.5 shrink-0 text-[#ebd6a9]/42 group-hover/digits:text-[#f5dfa9] transition-colors"
                          strokeWidth={1.6}
                        />
                        <span className="text-[10px] font-light leading-tight text-[#ebd6a9]/0 group-hover/digits:text-[#f3dfb8]/78 group-focus-visible/digits:text-[#f3dfb8]/78 transition-colors">
                          Düzenlemek için tıkla
                        </span>
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-baseline justify-between gap-2">
                      <LiveTimerDigits
                        timingRef={timingRef}
                        fallbackSeconds={remainingSeconds}
                        status={status}
                        className={`inline-block timer-digits min-w-[4.8ch] font-light text-[44px] tracking-[0.05em] leading-none [text-shadow:0_2px_16px_rgba(5,9,7,0.45)] ${
                          isBreakMode ? 'text-[#eef6e6]' : 'text-[#fcf6ea]'
                        }`}
                      />
                    </div>
                  )}

                  {/* Whisper-thin GPU-composited progress line */}
                  <LiveTimerProgressBar
                    timingRef={timingRef}
                    fallbackProgress={progress}
                    status={status}
                    isBreakMode={isBreakMode}
                    trackClassName="h-[2px] w-full overflow-hidden rounded-full bg-[#f5e6cc]/12"
                    ariaLabel={isBreakMode ? 'Mola ilerlemesi' : 'Odak ilerlemesi'}
                  />
                </div>
              )}

              {/* Live Focus Pause Deduction Notice (ONLY when paused during Focus) */}
              {pomodoroMode === 'focus' && isPaused && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] leading-snug tabular-nums ${
                    shortBreakDepleted
                      ? 'border-[#e89872]/34 bg-[#e89872]/12 text-[#f9ccb4]'
                      : 'border-[#f3cf7a]/24 bg-[#f3cf7a]/[0.08] text-[#f5dfb0]/92'
                  }`}
                >
                  {shortBreakDepleted
                    ? 'Kısa mola süresi tükendi (00:00)'
                    : `Duraklatıldı (-${formatMMSS(focusPausedSeconds)}) • Kalan Kısa Mola: ${formatMMSS(effectiveShortBreakSeconds)}`}
                </div>
              )}

              {/* Clear Long Break Cycle Indicator (visual dots + single clear Turkish status line) */}
              <div className="space-y-1.5 rounded-xl border border-[#f5e6cc]/10 bg-[#070d0a]/30 px-2.5 py-2">
                <div
                  className="flex items-center gap-1.5"
                  aria-label={`Uzun mola döngüsü: ${cycleFilledDots} bölü ${safeInterval}`}
                >
                  {Array.from({ length: safeInterval }).map((_, dotIdx) => {
                    const isFilled =
                      pomodoroMode === 'long_break' || dotIdx < cycleFilledDots;
                    const isCurrent =
                      pomodoroMode === 'focus' &&
                      !isCompleted &&
                      dotIdx === currentFocusRound - 1;
                    return (
                      <span
                        key={dotIdx}
                        className={`h-2 w-2 rounded-full ${
                          isFilled
                            ? 'bg-[#f4d48c] shadow-[0_0_6px_rgba(244,212,140,0.48)]'
                            : isCurrent
                              ? 'border border-[#f4d48c]/85 bg-[#f4d48c]/22'
                              : 'border border-[#f5e6cc]/26 bg-transparent'
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="text-[11px] font-light leading-snug text-[#efe0c4]/82">
                  {cycleStatusText}
                </p>
              </div>

              {/* Explicit Pomodoro Mode Bar: Odak (25 dk) | Kısa Mola (05:00) | Uzun Mola (15 dk) */}
              <div
                className="grid grid-cols-3 gap-1 rounded-xl border border-[#f5e6cc]/12 bg-[#070d0a]/42 p-1"
                role="tablist"
                aria-label="Pomodoro modu"
              >
                {POMODORO_MODES.map((m) => {
                  const active = pomodoroMode === m.id;
                  const isBreakTab = m.id !== 'focus';
                  const isShortBreakTab = m.id === 'short_break';
                  const durationLabel =
                    m.id === 'focus'
                      ? `(${focusDurationMinutes} dk)`
                      : m.id === 'short_break'
                        ? `(${formatMMSS(effectiveShortBreakSeconds)})`
                        : `(${longBreakMinutes} dk)`;

                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onSelectPomodoroMode(m.id)}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded-[9px] py-1.5 px-1 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
                        active
                          ? isBreakTab
                            ? 'bg-[#b4cfa1]/22 text-[#fff9ee]'
                            : 'bg-[#f5dfa9]/20 text-[#fff9ee]'
                          : 'text-[#ebd9ba]/70 hover:bg-white/[0.05] hover:text-[#fbf3e4]'
                      }`}
                    >
                      <span className="text-[11px] leading-tight whitespace-nowrap font-normal">
                        {m.label}
                      </span>
                      <span
                        className={`text-[10px] leading-none tabular-nums whitespace-nowrap ${
                          isShortBreakTab && hasShortBreakDeduction
                            ? shortBreakDepleted
                              ? 'text-[#f3ad86] font-normal'
                              : 'text-[#f4d48c] font-normal'
                            : active
                              ? 'text-[#f6e6c8]/85 font-light'
                              : 'text-[#e5d3b2]/52 font-light'
                        }`}
                      >
                        {durationLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Start (Bismillah) / Pause / Reset / Skip Action Row */}
              <div className="pt-0.5">
                {isCompleted ? (
                  <div className="space-y-2">
                    {shortBreakDepletedOnComplete ? (
                      <p className="rounded-xl border border-[#e89872]/30 bg-[#e89872]/10 px-3 py-2 text-center text-[11.5px] font-light text-[#f9ccb4]">
                        Kısa mola süresi tükendi (00:00)
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={onStartSuggestedBreak}
                        className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#cde0bc]/42 bg-[#b4cfa1]/18 px-3.5 py-2 text-[12.5px] font-normal tracking-[0.03em] text-[#fff9ee] hover:bg-[#b4cfa1]/28 active:scale-[0.98] transition-all cursor-pointer"
                      >
                        <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                        <span>
                          {hideTimerNumbers
                            ? `${suggestedBreakLabel} Başlat`
                            : `${suggestedBreakLabel} · ${suggestedBreakFormatted}`}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleAdvanceOrReset}
                      className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#f5dfa9]/38 bg-[#f5dfa9]/16 px-3.5 py-2 text-[12.5px] font-normal tracking-[0.03em] text-[#fff9ee] hover:bg-[#f5dfa9]/24 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <span>Sonraki Odağa Geç</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onStartOrPause}
                      className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-normal tracking-[0.04em] transition-all active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/70 ${
                        isPaused || isBreakMode
                          ? 'border-[#cde0bc]/44 bg-[#b4cfa1]/20 text-[#fff9ee] hover:bg-[#b4cfa1]/30'
                          : isRunning
                            ? 'border-[#f5e6cc]/24 bg-white/[0.08] text-[#fff9ee] hover:bg-white/[0.14]'
                            : 'border-[#f5dfa9]/44 bg-[#f5dfa9]/18 text-[#fff9ee] hover:bg-[#f5dfa9]/28'
                      }`}
                    >
                      {isRunning ? (
                        <>
                          <Pause className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span>Duraklat</span>
                        </>
                      ) : isPaused ? (
                        <>
                          <Play className="h-3.5 w-3.5 shrink-0 translate-x-[0.5px]" strokeWidth={1.75} />
                          <span>Devam Et</span>
                        </>
                      ) : isBreakMode ? (
                        <>
                          <Play className="h-3.5 w-3.5 shrink-0 translate-x-[0.5px]" strokeWidth={1.75} />
                          <span>Molayı Başlat</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 shrink-0 translate-x-[0.5px]" strokeWidth={1.75} />
                          <span>Bismillah</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={onReset}
                      aria-label="Sayacı sıfırla"
                      title="Sıfırla"
                      className="flex h-[42px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#f5e6cc]/14 bg-white/[0.04] text-[#ebd9ba]/78 hover:border-[#f5dfa9]/32 hover:bg-white/[0.1] hover:text-[#fff9ee] active:scale-[0.96] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
                    >
                      <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={1.65} />
                    </button>

                    <button
                      type="button"
                      onClick={onSkipSession}
                      aria-label="Sonraki aşamaya atla"
                      title="Atla"
                      className="flex h-[42px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#f5e6cc]/14 bg-white/[0.04] text-[#ebd9ba]/78 hover:border-[#f5dfa9]/32 hover:bg-white/[0.1] hover:text-[#fff9ee] active:scale-[0.96] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
                    >
                      <SkipForward className="h-4 w-4 shrink-0" strokeWidth={1.65} />
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Hairline divider separating Pomodoro from Daily Tasks */}
            <div className="my-4 h-px shrink-0 bg-[#f5e6cc]/10" />

            {/* 2. GÜNÜN VAZİFELERİ — Unified Editable Task & Selected-Task Torch System */}
            <section className="shrink-0 space-y-2.5" aria-label="Günün vazifeleri">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-editorial text-[15px] font-normal tracking-[0.04em] text-[#f3dfb8]/88 leading-none">
                  Günün Vazifeleri
                </h2>
              </div>

              {tasks.length === 0 ? (
                <p className="px-0.5 text-[11.5px] font-light leading-relaxed text-[#e8d7b9]/58">
                  Serbest vakit — meşale hedefi olmadan odaklan
                </p>
              ) : (
                <>
                  {/* Touch-friendly selectable task chips with per-task mini progress (re-tap selected to enter Serbest) */}
                  <div
                    role="listbox"
                    aria-label="Vazife seçimi"
                    className="flex flex-wrap gap-1.5"
                  >
                    {tasks.map((task) => {
                      const isSelected = activeTask?.id === task.id;
                      const goalReached = task.completedToday >= task.targetTorches;
                      return (
                        <button
                          key={task.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            if (editingTaskId) {
                              setEditingTaskId(null);
                            }
                            onSelectTask(task.id);
                          }}
                          onDoubleClick={() => beginEditTask(task)}
                          title={
                            isSelected
                              ? `${task.name} · Seçimi kaldırmak için tekrar dokun`
                              : `${task.name} · ${task.completedToday}/${task.targetTorches} (düzenlemek için çift tıkla)`
                          }
                          className={`group flex min-h-[34px] max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left transition-all duration-200 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65 ${
                            isSelected
                              ? 'border-[#f5dfa9]/46 bg-[#f5dfa9]/18 text-[#fff9ee] shadow-[0_2px_12px_rgba(242,188,92,0.12)]'
                              : 'border-[#f5e6cc]/13 bg-[#070d0a]/34 text-[#efe0c4]/78 hover:border-[#f5dfa9]/28 hover:bg-white/[0.06] hover:text-[#fff9ee]'
                          }`}
                        >
                          <span
                            className={`truncate max-w-[148px] text-[12px] leading-snug ${
                              isSelected ? 'font-normal' : 'font-light'
                            }`}
                          >
                            {task.name}
                          </span>
                          <span
                            className={`shrink-0 tabular-nums text-[10.5px] leading-none ${
                              goalReached
                                ? 'text-[#f6d483] font-normal'
                                : isSelected
                                  ? 'text-[#f3dfb8]/82 font-light'
                                  : 'text-[#e5d3b2]/52 font-light'
                            }`}
                          >
                            {task.completedToday}/{task.targetTorches}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected-Task Torch Box ("Meşale Kutusu") with smooth collapse, or calm single-line Serbest note */}
                  <div
                    className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      activeTask ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 !mt-0'
                    }`}
                  >
                    <div className="overflow-hidden">
                      {activeTask && (
                        <div
                          aria-label={activeTorchSummaryLabel}
                          className="rounded-xl border border-[#f5dfa9]/18 bg-[#070d0a]/40 px-3 py-2.5 transition-colors"
                        >
                          {editingTaskId === activeTask.id ? (
                            <form onSubmit={commitEditTask} className="space-y-2.5">
                              <input
                                ref={editInputRef}
                                type="text"
                                maxLength={48}
                                value={editNameDraft}
                                onChange={(e) => setEditNameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEditTask();
                                  }
                                }}
                                placeholder="Vazife adı"
                                aria-label="Vazife adını düzenle"
                                className="w-full rounded-lg border border-[#f5dfa9]/32 bg-[#070d0a]/62 px-2.5 py-1.5 text-[12.5px] font-light text-[#fff9ee] placeholder:text-[#e6d5b8]/38 focus:border-[#f5dfa9]/60 focus:outline-none"
                              />

                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-light text-[#e8d7b9]/70">
                                  Hedef meşale
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditTargetDraft((prev) =>
                                        Math.max(MIN_TARGET_TORCHES, prev - 1)
                                      )
                                    }
                                    disabled={editTargetDraft <= MIN_TARGET_TORCHES}
                                    aria-label="Hedef meşaleyi azalt"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] text-[#f3dfb8] hover:border-[#f5dfa9]/36 hover:bg-white/[0.1] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                                  >
                                    <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                  <span className="w-7 text-center text-[12.5px] font-normal tabular-nums text-[#fff8ea]">
                                    {editTargetDraft}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditTargetDraft((prev) =>
                                        Math.min(MAX_TARGET_TORCHES, prev + 1)
                                      )
                                    }
                                    disabled={editTargetDraft >= MAX_TARGET_TORCHES}
                                    aria-label="Hedef meşaleyi artır"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] text-[#f3dfb8] hover:border-[#f5dfa9]/36 hover:bg-white/[0.1] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                                  >
                                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={cancelEditTask}
                                  className="rounded-lg border border-[#f5e6cc]/14 bg-white/[0.03] px-2.5 py-1 text-[11.5px] font-light text-[#e8d7b9]/74 hover:bg-white/[0.08] hover:text-[#fff9ee] transition-colors cursor-pointer"
                                >
                                  İptal
                                </button>
                                <button
                                  type="submit"
                                  disabled={!editNameDraft.trim()}
                                  className="flex items-center gap-1 rounded-lg border border-[#f5dfa9]/40 bg-[#f5dfa9]/18 px-2.5 py-1 text-[11.5px] font-normal text-[#fff9ee] hover:bg-[#f5dfa9]/28 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                                >
                                  <Check className="h-3 w-3" strokeWidth={2} />
                                  <span>Kaydet</span>
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="space-y-2.5">
                              {/* Active task title + counter + Edit & Delete icons */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-baseline gap-1.5">
                                  <span
                                    className="truncate text-[12.5px] font-normal text-[#fff8ea]"
                                    title={activeTask.name}
                                  >
                                    {activeTask.name}
                                  </span>
                                  <span
                                    className={`shrink-0 tabular-nums text-[11.5px] ${
                                      activeTask.completedToday >= activeTask.targetTorches
                                        ? 'text-[#f6d483] font-normal'
                                        : 'text-[#e8d7b9]/70 font-light'
                                    }`}
                                  >
                                    · {activeTask.completedToday} / {activeTask.targetTorches}
                                  </span>
                                </div>

                                <div className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => beginEditTask(activeTask)}
                                    aria-label={`${activeTask.name} vazifesini düzenle`}
                                    title="Düzenle"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#e8d7b9]/62 hover:bg-white/[0.08] hover:text-[#fff8ea] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
                                  >
                                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.65} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTask(activeTask.id)}
                                    aria-label={`${activeTask.name} vazifesini sil`}
                                    title="Sil"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#e8d7b9]/58 hover:bg-[#e89872]/16 hover:text-[#f9ccb4] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.65} />
                                  </button>
                                </div>
                              </div>

                              {/* Automatic Torch Strip (isolated React.memo; never resets on timer tick) */}
                              <TaskTorchStrip
                                taskId={activeTask.id}
                                slotCount={activeTaskSlots}
                                completedToday={activeTask.completedToday}
                                justLitIndex={
                                  justLitTorch?.taskId === activeTask.id
                                    ? justLitTorch.index
                                    : null
                                }
                                size="md"
                                ariaLabel={activeTorchSummaryLabel}
                                className="flex flex-wrap items-end gap-1.5 pt-0.5"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {!activeTask && (
                    <p className="px-0.5 text-[11.5px] font-light leading-relaxed text-[#e8d7b9]/58 transition-opacity duration-300">
                      Serbest vakit — meşale hedefi olmadan odaklan
                    </p>
                  )}
                </>
              )}

              {/* Compact "+ Yeni vazife ekle" Area */}
              {isAddFormOpen ? (
                <form
                  onSubmit={handleAddTaskSubmit}
                  className="rounded-xl border border-[#f5dfa9]/24 bg-[#070d0a]/46 p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={addInputRef}
                      type="text"
                      maxLength={48}
                      value={newTaskName}
                      onChange={(e) => setNewTaskName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setIsAddFormOpen(false);
                          setNewTaskName('');
                          setNewTaskTarget(DEFAULT_NEW_TASK_TORCHES);
                        }
                      }}
                      placeholder="Vazife adı (ör. Dil, Okuma, Tez)"
                      aria-label="Yeni vazife adı"
                      className="min-w-0 flex-1 rounded-lg border border-[#f5e6cc]/16 bg-[#070d0a]/62 px-2.5 py-1.5 text-[12px] font-light text-[#fff8ea] placeholder:text-[#e6d5b8]/38 focus:border-[#f5dfa9]/48 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddFormOpen(false);
                        setNewTaskName('');
                        setNewTaskTarget(DEFAULT_NEW_TASK_TORCHES);
                      }}
                      aria-label="Vazife eklemeyi kapat"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#e6d5b8]/55 hover:bg-white/[0.08] hover:text-[#fff8ea] transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <span className="mr-0.5 text-[11px] font-light text-[#e8d7b9]/66">
                        Meşale
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setNewTaskTarget((prev) => Math.max(MIN_TARGET_TORCHES, prev - 1))
                        }
                        disabled={newTaskTarget <= MIN_TARGET_TORCHES}
                        aria-label="Hedef meşaleyi azalt"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] text-[#f3dfb8] hover:border-[#f5dfa9]/36 hover:bg-white/[0.1] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                      <span className="w-6 text-center text-[12px] font-normal tabular-nums text-[#fff8ea]">
                        {newTaskTarget}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setNewTaskTarget((prev) => Math.min(MAX_TARGET_TORCHES, prev + 1))
                        }
                        disabled={newTaskTarget >= MAX_TARGET_TORCHES}
                        aria-label="Hedef meşaleyi artır"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5e6cc]/16 bg-white/[0.04] text-[#f3dfb8] hover:border-[#f5dfa9]/36 hover:bg-white/[0.1] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={!newTaskName.trim()}
                      className="rounded-lg border border-[#f5dfa9]/40 bg-[#f5dfa9]/18 px-3 py-1.5 text-[11.5px] font-normal text-[#fff9ee] hover:bg-[#f5dfa9]/28 disabled:opacity-35 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
                    >
                      Ekle
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTaskId(null);
                    setIsAddFormOpen(true);
                  }}
                  className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#f5e6cc]/18 bg-white/[0.02] px-3 py-1.5 text-[12px] font-light text-[#f3dfb8]/80 hover:border-[#f5dfa9]/38 hover:bg-[#f5dfa9]/[0.08] hover:text-[#fff9ee] active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Yeni vazife ekle</span>
                </button>
              )}
            </section>

            {/* 4. OPEN BREATHING SPACE — Reserved cleanly for the future "Kendini Bulma Yolculuğu" section */}
            <div aria-hidden="true" className="min-h-[72px] flex-1" />
          </div>
        </div>
      </aside>
    </>
  );
});
