import axios, { AxiosInstance } from 'axios';
import type { ILLMProvider } from './provider';
import type { ChatMessage, ToolDefinition, LLMResponse } from '../types';
import { LLMResponseSchema } from '../types';
import { getConfig } from '../config/config';

export class DeepSeekProvider implements ILLMProvider {
  private client: AxiosInstance;
  private maxRetries = 3;
  private baseDelay = 1000;

  constructor() {
    const apiKey = process.env['DEEPSEEK_API_KEY'];
    const baseURL = process.env['DEEPSEEK_BASE_URL'] ?? 'https://api.deepseek.com';

    if (!apiKey) {
      throw new Error('DEEPSEEK_API_KEY environment variable is required');
    }

    this.client = axios.create({
      baseURL,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 300000,
    });
  }

  async chat(messages: ChatMessage[], tools?: ToolDefinition[]): Promise<LLMResponse> {
    const config = getConfig();

    const apiMessages = messages.map((m) => {
      const msg: Record<string, unknown> = {
        role: m.role,
        content: m.content,
      };
      if (m.role === 'assistant' && m.reasoningContent) {
        msg['reasoning_content'] = m.reasoningContent;
      }
      if (m.toolCallId) {
        msg['tool_call_id'] = m.toolCallId;
      }
      if (m.toolCalls && Array.isArray(m.toolCalls)) {
        msg['tool_calls'] = m.toolCalls.map((tc: Record<string, unknown>) => ({
          id: tc['id'],
          type: 'function',
          function: {
            name: tc['name'],
            arguments: tc['arguments'],
          },
        }));
      }
      return msg;
    });

    const body: Record<string, unknown> = {
      model: config.llm.model,
      messages: apiMessages,
      max_tokens: config.llm.maxTokens,
    };

    if (tools && tools.length > 0) {
      body['tools'] = tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const response = await this.client.post('/v1/chat/completions', body);
        const choice = response.data?.choices?.[0];

        if (!choice) {
          throw new Error('No choices returned from LLM');
        }

        const message = choice.message ?? {};

        const toolCalls = message.tool_calls?.map(
          (tc: { id: string; function: { name: string; arguments: string } }) => ({
            id: tc.id,
            name: tc.function.name,
            arguments: tc.function.arguments,
          }),
        );

        const result: LLMResponse = {
          content: message.content ?? null,
          reasoningContent: message.reasoning_content ?? null,
          toolCalls: toolCalls?.length ? toolCalls : undefined,
          finishReason: choice.finish_reason,
          usage: response.data?.usage
            ? {
                promptTokens: response.data.usage.prompt_tokens,
                completionTokens: response.data.usage.completion_tokens,
                totalTokens: response.data.usage.total_tokens,
              }
            : undefined,
        };

        return LLMResponseSchema.parse(result);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        if (err instanceof Error && err.name === 'ZodError') {
          console.error('[LLM] Response parse error:', err.message);
          throw lastError;
        }

        if (axios.isAxiosError(err)) {
          const status = err.response?.status;
          const data = err.response?.data;

          console.error(`[LLM] Attempt ${attempt + 1} failed:`, {
            status,
            data: typeof data === 'string' ? data.slice(0, 500) : data,
          });

          if (status === 429) {
            const retryAfter = err.response?.headers?.['retry-after'];
            const delay = retryAfter
              ? parseInt(String(retryAfter), 10) * 1000
              : this.baseDelay * Math.pow(2, attempt);
            await this.sleep(delay);
            continue;
          }

          if (status === 400 && attempt < this.maxRetries - 1) {
            console.error('[LLM] Bad request — check API key and model name');
          }
        }

        if (attempt < this.maxRetries - 1) {
          const delay = this.baseDelay * Math.pow(2, attempt);
          await this.sleep(delay);
          continue;
        }
      }
    }

    throw lastError ?? new Error('LLM request failed after retries');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
