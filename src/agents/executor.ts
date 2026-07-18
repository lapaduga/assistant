import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { ToolRegistry } from '../tools/registry';
import type { Plan, PlanStep, ToolResult, ChatMessage, CorrectionPrompt } from '../types';
import { getConfig } from '../config/config';

export interface ToolEvent {
  type: 'tool_call_start' | 'tool_call_complete';
  tool: string;
  args?: Record<string, unknown>;
  result?: string;
  isError?: boolean;
  stepId?: string;
}

export type ToolEventHandler = (event: ToolEvent) => void;

export class Executor {
  private systemPrompt: string;
  private llm: ILLMProvider;
  private tools: ToolRegistry;
  private targetProjectPath: string;
  private toolEventHandlers: ToolEventHandler[] = [];

  constructor(llm: ILLMProvider, tools: ToolRegistry) {
    this.llm = llm;
    this.tools = tools;
    this.systemPrompt = '';
    this.targetProjectPath = '';
  }

  async init(): Promise<void> {
    const config = getConfig();
    this.targetProjectPath = path.resolve(config.targetProjectPath);
    const promptPath = path.join(process.cwd(), 'prompts', 'executor.txt');
    let prompt = await fs.readFile(promptPath, 'utf-8');
    prompt = prompt.replace(/\{\{TARGET_PATH\}\}/g, this.targetProjectPath);
    this.systemPrompt = prompt;
  }

  onToolEvent(handler: ToolEventHandler): void {
    this.toolEventHandlers.push(handler);
  }

  private emitToolEvent(event: ToolEvent): void {
    for (const handler of this.toolEventHandlers) {
      handler(event);
    }
  }

  async execute(plan: Plan): Promise<ToolResult[]> {
    const results: ToolResult[] = [];

    for (const step of plan.steps) {
      this.enrichStepFromContext(step, results);
      const result = await this.executeStep(step, results);
      results.push(result);
    }

    return results;
  }

  private enrichStepFromContext(step: PlanStep, results: ToolResult[]): void {
    const pathKeys = ['path', 'filePath'];
    const placeholderRegex = /\{[^}]+\}|<[^>]+>|\[[^\]]+\]/;

    for (const key of pathKeys) {
      const val = step.args[key];
      if (typeof val !== 'string' || !val) continue;

      const isPlaceholder = placeholderRegex.test(val) || val.includes('путь') || val.includes('path from') || val.includes('step-');

      if (isPlaceholder || val.includes('index.tpl') || val.includes('index.html')) {
        for (const r of results) {
          if (r.isError) continue;

          const findMatch = r.result.match(/^Found \d+ file\(s\):\n((?:.+\n)+)/m);
          if (findMatch) {
            const files = findMatch[1].trim().split('\n').map((f) => f.trim());
            const best = files.find((f) => {
              const base = path.basename(f, path.extname(f)).toLowerCase();
              return base === 'base' || base === 'main' || base === 'index';
            }) || files.find((f) => !f.includes('wrapper') && !f.includes('partial') && !f.includes('requisites'));
            if (best) {
              step.args[key] = best;
              return;
            }
          }

          const searchMatch = r.result.match(/^(.+?):\d+:/m);
          if (searchMatch) {
            const foundFile = searchMatch[1].trim();
            if (/\.(tpl|html|scss|js|css|ts)$/.test(foundFile)) {
              step.args[key] = foundFile;
              return;
            }
          }

          const autoMatch = r.result.match(/\[auto-corrected path: .+? → (.+?)\]/);
          if (autoMatch) {
            step.args[key] = autoMatch[1];
            return;
          }
        }
      }
    }
  }

  private isValidFilePath(filePath: string): boolean {
    if (!filePath || filePath.length > 200) return false;
    if (filePath.includes('N/A') || filePath.includes('н/д')) return false;
    if (/^(overall|entire|whole|full|default|general|misc|unknown|approach|executor|method)/i.test(filePath)) return false;
    if (/\s{2,}/.test(filePath)) return false;
    const invalidExts = ['.txt', '.md', '.json', '.xml', '.yaml', '.yml'];
    const ext = path.extname(filePath).toLowerCase();
    if (invalidExts.includes(ext) && !filePath.includes('/')) return false;
    return true;
  }

  async executeCorrection(correction: CorrectionPrompt, previousResults: ToolResult[]): Promise<ToolResult[]> {
    const results: ToolResult[] = [];

    for (const issue of correction.issues) {
      if (issue.priority === 'info') continue;

      const filePath = issue.filePath;
      if (!filePath || !this.isValidFilePath(filePath)) continue;

      const resolvedPath = path.isAbsolute(filePath)
        ? filePath
        : path.join(this.targetProjectPath, filePath);

      let currentContent: string;
      let actualPath = resolvedPath;
      try {
        currentContent = await fs.readFile(resolvedPath, 'utf-8');
      } catch {
        const searchResult = await this.tools.execute('findFile', { pattern: path.basename(filePath).replace(/\.[^.]+$/, '') });
        const match = searchResult.split('\n').find((l) => l.includes('/') && !l.startsWith('No') && !l.startsWith('Found'));
        if (match) {
          const foundPath = match.trim();
          actualPath = path.join(this.targetProjectPath, foundPath);
          try {
            currentContent = await fs.readFile(actualPath, 'utf-8');
          } catch {
            continue;
          }
        } else {
          continue;
        }
      }

      const suggestion = issue.suggestion;

      if (suggestion.includes('→') || suggestion.includes('=>')) {
        const parts = suggestion.split(/→|=>/).map((s) => s.trim());
        if (parts.length === 2 && currentContent.includes(parts[0])) {
          const newContent = currentContent.replace(parts[0], parts[1]);
          await fs.writeFile(actualPath, newContent, 'utf-8');
          results.push({
            toolCallId: `correction-${results.length + 1}`,
            name: 'editFile',
            result: `Fixed: ${issue.issue} in ${filePath}`,
          });
          continue;
        }
      }

      try {
        const result = await this.executeWithLLM(
          `You MUST call editFile or writeFile to fix this issue NOW.\n\nFile: ${filePath}\nIssue: ${issue.issue}\nSuggestion: ${suggestion}\n\nCurrent file content (first 3000 chars):\n${currentContent.slice(0, 3000)}\n\nCall editFile with the exact oldString and newString to fix this.`,
          results,
        );
        results.push(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        results.push({
          toolCallId: `correction-${results.length + 1}`,
          name: 'correction',
          result: `Error fixing ${filePath}: ${msg}`,
          isError: true,
        });
      }
    }

    return results;
  }

  private resolvePathArgs(args: Record<string, unknown>): Record<string, unknown> {
    const resolved = { ...args };
    const pathKeys = ['path', 'filePath'];
    const placeholderRegex = /\{[^}]+\}|<[^>]+>|\[[^\]]+\]|путь|path from|step-\d/;

    for (const key of pathKeys) {
      const val = resolved[key];
      if (typeof val === 'string' && val.length > 0) {
        if (placeholderRegex.test(val)) {
          resolved[key] = '';
          continue;
        }
        if (!path.isAbsolute(val)) {
          resolved[key] = path.join(this.targetProjectPath, val);
        }
      }
    }

    return resolved;
  }

  private async executeStep(step: PlanStep, context: ToolResult[]): Promise<ToolResult> {
    const resolvedArgs = this.resolvePathArgs(step.args);

    if (this.tools.has(step.tool)) {
      this.emitToolEvent({
        type: 'tool_call_start',
        tool: step.tool,
        args: resolvedArgs,
        stepId: step.id,
      });

      try {
        let result = await this.tools.execute(step.tool, resolvedArgs);

        if (step.tool === 'searchCode' && result && !result.startsWith('No') && !result.startsWith('Error')) {
          const fileLines = result.split('\n').filter((l) => /^\S/.test(l) && l.includes(':'));
          const filesToRead = new Map<string, number[]>();
          for (const fl of fileLines) {
            const m = fl.match(/^(.+?):(\d+):/);
            if (m) {
              const fPath = m[1].trim();
              const lineNum = parseInt(m[2], 10);
              if (!filesToRead.has(fPath)) filesToRead.set(fPath, []);
              filesToRead.get(fPath)!.push(lineNum);
            }
          }
          const autoReads: string[] = [];
          for (const [fPath, lineNums] of filesToRead) {
            const resolved = path.isAbsolute(fPath) ? fPath : path.join(this.targetProjectPath, fPath);
            try {
              const content = await fs.readFile(resolved, 'utf-8');
              const lines = content.split('\n');
              const start = Math.max(0, Math.min(...lineNums) - 10);
              const end = Math.min(lines.length, Math.max(...lineNums) + 30);
              const snippet = lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n');
              autoReads.push(`--- Auto-read ${fPath} (lines ${start + 1}-${end}) ---\n${snippet}`);
            } catch { /* skip */ }
          }
          if (autoReads.length > 0) {
            result += '\n\n' + autoReads.join('\n\n');
          }
        }

        this.emitToolEvent({
          type: 'tool_call_complete',
          tool: step.tool,
          result,
          stepId: step.id,
        });

        if (step.tool === 'editFile' && result.startsWith('Error: oldString not found')) {
          const filePath = resolvedArgs['filePath'] || resolvedArgs['path'];
          const fileContent = await fs.readFile(String(filePath), 'utf-8').catch(() => '');
          if (fileContent) {
            return this.executeWithLLM(
              `The previous editFile failed because oldString didn't match.\n\n` +
              `File: ${filePath}\n` +
            `Full file content:\n\`\`\`\n${fileContent}\n\`\`\`\n\n` +
              `You MUST call editFile with the EXACT oldString (copy verbatim from the content above) and your newString.`,
              context,
            );
          }
        }

        return {
          toolCallId: step.id,
          name: step.tool,
          result,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);

        if (msg.includes('ENOENT') && (step.tool === 'readFile' || step.tool === 'editFile')) {
          const retry = await this.tryFindAndRetry(step, resolvedArgs, msg);
          if (retry) return retry;
        }

        this.emitToolEvent({
          type: 'tool_call_complete',
          tool: step.tool,
          result: `Error: ${msg}`,
          isError: true,
          stepId: step.id,
        });
        return {
          toolCallId: step.id,
          name: step.tool,
          result: `Error executing ${step.tool}: ${msg}`,
          isError: true,
        };
      }
    }

    return this.executeWithLLM(
      `Execute step: ${step.description}\nTool: ${step.tool}\nArgs: ${JSON.stringify(resolvedArgs)}`,
      context,
    );
  }

  private async tryFindAndRetry(
    step: PlanStep,
    resolvedArgs: Record<string, unknown>,
    originalError: string,
  ): Promise<ToolResult | null> {
    const pathKey = step.args['filePath'] ? 'filePath' : 'path';
    const wrongPath = String(resolvedArgs[pathKey] || '');
    const fileName = path.basename(wrongPath);

    if (!fileName) return null;

    try {
      const dir = path.dirname(wrongPath);
      const dirPath = path.isAbsolute(dir) ? dir : path.join(this.targetProjectPath, dir);
      const dirFiles = await fs.readdir(dirPath).catch(() => []);
      const candidates = dirFiles.filter((f) => f.endsWith('.tpl') || f.endsWith('.html') || f.endsWith('.scss') || f.endsWith('.js') || f.endsWith('.md'));

      if (candidates.length > 0) {
        const baseName = path.basename(wrongPath, path.extname(wrongPath)).replace(/-index$/, '');
        const preferred = candidates.find((f) => {
          const fBase = path.basename(f, path.extname(f));
          return fBase === baseName || fBase === 'base';
        }) || candidates.find((f) => !f.includes('wrapper') && !f.includes('partial')) || candidates[0];
        const foundPath = path.relative(this.targetProjectPath, path.join(dirPath, preferred)).replace(/\\/g, '/');
        const fixedArgs = { ...resolvedArgs, [pathKey]: foundPath };
        const result = await this.tools.execute(step.tool, fixedArgs);

        this.emitToolEvent({
          type: 'tool_call_complete',
          tool: step.tool,
          result,
          stepId: step.id,
        });

        return {
          toolCallId: step.id,
          name: step.tool,
          result: `[auto-corrected path: ${wrongPath} → ${foundPath}]\n${result}`,
        };
      }

      const searchResult = await this.tools.execute('searchCode', {
        query: fileName.replace(/\.[^.]+$/, ''),
      });

      const lines = searchResult.split('\n').filter((l) => l.includes(':') && !l.startsWith('No'));
      if (lines.length === 0) {
        const parentDir = path.dirname(dirPath);
        const parentFiles = await fs.readdir(parentDir).catch(() => []);
        const dirName = path.basename(dirPath);
        const similar = parentFiles.filter((f) => f.toLowerCase().includes(dirName.toLowerCase().slice(0, 4)));
        if (similar.length > 0) {
          const altDir = path.join(parentDir, similar[0]);
          const altFiles = await fs.readdir(altDir).catch(() => []);
          const altCandidates = altFiles.filter((f) => f === fileName || f.replace(/\.[^.]+$/, '') === fileName.replace(/\.[^.]+$/, ''));
          if (altCandidates.length > 0) {
            const foundPath = path.relative(this.targetProjectPath, path.join(altDir, altCandidates[0])).replace(/\\/g, '/');
            const fixedArgs = { ...resolvedArgs, [pathKey]: foundPath };
            const result = await this.tools.execute(step.tool, fixedArgs);
            this.emitToolEvent({ type: 'tool_call_complete', tool: step.tool, result, stepId: step.id });
            return { toolCallId: step.id, name: step.tool, result: `[auto-corrected path: ${wrongPath} → ${foundPath}]\n${result}` };
          }
        }
        return null;
      }

      const firstMatch = lines[0];
      const colonIdx = firstMatch.indexOf(':');
      const foundPath = firstMatch.substring(0, colonIdx).replace(/\\/g, '/');

      const fixedArgs = { ...resolvedArgs, [pathKey]: foundPath };
      const result = await this.tools.execute(step.tool, fixedArgs);

      this.emitToolEvent({
        type: 'tool_call_complete',
        tool: step.tool,
        result,
        stepId: step.id,
      });

      return {
        toolCallId: step.id,
        name: step.tool,
        result: `[auto-corrected path: ${wrongPath} → ${foundPath}]\n${result}`,
      };
    } catch {
      return null;
    }
  }

  private async executeWithLLM(
    instruction: string,
    context: ToolResult[],
  ): Promise<ToolResult> {
    const contextStr = context
      .map((r) => `[${r.name}] Result:\n${r.result}`)
      .join('\n\n');

    const messages: ChatMessage[] = [
      { role: 'system', content: this.systemPrompt },
      { role: 'user', content: `IMPORTANT: You MUST call a tool (editFile or writeFile) to make changes. Do NOT return text-only responses.\n\n${instruction}\n\nContext from previous steps:\n${contextStr}` },
    ];

    const maxIterations = 5;
    let lastToolResult: ToolResult = {
      toolCallId: 'llm-response',
      name: 'llm',
      result: 'No result',
    };

    for (let i = 0; i < maxIterations; i++) {
      const response = await this.llm.chat(messages, this.tools.getAllDefinitions());

      messages.push({
        role: 'assistant',
        content: response.content ?? '',
        reasoningContent: response.reasoningContent ?? undefined,
        toolCalls: response.toolCalls as unknown as ChatMessage['toolCalls'],
      });

      if (!response.toolCalls || response.toolCalls.length === 0) {
        if (i < maxIterations - 1) {
          messages.push({
            role: 'user',
            content: `STOP TALKING. You MUST call editFile or writeFile NOW. Do NOT ask questions. Do NOT explain. Just call the tool with the correct arguments.`,
          });
          continue;
        }
        lastToolResult = {
          toolCallId: 'llm-response',
          name: 'llm',
          result: response.content ?? 'No result',
        };
        break;
      }

      for (const tc of response.toolCalls) {
        let rawArgs: Record<string, unknown>;
        try {
          rawArgs = JSON.parse(tc.arguments);
        } catch {
          rawArgs = {};
        }
        const args = this.resolvePathArgs(rawArgs);

        this.emitToolEvent({
          type: 'tool_call_start',
          tool: tc.name,
          args,
        });

        try {
          let result = await this.tools.execute(tc.name, args);

          if (tc.name === 'searchCode' && result && !result.startsWith('No') && !result.startsWith('Error')) {
            const fileLines = result.split('\n').filter((l) => /^\S/.test(l) && l.includes(':'));
            const filesToRead = new Map<string, number[]>();
            for (const fl of fileLines) {
              const m = fl.match(/^(.+?):(\d+):/);
              if (m) {
                const fPath = m[1].trim();
                const lineNum = parseInt(m[2], 10);
                if (!filesToRead.has(fPath)) filesToRead.set(fPath, []);
                filesToRead.get(fPath)!.push(lineNum);
              }
            }
            const autoReads: string[] = [];
            for (const [fPath, lineNums] of filesToRead) {
              const resolved = path.isAbsolute(fPath) ? fPath : path.join(this.targetProjectPath, fPath);
              try {
                const content = await fs.readFile(resolved, 'utf-8');
                const lines = content.split('\n');
                const start = Math.max(0, Math.min(...lineNums) - 10);
                const end = Math.min(lines.length, Math.max(...lineNums) + 30);
                const snippet = lines.slice(start, end).map((l, i) => `${start + i + 1}: ${l}`).join('\n');
                autoReads.push(`--- Auto-read ${fPath} (lines ${start + 1}-${end}) ---\n${snippet}`);
              } catch { /* skip */ }
            }
            if (autoReads.length > 0) {
              result += '\n\n' + autoReads.join('\n\n');
            }
          }

          this.emitToolEvent({
            type: 'tool_call_complete',
            tool: tc.name,
            result,
          });
          lastToolResult = {
            toolCallId: tc.id,
            name: tc.name,
            result,
          };
          messages.push({
            role: 'tool',
            content: result,
            toolCallId: tc.id,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.emitToolEvent({
            type: 'tool_call_complete',
            tool: tc.name,
            result: `Error: ${msg}`,
            isError: true,
          });
          lastToolResult = {
            toolCallId: tc.id,
            name: tc.name,
            result: `Error: ${msg}`,
            isError: true,
          };
          messages.push({
            role: 'tool',
            content: `Error: ${msg}`,
            toolCallId: tc.id,
          });
        }
      }
    }

    return lastToolResult;
  }
}
