import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

/**
 * Forwards /api/* to the Express API so the browser talks to a single origin in dev,
 * preview and production builds. Configure the target with API_URL.
 */
const forward: RequestHandler = async ({ request, params, url }) => {
  const target = new URL(`/api/${params.path}${url.search}`, env.API_URL ?? "http://localhost:4000");
  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: { "content-type": request.headers.get("content-type") ?? "application/json" },
      body: hasBody ? await request.text() : undefined,
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return Response.json({ error: "api_unavailable" }, { status: 502 });
  }
};

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
