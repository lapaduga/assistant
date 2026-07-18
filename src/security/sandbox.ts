import * as path from 'path';
import { getConfig } from '../config/config';

export class SandboxViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxViolationError';
  }
}

export function resolveAndValidatePath(targetPath: string): string {
  const config = getConfig();
  const targetRoot = path.resolve(config.targetProjectPath);
  const assistantRoot = path.resolve(process.cwd());

  if (path.isAbsolute(targetPath)) {
    const resolved = path.resolve(targetPath);
    if (resolved.startsWith(targetRoot + path.sep) || resolved === targetRoot ||
        resolved.startsWith(assistantRoot + path.sep) || resolved === assistantRoot) {
      return resolved;
    }
    throw new SandboxViolationError(
      `Path traversal blocked: "${resolved}" is outside allowed directories`,
    );
  }

  const inTarget = path.resolve(targetRoot, targetPath);
  if (inTarget.startsWith(targetRoot + path.sep) || inTarget === targetRoot) {
    return inTarget;
  }

  const inAssistant = path.resolve(assistantRoot, targetPath);
  if (inAssistant.startsWith(assistantRoot + path.sep) || inAssistant === assistantRoot) {
    return inAssistant;
  }

  throw new SandboxViolationError(
    `Path traversal blocked: "${targetPath}" is outside allowed directories`,
  );
}

export function isWithinTargetProject(filePath: string): boolean {
  const config = getConfig();
  const targetRoot = path.resolve(config.targetProjectPath);
  const resolved = path.resolve(filePath);
  return resolved.startsWith(targetRoot + path.sep) || resolved === targetRoot;
}

export function isWithinAssistantDir(filePath: string): boolean {
  const assistantRoot = path.resolve(process.cwd());
  const resolved = path.resolve(filePath);
  return resolved.startsWith(assistantRoot + path.sep) || resolved === assistantRoot;
}
