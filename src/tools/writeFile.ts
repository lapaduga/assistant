import * as fs from 'fs/promises';
import * as path from 'path';
import { resolveAndValidatePath } from '../security/sandbox';
import { WriteFileArgsSchema } from '../types';

export async function writeFileTool(args: Record<string, unknown>): Promise<string> {
  const parsed = WriteFileArgsSchema.parse(args);
  const filePath = resolveAndValidatePath(parsed.path);

  if (!parsed.overwrite) {
    try {
      await fs.access(filePath);
      return `Error: File already exists at "${parsed.path}". Use overwrite: true to replace.`;
    } catch {
      // file doesn't exist, which is fine
    }
  }

  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filePath, parsed.content, 'utf-8');

  return `File written successfully: ${parsed.path} (${Buffer.byteLength(parsed.content, 'utf-8')} bytes)`;
}
