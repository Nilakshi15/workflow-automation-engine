import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

/**
 * Forwards /api/* to the Express API.
 */
const forward: RequestHandler = async ({ request, params, url }) => {
  const target = new URL(
    `/api/${params.path}${url.search}`,
    env.API_URL ?? "http://localhost:4000"
  );

  const headers = new Headers();

  for (const name of [
    "content-type",
    "x-tenant-id",
    "x-user-id",
    "authorization",
    "idempotency-key",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const hasBody = !["GET", "HEAD"].includes(request.method);

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.text() : undefined,
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? "application/json",
      },
    });
  } catch {
    return Response.json(
      {
        code: "api_unavailable",
        message: "The API server is unavailable.",
      },
      { status: 502 }
    );
  }
};

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
