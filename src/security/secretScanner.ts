import { getConfig } from '../config/config';

export interface SecretMatch {
  pattern: string;
  line: number;
  matchedText: string;
}

export function scanForSecrets(content: string): SecretMatch[] {
  const config = getConfig();
  const matches: SecretMatch[] = [];
  const lines = content.split('\n');

  for (const patternStr of config.security.secretPatterns) {
    try {
      const regex = new RegExp(patternStr, 'gi');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let match: RegExpExecArray | null;
        regex.lastIndex = 0;
        while ((match = regex.exec(line)) !== null) {
          matches.push({
            pattern: patternStr,
            line: i + 1,
            matchedText: match[0],
          });
        }
      }
    } catch {
      // skip invalid regex patterns
    }
  }

  return matches;
}

export function redactSecrets(content: string): string {
  const config = getConfig();
  let result = content;

  for (const patternStr of config.security.secretPatterns) {
    try {
      const regex = new RegExp(patternStr, 'gi');
      result = result.replace(regex, '[REDACTED]');
    } catch {
      // skip invalid regex patterns
    }
  }

  return result;
}

export function containsSecrets(content: string): boolean {
  return scanForSecrets(content).length > 0;
}
