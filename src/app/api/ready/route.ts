import { connectToDatabase } from "@/lib/db/connect";

/**
 * Readiness probe for deployment and Docker health. Unlike /api/health (liveness),
 * this verifies the app can reach the configured MongoDB replica set.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await connectToDatabase();
    return Response.json(
      { status: "ready" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
