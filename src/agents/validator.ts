import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { ToolRegistry } from '../tools/registry';
import type { ToolResult, ChatMessage } from '../types';
import { containsSecrets } from '../security/secretScanner';
import { getConfig } from '../config/config';

interface ValidationIssue {
  type: 'syntax' | 'safety' | 'integrity' | 'gitignore';
  severity: 'error' | 'warning';
  message: string;
  file: string;
  suggestion: string;
}

interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  summary: string;
}

export class Validator {
  private systemPrompt: string;
  private llm: ILLMProvider;
  private tools: ToolRegistry;

  constructor(llm: ILLMProvider, tools: ToolRegistry) {
    this.llm = llm;
    this.tools = tools;
    this.systemPrompt = '';
  }

  async init(): Promise<void> {
    const promptPath = path.join(process.cwd(), 'prompts', 'validator.txt');
    this.systemPrompt = await fs.readFile(promptPath, 'utf-8');
  }

  async validate(results: ToolResult[]): Promise<ValidationResult> {
    const issues: ValidationIssue[] = [];

    for (const result of results) {
      if (result.isError) continue;

      if (result.name === 'writeFile' || result.name === 'editFile') {
        const pathMatch = result.result.match(/(?:File written|File edited) successfully: (.+)/);
        if (pathMatch) {
          const filePath = pathMatch[1].trim();
          const config = getConfig();
          const targetRoot = path.resolve(config.targetProjectPath);
          const resolved = path.isAbsolute(filePath)
            ? path.resolve(filePath)
            : path.resolve(targetRoot, filePath);

          if (!resolved.startsWith(targetRoot + path.sep) && resolved !== targetRoot) {
            issues.push({
              type: 'safety',
              severity: 'error',
              message: `Path traversal detected: ${filePath}`,
              file: filePath,
              suggestion: 'Operations are restricted to the target project directory.',
            });
          }
        }
      }

      if (result.name === 'readFile' && !result.isError) {
        if (containsSecrets(result.result)) {
          issues.push({
            type: 'integrity',
            severity: 'warning',
            message: 'File contains potential secrets',
            file: 'unknown',
            suggestion: 'Review the file content for sensitive information before including in responses.',
          });
        }
      }
    }

    const writeResults = results.filter(
      (r) => r.name === 'writeFile' && !r.isError,
    );

    if (writeResults.length > 0) {
      const llmValidation = await this.validateWithLLM(results);
      issues.push(...llmValidation.issues);
    }

    return {
      valid: issues.filter((i) => i.severity === 'error').length === 0,
      issues,
      summary:
        issues.length === 0
          ? 'All checks passed'
          : `Found ${issues.length} issue(s): ${issues.map((i) => i.message).join('; ')}`,
    };
  }

  private async validateWithLLM(results: ToolResult[]): Promise<ValidationResult> {
    const summary = results
      .map((r) => {
        if (r.name === 'writeFile' || r.name === 'editFile') {
          return `[${r.name}] ${r.result}`;
        }
        if (r.name === 'readFile') {
          const preview = r.result.slice(0, 500);
          return `[${r.name}] Content preview:\n${preview}`;
        }
        return `[${r.name}] ${r.result.slice(0, 500)}`;
      })
      .join('\n\n');

    const messages: ChatMessage[] = [
      { role: 'system', content: this.systemPrompt },
      { role: 'user', content: `Validate these tool results:\n\n${summary}` },
    ];

    const response = await this.llm.chat(messages);

    const content = response.content;
    if (!content) {
      return { valid: true, issues: [], summary: 'Validator returned empty response' };
    }

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]) as ValidationResult;
      }
    } catch {
      // fall through
    }

    return { valid: true, issues: [], summary: content };
  }
}
