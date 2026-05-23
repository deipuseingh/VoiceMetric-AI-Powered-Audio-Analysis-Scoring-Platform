import { Queue } from "bullmq";
import { createRedisConnection } from "./redis";

let audioQueue: Queue | null = null;

export function getAudioQueue() {
  if (!audioQueue) {
    audioQueue = new Queue("audio-pipeline", { connection: createRedisConnection() });
  }

  return audioQueue;
}
