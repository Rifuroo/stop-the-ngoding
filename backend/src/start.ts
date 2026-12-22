import { config } from './config.ts'
import { buildServer } from './server.ts'
import { markStaleRunsFailed } from './services/agentRunStore.ts'

// Runs left queued/running by a dead process would poll forever in the frontend.
const server = buildServer()

const clearedRuns = await markStaleRunsFailed()
if (clearedRuns > 0) server.log.warn(`Marked ${clearedRuns} stale agent run(s) as failed`)

await server.listen({ port: config.port, host: '0.0.0.0' })
