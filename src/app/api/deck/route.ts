import { NextRequest, NextResponse } from "next/server";
import { fetchDeckFromArkhamDB } from "@/lib/arkhamdb";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url") || req.nextUrl.searchParams.get("id") || "";
  if (!url.trim()) {
    return NextResponse.json(
      { error: "Missing required 'url' query parameter (e.g. ?url=https://arkhamdb.com/decklist/view/1)." },
      { status: 400 }
    );
  }
  try {
    const deck = await fetchDeckFromArkhamDB(url);
    return NextResponse.json(deck, {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to fetch deck from ArkhamDB.";
    return NextResponse.json({ error: msg }, { status: 404 });
  }
}
