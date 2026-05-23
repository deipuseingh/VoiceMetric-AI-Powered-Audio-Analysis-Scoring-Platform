# 🎙️ VoiceMetric: AI-Powered Audio Analysis & Scoring Platform

**VoiceMetric** is a robust, full-stack, AI-driven SaaS platform designed to automatically transcribe, analyze, and grade audio recordings. It transforms raw audio from sales calls, interviews, or customer support interactions into highly structured, actionable insights using an automated Quality Assurance (QA) pipeline.

---

## 🏗️ System Architecture

VoiceMetric is designed for high scalability, separation of concerns, and fault tolerance. Building a synchronous pipeline for large audio files often results in server timeouts. To solve this, the platform utilizes an **event-driven, asynchronous background architecture**.

### 🔄 Asynchronous Processing Pipeline

Because Speech-to-Text (STT) and Large Language Model (LLM) evaluations can take minutes to run, the frontend must never be blocked waiting for a response.

1. **Upload Phase:** The user uploads an audio file via the Next.js API (`/api/uploads`).
2. **Queueing:** The API immediately writes an `Upload` record to the database with a status of `UPLOADED` and drops a processing job into a **BullMQ** task queue. The API returns a `202 Accepted` status immediately.
3. **Background Worker:** A standalone Node.js process picks up the job from the Redis queue.
4. **Processing Stages:** The worker updates the database at every step, allowing the frontend to poll and show real-time progress:
   - 🟡 `TRANSCRIBING`: The audio is sent to the STT provider.
   - 🔵 `ANALYZING`: The transcript is summarized, and key topics/sentiments are extracted.
   - 🟣 `SCORING`: The LLM evaluates the transcript strictly against a custom JSON Scorecard.
   - 🟢 `COMPLETED` / 🔴 `FAILED`: The final state is reached.

---

## 🗄️ Database Schema & Services

We use **Prisma ORM** coupled with a highly relational PostgreSQL schema.

### Schema Breakdown

- **`ScorecardConfiguration`**: Stores dynamic JSON criteria (name, weight, description) that dictate how the AI should score the audio.
- **`Upload`**: The central entity tracking the file's URL, metadata, and current `ProcessingStatus`.
- **`Transcript`**: Stores the raw text and timestamped segments returned by the STT provider.
- **`Analysis`**: Stores the LLM's extraction data (Summary, Key Topics, Sentiment Arrays, Talk Ratios).
- **`Score`**: Stores individual 1-10 grades for every single criterion defined in the scorecard, including a weighted average and the AI's quoted reasoning.

### 🌐 Cloud Data Services (Neon & Upstash)

To support this schema seamlessly, the project uses two serverless providers:

- **Neon (PostgreSQL):** A highly scalable, serverless Postgres database used as our primary data store. Neon allows branching and zero-cost scaling during development.
- **Upstash (Redis):** A serverless Redis database used to power the **BullMQ** task queue, managing the communication between the Next.js API and the background worker securely over a `rediss://` TCP connection.

---

## 🧠 AI Strategy: The "No-Cost Production" Setup

Developing AI applications can quickly become expensive due to heavy API usage. **VoiceMetric is specifically engineered to be a "Zero-Cost Production" environment during development**, while maintaining the exact architectural patterns needed to switch to premium paid APIs seamlessly.

### 🗣️ Speech-to-Text (STT)

- **Current Choice:** **Deepgram (`nova-3`)**
- **Why?** Deepgram offers a highly generous free tier for developers with lightning-fast transcription and native speaker diarization.
- **Future Expansion:** We utilize an `STTFactory` pattern. If you wish to switch to OpenAI's Whisper model in the future, you do not need to rewrite the app. Simply change the `.env` variable `STT_PROVIDER=openai`, and the factory automatically routes requests to the native OpenAI SDK.

### 🤖 Large Language Model (LLM) Engine

- **Current Choice:** **GitHub Models (`gpt-4o`)**
- **Why?** Directly using OpenAI's API for heavy context windows (like massive transcripts) costs money per request. To keep development free, we utilize GitHub's free model inference API.
- **Strict Formatting:** Despite being free, the platform enforces strict JSON-schema outputs via `json_object` prompting or Zod schemas, guaranteeing the LLM never hallucinates the database structure.
- **Future Expansion:** The `LLMEngine` is designed with absolute flexibility. By setting `LLM_PROVIDER=openai` and providing an `OPENAI_API_KEY`, the application instantly switches to OpenAI's premium paid infrastructure.

---

## 🚀 Quick Start

**Prerequisites:**
Ensure you have active accounts/keys for Neon (Postgres), Upstash (Redis), Deepgram, and GitHub (Personal Access Token).

1. **Install Dependencies:**

   ```bash
   npm install
   ```

2. **Configure Environment (`.env`):**

   ```env
   DATABASE_URL="postgresql://user:pass@neon.tech/dbname"
   REDIS_URL="rediss://default:pass@upstash.io:6379"

   # Free-Tier AI Providers
   STT_PROVIDER="deepgram"
   DEEPGRAM_API_KEY="your_deepgram_key"

   LLM_PROVIDER="github"
   GITHUB_TOKEN="your_github_pat"
   ```

3. **Migrate the Database:**

   ```bash
   npx prisma db push
   ```

4. **Start the Application:**
   - Terminal 1 (Next.js API & UI): `npm run dev`
   - Terminal 2 (Background Queue Worker): `npm run worker`
