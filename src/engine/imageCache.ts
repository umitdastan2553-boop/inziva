import { CameraViewMode, FocusStyle, SittingVenue } from '../types/menzil';

type ImageLoadStatus = 'loading' | 'loaded' | 'error';

/**
 * Module-level global singleton image cache.
 * Guarantees that every asset URL is requested AT MOST ONCE for the entire
 * lifetime of the application (no duplicate new Image(), no cache-busting
 * query strings, no retry loops on error, and strict sequential loading).
 */
export const globalImageCache = new Map<string, HTMLImageElement>();
const imageLoadStatus = new Map<string, ImageLoadStatus>();
const imageSettleListeners = new Set<() => void>();

let pendingQueue: string[] = [];
let isLoadingActive = false;
let nextLoadTimerId: number | null = null;

/**
 * Subscribes to image cache settle events (loaded or failed).
 * Used by the opening SplashScreen to dismiss cleanly once the initial scene photo is decoded.
 */
export function subscribeImageCacheSettled(listener: () => void): () => void {
  imageSettleListeners.add(listener);
  return () => {
    imageSettleListeners.delete(listener);
  };
}

function notifyImageCacheSettled(): void {
  for (const listener of imageSettleListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber exceptions
    }
  }
}

/**
 * Strip cache-busting query params (?v=..., ?t=...) so every asset maps
 * to a single canonical path in the singleton cache.
 */
export function normalizeImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const qIndex = trimmed.indexOf('?');
  const clean = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed;
  if (!clean) return '';
  // Leave absolute external / data / blob URLs untouched
  if (/^(?:https?:|data:|blob:)/i.test(clean)) return clean;
  const base = import.meta.env.BASE_URL || '/';
  const stripped = clean.replace(/^(?:\.\/|\/)+/, '');
  return `${base}${stripped}`;
}

/**
 * O(1) synchronous lookup safe for 60 FPS requestAnimationFrame rendering.
 * Returns the HTMLImageElement only when fully decoded and valid.
 */
export function getCachedImage(rawUrl: string): HTMLImageElement | null {
  const url = normalizeImageUrl(rawUrl);
  if (imageLoadStatus.get(url) !== 'loaded') {
    return null;
  }
  const img = globalImageCache.get(url);
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  return img;
}

/**
 * Returns true if the URL has already been requested (loading, loaded, or permanently failed).
 */
export function hasRequestedImage(rawUrl: string): boolean {
  return imageLoadStatus.has(normalizeImageUrl(rawUrl));
}

/**
 * O(1) check indicating whether an image URL permanently failed to load (e.g. 404).
 * Allows renderers to show a safe procedural/secondary fallback without flickering during load.
 */
export function hasImageFailed(rawUrl: string): boolean {
  return imageLoadStatus.get(normalizeImageUrl(rawUrl)) === 'error';
}

const ASSET_BASE = import.meta.env.BASE_URL || '/';

export const COL_INZIVASI_BG_URL = `${ASSET_BASE}col-bg.jpg`;
export const DERGAH_3D_BG_URL = `${ASSET_BASE}dergah-3d-bg.jpg`;
export const MAGARA_1P_BG_URL = `${ASSET_BASE}magara-1p-bg.jpg`;
export const MAGARA_3P_BG_URL = `${ASSET_BASE}magara-bg.jpg`;

function scheduleNextPump(delayMs: number): void {
  if (isLoadingActive || nextLoadTimerId !== null || pendingQueue.length === 0) {
    return;
  }
  if (typeof window === 'undefined') return;
  nextLoadTimerId = window.setTimeout(() => {
    nextLoadTimerId = null;
    pumpSequentialQueue();
  }, delayMs);
}

function pumpSequentialQueue(): void {
  if (isLoadingActive || typeof Image === 'undefined') return;

  let nextUrl: string | undefined;
  while (pendingQueue.length > 0) {
    const candidate = pendingQueue.shift();
    if (candidate && !imageLoadStatus.has(candidate)) {
      nextUrl = candidate;
      break;
    }
  }

  if (!nextUrl) return;

  const url = nextUrl;
  isLoadingActive = true;
  imageLoadStatus.set(url, 'loading');

  const img = new Image();
  img.decoding = 'async';
  globalImageCache.set(url, img);

  let settled = false;
  const finish = (ok: boolean) => {
    if (settled) return;
    settled = true;
    img.onload = null;
    img.onerror = null;

    if (ok && img.naturalWidth > 0 && img.naturalHeight > 0) {
      imageLoadStatus.set(url, 'loaded');
    } else {
      // Mark failed permanently — NEVER retry the same URL to avoid 429 request storms
      imageLoadStatus.set(url, 'error');
    }

    notifyImageCacheSettled();

    isLoadingActive = false;
    if (pendingQueue.length > 0) {
      scheduleNextPump(45);
    }
  };

  img.onload = () => {
    // Ensure the bitmap is fully decoded in memory before exposing it to the 60 FPS canvas
    if (typeof img.decode === 'function') {
      img.decode().then(
        () => finish(true),
        () => finish(true)
      );
    } else {
      finish(true);
    }
  };
  img.onerror = () => finish(false);
  img.src = url;
}

/**
 * Canonical list of ALL photo & sprite layers used across all scenes and
 * both 1st-person & 3rd-person perspectives. Each URL is fetched AT MOST ONCE.
 */
export const ALL_SCENE_IMAGE_URLS: readonly string[] = [
  `${ASSET_BASE}agac-bg.jpg`,
  `${ASSET_BASE}dervis-agac.png`,
  MAGARA_3P_BG_URL,
  `${ASSET_BASE}yaprak.png`,
  MAGARA_1P_BG_URL,
  DERGAH_3D_BG_URL,
  `${ASSET_BASE}dervis-oturan.png`,
  `${ASSET_BASE}rahle-bg.jpg`,
  `${ASSET_BASE}sag-el.png`,
  `${ASSET_BASE}sol-el.png`,
  COL_INZIVASI_BG_URL,
];

/**
 * Enqueue images to load strictly ONE BY ONE (sequentially).
 * Any URL already loaded, loading, or failed is ignored forever.
 * When prioritizeFront is true, the requested unloaded URLs are placed at the
 * front of the queue while preserving any remaining background preload items behind them.
 */
export function preloadImagesSequentially(
  urls: string[],
  prioritizeFront = true
): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;

  const uniquePending: string[] = [];
  const seen = new Set<string>();

  for (const raw of urls) {
    const url = normalizeImageUrl(raw);
    if (!url || seen.has(url) || imageLoadStatus.has(url)) continue;
    seen.add(url);
    uniquePending.push(url);
  }

  if (prioritizeFront) {
    const remaining = pendingQueue.filter((u) => !seen.has(u) && !imageLoadStatus.has(u));
    pendingQueue = [...uniquePending, ...remaining];
  } else {
    for (const url of uniquePending) {
      if (!pendingQueue.includes(url)) {
        pendingQueue.push(url);
      }
    }
  }

  if (pendingQueue.length > 0) {
    scheduleNextPump(30);
  }
}

/**
 * Returns ONLY the image layers required by the currently active scene/venue.
 * Procedural scenes (Yürüyüş, 1st-person Ağaç Gölgesi) require zero external image files.
 */
export function getVenueImageUrls(
  focusStyle: FocusStyle,
  sittingVenue: SittingVenue,
  cameraViewMode: CameraViewMode
): string[] {
  if (focusStyle !== 'sitting') {
    return [];
  }

  if (sittingVenue === 'agac_golgesi') {
    return [`${ASSET_BASE}agac-bg.jpg`, `${ASSET_BASE}dervis-agac.png`];
  }

  if (sittingVenue === 'col_inzivasi') {
    return [COL_INZIVASI_BG_URL];
  }

  if (cameraViewMode === 'first_person') {
    if (sittingVenue === 'dergah_hucresi') {
      return [`${ASSET_BASE}rahle-bg.jpg`, `${ASSET_BASE}sag-el.png`, `${ASSET_BASE}sol-el.png`];
    }
    if (sittingVenue === 'magara') {
      return [MAGARA_1P_BG_URL, `${ASSET_BASE}sol-el.png`];
    }
    return [];
  }

  // Third-person sitting venues (2.5D layered photo scenes)
  switch (sittingVenue) {
    case 'dergah_hucresi':
      return [DERGAH_3D_BG_URL, `${ASSET_BASE}dervis-oturan.png`];
    case 'magara':
      return [MAGARA_3P_BG_URL, `${ASSET_BASE}dervis-agac.png`, `${ASSET_BASE}yaprak.png`];
    default:
      return [];
  }
}

/**
 * Returns required image URLs for a SceneViewKey used by SteppeCanvasEngine.
 */
export function getSceneViewImageUrls(viewKey: string): string[] {
  switch (viewKey) {
    case 'dergah_first_person':
      return [`${ASSET_BASE}rahle-bg.jpg`, `${ASSET_BASE}sag-el.png`, `${ASSET_BASE}sol-el.png`];
    case 'magara_first_person':
      return [MAGARA_1P_BG_URL, `${ASSET_BASE}sol-el.png`];
    case 'dergah_hucresi':
      return [DERGAH_3D_BG_URL, `${ASSET_BASE}dervis-oturan.png`];
    case 'magara':
      return [MAGARA_3P_BG_URL, `${ASSET_BASE}dervis-agac.png`, `${ASSET_BASE}yaprak.png`];
    case 'agac_golgesi':
      return [`${ASSET_BASE}agac-bg.jpg`, `${ASSET_BASE}dervis-agac.png`];
    case 'col_inzivasi':
      return [COL_INZIVASI_BG_URL];
    default:
      return [];
  }
}

/**
 * Returns true when a scene's primary background photo is settled (loaded, fallback loaded,
 * or failed so procedural fallback renders immediately) and all secondary sprites have settled.
 */
export function areSceneImagesReady(urls: string[]): boolean {
  if (urls.length === 0) return true;
  const primaryBg = getCachedImage(urls[0]);
  if (!primaryBg) return false;
  for (let i = 1; i < urls.length; i++) {
    const status = imageLoadStatus.get(normalizeImageUrl(urls[i]));
    if (status !== 'loaded' && status !== 'error') {
      return false;
    }
  }
  return true;
}

/**
 * Prioritizes the active venue's unloaded images at the front of the sequential
 * preload queue AND ensures all other scenes & 1P/3P backgrounds are preloaded
 * ONCE in the background (strictly one-by-one, zero duplicate requests).
 */
export function ensureVenueImages(
  focusStyle: FocusStyle,
  sittingVenue: SittingVenue,
  cameraViewMode: CameraViewMode
): void {
  const activeUrls = getVenueImageUrls(focusStyle, sittingVenue, cameraViewMode);
  preloadImagesSequentially([...activeUrls, ...ALL_SCENE_IMAGE_URLS], true);
}
