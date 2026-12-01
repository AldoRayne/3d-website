export type Quality = 'auto' | 'high' | 'medium' | 'low'
export type Tier = Exclude<Quality, 'auto'>

export interface QualityProfile {
  tier: Tier
  shadows: boolean
  shadowSize: number
  shadowReach: number
  maxRatio: number
  antialias: boolean
  clouds: boolean
  idleFps: number
  maxFps: number
}

export const QUALITY_LABELS: Record<Quality, string> = {
  auto: 'Авто',
  high: 'Висока',
  medium: 'Середня',
  low: 'Низька',
}

const STORAGE_KEY = 'dw-quality'
const QUALITIES: Quality[] = ['auto', 'high', 'medium', 'low']

export function readQuality(): Quality {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY) as Quality | null
    return value && QUALITIES.includes(value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

export function saveQuality(quality: Quality) {
  try {
    if (quality === 'auto') {
      window.localStorage.removeItem(STORAGE_KEY)
    } else {
      window.localStorage.setItem(STORAGE_KEY, quality)
    }
  } catch {
    return
  }
}

export function isLowPowerDevice() {
  return window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600
}

function guessTier(): Tier {
  const cores = navigator.hardwareConcurrency || 4
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  if (isLowPowerDevice()) {
    return cores <= 4 || memory <= 2 ? 'low' : 'medium'
  }
  return cores <= 4 || memory <= 4 ? 'medium' : 'high'
}

export function resolveTier(quality: Quality): Tier {
  return quality === 'auto' ? guessTier() : quality
}

export function qualityProfile(tier: Tier, quality: Quality): QualityProfile {
  const dpr = window.devicePixelRatio || 1
  const autoMobile = quality === 'auto' && isLowPowerDevice()
  switch (tier) {
    case 'high':
      return {
        tier,
        shadows: !autoMobile,
        shadowSize: 2048,
        shadowReach: 26,
        maxRatio: Math.min(dpr, 2),
        antialias: dpr < 2,
        clouds: true,
        idleFps: 20,
        maxFps: 0,
      }
    case 'medium':
      return {
        tier,
        shadows: !autoMobile,
        shadowSize: 1024,
        shadowReach: 20,
        maxRatio: Math.min(dpr, autoMobile ? 2 : 1.5),
        antialias: dpr < 1.5,
        clouds: true,
        idleFps: 15,
        maxFps: 0,
      }
    case 'low':
      return {
        tier,
        shadows: false,
        shadowSize: 1024,
        shadowReach: 20,
        maxRatio: Math.min(dpr, 1),
        antialias: false,
        clouds: false,
        idleFps: 10,
        maxFps: 30,
      }
  }
}

export const CAPPED_FPS = 30

export function lowerTier(tier: Tier): Tier | null {
  return tier === 'high' ? 'medium' : tier === 'medium' ? 'low' : null
}
