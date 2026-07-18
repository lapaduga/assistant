import * as fs from 'fs/promises';
import * as path from 'path';
import { resolveAndValidatePath } from '../security/sandbox';
import { EditFileArgsSchema } from '../types';

export async function editFileTool(args: Record<string, unknown>): Promise<string> {
  const parsed = EditFileArgsSchema.parse(args);
  const filePath = resolveAndValidatePath(parsed.path);

  const content = await fs.readFile(filePath, 'utf-8');

  if (!parsed.oldString || parsed.oldString.trim().length < 5) {
    return `Error: oldString is too short or empty. Provide a meaningful block of text to replace (minimum 5 characters).`;
  }

  if (!content.includes(parsed.oldString)) {
    const lines = content.split('\n');
    const snippet = buildClosestSnippet(lines, parsed.oldString);
    return `Error: oldString not found in "${parsed.path}".\n\nClosest content in file:\n${snippet}\n\nUse EXACTLY this text as oldString (copy verbatim, character for character).`;
  }

  const count = content.split(parsed.oldString).length - 1;
  if (count > 1) {
    return `Error: Found ${count} occurrences of oldString in "${parsed.path}". Provide more context to make the match unique.`;
  }

  const newContent = content.replace(parsed.oldString, parsed.newString);
  await fs.writeFile(filePath, newContent, 'utf-8');

  return `File edited successfully: ${parsed.path}`;
}

function buildClosestSnippet(lines: string[], oldString: string): string {
  const oldLines = oldString.split('\n');
  const firstWord = oldLines[0]?.trim().split(/\s+/)[0]?.toLowerCase() || '';

  if (firstWord) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(firstWord)) {
        const start = Math.max(0, i - 2);
        const end = Math.min(lines.length, i + oldLines.length + 5);
        return lines.slice(start, end).map((l, idx) => `${start + idx + 1}: ${l}`).join('\n');
      }
    }
  }

  const totalLines = lines.length;
  const maxShow = Math.min(totalLines, 60);
  const start = Math.max(0, Math.floor(totalLines / 2) - Math.floor(maxShow / 2));
  return lines.slice(start, start + maxShow).map((l, idx) => `${start + idx + 1}: ${l}`).join('\n');
}
