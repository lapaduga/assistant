import 'dotenv/config';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from './config/config';
import { DeepSeekProvider } from './llm/deepseek';
import { ToolRegistry } from './tools/registry';
import { registerAllTools } from './tools';
import { ReactOrchestrator } from './orchestrator/react';
import { SessionStorage } from './storage/sqlite';
import { createApp } from './server/express';
import { WebSocketHandler } from './server/websocket';
import { createRoutes } from './server/routes';

async function main(): Promise<void> {
  console.log('Loading configuration...');
  const config = loadConfig();

  console.log('Initializing LLM provider...');
  const llm = new DeepSeekProvider();

  console.log('Initializing tool registry...');
  const tools = new ToolRegistry();
  registerAllTools(tools);
  console.log(`Registered ${tools.getToolNames().length} tools: ${tools.getToolNames().join(', ')}`);

  console.log('Initializing Session Storage...');
  const sessionStorage = new SessionStorage();

  console.log('Loading system prompt...');
  const promptPath = path.join(process.cwd(), 'prompts', 'react.txt');
  const systemPrompt = fs.existsSync(promptPath)
    ? fs.readFileSync(promptPath, 'utf-8')
    : `You are a helpful AI assistant with access to file tools. You work with files in: ${config.targetProjectPath}\n\nAvailable tools: readFile, writeFile, editFile, searchCode, findFile, listDir, gitDiff, runLinter, getProjectStructure.\n\nRules:\n1. Always use tools to read, search, and modify files.\n2. Never guess file paths - use findFile or getProjectStructure first.\n3. When editing, read the file first to see exact content.\n4. Search in ENGLISH even if user writes in Russian.\n5. Act - never ask questions.`;

  console.log('Initializing React Orchestrator...');
  const orchestrator = new ReactOrchestrator(
    llm, tools, sessionStorage, config.targetProjectPath,
    (msg) => wsHandler?.broadcast(msg) ?? console.log('[WS]', msg.type),
    systemPrompt,
  );

  console.log('Creating Express app...');
  const app = createApp();
  const routes = createRoutes(orchestrator);
  app.use(routes);

  const server = http.createServer(app);

  console.log('Setting up WebSocket...');
  const wsHandler = new WebSocketHandler(server);
  wsHandler.attachOrchestrator(orchestrator);

  server.listen(config.port, () => {
    console.log(`\n  Agentic File Assistant is running!`);
    console.log(`  http://localhost:${config.port}`);
    console.log(`  WebSocket: ws://localhost:${config.port}/ws`);
    console.log(`  Target project: ${config.targetProjectPath}\n`);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
