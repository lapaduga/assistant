import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { Plan, ChatMessage } from '../types';
import { PlanSchema } from '../types';
import { getConfig } from '../config/config';

export class Planner {
  private systemPrompt: string;
  private llm: ILLMProvider;

  constructor(llm: ILLMProvider) {
    this.llm = llm;
    this.systemPrompt = '';
  }

  async init(): Promise<void> {
    const promptPath = path.join(process.cwd(), 'prompts', 'planner.txt');
    let prompt = await fs.readFile(promptPath, 'utf-8');
    const config = getConfig();
    prompt = prompt.replace(/\{\{TARGET_PATH\}\}/g, config.targetProjectPath);
    this.systemPrompt = prompt;
  }

  async plan(goal: string, projectContext?: string): Promise<Plan> {
    let userContent = `Create a plan for this goal:\n\n${goal}`;
    if (projectContext) {
      userContent = `PROJECT CONTEXT:\n${projectContext}\n\n---\n\n${userContent}`;
    }

    const messages: ChatMessage[] = [
      { role: 'system', content: this.systemPrompt },
      { role: 'user', content: userContent },
    ];

    const response = await this.llm.chat(messages);

    const content = response.content;
    if (!content) {
      throw new Error('Planner returned empty response');
    }

    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Planner did not return valid JSON');
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return PlanSchema.parse(parsed);
  }
}
