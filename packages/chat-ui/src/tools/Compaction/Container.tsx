import * as React from 'react'
import { Layers } from 'lucide-react'

import type { ToolItem } from '@inspector/chat-core'
import { shimmerTextStyles } from '../../styles/shimmerStyles'
import { useToolHostContext } from '../ToolHostContext'

function formatTokenCount(value: number): string {
  // Round before picking the unit: 999,600 is "1M", not "1000K".
  if (value >= 1_000 && Math.round(value / 1_000) < 1_000) return `${Math.round(value / 1_000)}K`
  if (value >= 1_000) return `${Math.round(value / 100_000) / 10}M`
  return String(value)
}

/**
 * Full-width compaction divider, matching the transcript's model-change event
 * row (lines on both sides, centered icon + label).
 */
export const CompactionDivider: React.FC<{
  state: 'active' | 'failed' | 'completed'
  title: string
  detail: string
}> = ({ state, title, detail }) => {
  const active = state === 'active'
  return (
    <div
      data-streaming-style-part="compaction-tool-divider"
      data-state={state}
      className="flex w-full items-center gap-3 py-1 text-[13px] leading-none text-neutral-500 dark:text-neutral-400"
    >
      <div data-streaming-style-part="compaction-tool-line" className="h-px min-w-0 flex-1 bg-neutral-200 dark:bg-neutral-800" />
      {/* Unlike the short model-change label this can carry a long error detail — let it shrink and truncate. */}
      <div data-streaming-style-part="compaction-tool-label" className="flex min-w-0 items-center gap-1.5">
        <Layers className="size-4 shrink-0 text-current" strokeWidth={1.75} aria-hidden="true" />
        <span
          className={`min-w-0 truncate${active ? ' shimmer-text' : ''}`}
          style={active ? shimmerTextStyles : undefined}
        >
          {title}: {detail}
        </span>
      </div>
      <div data-streaming-style-part="compaction-tool-line" className="h-px min-w-0 flex-1 bg-neutral-200 dark:bg-neutral-800" />
    </div>
  )
}

/**
 * The pre-event gap of a user-initiated /compact turn: the compaction row
 * hasn't streamed in yet (session may still be respawning on a resumed
 * conversation), but the turn can only compact — show the same divider the
 * real row will replace, not the "Thinking" planning shimmer.
 */
export const PendingCompactionDivider: React.FC = () => (
  <CompactionDivider state="active" title="Compacting context" detail="summarizing earlier conversation" />
)

export const CompactionTool: React.FC<{ item: ToolItem; payload: any }> = ({ item, payload }) => {
  const { isGlobalStreaming } = useToolHostContext()
  const active = (item.status === 'started' || item.status === 'streaming') && isGlobalStreaming

  const result = payload && typeof payload === 'object' ? payload.result : undefined
  const success = result && typeof result === 'object' ? result.success : undefined
  const error = result && typeof result === 'object' ? result.error : undefined
  const tokensBefore = success && typeof success === 'object' && typeof success.tokensBefore === 'number'
    ? success.tokensBefore
    : undefined

  const failed = item.status === 'cancelled' || (Boolean(error) && !success)
    || ((item.status === 'started' || item.status === 'streaming') && !isGlobalStreaming)
  const title = active
    ? 'Compacting context'
    : failed
      ? 'Context compaction failed'
      : 'Compacted context'
  const detail = active
    ? 'summarizing earlier conversation'
    : failed
      ? (typeof error === 'string' && error.trim() ? error.trim() : 'compaction failed')
      : tokensBefore !== undefined
        ? `summarized ~${formatTokenCount(tokensBefore)} tokens of earlier conversation`
        : 'summarized earlier conversation'

  return <CompactionDivider state={active ? 'active' : failed ? 'failed' : 'completed'} title={title} detail={detail} />
}
