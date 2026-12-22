import { query } from '../db.ts'
import { AppError } from '../errors.ts'
import type { OfferResponse, TraceStepResponse } from '../lib/serializeOffer.ts'
import { listOffersByRun } from '../services/offerQueries.ts'

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed'

export interface RunTraceStep {
  seq: number
  tool: string
  result: string
  durationMs: number
  status: TraceStepResponse['status']
}

export interface AgentRunResponse {
  runId: string
  status: RunStatus
  error: string | null
  trace: RunTraceStep[]
  offers: OfferResponse[]
}

interface RunRow {
  id: string
  status: RunStatus
  error: string | null
}

interface RunTraceRow {
  seq: number
  tool: string
  result: string
  duration_ms: number | null
  status: TraceStepResponse['status']
}

export async function createRun(prompt: string): Promise<string> {
  const [row] = await query<{ id: string }>('insert into agent_runs (prompt) values ($1) returning id', [prompt])
  if (!row) throw new AppError('INTERNAL', 'Agent run could not be created')
  return row.id
}

export async function markRunRunning(runId: string): Promise<void> {
  await query("update agent_runs set status = 'running', started_at = now() where id = $1", [runId])
}

export async function markRunCompleted(runId: string): Promise<void> {
  await query("update agent_runs set status = 'completed', completed_at = now() where id = $1", [runId])
}

export async function markRunFailed(runId: string, error: string): Promise<void> {
  await query("update agent_runs set status = 'failed', error = $2, completed_at = now() where id = $1", [runId, error])
}

// Runs left queued or running by a previous process can never finish; startup clears them.
export async function markStaleRunsFailed(): Promise<number> {
  const rows = await query<{ id: string }>(
    `update agent_runs
        set status = 'failed', error = 'Run terhenti karena server restart', completed_at = now()
      where status in ('queued', 'running')
      returning id`,
  )
  return rows.length
}

export async function getRun(runId: string): Promise<AgentRunResponse> {
  const [run] = await query<RunRow>('select id, status, error from agent_runs where id = $1', [runId])
  if (!run) throw new AppError('NOT_FOUND', `Agent run ${runId} not found`)

  const traceRows = await query<RunTraceRow>(
    'select seq, tool, result, duration_ms, status from offer_trace_steps where run_id = $1 order by seq',
    [runId],
  )

  return {
    runId: run.id,
    status: run.status,
    error: run.error,
    trace: traceRows.map((row) => ({
      seq: row.seq,
      tool: row.tool,
      result: row.result,
      durationMs: row.duration_ms ?? 0,
      status: row.status,
    })),
    offers: await listOffersByRun(runId),
  }
}
