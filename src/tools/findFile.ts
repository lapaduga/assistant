import fs from 'fs/promises';
import path from 'path';
import { getConfig } from '../config/config';
import { FindFileArgsSchema } from '../types';

const SKIP_DIRS = new Set(['.git', '.idea', 'node_modules', 'dist', 'build']);

async function findFiles(
  dir: string,
  pattern: RegExp,
  maxResults: number,
  results: string[],
  projectPath: string,
): Promise<void> {
  if (results.length >= maxResults) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (results.length >= maxResults) return;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await findFiles(fullPath, pattern, maxResults, results, projectPath);
    } else if (pattern.test(entry.name)) {
      results.push(path.relative(projectPath, fullPath).replace(/\\/g, '/'));
    }
  }
}

export async function findFileTool(args: Record<string, unknown>): Promise<string> {
  const parsed = FindFileArgsSchema.parse(args);
  const config = getConfig();
  const projectPath = config.targetProjectPath;

  let pattern: RegExp;
  try {
    pattern = new RegExp(parsed.pattern, 'i');
  } catch {
    pattern = new RegExp(parsed.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }

  const results: string[] = [];
  await findFiles(projectPath, pattern, 30, results, projectPath);

  if (results.length === 0) {
    return `No files found matching pattern: "${parsed.pattern}"`;
  }

  return `Found ${results.length} file(s):\n${results.join('\n')}`;
}
