import type { ChatMessage, ToolDefinition, LLMResponse } from '../types';

export interface ILLMProvider {
  chat(messages: ChatMessage[], tools?: ToolDefinition[]): Promise<LLMResponse>;
}
