import { resolveAndValidatePath } from '../security/sandbox';
import { ListDirArgsSchema } from '../types';
import * as fs from 'fs/promises';
import * as path from 'path';

async function listDirectory(dirPath: string, recursive: boolean, prefix: string): Promise<string[]> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const lines: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const indent = prefix;

    if (entry.isDirectory()) {
      lines.push(`${indent}${entry.name}/`);
      if (recursive) {
        const subLines = await listDirectory(fullPath, recursive, prefix + '  ');
        lines.push(...subLines);
      }
    } else {
      lines.push(`${indent}${entry.name}`);
    }
  }

  return lines;
}

export async function listDirTool(args: Record<string, unknown>): Promise<string> {
  const parsed = ListDirArgsSchema.parse(args);
  const dirPath = resolveAndValidatePath(parsed.path);

  const stat = await fs.stat(dirPath);
  if (!stat.isDirectory()) {
    return `Error: "${parsed.path}" is not a directory`;
  }

  const lines = await listDirectory(dirPath, parsed.recursive ?? false, '');
  return lines.join('\n');
}
