// ============================================================================
// LIGHTWEIGHT AUDIO-TO-VISUAL SYNC BUS FOR DRY MAĞARA WATER DRIPS
// Carries ONLY a monotonic counter whenever the existing dry (zero-reverb)
// `magara_drip` audio channel triggers a drop — never alters audio output.
// ============================================================================

let dryDripEventCount = 0;

/** Called at the exact moment `magara_drip` plays a dry water droplet sound. */
export function notifyCaveDryDrip(): void {
  dryDripEventCount += 1;
}

/** Returns the current monotonic dry drip count for visual edge-triggering. */
export function getCaveDryDripCount(): number {
  return dryDripEventCount;
}
