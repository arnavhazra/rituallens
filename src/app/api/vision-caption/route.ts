import { NextResponse } from "next/server";
import { z } from "zod";
import { VisionCaptionResponseSchema } from "@/engine/schemas";
import { auditResidualPii, scrubText } from "@/engine/privacy";
import { structuredLlmCall, provenanceLabel, VISION_CHAIN } from "@/server/openrouter";
import { rateLimit, clientIp } from "@/server/ratelimit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BodySchema = z.object({
  frame_data_url: z.string().max(2_000_000),
  context_hint: z.string().max(1000).default(""),
});

export async function POST(req: Request) {
  if (!rateLimit(`vision:${clientIp(req)}`, 20, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  // belt-and-braces: the client must already have masked the frame; the text
  // context is re-scrubbed server-side before reaching any model.
  const ctxScrub = scrubText(body.data.context_hint);
  if (auditResidualPii(ctxScrub.redacted).length > 0) {
    return NextResponse.json({ error: "pii_leakage_detected" }, { status: 422 });
  }
  if (!/^data:image\//.test(body.data.frame_data_url)) {
    return NextResponse.json({ error: "frame_must_be_image_data_url" }, { status: 400 });
  }

  const result = await structuredLlmCall({
    task: "vision-caption",
    promptVersion: "vc-v1",
    vision: true,
    chain: VISION_CHAIN,
    byokKey: req.headers.get("x-openrouter-key"),
    schema: VisionCaptionResponseSchema,
    messages: [
      {
        role: "system",
        content:
          "You caption privacy-masked desktop screenshots for a process-intelligence system. " +
          "Respond with strict JSON: {\"caption\": string, \"visible_apps\": string[], \"action_in_progress\": string}. " +
          "Never transcribe dense form or table text. Describe the workflow action, not the data.",
      },
      {
        role: "user",
        content: [
          { type: "text", text: `Context (already redacted): ${ctxScrub.redacted || "none"}. Caption this masked frame.` },
          { type: "image_url", image_url: { url: body.data.frame_data_url } },
        ],
      },
    ],
    fallback: () => ({
      caption: `Desktop activity in progress${ctxScrub.redacted ? ` — context: ${ctxScrub.redacted.slice(0, 120)}` : ""}. Vision captioning unavailable; frame was masked locally and never persisted.`,
      visible_apps: [],
      action_in_progress: "unknown",
    }),
    perModelTimeoutMs: 12_000,
    maxTotalMs: 30_000,
  });

  // image data is never persisted — only the validated caption text leaves this route
  return NextResponse.json({
    caption: result.data.caption,
    visible_apps: result.data.visible_apps,
    action_in_progress: result.data.action_in_progress,
    provenance: provenanceLabel(result.provenance),
    image_persisted: false,
  });
}
