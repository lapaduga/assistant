import { z } from 'zod';

export const ChatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant', 'tool']),
  content: z.string(),
  reasoningContent: z.string().optional(),
  toolCallId: z.string().optional(),
  toolCalls: z.array(z.any()).optional(),
  name: z.string().optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ToolDefinitionSchema = z.object({
  name: z.string(),
  description: z.string(),
  parameters: z.record(z.any()),
});
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const LLMResponseSchema = z.object({
  content: z.string().nullable(),
  reasoningContent: z.string().nullable().optional(),
  toolCalls: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        arguments: z.string(),
      }),
    )
    .optional(),
  finishReason: z.string().optional(),
  usage: z
    .object({
      promptTokens: z.number(),
      completionTokens: z.number(),
      totalTokens: z.number(),
    })
    .optional(),
});
export type LLMResponse = z.infer<typeof LLMResponseSchema>;

export const ToolCallSchema = z.object({
  id: z.string(),
  name: z.string(),
  arguments: z.record(z.any()),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

export const ToolResultSchema = z.object({
  toolCallId: z.string(),
  name: z.string(),
  result: z.string(),
  isError: z.boolean().optional(),
});
export type ToolResult = z.infer<typeof ToolResultSchema>;

export const PlanStepSchema = z.object({
  id: z.string(),
  tool: z.string(),
  args: z.record(z.any()),
  description: z.string(),
  dependsOn: z.array(z.string()).optional(),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const PlanSchema = z.object({
  goal: z.string(),
  steps: z.array(PlanStepSchema),
  reasoning: z.string(),
});
export type Plan = z.infer<typeof PlanSchema>;

export const CorrectionIssueSchema = z.object({
  filePath: z.string(),
  lineRange: z
    .object({
      start: z.number(),
      end: z.number(),
    })
    .optional(),
  issue: z.string(),
  suggestion: z.string(),
  priority: z.enum(['critical', 'warning', 'info']),
});
export type CorrectionIssue = z.infer<typeof CorrectionIssueSchema>;

export const CorrectionPromptSchema = z.object({
  issues: z.array(CorrectionIssueSchema),
  summary: z.string(),
});
export type CorrectionPrompt = z.infer<typeof CorrectionPromptSchema>;

export const OrchestratorStateSchema = z.enum([
  'IDLE',
  'PLANNING',
  'EXECUTING',
  'VALIDATING',
  'REVIEWING',
  'CORRECTION',
  'APPROVED',
  'APPLYING',
  'DONE',
  'ERROR',
]);
export type OrchestratorState = z.infer<typeof OrchestratorStateSchema>;

export const SessionSchema = z.object({
  id: z.string(),
  goal: z.string(),
  state: OrchestratorStateSchema,
  plan: PlanSchema.nullable().optional(),
  results: z.array(ToolResultSchema).optional(),
  correctionIterations: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Session = z.infer<typeof SessionSchema>;

export const FileOperationSchema = z.object({
  type: z.enum(['read', 'write', 'edit', 'search']),
  path: z.string(),
  content: z.string().optional(),
  diff: z.string().optional(),
  timestamp: z.string(),
});
export type FileOperation = z.infer<typeof FileOperationSchema>;

export const ReadFileArgsSchema = z.object({
  path: z.string(),
  offset: z.number().optional(),
  limit: z.number().optional(),
});

export const WriteFileArgsSchema = z.object({
  path: z.string(),
  content: z.string(),
  overwrite: z.boolean().optional(),
});

export const EditFileArgsSchema = z.object({
  path: z.string(),
  oldString: z.string(),
  newString: z.string(),
});

export const SearchCodeArgsSchema = z.object({
  query: z.string(),
  globPattern: z.string().optional(),
});

export const ListDirArgsSchema = z.object({
  path: z.string(),
  recursive: z.boolean().optional(),
});

export const GitDiffArgsSchema = z.object({
  ref: z.string().optional(),
});

export const RunLinterArgsSchema = z.object({
  filePath: z.string(),
});

export const GetProjectStructureArgsSchema = z.object({});

export const FindFileArgsSchema = z.object({
  pattern: z.string(),
});

export type ReadFileArgs = z.infer<typeof ReadFileArgsSchema>;
export type WriteFileArgs = z.infer<typeof WriteFileArgsSchema>;
export type EditFileArgs = z.infer<typeof EditFileArgsSchema>;
export type SearchCodeArgs = z.infer<typeof SearchCodeArgsSchema>;
export type ListDirArgs = z.infer<typeof ListDirArgsSchema>;
export type GitDiffArgs = z.infer<typeof GitDiffArgsSchema>;
export type RunLinterArgs = z.infer<typeof RunLinterArgsSchema>;
export type GetProjectStructureArgs = z.infer<typeof GetProjectStructureArgsSchema>;
export type FindFileArgs = z.infer<typeof FindFileArgsSchema>;
