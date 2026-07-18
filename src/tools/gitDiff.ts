import { execFile } from 'child_process';
import { promisify } from 'util';
import { getConfig } from '../config/config';
import { GitDiffArgsSchema } from '../types';

const execFileAsync = promisify(execFile);

export async function gitDiffTool(args: Record<string, unknown>): Promise<string> {
  const parsed = GitDiffArgsSchema.parse(args);
  const config = getConfig();
  const projectPath = config.targetProjectPath;

  try {
    const gitArgs = ['diff'];
    if (parsed.ref) {
      gitArgs.push(parsed.ref);
    } else {
      gitArgs.push('HEAD');
    }

    const { stdout } = await execFileAsync('git', gitArgs, {
      cwd: projectPath,
      maxBuffer: 1024 * 1024 * 5,
      timeout: 30000,
    });

    if (!stdout.trim()) {
      return 'No changes detected.';
    }

    return stdout.trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `Git diff error: ${msg}`;
  }
}
