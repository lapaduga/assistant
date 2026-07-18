import { describe, it, expect, beforeEach } from 'vitest';
import { ToolRegistry } from '../src/tools/registry';
import type { ToolDefinition } from '../src/types';

describe('ToolRegistry', () => {
  let registry: ToolRegistry;

  beforeEach(() => {
    registry = new ToolRegistry();
  });

  const testDef: ToolDefinition = {
    name: 'testTool',
    description: 'A test tool',
    parameters: { value: { type: 'string' } },
  };

  it('should register and retrieve tools', () => {
    registry.register(testDef, async () => 'result');
    expect(registry.has('testTool')).toBe(true);
    expect(registry.getDefinition('testTool')).toEqual(testDef);
  });

  it('should execute registered tools', async () => {
    registry.register(testDef, async (args) => `result: ${args['value']}`);
    const result = await registry.execute('testTool', { value: 'hello' });
    expect(result).toBe('result: hello');
  });

  it('should throw for unknown tools', async () => {
    await expect(registry.execute('unknown', {})).rejects.toThrow('Unknown tool: unknown');
  });

  it('should return all definitions', () => {
    registry.register(testDef, async () => 'result');
    const defs = registry.getAllDefinitions();
    expect(defs.length).toBe(1);
    expect(defs[0].name).toBe('testTool');
  });

  it('should return tool names', () => {
    registry.register(testDef, async () => 'result');
    expect(registry.getToolNames()).toEqual(['testTool']);
  });
});
