import * as fs from 'fs';
import * as path from 'path';

export interface AuditEntry {
  timestamp: string;
  sessionId: string;
  agent: string;
  action: string;
  details: Record<string, unknown>;
  result?: string;
  error?: string;
}

const LOGS_DIR = path.join(process.cwd(), 'logs');

function ensureLogsDir(): void {
  if (!fs.existsSync(LOGS_DIR)) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
  }
}

function getLogFilePath(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  return path.join(LOGS_DIR, `audit-${dateStr}.jsonl`);
}

export function writeAuditLog(entry: AuditEntry): void {
  ensureLogsDir();
  const logFile = getLogFilePath();
  const line = JSON.stringify(entry) + '\n';
  fs.appendFileSync(logFile, line, 'utf-8');
}

export function createAuditEntry(
  sessionId: string,
  agent: string,
  action: string,
  details: Record<string, unknown>,
  result?: string,
  error?: string,
): AuditEntry {
  return {
    timestamp: new Date().toISOString(),
    sessionId,
    agent,
    action,
    details,
    result,
    error,
  };
}
