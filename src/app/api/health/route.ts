/**
 * Liveness check for Docker/Nginx/uptime monitors.
 * No database call, no secrets, no environment data in the response.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
