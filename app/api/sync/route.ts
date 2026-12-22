import { syncIfStale } from "../../../lib/store.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Public on purpose: syncIfStale limits how often FPL is actually called.
export async function GET() {
  try {
    return Response.json({ synced: await syncIfStale() });
  } catch (error) {
    console.error("Sync failed", error);
    return Response.json({ error: "FPL sync failed" }, { status: 502 });
  }
}
