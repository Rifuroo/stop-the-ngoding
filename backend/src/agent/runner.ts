import { InMemoryRunner, LlmAgent } from '@google/adk'
import { config } from '../config.ts'
import { buildAgentTools } from './tools.ts'
import { AGENT_INSTRUCTION } from './instructions.ts'
import { markRunCompleted, markRunFailed, markRunRunning } from '../services/agentRunStore.ts'

const APP_NAME = 'tanilink'
const USER_ID = 'koperasi'
const MAX_TOOL_STEPS = 12

export const RUN_TIMEOUT_MS = 60_000

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function timeoutMessage(timeoutMs: number): string {
  return `Run melewati batas waktu ${timeoutMs / 1000} detik`
}

// ADK's runner returns quietly once the abort signal fires, so the signal decides the outcome.
// Split out from runAgent so the timeout branch stays testable without a Gemini key.
export async function runWithTimeout(
  runId: string,
  stream: (abortSignal: AbortSignal) => AsyncIterable<unknown> | Promise<AsyncIterable<unknown>>,
  timeoutMs: number = RUN_TIMEOUT_MS,
): Promise<void> {
  await markRunRunning(runId)
  const abortSignal = AbortSignal.timeout(timeoutMs)
  try {
    for await (const event of await stream(abortSignal)) {
      // ADK yields provider failures as events, not rejections. Without this check the run
      // finishes with status completed and zero tool calls, so the UI shows no approval gate.
      const failure = event as { errorCode?: unknown; errorMessage?: unknown } | null
      if (failure?.errorCode || failure?.errorMessage) {
        throw new Error(
          `Gemini error ${String(failure.errorCode ?? '')}: ${String(failure.errorMessage ?? 'unknown error')}`,
        )
      }
    }
    if (abortSignal.aborted) {
      await markRunFailed(runId, timeoutMessage(timeoutMs))
      return
    }
    await markRunCompleted(runId)
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    await markRunFailed(runId, timedOut ? timeoutMessage(timeoutMs) : errorMessage(error))
  }
}

// Background worker for one run. Never throws: the route fires it with void, so a rejection
// would become an unhandled rejection and leave the row stuck in `running`.
export async function runAgent(prompt: string, runId: string): Promise<void> {
  if (!config.geminiApiKey) {
    await markRunFailed(runId, 'GEMINI_API_KEY tidak diset')
    return
  }

  let toolSteps = 0
  try {
    // Constructors sit inside the try so a bad model name fails the run instead of leaving it running.
    const agent = new LlmAgent({
      name: 'tanilink_offer_agent',
      model: config.geminiModel,
      instruction: AGENT_INSTRUCTION,
      tools: buildAgentTools(runId),
      beforeToolCallback: () => {
        toolSteps += 1
        if (toolSteps > MAX_TOOL_STEPS) throw new Error(`Batas ${MAX_TOOL_STEPS} langkah tool terlampaui`)
        return undefined
      },
    })
    const runner = new InMemoryRunner({ agent, appName: APP_NAME })

    await runWithTimeout(runId, async (abortSignal) => {
      const session = await runner.sessionService.createSession({
        appName: APP_NAME,
        userId: USER_ID,
        sessionId: runId,
      })
      return runner.runAsync({
        userId: USER_ID,
        sessionId: session.id,
        newMessage: { role: 'user', parts: [{ text: prompt }] },
        abortSignal,
      })
    })
  } catch (error) {
    await markRunFailed(runId, errorMessage(error))
  }
}
