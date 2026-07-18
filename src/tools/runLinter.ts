import { execFile } from 'child_process';
import { promisify } from 'util';
import { resolveAndValidatePath } from '../security/sandbox';
import { RunLinterArgsSchema } from '../types';
import * as path from 'path';

const execFileAsync = promisify(execFile);

export async function runLinterTool(args: Record<string, unknown>): Promise<string> {
  const parsed = RunLinterArgsSchema.parse(args);
  const filePath = resolveAndValidatePath(parsed.filePath);
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.ts' || ext === '.tsx') {
      const { stdout, stderr } = await execFileAsync('npx', ['tsc', '--noEmit', '--pretty', filePath], {
        timeout: 60000,
        maxBuffer: 1024 * 1024,
      });
      return stdout || stderr || 'No issues found';
    }

    if (ext === '.js' || ext === '.jsx') {
      const { stdout, stderr } = await execFileAsync('npx', ['eslint', filePath], {
        timeout: 60000,
        maxBuffer: 1024 * 1024,
      });
      return stdout || stderr || 'No issues found';
    }

    if (ext === '.py') {
      const { stdout, stderr } = await execFileAsync('python', ['-m', 'py_compile', filePath], {
        timeout: 30000,
      });
      return stdout || stderr || 'No syntax issues found';
    }

    return `No linter configured for file type: ${ext}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `Linter output: ${msg}`;
  }
}
