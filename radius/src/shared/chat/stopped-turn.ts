export interface StoppedChatStatusNoticePayload {
  level: 'info'
  message: string
  display: 'status'
  presentation: 'stopped'
}

export function formatStoppedChatDuration(ms: number): string {
  if (ms < 1000) {
    const fractionalSeconds = Math.max(0.1, ms / 1000)
    return `${fractionalSeconds.toFixed(1).replace(/\.0$/, '')}s`
  }
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rem = seconds % 60
  if (minutes < 60) return rem ? `${minutes}m ${rem}s` : `${minutes}m`
  // Match the transcript's "Worked for" label: 1h 15m 3s, not 75m 3s.
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return [
    `${hours}h`,
    remainingMinutes ? `${remainingMinutes}m` : '',
    rem ? `${rem}s` : '',
  ].filter(Boolean).join(' ')
}

export function buildStoppedChatStatusMessage(durationMs?: number): string {
  return typeof durationMs === 'number' && Number.isFinite(durationMs)
    ? `You stopped after ${formatStoppedChatDuration(durationMs)}`
    : 'You stopped'
}

export function buildStoppedChatStatusNoticePayload(durationMs?: number): StoppedChatStatusNoticePayload {
  return {
    level: 'info',
    message: buildStoppedChatStatusMessage(durationMs),
    display: 'status',
    presentation: 'stopped',
  }
}

export function getStoppedChatStatusEventId(turnId: string): string {
  return `${turnId}:stopped-status`
}
