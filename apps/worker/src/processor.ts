import "dotenv/config";
import { Worker, Job } from "bullmq";
import { STTFactory } from "./services/stt-factory";
import { LLMEngine } from "./services/llm-engine";
import { PrismaClient, ProcessingStatus } from "@prisma/client";
import { createRedisConnection } from "./lib/redis";
import { getRequiredPostgresUrl } from "./lib/env";

getRequiredPostgresUrl();

const db = new PrismaClient();

async function processAudioJob(job: Job<{ uploadId: string }>) {
  const { uploadId } = job.data;

  const upload = await db.upload.findUnique({
    where: { id: uploadId },
    include: { scorecard: true },
  });

  if (!upload) throw new Error(`Upload ${uploadId} not found`);

  try {
    await db.upload.update({
      where: { id: uploadId },
      data: {
        status: ProcessingStatus.TRANSCRIBING,
        statusMessage: "Transcribing audio.",
      },
    });

    const sttProvider = STTFactory.getProvider("openai");
    const transcription = await sttProvider.transcribe(upload.fileUrl);

    await db.transcript.create({
      data: {
        uploadId,
        content: transcription.text,
        segments: transcription.segments,
        provider: transcription.provider,
      },
    });

    await db.upload.update({
      where: { id: uploadId },
      data: {
        status: ProcessingStatus.ANALYZING,
        statusMessage: "Analyzing transcript.",
      },
    });

    const llm = new LLMEngine("gpt-4o");
    const result = await llm.evaluate(transcription.text, upload.scorecard.criteria);

    await db.analysis.create({
      data: {
        uploadId,
        summary: result.analysis.summary,
        keyTopics: result.analysis.keyTopics,
        sentiment: result.analysis.sentiment,
        talkRatio: result.analysis.talkRatio,
        notableMoments: result.analysis.notableMoments,
      },
    });

    await db.upload.update({
      where: { id: uploadId },
      data: {
        status: ProcessingStatus.SCORING,
        statusMessage: "Scoring against scorecard.",
      },
    });

    const totalWeight = result.scores.reduce((sum, item) => sum + item.weight, 0) || 1;
    await Promise.all(
      result.scores.map((item) =>
        db.score.create({
          data: {
            uploadId,
            criterion: item.criterion,
            score: item.score,
            weight: item.weight,
            weightedScore: (item.score * item.weight) / totalWeight,
            reasoning: item.reasoning,
          },
        }),
      ),
    );

    await db.upload.update({
      where: { id: uploadId },
      data: {
        status: ProcessingStatus.COMPLETED,
        statusMessage: "Processing complete.",
        overallScore: result.overallScore,
      },
    });

    console.log(`Job ${job.id} completed successfully for upload ${uploadId}`);
  } catch (error) {
    console.error(`Job ${job.id} failed:`, error);
    await db.upload.update({
      where: { id: uploadId },
      data: {
        status: ProcessingStatus.FAILED,
        statusMessage: error instanceof Error ? error.message : "Processing failed.",
      },
    });
    throw error;
  }
}

const worker = new Worker("audio-pipeline", processAudioJob, {
  connection: createRedisConnection(),
});

worker.on("failed", (job, error) => {
  console.error(`Job ${job?.id ?? "unknown"} failed`, error);
});

console.log("Worker is running and listening for jobs...");
