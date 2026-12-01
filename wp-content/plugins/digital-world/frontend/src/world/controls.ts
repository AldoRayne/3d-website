export type ControlMode = 'drag' | 'lock'

const STORAGE_KEY = 'dw-controls'

export const CONTROL_LABELS: Record<ControlMode, string> = {
  drag: 'Затиснута миша',
  lock: 'Захоплення курсора',
}

export function readControls(): ControlMode {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'lock' ? 'lock' : 'drag'
  } catch {
    return 'drag'
  }
}

export function saveControls(mode: ControlMode) {
  try {
    if (mode === 'drag') {
      window.localStorage.removeItem(STORAGE_KEY)
    } else {
      window.localStorage.setItem(STORAGE_KEY, mode)
    }
  } catch {
    return
  }
}
