import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";

export type TranscriptSegment = {
  start: number;
  end: number;
  text: string;
  speaker?: string;
};

export type TranscriptionResult = {
  text: string;
  segments: TranscriptSegment[];
  provider: string;
};

export interface STTProvider {
  name: string;
  transcribe(fileUrl: string): Promise<TranscriptionResult>;
}

const contentTypes: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
};

export class OpenAIWhisperProvider implements STTProvider {
  name = "openai-whisper";

  async transcribe(fileUrl: string): Promise<TranscriptionResult> {
    const openai = new OpenAI();
    const transcription = await openai.audio.transcriptions.create({
      file: fs.createReadStream(fileUrl),
      model: "whisper-1",
      response_format: "verbose_json",
      timestamp_granularities: ["segment"],
    } as any);

    const response = transcription as unknown as {
      text: string;
      segments?: Array<{ start: number; end: number; text: string }>;
    };

    return {
      text: response.text,
      provider: this.name,
      segments: (response.segments ?? []).map((segment) => ({
        start: segment.start,
        end: segment.end,
        text: segment.text.trim(),
      })),
    };
  }
}

export class MockSTTProvider implements STTProvider {
  name = "mock-stt";

  async transcribe(fileUrl: string): Promise<TranscriptionResult> {
    const filename = fileUrl.split(/[\\/]/).pop() ?? "uploaded audio";
    const segments = [
      {
        start: 0,
        end: 9,
        text: `This is a demo transcript generated for ${filename}.`,
        speaker: "Speaker A",
      },
      {
        start: 9,
        end: 22,
        text: "The speaker introduces the topic, explains the main context, and describes the expected outcome clearly.",
        speaker: "Speaker A",
      },
      {
        start: 22,
        end: 36,
        text: "A second point covers customer needs, pricing considerations, and possible next steps for the project.",
        speaker: "Speaker A",
      },
      {
        start: 36,
        end: 44,
        text: "The recording closes with a concise summary and a professional call to action.",
        speaker: "Speaker A",
      },
    ];

    return {
      text: segments.map((segment) => segment.text).join(" "),
      segments,
      provider: this.name,
    };
  }
}

type DeepgramUtterance = {
  start: number;
  end: number;
  transcript: string;
  speaker?: number;
};

type DeepgramResponse = {
  results?: {
    utterances?: DeepgramUtterance[];
    channels?: Array<{
      alternatives?: Array<{
        transcript?: string;
        words?: Array<{
          start: number;
          end: number;
          punctuated_word?: string;
          word?: string;
          speaker?: number;
        }>;
      }>;
    }>;
  };
};

function speakerLabel(speaker?: number) {
  return typeof speaker === "number" ? `Speaker ${String.fromCharCode(65 + speaker)}` : undefined;
}

type DeepgramWord = {
  start: number;
  end: number;
  punctuated_word?: string;
  word?: string;
  speaker?: number;
};

function withSpeaker(segment: Omit<TranscriptSegment, "speaker">, speaker?: string): TranscriptSegment {
  return speaker ? { ...segment, speaker } : segment;
}

function wordsToSegments(words: DeepgramWord[] = []) {
  const segments: TranscriptSegment[] = [];
  let current: TranscriptSegment | null = null;

  for (const word of words) {
    const text = word.punctuated_word ?? word.word ?? "";
    const speaker = speakerLabel(word.speaker);

    if (!current || current.text.length > 180 || current.speaker !== speaker) {
      if (current) segments.push(current);
      current = withSpeaker({ start: word.start, end: word.end, text }, speaker);
    } else {
      current.end = word.end;
      current.text = `${current.text} ${text}`;
    }
  }

  if (current) segments.push(current);
  return segments;
}

export class DeepgramProvider implements STTProvider {
  name = "deepgram";

  async transcribe(fileUrl: string): Promise<TranscriptionResult> {
    const apiKey = process.env.DEEPGRAM_API_KEY;
    if (!apiKey) {
      throw new Error("DEEPGRAM_API_KEY is required when STT_PROVIDER=deepgram.");
    }

    const audio = await fs.promises.readFile(fileUrl);
    const extension = path.extname(fileUrl).toLowerCase();
    const contentType = contentTypes[extension] ?? "application/octet-stream";
    const model = process.env.DEEPGRAM_MODEL || "nova-3";
    const url = new URL("https://api.deepgram.com/v1/listen");
    url.searchParams.set("model", model);
    url.searchParams.set("smart_format", "true");
    url.searchParams.set("punctuate", "true");
    url.searchParams.set("utterances", "true");
    url.searchParams.set("diarize", "true");

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": contentType,
      },
      body: audio,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`Deepgram transcription failed (${response.status}): ${errorText || response.statusText}`);
    }

    const data = (await response.json()) as DeepgramResponse;
    const alternative = data.results?.channels?.[0]?.alternatives?.[0];
    const utterances = data.results?.utterances ?? [];
    const segments = utterances.length
      ? utterances.map((utterance) => ({
          ...withSpeaker(
            {
              start: utterance.start,
              end: utterance.end,
              text: utterance.transcript,
            },
            speakerLabel(utterance.speaker),
          ),
        }))
      : wordsToSegments(alternative?.words);
    const text = segments.length
      ? segments.map((segment) => segment.text).join(" ")
      : alternative?.transcript ?? "";

    if (!text.trim()) {
      throw new Error("Deepgram returned an empty transcript.");
    }

    return {
      text,
      segments,
      provider: this.name,
    };
  }
}

function getConfiguredProviderType(type: "openai" | "whisper" | "mock" | "deepgram") {
  if (process.env.STT_PROVIDER === "deepgram") return "deepgram";
  if (process.env.STT_PROVIDER === "mock") return "mock";
  if (process.env.STT_PROVIDER === "openai" || process.env.STT_PROVIDER === "whisper") return process.env.STT_PROVIDER;
  return type;
}

export class STTFactory {
  static getProvider(type: "openai" | "whisper" | "mock" | "deepgram" = "openai"): STTProvider {
    if (process.env.MOCK_AI === "true") {
      return new MockSTTProvider();
    }

    switch (getConfiguredProviderType(type)) {
      case "openai":
      case "whisper":
        return new OpenAIWhisperProvider();
      case "deepgram":
        return new DeepgramProvider();
      case "mock":
        return new MockSTTProvider();
      default:
        throw new Error(`Unsupported STT provider: ${type}`);
    }
  }
}
