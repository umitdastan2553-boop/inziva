/**
 * Centralized Rare Nature Micro-Event Bus & Hidden Developer Trigger (`Shift + Alt + N`).
 *
 * Coordinates rare (every 3–6 minutes) photorealistic nature moments across all 5 scenes:
 * - `agac_golgesi`: Single olive leaf gliding into the stone fountain kurna & swirling in water
 * - `col_inzivasi`: Subtle sunlit horizon heat-shimmer mirage (12–18s)
 * - `walking`: Distant bird rising from far treeline into upper dawn mist (6–9s)
 * - `dergah_hucresi`: Slow daytime-only cloud shadow drifting through the window (10–16s)
 * - `magara`: Slow mountain cloud shadow gliding across the distant exterior valley (10–14s)
 *
 * Responsibilities:
 * - Tracks the currently active scene so `Shift + Alt + N` triggers ONLY the visible scene once.
 * - Increments a per-scene generation counter on every scene switch so renderers cleanly reset
 *   active rare-event animations and cooldown timers when leaving/re-entering a venue.
 * - Zero UI buttons, zero React re-renders, zero extra timers or allocations in RAF loops.
 */

export type RareNatureSceneId =
  | 'agac_golgesi'
  | 'col_inzivasi'
  | 'walking'
  | 'dergah_hucresi'
  | 'magara';

interface SceneBusSlot {
  generation: number;
  pendingManualTrigger: boolean;
}

const ALL_SCENES: readonly RareNatureSceneId[] = [
  'agac_golgesi',
  'col_inzivasi',
  'walking',
  'dergah_hucresi',
  'magara',
];

const slots: Record<RareNatureSceneId, SceneBusSlot> = {
  agac_golgesi: { generation: 1, pendingManualTrigger: false },
  col_inzivasi: { generation: 1, pendingManualTrigger: false },
  walking: { generation: 1, pendingManualTrigger: false },
  dergah_hucresi: { generation: 1, pendingManualTrigger: false },
  magara: { generation: 1, pendingManualTrigger: false },
};

let activeScene: RareNatureSceneId = 'dergah_hucresi';

/**
 * Called by App when the active scene changes.
 * Clears any pending triggers and bumps generation counters so renderers reset cleanly.
 */
export function setActiveRareNatureScene(scene: RareNatureSceneId): void {
  if (scene === activeScene) return;
  // Reset previous scene and incoming scene so no stale event ever leaks across switches
  slots[activeScene].pendingManualTrigger = false;
  slots[activeScene].generation += 1;

  activeScene = scene;
  slots[scene].pendingManualTrigger = false;
  slots[scene].generation += 1;
}

/**
 * Returns the current reset generation for a scene.
 * Renderers compare against their last seen generation to reset state on scene switch.
 */
export function getRareNatureGeneration(scene: RareNatureSceneId): number {
  return slots[scene].generation;
}

/**
 * Triggered strictly by the hidden keyboard shortcut `Shift + Alt + N`.
 * Fires the active scene's rare nature event immediately once without waiting 3–6 minutes.
 */
export function triggerActiveRareNatureEvent(): RareNatureSceneId {
  for (let i = 0; i < ALL_SCENES.length; i++) {
    slots[ALL_SCENES[i]].pendingManualTrigger = false;
  }
  slots[activeScene].pendingManualTrigger = true;
  return activeScene;
}

/**
 * Polled inside each scene's existing `requestAnimationFrame` loop.
 * Returns `true` exactly once when `Shift + Alt + N` was pressed for this scene.
 */
export function consumeRareNatureTrigger(scene: RareNatureSceneId): boolean {
  const slot = slots[scene];
  if (!slot.pendingManualTrigger) return false;
  slot.pendingManualTrigger = false;
  return true;
}

/**
 * Lightweight reusable scheduler for single-shot timed rare nature events.
 * Supports smooth organic intervals (e.g. 180–300s), manual `Shift+Alt+N` immediate start,
 * clean scene-switch resets, and gating conditions (e.g. daytime-only).
 */
export interface RareTimedEventState {
  generation: number;
  active: boolean;
  elapsed: number;
  duration: number;
  cooldownSec: number;
  seed: number;
  wasManual: boolean;
}

export function createRareTimedEventState(minIntervalSec: number, maxIntervalSec: number): RareTimedEventState {
  const span = Math.max(1, maxIntervalSec - minIntervalSec);
  return {
    generation: -1,
    active: false,
    elapsed: 0,
    duration: 12,
    cooldownSec: minIntervalSec + Math.random() * span,
    seed: Math.random() * 1000,
    wasManual: false,
  };
}

export interface StepRareTimedEventOptions {
  scene: RareNatureSceneId;
  state: RareTimedEventState;
  dt: number;
  minIntervalSec: number;
  maxIntervalSec: number;
  minDurationSec: number;
  maxDurationSec: number;
  /** Whether natural automatic triggering is currently allowed (e.g. daytime-only) */
  canTriggerNaturally: boolean;
  /** Whether manual Shift+Alt+N triggering is allowed right now (defaults to canTriggerNaturally) */
  canTriggerManually?: boolean;
  /** Optional condition that immediately cancels an active event (e.g. switching into night mode) */
  cancelIf?: boolean;
}

/**
 * Advances a rare nature event state by `dt` seconds and returns normalized progress `0..1`
 * when active, or `-1` when idle.
 */
export function stepRareTimedEvent(opts: StepRareTimedEventOptions): number {
  const {
    scene,
    state,
    dt,
    minIntervalSec,
    maxIntervalSec,
    minDurationSec,
    maxDurationSec,
    canTriggerNaturally,
    canTriggerManually = canTriggerNaturally,
    cancelIf = false,
  } = opts;

  const gen = getRareNatureGeneration(scene);
  if (state.generation !== gen) {
    state.generation = gen;
    state.active = false;
    state.elapsed = 0;
    state.wasManual = false;
    state.cooldownSec = minIntervalSec + Math.random() * Math.max(1, maxIntervalSec - minIntervalSec);
    state.seed = Math.random() * 1000;
  }

  const manualHit = consumeRareNatureTrigger(scene);

  if (cancelIf) {
    if (state.active) {
      state.active = false;
      state.elapsed = 0;
      state.wasManual = false;
      state.cooldownSec = minIntervalSec + Math.random() * Math.max(1, maxIntervalSec - minIntervalSec);
    }
    return -1;
  }

  if (manualHit && canTriggerManually) {
    state.active = true;
    state.elapsed = 0;
    state.duration = minDurationSec + Math.random() * Math.max(0.5, maxDurationSec - minDurationSec);
    state.seed = Math.random() * 1000;
    state.wasManual = true;
  }

  if (state.active) {
    state.elapsed += dt;
    if (state.elapsed >= state.duration) {
      state.active = false;
      state.elapsed = 0;
      state.wasManual = false;
      state.cooldownSec = minIntervalSec + Math.random() * Math.max(1, maxIntervalSec - minIntervalSec);
      return -1;
    }
    return Math.max(0, Math.min(1, state.elapsed / Math.max(0.1, state.duration)));
  }

  if (canTriggerNaturally) {
    state.cooldownSec -= dt;
    if (state.cooldownSec <= 0) {
      state.active = true;
      state.elapsed = 0;
      state.duration = minDurationSec + Math.random() * Math.max(0.5, maxDurationSec - minDurationSec);
      state.seed = Math.random() * 1000;
      state.wasManual = false;
      return 0;
    }
  }

  return -1;
}
