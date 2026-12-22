import { z } from 'zod'

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  SUPABASE_DB_URL: z.string().min(1),
  TEST_SUPABASE_DB_URL: z.string().min(1).optional(),
  GEMINI_API_KEY: z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined)),
  GEMINI_MODEL: z.string().min(1).default('gemini-flash-latest'),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  const failingKeys = parsed.error.issues.map((issue) => issue.path.join('.') || 'env').join(', ')
  throw new Error(`Invalid backend environment. Failing keys: ${failingKeys}`)
}

export const config = {
  port: parsed.data.PORT,
  corsOrigin: parsed.data.CORS_ORIGIN,
  databaseUrl: parsed.data.SUPABASE_DB_URL,
  testDatabaseUrl: parsed.data.TEST_SUPABASE_DB_URL,
  geminiApiKey: parsed.data.GEMINI_API_KEY,
  geminiModel: parsed.data.GEMINI_MODEL,
}
