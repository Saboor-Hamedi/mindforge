/**
 * @file src/features/graph/utils/graphColorCache.ts
 * @description Zero-allocation RGB/RGBA CSS color string cache for the 60-120fps graph
 * node and edge render loops. Bit-packs 8-bit channels into a single integer key so hot
 * loops never allocate template strings per node per frame.
 */

const rgbCache = new Map<number, string>();
const MAX_CACHE_ENTRIES = 1024;

/**
 * Returns a cached `rgb(r,g,b)` CSS string for normalized 0..1 float RGB channels.
 */
export function getCachedRgb(r01: number, g01: number, b01: number): string {
  const r = Math.max(0, Math.min(255, Math.round(r01 * 255)));
  const g = Math.max(0, Math.min(255, Math.round(g01 * 255)));
  const b = Math.max(0, Math.min(255, Math.round(b01 * 255)));
  const key = (r << 16) | (g << 8) | b;
  let cached = rgbCache.get(key);
  if (cached !== undefined) return cached;
  if (rgbCache.size >= MAX_CACHE_ENTRIES) rgbCache.clear();
  cached = `rgb(${r},${g},${b})`;
  rgbCache.set(key, cached);
  return cached;
}

/**
 * Clears the color cache (for theme switches or unit tests).
 */
export function clearGraphColorCache(): void {
  rgbCache.clear();
}
