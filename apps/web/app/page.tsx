"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { defaultCriteria } from "../lib/scorecard";
import type { ScorecardCriterion } from "../lib/scorecard";

type Job = {
  id: string;
  originalName?: string;
  filename: string;
  status: string;
  statusMessage?: string;
  overallScore?: number;
  createdAt: string;
  scorecard?: { criteria: ScorecardCriterion[] };
  transcript?: { content: string; segments?: Array<{ start: number; end: number; text: string }> };
  analysis?: {
    summary: string;
    keyTopics?: string[];
    sentiment?: { overall?: string; segments?: Array<{ timestamp: string; sentiment: string; note: string }> };
    talkRatio?: Array<{ speaker: string; percentage: number }>;
    notableMoments?: Array<{ timestamp: string; quote: string; whyItMatters: string }>;
  };
  scores?: Array<{ criterion: string; score: number; weight: number; weightedScore: number; reasoning: string }>;
};

function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

const allowedAudioExtensions = [".mp3", ".wav", ".m4a", ".mp4"];

function isAllowedAudioFile(file: File) {
  const fileName = file.name.toLowerCase();
  return allowedAudioExtensions.some((extension) => fileName.endsWith(extension));
}

export default function Home() {
  const [criteria, setCriteria] = useState<ScorecardCriterion[]>(defaultCriteria);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [history, setHistory] = useState<Job[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const transcriptRef = useRef<HTMLDivElement>(null);

  const totalWeight = useMemo(() => criteria.reduce((sum, item) => sum + Number(item.weight || 0), 0), [criteria]);

  async function loadHistory() {
    try {
      const res = await fetch("/api/uploads");
      const data = await res.json();

      if (!res.ok) {
        setHistory([]);
        setError(data.error ?? "History is temporarily unavailable.");
        return;
      }

      setHistory(data.uploads ?? []);
    } catch {
      setHistory([]);
      setError("History is temporarily unavailable.");
    }
  }

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    if (!activeJobId) return;

    let stopped = false;
    const poll = async () => {
      const res = await fetch(`/api/jobs/${activeJobId}`);
      if (!res.ok || stopped) return;
      const data = await res.json();
      setJob(data.job);
      if (["COMPLETED", "FAILED"].includes(data.job.status)) {
        loadHistory();
        return;
      }
      setTimeout(poll, 2500);
    };

    poll();
    return () => {
      stopped = true;
    };
  }, [activeJobId]);

  function updateCriterion(index: number, patch: Partial<ScorecardCriterion>) {
    setCriteria((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  }

  function removeCriterion(index: number) {
    setCriteria((current) => current.filter((_, itemIndex) => itemIndex !== index));
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!isAllowedAudioFile(file)) {
      setSelectedFile(null);
      setError("Only MP3, WAV, M4A, and MP4 files are allowed.");
      event.target.value = "";
      return;
    }

    setError("");
    setSelectedFile(file);
  }

  async function submitUpload(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) {
      setError("Choose an audio file first.");
      return;
    }

    if (!isAllowedAudioFile(selectedFile)) {
      setError("Only MP3, WAV, M4A, and MP4 files are allowed.");
      return;
    }

    setUploading(true);
    setError("");

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("scorecardName", "Custom voice scorecard");
    formData.append("criteria", JSON.stringify(criteria));

    const res = await fetch("/api/uploads", { method: "POST", body: formData });
    const data = await res.json().catch(() => ({ error: "Upload failed." }));
    setUploading(false);

    if (!res.ok) {
      setError(data.error ?? "Upload failed.");
      return;
    }

    setActiveJobId(data.uploadId);
    setJob({ id: data.uploadId, filename: selectedFile.name, status: data.status, createdAt: new Date().toISOString() });
  }

  async function deleteUpload(uploadId: string) {
    setError("");

    const res = await fetch(`/api/jobs/${uploadId}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({ error: "Delete failed." }));

    if (!res.ok) {
      setError(data.error ?? "Delete failed.");
      return;
    }

    setHistory((current) => current.filter((item) => item.id !== uploadId));

    if (activeJobId === uploadId) {
      setActiveJobId(null);
      setJob(null);
    }
  }

  function scrollToSegment(index: number) {
    transcriptRef.current?.querySelector<HTMLElement>(`[data-segment="${index}"]`)?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }

  return (
    <main>
      <header className="topbar">
        <div>
          <p className="eyebrow">VoiceScore</p>
          <h1>Transcribe, analyze, and score uploaded speech.</h1>
        </div>
        <div className="score-pill">{job?.overallScore ? `${job.overallScore.toFixed(1)} / 10` : "No score yet"}</div>
      </header>

      <section className="workspace">
        <form className="panel upload-panel" onSubmit={submitUpload}>
          <div className="panel-heading">
            <h2>Upload</h2>
            <span>{uploading ? "Uploading..." : job?.status ?? "Ready"}</span>
          </div>

          <label className="dropzone">
            <input
              type="file"
              accept=".mp3,.wav,.m4a,.mp4,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,video/mp4"
              onChange={handleFileChange}
            />
            <span className="dropzone-content">
              <strong>{selectedFile ? selectedFile.name : "Choose MP3, WAV, M4A, or MP4"}</strong>
              <small>Only .mp3, .wav, .m4a, and .mp4 files are accepted</small>
            </span>
          </label>

          <div className="criteria-header">
            <h3>Scorecard</h3>
            <button type="button" onClick={() => setCriteria((current) => [...current, { name: "New criterion", weight: 10 }])}>
              Add
            </button>
          </div>

          <div className="criteria-list">
            {criteria.map((criterion, index) => (
              <div className="criterion-row" key={`${criterion.name}-${index}`}>
                <input value={criterion.name} onChange={(event) => updateCriterion(index, { name: event.target.value })} />
                <input
                  type="number"
                  min="1"
                  value={criterion.weight}
                  onChange={(event) => updateCriterion(index, { weight: Number(event.target.value) })}
                  aria-label={`${criterion.name} weight`}
                />
                <button type="button" onClick={() => removeCriterion(index)} disabled={criteria.length <= 1}>
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="form-footer">
            <span>Total weight: {totalWeight}</span>
            <button type="submit" disabled={uploading}>
              {uploading ? "Sending" : "Start processing"}
            </button>
          </div>
          {error ? <p className="error">{error}</p> : null}
        </form>

        <section className="panel status-panel">
          <div className="panel-heading">
            <h2>Job</h2>
            <span>{job?.statusMessage ?? "Waiting for upload"}</span>
          </div>
          <div className="status-steps">
            {["UPLOADED", "TRANSCRIBING", "ANALYZING", "SCORING", "COMPLETED"].map((status) => (
              <div className={job?.status === status ? "step active" : "step"} key={status}>
                {status.toLowerCase()}
              </div>
            ))}
          </div>
        </section>
      </section>

      <section className="results-grid">
        <section className="panel transcript-panel">
          <div className="panel-heading">
            <h2>Transcript</h2>
            <span>{job?.transcript?.segments?.length ?? 0} segments</span>
          </div>
          <div className="transcript" ref={transcriptRef}>
            {job?.transcript?.segments?.length ? (
              job.transcript.segments.map((segment, index) => (
                <button className="segment" data-segment={index} key={`${segment.start}-${index}`} onClick={() => scrollToSegment(index)}>
                  <time>{formatTime(segment.start)}</time>
                  <span>{segment.text}</span>
                </button>
              ))
            ) : (
              <p className="empty">{job?.transcript?.content ?? "Transcript will appear here."}</p>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Analysis</h2>
            <span>{job?.analysis?.sentiment?.overall ?? "Pending"}</span>
          </div>
          <p className="summary">{job?.analysis?.summary ?? "Analysis will appear after transcription."}</p>
          <div className="chips">
            {(job?.analysis?.keyTopics ?? []).map((topic) => (
              <span key={topic}>{topic}</span>
            ))}
          </div>
          <div className="mini-list">
            {(job?.analysis?.notableMoments ?? []).map((moment) => (
              <button type="button" key={`${moment.timestamp}-${moment.quote}`}>
                <time>{moment.timestamp}</time>
                <strong>{moment.quote}</strong>
                <span>{moment.whyItMatters}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Scorecard</h2>
            <span>{job?.overallScore ? `${job.overallScore.toFixed(1)} overall` : "Pending"}</span>
          </div>
          <div className="score-list">
            {(job?.scores ?? []).map((score) => (
              <article className="score-card" key={score.criterion}>
                <div>
                  <h3>{score.criterion}</h3>
                  <p>{score.reasoning}</p>
                </div>
                <strong>{score.score.toFixed(1)}</strong>
              </article>
            ))}
            {!job?.scores?.length ? <p className="empty">Scores will appear here.</p> : null}
          </div>
        </section>
      </section>

      <section className="history">
        <div className="section-title">
          <h2>History</h2>
          <button type="button" onClick={loadHistory}>Refresh</button>
        </div>
        <div className="history-list">
          {history.map((item) => (
            <div className="history-row" key={item.id}>
              <button type="button" className="history-item" onClick={() => setActiveJobId(item.id)}>
                <span>{item.originalName ?? item.filename}</span>
                <strong>{item.status}</strong>
                <em>{item.overallScore ? `${item.overallScore.toFixed(1)} / 10` : "Unscored"}</em>
              </button>
              <button type="button" className="delete-upload" onClick={() => deleteUpload(item.id)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
