import { NextResponse } from "next/server";
import { CORE_CARDS } from "@/data/notzData";

export async function GET() {
  return NextResponse.json(CORE_CARDS, {
    status: 200,
    headers: {
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    },
  });
}
