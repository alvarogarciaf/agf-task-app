"use client"

import { IMAGE_CACHE_NAME, clearMemoryImageCache } from "@/lib/image-cache"

export const LOW_SPACE_RATIO_THRESHOLD = 0.85
export const LOW_SPACE_REMAINING_BYTES = 50 * 1024 * 1024

export interface StorageHealthStatus {
  supported: boolean
  persisted: boolean
  usageBytes: number | null
  quotaBytes: number | null
  usageRatio: number | null
  remainingBytes: number | null
  isLowSpace: boolean
  isStandalonePwa: boolean
  imageCacheCount: number | null
}

/**
 * Returns true if the app is currently running as an installed standalone PWA.
 */
export function isStandalonePwa(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false
  }
  try {
    const matchesStandalone =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches
    const iosStandalone = Boolean(
      (navigator as Navigator & { standalone?: boolean }).standalone
    )
    return Boolean(matchesStandalone || iosStandalone)
  } catch {
    return false
  }
}

/**
 * Requests persistent browser storage so the origin is protected from best-effort eviction.
 */
export async function requestPersistentStorage(): Promise<{
  supported: boolean
  persisted: boolean
}> {
  if (typeof navigator === "undefined") {
    return { supported: false, persisted: false }
  }
  const storage = navigator.storage
  if (!storage || typeof storage.persist !== "function") {
    return { supported: false, persisted: false }
  }

  try {
    if (typeof storage.persisted === "function") {
      const alreadyPersisted = await storage.persisted()
      if (alreadyPersisted) {
        return { supported: true, persisted: true }
      }
    }
    const persisted = await storage.persist()
    return { supported: true, persisted: Boolean(persisted) }
  } catch {
    return { supported: true, persisted: false }
  }
}

/**
 * Inspects persistent storage status, storage quota/usage estimates, and image cache count.
 */
export async function getStorageHealth(): Promise<StorageHealthStatus> {
  const standalone = isStandalonePwa()

  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      supported: false,
      persisted: false,
      usageBytes: null,
      quotaBytes: null,
      usageRatio: null,
      remainingBytes: null,
      isLowSpace: false,
      isStandalonePwa: standalone,
      imageCacheCount: null,
    }
  }

  const storage = navigator.storage
  const supported = Boolean(
    storage &&
      typeof storage.persist === "function" &&
      typeof storage.persisted === "function"
  )

  let persisted = false
  if (storage && typeof storage.persisted === "function") {
    try {
      persisted = await storage.persisted()
    } catch {
      persisted = false
    }
  }

  let usageBytes: number | null = null
  let quotaBytes: number | null = null
  if (storage && typeof storage.estimate === "function") {
    try {
      const estimate = await storage.estimate()
      if (typeof estimate.usage === "number" && Number.isFinite(estimate.usage)) {
        usageBytes = estimate.usage
      }
      if (typeof estimate.quota === "number" && Number.isFinite(estimate.quota)) {
        quotaBytes = estimate.quota
      }
    } catch {
      // Estimate unavailable
    }
  }

  const usageRatio =
    usageBytes !== null && quotaBytes !== null && quotaBytes > 0
      ? usageBytes / quotaBytes
      : null
  const remainingBytes =
    usageBytes !== null && quotaBytes !== null
      ? Math.max(0, quotaBytes - usageBytes)
      : null
  const isLowSpace = Boolean(
    (usageRatio !== null && usageRatio >= LOW_SPACE_RATIO_THRESHOLD) ||
      (remainingBytes !== null &&
        quotaBytes !== null &&
        quotaBytes > 0 &&
        remainingBytes < LOW_SPACE_REMAINING_BYTES)
  )

  let imageCacheCount: number | null = null
  if ("caches" in window) {
    try {
      const hasCache = await window.caches.has(IMAGE_CACHE_NAME)
      if (hasCache) {
        const cache = await window.caches.open(IMAGE_CACHE_NAME)
        const keys = await cache.keys()
        imageCacheCount = keys.length
      } else {
        imageCacheCount = 0
      }
    } catch {
      imageCacheCount = null
    }
  }

  return {
    supported,
    persisted,
    usageBytes,
    quotaBytes,
    usageRatio,
    remainingBytes,
    isLowSpace,
    isStandalonePwa: standalone,
    imageCacheCount,
  }
}

/**
 * Deletes the cached project images from CacheStorage and memory without touching IndexedDB or auth state.
 */
export async function clearImageCache(): Promise<boolean> {
  clearMemoryImageCache()
  if (typeof window === "undefined" || !("caches" in window)) {
    return false
  }
  try {
    await window.caches.delete(IMAGE_CACHE_NAME)
    return true
  } catch {
    return false
  }
}

/**
 * Formats a byte count into a human-readable string (e.g. "12.4 MB").
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  )
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`
}
