import { describe, it, expect } from 'vitest';
import * as path from 'path';

vi.mock('../src/config/config', () => ({
  getConfig: () => ({
    targetProjectPath: path.join(process.cwd(), 'test-project'),
    port: 3000,
    llm: { provider: 'deepseek', model: 'deepseek-v4-pro', maxTokens: 8192 },
    orchestrator: { maxCorrectionIterations: 3, toolCallTimeout: 30000 },
    security: { secretPatterns: [], maxFileSizeBytes: 1048576 },
  }),
}));

import { resolveAndValidatePath, SandboxViolationError } from '../src/security/sandbox';

describe('Sandbox', () => {
  it('should allow paths within target project', () => {
    const projectRoot = path.join(process.cwd(), 'test-project');
    const result = resolveAndValidatePath(path.join(projectRoot, 'src', 'index.ts'));
    expect(result).toContain('src');
  });

  it('should allow paths within assistant directory', () => {
    const result = resolveAndValidatePath(path.join(process.cwd(), 'src', 'index.ts'));
    expect(result).toContain('src');
  });

  it('should block paths outside allowed directories', () => {
    expect(() => {
      resolveAndValidatePath('C:\\Windows\\System32\\config');
    }).toThrow(SandboxViolationError);
  });

  it('should block relative path traversal', () => {
    expect(() => {
      resolveAndValidatePath('..\\..\\..\\Windows\\System32');
    }).toThrow(SandboxViolationError);
  });
});
