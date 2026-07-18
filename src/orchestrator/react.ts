import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { ToolRegistry } from '../tools/registry';
import type { SessionStorage } from '../storage/sqlite';
import type { Session, ToolResult, ChatMessage } from '../types';

export type EmitFn = (msg: { type: string; sessionId: string; state: string; data?: Record<string, unknown> }) => void;

export interface OrchestratorEvent {
  type: string;
  sessionId: string;
  state: string;
  data?: Record<string, unknown>;
}

export class ReactOrchestrator {
  private llm: ILLMProvider;
  private tools: ToolRegistry;
  private sessionStorage: SessionStorage;
  private targetProjectPath: string;
  private emitFn: EmitFn;
  private systemPrompt: string;
  private eventCallbacks: ((event: OrchestratorEvent) => void)[] = [];

  constructor(
    llm: ILLMProvider,
    tools: ToolRegistry,
    sessionStorage: SessionStorage,
    targetProjectPath: string,
    emitFn: EmitFn,
    systemPrompt: string,
  ) {
    this.llm = llm;
    this.tools = tools;
    this.sessionStorage = sessionStorage;
    this.targetProjectPath = targetProjectPath;
    this.emitFn = emitFn;
    this.systemPrompt = systemPrompt;
  }

  onEvent(callback: (event: OrchestratorEvent) => void): void {
    this.eventCallbacks.push(callback);
  }

  private emit(event: OrchestratorEvent): void {
    this.emitFn(event as unknown as { type: string; sessionId: string; state: string; data?: Record<string, unknown> });
    for (const cb of this.eventCallbacks) cb(event);
  }

  async handleGoal(goal: string): Promise<Session> {
    const sessionId = `session-${Date.now()}`;
    const now = new Date().toISOString();

    const session: Session = {
      id: sessionId,
      goal,
      state: 'IDLE',
      correctionIterations: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.sessionStorage.saveSession(session);

    try {
      this.emitState(session, 'EXECUTING');

      const messages: ChatMessage[] = [
        { role: 'system', content: this.systemPrompt },
        { role: 'user', content: goal },
      ];

      const maxIterations = 15;
      let lastResult = '';

      for (let i = 0; i < maxIterations; i++) {
        const response = await this.llm.chat(messages, this.tools.getAllDefinitions());

        if (response.content) {
          this.emit({
            type: 'step_complete',
            sessionId,
            state: 'EXECUTING',
            data: { stepId: `llm-${i}`, tool: 'llm', description: response.content.slice(0, 200) },
          });
        }

        messages.push({
          role: 'assistant',
          content: response.content ?? '',
          reasoningContent: response.reasoningContent ?? undefined,
          toolCalls: response.toolCalls as unknown as ChatMessage['toolCalls'],
        });

        if (!response.toolCalls || response.toolCalls.length === 0) {
          lastResult = response.content ?? '';
          break;
        }

        for (const tc of response.toolCalls) {
          let rawArgs: Record<string, unknown>;
          try {
            rawArgs = JSON.parse(tc.arguments);
          } catch {
            rawArgs = {};
          }

          const resolvedArgs = this.resolvePathArgs(rawArgs);

          this.emit({
            type: 'tool_call_start',
            sessionId,
            state: 'EXECUTING',
            data: { tool: tc.name, args: resolvedArgs, stepId: tc.id },
          });

          let result: string;
          try {
            result = await this.tools.execute(tc.name, resolvedArgs);
          } catch (err) {
            result = `Error: ${err instanceof Error ? err.message : String(err)}`;
          }

          this.emit({
            type: 'tool_call_complete',
            sessionId,
            state: 'EXECUTING',
            data: { tool: tc.name, result, isError: result.startsWith('Error'), stepId: tc.id },
          });

          lastResult = result;
          messages.push({
            role: 'tool',
            content: result,
            toolCallId: tc.id,
          });
        }
      }

      session.results = [{ toolCallId: 'final', name: 'llm', result: lastResult }];
      this.emitState(session, 'DONE');

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      session.results = [{ toolCallId: 'error', name: 'error', result: msg, isError: true }];
      this.emitState(session, 'ERROR');
    }

    this.sessionStorage.saveSession(session);
    return session;
  }

  getAllSessions(): Session[] {
    return this.sessionStorage.getAllSessions();
  }

  getSession(id: string): Session | undefined {
    return this.sessionStorage.getSession(id);
  }

  deleteSession(id: string): boolean {
    return this.sessionStorage.deleteSession(id);
  }

  deleteAllSessions(): number {
    return this.sessionStorage.deleteAllSessions();
  }

  private resolvePathArgs(args: Record<string, unknown>): Record<string, unknown> {
    const resolved = { ...args };
    const pathKeys = ['path', 'filePath'];

    for (const key of pathKeys) {
      const val = resolved[key];
      if (typeof val === 'string' && val.length > 0 && !path.isAbsolute(val)) {
        resolved[key] = path.join(this.targetProjectPath, val);
      }
    }

    return resolved;
  }

  private emitState(session: Session, state: string): void {
    session.state = state as Session['state'];
    session.updatedAt = new Date().toISOString();
    this.emit({ type: 'state_change', sessionId: session.id, state, data: { goal: session.goal } });
  }
}
