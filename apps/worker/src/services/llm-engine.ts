import { z } from "zod";
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";

const EvaluationSchema = z.object({
  analysis: z.object({
    summary: z.string(),
    keyTopics: z.array(z.string()),
    sentiment: z.object({
      overall: z.string(),
      segments: z.array(
        z.object({
          timestamp: z.string(),
          sentiment: z.string(),
          note: z.string(),
        }),
      ),
    }),
    talkRatio: z.array(
      z.object({
        speaker: z.string(),
        percentage: z.number(),
      }),
    ),
    notableMoments: z.array(
      z.object({
        timestamp: z.string(),
        quote: z.string(),
        whyItMatters: z.string(),
      }),
    ),
  }),
  scores: z.array(
    z.object({
      criterion: z.string(),
      score: z.number().min(1).max(10),
      weight: z.number(),
      reasoning: z.string(),
    }),
  ),
  overallScore: z.number().min(1).max(10),
});

export type EvaluationResult = z.infer<typeof EvaluationSchema>;

type LLMProvider = "openai" | "github";

function getLLMProvider(): LLMProvider {
  return process.env.LLM_PROVIDER === "github" ? "github" : "openai";
}

function getModel(provider: LLMProvider, fallbackModel: string) {
  if (provider === "github") {
    return process.env.GITHUB_MODEL || "openai/gpt-4o";
  }

  return process.env.OPENAI_MODEL || fallbackModel;
}

function createClient(provider: LLMProvider) {
  if (provider === "github") {
    if (!process.env.GITHUB_TOKEN) {
      throw new Error("GITHUB_TOKEN is required when LLM_PROVIDER=github.");
    }

    return new OpenAI({
      apiKey: process.env.GITHUB_TOKEN,
      baseURL: process.env.GITHUB_MODELS_BASE_URL || "https://models.github.ai/inference",
    });
  }

  return new OpenAI();
}

function buildSystemPrompt(criteriaConfig: unknown) {
  return `
You are an expert speech and quality analyst.

Analyze first, then score separately.

Scorecard criteria:
${JSON.stringify(criteriaConfig, null, 2)}

Rules:
- Do not invent, remove, or rename criteria.
- Score each criterion from 1 to 10.
- Use each provided weight exactly.
- Each criterion needs a one-sentence justification.
- overallScore must be the weighted average, normalized to a 1-10 scale.
- If speaker labels are absent, return one talkRatio item for "Unknown speaker" at 100.
`;
}

function extractJsonObject(content: string) {
  const trimmed = content.trim();

  if (trimmed.startsWith("{")) {
    return trimmed;
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return trimmed;
}

export class LLMEngine {
  constructor(private model: string = "gpt-4o") {}

  async evaluate(transcript: string, criteriaConfig: unknown): Promise<EvaluationResult> {
    if (process.env.MOCK_AI === "true") {
      return createMockEvaluation(criteriaConfig);
    }

    const provider = getLLMProvider();
    const client = createClient(provider);
    const model = getModel(provider, this.model);
    const systemPrompt = buildSystemPrompt(criteriaConfig);

    if (provider === "github") {
      const completion = await client.chat.completions.create({
        model,
        messages: [
          {
            role: "system",
            content: `${systemPrompt}

Return only valid JSON with this exact shape:
{
  "analysis": {
    "summary": "string",
    "keyTopics": ["string"],
    "sentiment": {
      "overall": "string",
      "segments": [{ "timestamp": "string", "sentiment": "string", "note": "string" }]
    },
    "talkRatio": [{ "speaker": "string", "percentage": 100 }],
    "notableMoments": [{ "timestamp": "string", "quote": "string", "whyItMatters": "string" }]
  },
  "scores": [{ "criterion": "string", "score": 1, "weight": 1, "reasoning": "string" }],
  "overallScore": 1
}`,
          },
          { role: "user", content: `Transcript:\n\n${transcript}` },
        ],
        response_format: { type: "json_object" },
      });

      const content = completion.choices[0]?.message.content;
      if (!content) {
        throw new Error("GitHub Models returned an empty response.");
      }

      return EvaluationSchema.parse(JSON.parse(extractJsonObject(content)));
    }

    const completion = await client.chat.completions.parse({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Transcript:\n\n${transcript}` },
      ],
      response_format: zodResponseFormat(EvaluationSchema, "transcript_evaluation"),
    });

    const parsedResult = completion.choices[0]?.message.parsed;

    if (!parsedResult) {
      throw new Error("LLM failed to return structured analysis and scoring.");
    }

    return parsedResult;
  }
}

function createMockEvaluation(criteriaConfig: unknown): EvaluationResult {
  const criteria = Array.isArray(criteriaConfig)
    ? criteriaConfig
        .map((criterion) => {
          if (!criterion || typeof criterion !== "object") return null;
          const value = criterion as Record<string, unknown>;
          return {
            criterion: String(value.name ?? "Criterion"),
            weight: Number(value.weight ?? 1),
          };
        })
        .filter((criterion): criterion is { criterion: string; weight: number } => Boolean(criterion?.criterion))
    : [
        { criterion: "Clarity", weight: 30 },
        { criterion: "Relevance", weight: 30 },
        { criterion: "Professionalism", weight: 20 },
        { criterion: "Conciseness", weight: 20 },
      ];

  const scores = criteria.map((criterion, index) => ({
    criterion: criterion.criterion,
    weight: Number.isFinite(criterion.weight) && criterion.weight > 0 ? criterion.weight : 1,
    score: Math.max(7, 9 - (index % 3)),
    reasoning: `Demo mode score for ${criterion.criterion}; disable MOCK_AI for live evaluation.`,
  }));

  const totalWeight = scores.reduce((sum, score) => sum + score.weight, 0) || 1;
  const overallScore = scores.reduce((sum, score) => sum + score.score * score.weight, 0) / totalWeight;

  return {
    analysis: {
      summary:
        "Demo analysis: the recording is structured, mostly clear, and covers the main topic with a concise ending.",
      keyTopics: ["Project context", "Customer needs", "Pricing", "Next steps"],
      sentiment: {
        overall: "Positive",
        segments: [
          {
            timestamp: "0:00",
            sentiment: "Neutral",
            note: "The opening establishes context.",
          },
          {
            timestamp: "0:22",
            sentiment: "Positive",
            note: "The speaker explains value and next steps.",
          },
        ],
      },
      talkRatio: [{ speaker: "Speaker A", percentage: 100 }],
      notableMoments: [
        {
          timestamp: "0:22",
          quote: "customer needs, pricing considerations, and possible next steps",
          whyItMatters: "This is the clearest business-oriented moment in the demo transcript.",
        },
      ],
    },
    scores,
    overallScore: Number(overallScore.toFixed(1)),
  };
}
