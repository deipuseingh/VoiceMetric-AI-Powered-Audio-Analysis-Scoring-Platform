import { NextResponse } from "next/server";
import { ProcessingStatus } from "@prisma/client";
import { db } from "../../../lib/prisma";
import { getAudioQueue } from "../../../lib/queue";
import { getRequiredPostgresUrl } from "../../../lib/env";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

export async function POST(req: Request) {
  try {
    getRequiredPostgresUrl();
    const body = await req.json();
    const { fileUrl, filename, scorecardId } = body;

    if (!fileUrl || !scorecardId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const upload = await db.upload.create({
      data: {
        fileUrl,
        filename: filename || "unknown-file.wav",
        scorecardId,
        status: ProcessingStatus.UPLOADED,
        statusMessage: "Upload registered. Waiting for worker.",
      },
    });

    await getAudioQueue().add("process-audio", { uploadId: upload.id });

    return NextResponse.json({ uploadId: upload.id, status: ProcessingStatus.UPLOADED }, { status: 202 });
  } catch (error) {
    console.error("Failed to enqueue job:", error);
    return NextResponse.json(
      {
        error: "Could not create processing job. Check hosted PostgreSQL and Redis settings.",
        detail: getErrorMessage(error),
      },
      { status: 503 },
    );
  }
}
