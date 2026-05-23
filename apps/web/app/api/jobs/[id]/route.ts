import { unlink } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { db } from "../../../../lib/prisma";

function isStoredUploadPath(fileUrl: string) {
  const uploadsDir = path.resolve(process.cwd(), "uploads");
  const filePath = path.resolve(fileUrl);

  return filePath.startsWith(`${uploadsDir}${path.sep}`);
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const upload = await db.upload.findUnique({
    where: { id },
    include: {
      scorecard: true,
      transcript: true,
      analysis: true,
      scores: { orderBy: { criterion: "asc" } },
    },
  });

  if (!upload) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  return NextResponse.json({ job: upload });
}

export async function DELETE(_: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const upload = await db.upload.findUnique({
      where: { id },
      select: { id: true, fileUrl: true },
    });

    if (!upload) {
      return NextResponse.json({ error: "Upload not found." }, { status: 404 });
    }

    await db.upload.delete({ where: { id } });

    if (upload.fileUrl && isStoredUploadPath(upload.fileUrl)) {
      await unlink(upload.fileUrl).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") {
          console.warn("Failed to delete uploaded audio file:", error);
        }
      });
    }

    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Failed to delete upload:", error);
    return NextResponse.json(
      { error: "Could not delete uploaded audio.", detail: getErrorMessage(error) },
      { status: 500 },
    );
  }
}
