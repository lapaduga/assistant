import fs from 'fs/promises';
import path from 'path';
import { getConfig } from '../config/config';
import { SearchCodeArgsSchema } from '../types';

const SKIP_DIRS = new Set(['.git', '.idea', 'node_modules', 'dist', 'build']);
const SKIP_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.zip', '.tar', '.gz',
  '.db', '.sqlite',
]);

async function* walkDir(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkDir(fullPath);
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (!SKIP_EXTS.has(ext)) {
        yield fullPath;
      }
    }
  }
}

export async function searchCodeTool(args: Record<string, unknown>): Promise<string> {
  const parsed = SearchCodeArgsSchema.parse(args);
  const config = getConfig();
  const projectPath = config.targetProjectPath;

  try {
    const rgArgs: string[] = ['-n', '--no-heading'];
    if (parsed.globPattern) {
      rgArgs.push('--glob', parsed.globPattern);
    }
    rgArgs.push(parsed.query, projectPath);

    const { execFile } = await import('child_process');
    const { promisify } = await import('util');
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync('rg', rgArgs, {
      maxBuffer: 1024 * 1024 * 5,
      timeout: 30000,
    });

    if (!stdout.trim()) {
      return `No results found for query: "${parsed.query}"`;
    }

    const lines = stdout.trim().split('\n');
    const limited = lines.slice(0, 100);
    const result = limited.join('\n');

    if (lines.length > 100) {
      return `${result}\n\n... and ${lines.length - 100} more results`;
    }

    return result;
  } catch {
    return await searchWithNode(parsed.query, parsed.globPattern, projectPath);
  }
}

async function searchWithNode(
  query: string,
  globPattern: string | undefined,
  projectPath: string,
): Promise<string> {
  const isRegex = query.includes('|') || query.includes('(') || query.includes('[');
  let pattern: RegExp;
  try {
    pattern = new RegExp(query, 'gi');
  } catch {
    pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  }

  const results: string[] = [];
  const maxResults = 100;

  for await (const filePath of walkDir(projectPath)) {
    if (results.length >= maxResults) break;

    if (globPattern) {
      const rel = path.relative(projectPath, filePath);
      const minimatch = await import('minimatch').then((m) => m.minimatch);
      if (!minimatch(rel, globPattern)) continue;
    }

    let content: string;
    try {
      content = await fs.readFile(filePath, 'utf-8');
    } catch {
      continue;
    }

    const lines = content.split('\n');
    const relPath = path.relative(projectPath, filePath);

    for (let i = 0; i < lines.length; i++) {
      if (results.length >= maxResults) break;
      pattern.lastIndex = 0;
      if (pattern.test(lines[i])) {
        results.push(`${relPath}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }

  if (results.length === 0) {
    return `No results found for query: "${query}"`;
  }

  const joined = results.join('\n');
  if (results.length >= maxResults) {
    return `${joined}\n\n... truncated at ${maxResults} results`;
  }
  return joined;
}
