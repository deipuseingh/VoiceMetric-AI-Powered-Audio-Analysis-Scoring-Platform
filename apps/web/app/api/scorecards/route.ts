import { NextResponse } from "next/server";
import { db } from "../../../lib/prisma";
import { getRequiredPostgresUrl } from "../../../lib/env";
import { defaultCriteria, normalizeCriteria } from "../../../lib/scorecard";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

export async function GET() {
  return NextResponse.json({ defaultCriteria });
}

export async function POST(req: Request) {
  try {
    getRequiredPostgresUrl();

    const body = await req.json();
    const scorecard = await db.scorecardConfiguration.create({
      data: {
        name: String(body.name || "Custom scorecard"),
        criteria: normalizeCriteria(body.criteria),
      },
    });

    return NextResponse.json({ scorecard }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      {
        error: "Could not save scorecard. Check your hosted PostgreSQL DATABASE_URL.",
        detail: getErrorMessage(error),
      },
      { status: 503 },
    );
  }
}
