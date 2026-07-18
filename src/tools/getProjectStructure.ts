import { getConfig } from '../config/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import ignore from 'ignore';

async function buildTree(
  dirPath: string,
  ig: ReturnType<typeof ignore>,
  prefix: string,
  isLast: boolean,
): Promise<string[]> {
  const lines: string[] = [];
  let entries: string[];

  try {
    entries = await fs.readdir(dirPath);
  } catch {
    return [];
  }

  const dirs: string[] = [];
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry);
    const relPath = path.relative(getConfig().targetProjectPath, fullPath);

    if (ig.ignores(relPath)) continue;

    let stat;
    try {
      stat = await fs.stat(fullPath);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      dirs.push(entry);
    } else {
      files.push(entry);
    }
  }

  const sorted = [...dirs.sort(), ...files.sort()];

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const isLastEntry = i === sorted.length - 1;
    const connector = isLastEntry ? '└── ' : '├── ';
    const isDir = dirs.includes(entry);
    const connectorNext = isLastEntry ? '    ' : '│   ';

    lines.push(`${prefix}${connector}${entry}${isDir ? '/' : ''}`);

    if (isDir) {
      const fullPath = path.join(dirPath, entry);
      const subLines = await buildTree(fullPath, ig, prefix + connectorNext, isLastEntry);
      lines.push(...subLines);
    }
  }

  return lines;
}

export async function getProjectStructureTool(args: Record<string, unknown>): Promise<string> {
  const config = getConfig();
  const projectPath = config.targetProjectPath;

  const ig = ignore();

  try {
    const gitignorePath = path.join(projectPath, '.gitignore');
    const gitignoreContent = await fs.readFile(gitignorePath, 'utf-8');
    ig.add(gitignoreContent);
  } catch {
    // no .gitignore, that's fine
  }

  const defaultIgnores = ['**/node_modules/**', '**/dist/**', '**/.git/**', '**/build/**'];
  defaultIgnores.forEach((p: string) => ig.add(p));

  const lines = [path.basename(projectPath) + '/'];
  const treeLines = await buildTree(projectPath, ig, '', true);
  lines.push(...treeLines);

  return lines.join('\n');
}
