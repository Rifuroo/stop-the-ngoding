import { InMemoryRunner, LlmAgent } from '@google/adk'
import { config } from '../config.ts'
import { buildAgentTools } from './tools.ts'
import { AGENT_INSTRUCTION } from './instructions.ts'
import { markRunCompleted, markRunFailed, markRunRunning } from '../services/agentRunStore.ts'

const APP_NAME = 'tanilink'
const USER_ID = 'koperasi'
const RUN_TIMEOUT_MS = 60_000
const MAX_TOOL_STEPS = 12

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Background worker for one run. Never throws: the route fires it with void, so a rejection
// would become an unhandled rejection and leave the row stuck in `running`.
export async function runAgent(prompt: string, runId: string): Promise<void> {
  if (!config.geminiApiKey) {
    await markRunFailed(runId, 'GEMINI_API_KEY tidak diset')
    return
  }

  await markRunRunning(runId)

  let toolSteps = 0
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
  try {
    const session = await runner.sessionService.createSession({ appName: APP_NAME, userId: USER_ID })
    // Consume every event; tool calls do the work and write their own trace rows.
    for await (const _event of runner.runAsync({
      userId: USER_ID,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: prompt }] },
      abortSignal: AbortSignal.timeout(RUN_TIMEOUT_MS),
    })) {
      // no-op
    }
    await markRunCompleted(runId)
  } catch (error) {
    const message =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? `Run melewati batas waktu ${RUN_TIMEOUT_MS / 1000} detik`
        : errorMessage(error)
    await markRunFailed(runId, message)
  }
}
