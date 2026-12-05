import { NextResponse, type NextRequest } from "next/server";

function configuredOrigins(): string[] {
  return (process.env.RITUALLENS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}


function isSameOriginRequest(request: NextRequest, origin: string): boolean {
  try {
    const originUrl = new URL(origin);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = forwardedHost || request.headers.get("host") || request.nextUrl.host;
    if (!host || originUrl.host !== host) return false;
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = forwardedProto || request.nextUrl.protocol.replace(":", "");
    return originUrl.protocol.replace(":", "") === proto;
  } catch {
    return false;
  }
}

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin") ?? "";
  const isSameOrigin = origin.length > 0 && isSameOriginRequest(request, origin);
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
  matcher: ["/api/:path*", "/v0/api/:path*", "/v1/api/:path*"],
};
