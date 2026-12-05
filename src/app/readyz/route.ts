import { NextResponse } from "next/server";
import { makeRunner } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const runner = makeRunner();
    const rows = await runner.query<{ ready: number }>("select 1 as ready");
    if (rows[0]?.ready !== 1) throw new Error("unexpected readiness result");
    return NextResponse.json({ status: "ready", database: "available" });
  } catch {
    return NextResponse.json({ status: "not_ready", database: "unavailable" }, { status: 503 });
  }
}
