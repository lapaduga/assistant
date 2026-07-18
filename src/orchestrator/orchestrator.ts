import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { ILLMProvider } from '../llm/provider';
import type { ToolRegistry } from '../tools/registry';
import type { Plan, ToolResult, OrchestratorState, CorrectionPrompt, Session } from '../types';
import { OrchestratorStateSchema, PlanSchema } from '../types';
import { Planner } from '../agents/planner';
import { Executor, type ToolEvent } from '../agents/executor';
import { Validator } from '../agents/validator';
import { Reviewer } from '../agents/reviewer';
import { getConfig } from '../config/config';
import { writeAuditLog, createAuditEntry } from '../security/auditLog';
import { SessionStorage } from '../storage/sqlite';

export interface OrchestratorEvent {
  type: 'state_change' | 'step_complete' | 'error' | 'result' | 'correction' | 'tool_call_start' | 'tool_call_complete';
  sessionId: string;
  state: OrchestratorState;
  data?: unknown;
}

type EventHandler = (event: OrchestratorEvent) => void;

export class Orchestrator {
  private planner: Planner;
  private executor: Executor;
  private validator: Validator;
  private reviewer: Reviewer;
  private config = getConfig();
  private eventHandlers: EventHandler[] = [];
  private sessionStorage: SessionStorage;
  private projectContext: string = '';
  private activeSessions: Set<string> = new Set();

  constructor(llm: ILLMProvider, tools: ToolRegistry) {
    this.planner = new Planner(llm);
    this.executor = new Executor(llm, tools);
    this.validator = new Validator(llm, tools);
    this.reviewer = new Reviewer(llm, tools);
    this.sessionStorage = new SessionStorage();
  }

  async init(): Promise<void> {
    await this.loadProjectContext();
    await Promise.all([
      this.planner.init(),
      this.executor.init(),
      this.validator.init(),
      this.reviewer.init(),
    ]);

    this.executor.onToolEvent((event: ToolEvent) => {
      this.emit({
        type: event.type,
        sessionId: this._currentSessionId ?? '',
        state: this._currentState ?? 'IDLE',
        data: {
          tool: event.tool,
          args: event.args,
          result: event.result,
          isError: event.isError,
          stepId: event.stepId,
        },
      });
    });
  }

  private _currentSessionId: string | null = null;
  private _currentState: OrchestratorState | null = null;

  private async loadProjectContext(): Promise<void> {
    const candidates = ['AGENTS.md', 'AGENTS.txt', 'CLAUDE.md', '.cursorrules'];
    for (const name of candidates) {
      try {
        const filePath = path.join(this.config.targetProjectPath, name);
        const content = await fs.readFile(filePath, 'utf-8');
        this.projectContext = content;
        console.log(`Loaded project context from ${name}`);
        return;
      } catch {
        // file doesn't exist, try next
      }
    }
    this.projectContext = '';
  }

  onEvent(handler: EventHandler): void {
    this.eventHandlers.push(handler);
  }

  private emit(event: OrchestratorEvent): void {
    for (const handler of this.eventHandlers) {
      handler(event);
    }
  }

  async handleGoal(goal: string): Promise<Session> {
    if (this._currentSessionId) {
      throw new Error('Another goal is being processed. Please wait.');
    }

    const sessionId = randomUUID();
    this._currentSessionId = sessionId;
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
    this.writeAudit(sessionId, 'orchestrator', 'goal_received', { goal });

    try {
      // PLANNING
      await this.transition(session, 'PLANNING');
      const plan = await this.planner.plan(goal, this.projectContext || undefined);
      session.plan = plan;
      this.writeAudit(sessionId, 'planner', 'plan_created', { steps: plan.steps.length });

      // EXECUTING
      await this.transition(session, 'EXECUTING');
      let results = await this.executor.execute(plan);
      session.results = results;
      this.writeAudit(sessionId, 'executor', 'execution_complete', {
        toolCount: results.length,
      });

      // VALIDATING
      await this.transition(session, 'VALIDATING');
      const validationResult = await this.validator.validate(results);
      this.writeAudit(sessionId, 'validator', 'validation_complete', {
        valid: validationResult.valid,
        issues: validationResult.issues.length,
      });

      if (!validationResult.valid) {
        const criticalIssues = validationResult.issues.filter((i) => i.severity === 'error');
        if (criticalIssues.length > 0) {
          await this.transition(session, 'ERROR');
          session.state = 'ERROR';
          session.updatedAt = new Date().toISOString();
          this.sessionStorage.saveSession(session);
          return session;
        }
      }

      // REVIEWING
      await this.transition(session, 'REVIEWING');
      let reviewResult = await this.reviewer.review(results, goal);
      this.writeAudit(sessionId, 'reviewer', 'review_complete', {
        approved: reviewResult.approved,
      });

      // CORRECTION LOOP
      while (
        !reviewResult.approved &&
        reviewResult.correction &&
        session.correctionIterations < this.config.orchestrator.maxCorrectionIterations
      ) {
        await this.transition(session, 'CORRECTION');
        session.correctionIterations++;

        this.emit({
          type: 'correction',
          sessionId,
          state: 'CORRECTION',
          data: reviewResult.correction,
        });

        const correctionResults = await this.executor.executeCorrection(
          reviewResult.correction,
          results,
        );
        results = [...results, ...correctionResults];
        session.results = results;

        // Re-validate
        await this.transition(session, 'VALIDATING');
        await this.validator.validate(results);

        // Re-review
        await this.transition(session, 'REVIEWING');
        reviewResult = await this.reviewer.review(results, goal);
      }

      // APPROVED
      await this.transition(session, 'APPROVED');

      // APPLYING (results are already applied by executor)
      await this.transition(session, 'APPLYING');
      await this.transition(session, 'DONE');

      session.updatedAt = new Date().toISOString();
      this.sessionStorage.saveSession(session);

      this.writeAudit(sessionId, 'orchestrator', 'goal_complete', {
        correctionIterations: session.correctionIterations,
        totalResults: results.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      session.state = 'ERROR';
      session.updatedAt = new Date().toISOString();
      this.sessionStorage.saveSession(session);

      this.writeAudit(sessionId, 'orchestrator', 'goal_error', { error: msg });

      this.emit({
        type: 'error',
        sessionId,
        state: 'ERROR',
        data: { error: msg },
      });
    } finally {
      this._currentSessionId = null;
      this._currentState = null;
    }

    return session;
  }

  private async transition(session: Session, newState: OrchestratorState): Promise<void> {
    const validated = OrchestratorStateSchema.parse(newState);
    session.state = validated;
    this._currentState = validated;
    session.updatedAt = new Date().toISOString();

    this.emit({
      type: 'state_change',
      sessionId: session.id,
      state: validated,
    });
  }

  private writeAudit(
    sessionId: string,
    agent: string,
    action: string,
    details: Record<string, unknown>,
  ): void {
    const entry = createAuditEntry(sessionId, agent, action, details);
    writeAuditLog(entry);
  }

  getSession(sessionId: string): Session | undefined {
    return this.sessionStorage.getSession(sessionId);
  }

  getAllSessions(): Session[] {
    return this.sessionStorage.getAllSessions();
  }

  deleteSession(sessionId: string): boolean {
    return this.sessionStorage.deleteSession(sessionId);
  }

  deleteAllSessions(): number {
    return this.sessionStorage.deleteAllSessions();
  }
}
