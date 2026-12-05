import { NextResponse, type NextRequest } from "next/server";

function configuredOrigins(): string[] {
  return (process.env.RITUALLENS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin") ?? "";
  const isSameOrigin = origin.length > 0 && origin === request.nextUrl.origin;
  const isConfiguredOrigin = origin.length > 0 && configuredOrigins().includes(origin);
  const isTrustedOrigin = isSameOrigin || isConfiguredOrigin;

  if (request.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: {
        ...(isTrustedOrigin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
        ...corsHeaders,
      },
    });
  }

  if (origin.length > 0 && !isTrustedOrigin) {
    return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  const response = NextResponse.next();
  if (isConfiguredOrigin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
  }
  for (const [key, value] of Object.entries(corsHeaders)) response.headers.set(key, value);
  return response;
}

export const config = {
  matcher: "/api/:path*",
};
