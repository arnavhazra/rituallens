import { z } from "zod";

// Canonical public ingest contract. embedding/embedding_model are OPTIONAL per
// product decision: collectors may post redacted telemetry without vectors and
// the server embeds with the same Xenova/all-MiniLM-L6-v2:q8 space.
export const PiiEntitySchema = z.object({
  type: z.string().min(1),
  token: z.string().min(1),
  hash: z.string().min(1),
  bucket: z.string().optional(),
});

export const DesktopTelemetryEventSchema = z.object({
  actor_id: z.string().min(1).max(200),
  ts: z.string().datetime({ offset: true }).or(z.string().datetime()),
  app_name: z.string().min(1).max(200),
  app_bundle_id: z
    .string()
    .max(300)
    .regex(/^[a-zA-Z0-9.-]*$/, "bundle id must be reverse-DNS style")
    .default(""),
  ax_role: z.string().max(200).default(""),
  ax_path: z.string().max(500).default(""),
  url_domain: z
    .string()
    .max(200)
    .nullable()
    .default(null)
    .refine((v) => v === null || !/[\/?#]/.test(v), {
      message: "url_domain must not contain path, query, or fragment",
    }),
  window_title_redacted: z.string().max(500).default(""),
  event_type: z.enum([
    "click",
    "keystroke_burst",
    "copy",
    "paste",
    "tab_switch",
    "screen_keyframe",
    "app_focus",
  ]),
  ui_element_hint: z.string().max(500).default(""),
  visual_caption: z.string().max(2000).nullable().default(null),
  idle_ms: z.number().int().nonnegative().max(86_400_000).default(0),
  keyframe_diff_pct: z.number().min(0).max(100).nullable().default(null),
  pii_entities_stripped: z.array(PiiEntitySchema).max(200).default([]),
  entity_anchor_hash: z.string().max(200).nullable().default(null),
  embedding: z
    .array(z.number().finite())
    .length(384, "embedding must be exactly 384 dimensions")
    .nullable()
    .default(null),
  embedding_model: z.string().max(200).nullable().default(null),
  canonical_action: z.string().max(120).default(""),
});

export type DesktopTelemetryEvent = z.infer<typeof DesktopTelemetryEventSchema>;

export const IngestBatchSchema = z.object({
  events: z.array(DesktopTelemetryEventSchema).min(1).max(500),
  dataset_id: z.string().uuid().optional(),
});

export const SopSchema = z.object({
  ritual_name: z.string(),
  business_purpose: z.string(),
  trigger_condition: z.string(),
  steps: z.array(
    z.object({
      order: z.number(),
      action: z.string(),
      application: z.string(),
      detail: z.string(),
    })
  ),
  variants: z.array(z.object({ name: z.string(), description: z.string() })),
  bottlenecks: z.array(z.object({ step: z.string(), issue: z.string(), weekly_cost_hours: z.number() })),
  shadow_it_workaround: z.string().nullable(),
  roi: z.object({
    weekly_hours_recoverable: z.number(),
    automation_feasibility: z.number(),
    assumptions: z.string(),
  }),
});

export type Sop = z.infer<typeof SopSchema>;

export const BlueprintStepSchema = z.object({
  order: z.number(),
  action: z.string(),
  kind: z.enum(["deterministic_api", "browser_automation", "human_approval_gate"]),
  input_contract: z.string(),
  output_contract: z.string(),
  safety_assertion: z.string(),
  manual_seconds: z.number(),
  automated_seconds: z.number(),
  rollback: z.string(),
});

export const BlueprintSchema = z.object({
  ritual_name: z.string(),
  steps: z.array(BlueprintStepSchema),
  human_in_the_loop_gates: z.array(z.string()),
  rollback_strategy: z.string(),
  playwright_scaffold: z.string(),
});

export type Blueprint = z.infer<typeof BlueprintSchema>;

export const VisionCaptionResponseSchema = z.object({
  caption: z.string().min(1).max(2000),
  visible_apps: z.array(z.string()).default([]),
  action_in_progress: z.string().default(""),
});

export const ChaosControlsSchema = z.object({
  interleaving_rate: z.number().min(0).max(0.6).default(0.3),
  pii_density: z.enum(["low", "medium", "high"]).default("medium"),
  noise_level: z.enum(["low", "high"]).default("low"),
  name: z.string().max(120).optional(),
});

export const EvalConfigSchema = z.object({
  dataset_id: z.string().uuid(),
  inactivity_gap_seconds: z.number().min(30).max(600).default(180),
  stitch_threshold: z.number().min(0.6).max(0.92).default(0.74),
  model: z.string().default("google/gemma-4-26b-a4b-it:free"),
  prompt_version: z.string().default("sop-v1"),
  cache_bypass: z.boolean().default(false),
  label: z.string().max(200).default(""),
});
