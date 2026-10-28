import { z } from "zod"

/**
 * The MCP tools (decision 13.73): their JSON Schemas and descriptions, as
 * an assistant reads them, and the zod schemas the handlers validate
 * arguments with. Pure, so tests can check the tools/list shape.
 */

export const MAX_PROMPT = 10_000
export const MAX_LIST = 20

const SURFACES = ["image", "video", "audio"] as const

const settingsSchema = z.record(
  z.string().max(100),
  z.union([z.string().max(10_000), z.number(), z.boolean()])
)

export const TOOL_ARGS = {
  list_models: z.object({ surface: z.enum(SURFACES).optional() }).strict(),
  estimate_cost: z
    .object({
      model: z.string().min(1).max(200),
      settings: settingsSchema.optional(),
      prompt: z.string().max(MAX_PROMPT).optional(),
    })
    .strict(),
  generate: z
    .object({
      model: z.string().min(1).max(200),
      prompt: z.string().max(MAX_PROMPT),
      settings: settingsSchema.optional(),
      negative_prompt: z.string().max(MAX_PROMPT).optional(),
    })
    .strict(),
  get_generation: z.object({ id: z.string().min(1).max(100) }).strict(),
  list_generations: z
    .object({ limit: z.int().min(1).max(MAX_LIST).optional() })
    .strict(),
  get_balance: z.object({}).strict(),
} as const

export type ToolName = keyof typeof TOOL_ARGS

export function isToolName(name: unknown): name is ToolName {
  return typeof name === "string" && Object.hasOwn(TOOL_ARGS, name)
}

const SETTINGS_PROPERTY = {
  type: "object",
  description:
    'The model\'s settings, keyed exactly as list_models names them (e.g. {"aspectRatio": "16:9", "duration": 5}). Leave a setting out to use its default.',
  additionalProperties: { type: ["string", "number", "boolean"] },
} as const

export type ToolDefinition = {
  name: ToolName
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: {
    title: string
    readOnlyHint: boolean
    destructiveHint: boolean
    idempotentHint: boolean
    openWorldHint: boolean
  }
}

const readOnly = (title: string) => ({
  title,
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
})

/** In tools/list order (deterministic, as the spec asks). */
export const TOOLS: readonly ToolDefinition[] = [
  {
    name: "list_models",
    title: "List models",
    description:
      "Lists the Artifix models this connection can run from a text prompt, with each model's id, name, surface (image, video or audio), a short description, its price at default settings in credits, and the settings it accepts (type, allowed values or range, default). Call this first to choose a model and valid settings. Models that need an uploaded image or video are not listed: use them on the website.",
    inputSchema: {
      type: "object",
      properties: {
        surface: {
          type: "string",
          enum: [...SURFACES],
          description: "Only list models of this kind.",
        },
      },
      additionalProperties: false,
    },
    annotations: readOnly("List models"),
  },
  {
    name: "estimate_cost",
    title: "Estimate cost",
    description:
      "Quotes what one generation would cost in credits, with the same prices as the Artifix website. Nothing is charged. Pass the model id from list_models and the settings you plan to use.",
    inputSchema: {
      type: "object",
      properties: {
        model: { type: "string", description: "A model id from list_models." },
        settings: SETTINGS_PROPERTY,
        prompt: {
          type: "string",
          description:
            "Optional. Only changes the price of models billed per character (text to speech).",
        },
      },
      required: ["model"],
      additionalProperties: false,
    },
    annotations: readOnly("Estimate cost"),
  },
  {
    name: "generate",
    title: "Generate",
    description:
      "Starts an image, video or audio generation from a text prompt and charges its price in credits from the user's Artifix balance, exactly like the Generate button on the website (failed, blocked or canceled runs are refunded). It returns at once with a generation id; the run continues in the background. Then call get_generation with that id every 10-20 seconds until its status is completed (or failed). Ask the user before starting expensive runs; estimate_cost quotes the price first.",
    inputSchema: {
      type: "object",
      properties: {
        model: { type: "string", description: "A model id from list_models." },
        prompt: {
          type: "string",
          description: "What to generate, in plain language.",
          maxLength: MAX_PROMPT,
        },
        settings: SETTINGS_PROPERTY,
        negative_prompt: {
          type: "string",
          description:
            "What to keep out of the result. Only for models whose settings include negativePrompt.",
        },
      },
      required: ["model", "prompt"],
      additionalProperties: false,
    },
    annotations: {
      title: "Generate",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "get_generation",
    title: "Get generation",
    description:
      "Reads one of the user's generations by id: its status (pending_submit, queued, in_progress, completed, failed, nsfw or canceled), the error message when it did not complete, and the result URL(s) once it is completed.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "The generation id that generate returned.",
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: readOnly("Get generation"),
  },
  {
    name: "list_generations",
    title: "List generations",
    description:
      "Lists the user's most recent generations, newest first, made on the website or through this connection: id, model, status, when it was created and the result URL(s) when completed.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_LIST,
          description: `How many to list (1-${MAX_LIST}, default 10).`,
        },
      },
      additionalProperties: false,
    },
    annotations: readOnly("List generations"),
  },
  {
    name: "get_balance",
    title: "Get balance",
    description:
      "Shows the user's Artifix credit balance (plan credits and top-up credits), and when this API key has a monthly credit cap, the cap and what the key has spent this month.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
    },
    annotations: readOnly("Get balance"),
  },
]

/** One message for argument errors, written for the assistant. */
export function argumentError(name: ToolName, error: z.ZodError): string {
  const issues = error.issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.join(".")
      return path ? `${path}: ${issue.message}` : issue.message
    })
    .join("; ")
  return `Invalid arguments for ${name}: ${issues}.`
}
