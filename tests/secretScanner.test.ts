import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/config/config', () => ({
  getConfig: () => ({
    targetProjectPath: '/tmp/test',
    security: {
      secretPatterns: [
        '(api[_-]?key|apikey)\\s*[:=]\\s*[\'"][^\'"]+[\'"]',
        '(password|passwd|pwd)\\s*[:=]\\s*[\'"][^\'"]+[\'"]',
        '(token|secret|auth)\\s*[:=]\\s*[\'"][^\'"]+[\'"]',
      ],
      maxFileSizeBytes: 1048576,
    },
  }),
}));

import { scanForSecrets, redactSecrets, containsSecrets } from '../src/security/secretScanner';

describe('Secret Scanner', () => {
  it('should detect API keys', () => {
    const content = 'const apiKey = "sk-abc123def456";';
    const matches = scanForSecrets(content);
    expect(matches.length).toBeGreaterThan(0);
  });

  it('should detect passwords', () => {
    const content = 'password = "supersecret123";';
    const matches = scanForSecrets(content);
    expect(matches.length).toBeGreaterThan(0);
  });

  it('should detect tokens', () => {
    const content = 'const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";';
    const matches = scanForSecrets(content);
    expect(matches.length).toBeGreaterThan(0);
  });

  it('should return empty for clean content', () => {
    const content = 'const x = 42;\nconst y = "hello world";';
    const matches = scanForSecrets(content);
    expect(matches.length).toBe(0);
  });

  it('should redact secrets', () => {
    const content = 'apiKey = "sk-secret123";';
    const redacted = redactSecrets(content);
    expect(redacted).not.toContain('sk-secret123');
    expect(redacted).toContain('[REDACTED]');
  });

  it('should correctly identify secret presence', () => {
    expect(containsSecrets('apiKey = "test123"')).toBe(true);
    expect(containsSecrets('const x = 42')).toBe(false);
  });
});
