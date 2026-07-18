import Database from 'better-sqlite3';
import * as fs from 'fs';
import * as path from 'path';
import type { Session } from '../types';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'sessions.db');

export class SessionStorage {
  private db: Database.Database;

  constructor(dbPath?: string) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    this.db = new Database(dbPath ?? DB_PATH);
    this.db.pragma('journal_mode = WAL');
    this.init();

    process.on('exit', () => this.close());
    process.on('SIGINT', () => { this.close(); process.exit(0); });
    process.on('SIGTERM', () => { this.close(); process.exit(0); });
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        state TEXT NOT NULL,
        plan TEXT,
        results TEXT,
        correction_iterations INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }

  saveSession(session: Session): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO sessions (id, goal, state, plan, results, correction_iterations, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      session.id,
      session.goal,
      session.state,
      session.plan ? JSON.stringify(session.plan) : null,
      session.results ? JSON.stringify(session.results) : null,
      session.correctionIterations,
      session.createdAt,
      session.updatedAt,
    );
  }

  getSession(id: string): Session | undefined {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;

    if (!row) return undefined;

    return {
      id: row['id'] as string,
      goal: row['goal'] as string,
      state: row['state'] as Session['state'],
      plan: row['plan'] ? JSON.parse(row['plan'] as string) : undefined,
      results: row['results'] ? JSON.parse(row['results'] as string) : undefined,
      correctionIterations: row['correction_iterations'] as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  getAllSessions(): Session[] {
    const rows = this.db
      .prepare('SELECT * FROM sessions ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];

    return rows.map((row) => ({
      id: row['id'] as string,
      goal: row['goal'] as string,
      state: row['state'] as Session['state'],
      plan: row['plan'] ? JSON.parse(row['plan'] as string) : undefined,
      results: row['results'] ? JSON.parse(row['results'] as string) : undefined,
      correctionIterations: row['correction_iterations'] as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    }));
  }

  deleteSession(id: string): boolean {
    const result = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return result.changes > 0;
  }

  deleteAllSessions(): number {
    const result = this.db.prepare('DELETE FROM sessions').run();
    return result.changes;
  }

  close(): void {
    this.db.close();
  }
}
