import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    status: "ok",
    service: "rituallens",
    demo_mode: process.env.OPENROUTER_API_KEY ? "live-provider-capable" : "zero-key-local",
  });
}
