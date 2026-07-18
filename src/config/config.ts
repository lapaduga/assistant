import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';

const ConfigSchema = z.object({
  targetProjectPath: z.string(),
  port: z.number().min(1).max(65535).default(3000),
  llm: z.object({
    provider: z.enum(['deepseek']).default('deepseek'),
    model: z.string().default('deepseek-v4-pro'),
    maxTokens: z.number().default(8192),
  }),
  orchestrator: z.object({
    maxCorrectionIterations: z.number().default(3),
    toolCallTimeout: z.number().default(30000),
  }),
  security: z.object({
    secretPatterns: z.array(z.string()).default([]),
    maxFileSizeBytes: z.number().default(1048576),
  }),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

let _config: AppConfig | null = null;

export function loadConfig(configPath?: string): AppConfig {
  if (_config) return _config;

  const resolvedPath = configPath ?? path.join(process.cwd(), 'config.json');
  const raw = fs.readFileSync(resolvedPath, 'utf-8');
  const parsed = JSON.parse(raw);
  _config = ConfigSchema.parse(parsed);

  if (!fs.existsSync(_config.targetProjectPath)) {
    throw new Error(`Target project path does not exist: ${_config.targetProjectPath}`);
  }

  return _config;
}

export function getConfig(): AppConfig {
  if (!_config) {
    return loadConfig();
  }
  return _config;
}
