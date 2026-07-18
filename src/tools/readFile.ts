import * as fs from 'fs/promises';
import { resolveAndValidatePath } from '../security/sandbox';
import { ReadFileArgsSchema } from '../types';

export async function readFileTool(args: Record<string, unknown>): Promise<string> {
  const parsed = ReadFileArgsSchema.parse(args);
  const filePath = resolveAndValidatePath(parsed.path);

  const stat = await fs.stat(filePath);
  if (stat.isDirectory()) {
    const entries = await fs.readdir(filePath, { withFileTypes: true });
    return entries.map((e) => `${e.isDirectory() ? '[DIR]' : '     '} ${e.name}`).join('\n');
  }

  const content = await fs.readFile(filePath, 'utf-8');
  const lines = content.split('\n');

  if (parsed.offset || parsed.limit) {
    const start = parsed.offset ? parsed.offset - 1 : 0;
    const end = parsed.limit ? start + parsed.limit : lines.length;
    return lines.slice(start, end).map((line, i) => `${String(start + i + 1).padStart(6)}: ${line}`).join('\n');
  }

  if (lines.length <= 80) {
    return lines.map((line, i) => `${String(i + 1).padStart(6)}: ${line}`).join('\n');
  }

  const sections: { label: string; line: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let label = '';

    const idMatch = line.match(/\bid="([^"]+)"/);
    if (idMatch && (line.includes('<section') || line.includes('<div') || line.includes('<nav'))) {
      label = idMatch[1];
    } else if (/^#{1,4}\s+/.test(line)) {
      label = line.replace(/^#{1,4}\s+/, '').trim();
    } else if (/<h[1-6]\b/.test(line)) {
      label = line.replace(/<[^>]+>/g, '').trim();
    } else if (/^\/\*/.test(line)) {
      label = line.replace(/^\/\*+\s*/, '').replace(/\s*\*+\/$/, '').trim();
    }

    if (label) sections.push({ label: label.slice(0, 60), line: i + 1 });
  }

  const toc = sections.length > 0
    ? sections.map((s) => `  Line ${String(s.line).padStart(4)}: ${s.label}`).join('\n')
    : `  (no sections found — file has ${lines.length} lines)`;

  const header = `File: ${filePath.split(/[/\\]/).pop()} (${lines.length} lines)\n\nTable of contents:\n${toc}`;
  const first80 = lines.slice(0, 80).map((line, i) => `${String(i + 1).padStart(6)}: ${line}`).join('\n');

  return `${header}\n\nFirst 80 lines:\n${first80}\n\nTo read a specific section, call readFile with offset and limit, e.g.: readFile("${parsed.path}", offset: 141, limit: 130)`;
}
