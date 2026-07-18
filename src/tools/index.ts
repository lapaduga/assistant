import { ToolRegistry } from './registry';
import { readFileTool } from './readFile';
import { writeFileTool } from './writeFile';
import { editFileTool } from './editFile';
import { searchCodeTool } from './searchCode';
import { listDirTool } from './listDir';
import { gitDiffTool } from './gitDiff';
import { runLinterTool } from './runLinter';
import { getProjectStructureTool } from './getProjectStructure';
import { findFileTool } from './findFile';
import type { ToolDefinition } from '../types';

const toolDefs: ToolDefinition[] = [
  {
    name: 'readFile',
    description: 'Read a file with optional line pagination. Returns file contents with line numbers.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to project root' },
        offset: { type: 'number', description: 'Start line number (1-indexed)' },
        limit: { type: 'number', description: 'Number of lines to read' },
      },
      required: ['path'],
    },
  },
  {
    name: 'writeFile',
    description: 'Write content to a file. Creates parent directories if needed.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to project root' },
        content: { type: 'string', description: 'File content to write' },
        overwrite: { type: 'boolean', description: 'Allow overwriting existing file' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'editFile',
    description: 'Perform exact string replacement in a file. oldString must be unique in the file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path relative to project root' },
        oldString: { type: 'string', description: 'Exact text to find and replace' },
        newString: { type: 'string', description: 'Replacement text' },
      },
      required: ['path', 'oldString', 'newString'],
    },
  },
  {
    name: 'searchCode',
    description: 'Search for text patterns (supports regex) in the target project using ripgrep.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search pattern (text or regex)' },
        globPattern: { type: 'string', description: 'File pattern filter (e.g. "*.ts")' },
      },
      required: ['query'],
    },
  },
  {
    name: 'listDir',
    description: 'List files and directories at a given path.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path relative to project root' },
        recursive: { type: 'boolean', description: 'List recursively' },
      },
      required: ['path'],
    },
  },
  {
    name: 'gitDiff',
    description: 'Get git diff of changes in the target project.',
    parameters: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Git ref to diff against (e.g. "HEAD~1")' },
      },
    },
  },
  {
    name: 'runLinter',
    description: 'Run a syntax check/linter on a file.',
    parameters: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'File path relative to project root' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'getProjectStructure',
    description: 'Get the file tree of the target project, respecting .gitignore.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'findFile',
    description: 'Find files by name pattern (regex). Use this to locate files when you know part of the name.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Filename pattern (regex). E.g. "base\\.tpl" or "style\\.scss"' },
      },
      required: ['pattern'],
    },
  },
];

export function registerAllTools(registry: ToolRegistry): void {
  const handlers: Record<string, (args: Record<string, unknown>) => Promise<string>> = {
    readFile: readFileTool,
    writeFile: writeFileTool,
    editFile: editFileTool,
    searchCode: searchCodeTool,
    listDir: listDirTool,
    gitDiff: gitDiffTool,
    runLinter: runLinterTool,
    getProjectStructure: getProjectStructureTool,
    findFile: findFileTool,
  };

  for (const def of toolDefs) {
    const handler = handlers[def.name];
    if (handler) {
      registry.register(def, handler);
    }
  }
}
