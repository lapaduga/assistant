import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { ToolRegistry } from '../tools/registry';
import type { ToolResult, ChatMessage, CorrectionPrompt } from '../types';
import { CorrectionPromptSchema } from '../types';

export class Reviewer {
  private systemPrompt: string;
  private llm: ILLMProvider;
  private tools: ToolRegistry;

  constructor(llm: ILLMProvider, tools: ToolRegistry) {
    this.llm = llm;
    this.tools = tools;
    this.systemPrompt = '';
  }

  async init(): Promise<void> {
    const promptPath = path.join(process.cwd(), 'prompts', 'reviewer.txt');
    this.systemPrompt = await fs.readFile(promptPath, 'utf-8');
  }

  async review(
    results: ToolResult[],
    goal: string,
  ): Promise<{ approved: boolean; correction?: CorrectionPrompt }> {
    const hasModifications = results.some(
      (r) => (r.name === 'writeFile' || r.name === 'editFile') && !r.isError && !r.result.startsWith('Error'),
    );

    const changesSummary = this.buildChangesSummary(results);

    const messages: ChatMessage[] = [
      { role: 'system', content: this.systemPrompt },
      {
        role: 'user',
        content:
          `Review the following changes made to accomplish the goal:\n\n` +
          `Goal: ${goal}\n\n` +
          `Changes:\n${changesSummary}\n\n` +
          (hasModifications
            ? `NOTE: At least one file was successfully modified.`
            : `WARNING: No files were modified. All operations were reads/searches only. The goal was NOT accomplished.`),
      },
    ];

    const response = await this.llm.chat(messages);

    const content = response.content;
    if (!content) {
      return { approved: true };
    }

    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { issues: unknown[]; summary: string };

        if (parsed.issues && parsed.issues.length > 0) {
          const correction = CorrectionPromptSchema.parse({
            issues: parsed.issues,
            summary: parsed.summary,
          });
          return { approved: false, correction };
        }

        return { approved: true };
      }
    } catch {
      // fall through
    }

    const lowerContent = content.toLowerCase();
    if (
      lowerContent.includes('approved') ||
      lowerContent.includes('looks good') ||
      lowerContent.includes('no issues')
    ) {
      return { approved: true };
    }

    return {
      approved: false,
      correction: {
        issues: [{
          filePath: '',
          issue: 'Reviewer response was unclear — could not determine approval',
          suggestion: 'Review manually or re-run',
          priority: 'info' as const,
        }],
        summary: content.slice(0, 500),
      },
    };
  }

  private buildChangesSummary(results: ToolResult[]): string {
    return results
      .map((r) => {
        const preview = r.result.length > 1000 ? r.result.slice(0, 1000) + '...' : r.result;
        return `--- Tool: ${r.name} (${r.isError ? 'ERROR' : 'OK'}) ---\n${preview}`;
      })
      .join('\n\n');
  }
}
