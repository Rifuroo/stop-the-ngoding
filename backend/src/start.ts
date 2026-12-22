import { config } from './config.ts'
import { buildServer } from './server.ts'

const server = buildServer()

await server.listen({ port: config.port, host: '0.0.0.0' })
