/**
 * Shared timeline / caption / transcript helpers for the single walkthrough cut.
 * Keeps the Tutorial page data in lockstep with the final MP4s.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD_RAW, CUTS, computeTimeline, round3 } from './timeline.config.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TIMELINE_JSON = path.join(ROOT, 'src', 'features', 'tutorial', 'timeline.json');
export const MEDIA_REL = 'media/tutorial';

export function pad2(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

/** m:ss (floor). Matches formatTime() in src/features/tutorial/tutorialData.ts. */
export function formatClock(sec) {
  const total = Math.max(0, Math.floor(sec + 1e-6));
  return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
}

function srtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${String(r).padStart(3, '0')}`;
}

function vttTime(sec) {
  return srtTime(sec).replace(',', '.');
}

/** Soft caption cues clipped to the trimmed window of every shot. */
export function buildCaptionCues(manifest, cutTimeline) {
  const cues = [];
  for (const entry of cutTimeline.entries) {
    if (entry.kind !== 'shot') continue;
    const raw = manifest?.shots?.[entry.key];
    if (!raw || !Array.isArray(raw.captions)) continue;
    const inT = raw.in ?? 0;
    const outT = inT + entry.duration;
    for (const cap of raw.captions) {
      const text = String(cap.text || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const rawStart = Math.max(cap.start, inT);
      const rawEnd = Math.min(cap.end, outT);
      if (rawEnd - rawStart < 0.25) continue;
      const start = round3(entry.start + Math.max(0, rawStart - inT));
      const end = round3(Math.min(entry.end, entry.start + (rawEnd - inT)));
      if (end - start < 0.25) continue;
      cues.push({ start, end, text, shotId: entry.key });
    }
  }
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].end > cues[i + 1].start) cues[i].end = cues[i + 1].start;
  }
  return cues.filter((c) => c.end - c.start >= 0.2);
}

export function toVtt(cues) {
  const lines = ['WEBVTT', ''];
  cues.forEach((cue, i) => {
    lines.push(`${i + 1}`);
    lines.push(`${vttTime(cue.start)} --> ${vttTime(cue.end)}`);
    lines.push(cue.text);
    lines.push('');
  });
  return lines.join('\n');
}

export function toSrt(cues) {
  const lines = [];
  cues.forEach((cue, i) => {
    lines.push(`${i + 1}`);
    lines.push(`${srtTime(cue.start)} --> ${srtTime(cue.end)}`);
    lines.push(cue.text);
    lines.push('');
  });
  return lines.join('\n');
}

/** Transcript = chapter headings plus the caption lines inside each chapter. */
export function buildTranscript(cutTimeline, cues) {
  const out = [];
  for (const ch of cutTimeline.chapters) {
    const lines = cues.filter((c) => c.start >= ch.start - 0.001 && c.start < ch.end - 0.001);
    out.push({
      chapterId: ch.id,
      title: ch.title,
      start: ch.start,
      lines: lines.map((c) => ({ start: c.start, end: c.end, text: c.text })),
    });
  }
  return out;
}

export function buildMarkdownTranscript(cut, tl, transcript) {
  const lines = [];
  lines.push(`# Siralim Atlas Tutorial — Transcript`);
  lines.push('');
  lines.push(`**${cut.label}** (${formatClock(tl.duration)}) — burned-in captions plus soft \`.vtt\` / \`.srt\` tracks. Original music bed, no voice narration.`);
  lines.push('');
  lines.push('| Chapter | Start |');
  lines.push('| --- | --- |');
  for (const ch of tl.chapters) lines.push(`| ${ch.title} | ${formatClock(ch.start)} |`);
  lines.push('');
  for (const section of transcript) {
    const ch = tl.chapters.find((c) => c.id === section.chapterId);
    lines.push(`## ${section.title} (${formatClock(ch?.start ?? 0)})`);
    lines.push('');
    if (section.lines.length === 0) {
      lines.push('_Title card — no caption lines._');
      lines.push('');
    } else {
      for (const line of section.lines) lines.push(`- \`${formatClock(line.start)}\` ${line.text}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}

export function mediaNames(cut) {
  const b = cut.fileBase;
  return {
    video: `${b}-1080p.mp4`,
    video720: `${b}-720p.mp4`,
    poster: 'poster-walkthrough.jpg',
    captionsVtt: `${b}.en.vtt`,
    captionsSrt: `${b}.en.srt`,
  };
}

/**
 * Builds the JSON consumed by src/features/tutorial/tutorialData.ts.
 * `manifest` may be null (placeholder mode); `fileSizes` maps media file names to bytes.
 */
export function makeTimelineJson(manifest, fileSizes = {}, opts = {}) {
  const cutDef = CUTS.walkthrough;
  const cardRaw = {
    intro: manifest?.cards?.intro?.duration ?? CARD_RAW.intro,
    outro: manifest?.cards?.outro?.duration ?? CARD_RAW.outro,
  };
  const cutTl = computeTimeline(cardRaw);
  const cues = buildCaptionCues(manifest, cutTl);
  const transcript = buildTranscript(cutTl, cues);
  const names = mediaNames(cutDef);
  const durationLabel = formatClock(cutTl.duration);
  const files = {};
  for (const f of [names.video, names.video720, names.poster, names.captionsVtt, names.captionsSrt, 'transcript.md']) {
    if (fileSizes[f]) files[f] = fileSizes[f];
  }
  const data = {
    version: 2,
    source: opts.source || 'placeholder',
    generatedAt: opts.generatedAt || new Date().toISOString(),
    id: cutDef.id,
    label: cutDef.label,
    tagline: cutDef.tagline,
    duration: cutTl.duration,
    durationLabel,
    video: names.video,
    video720: names.video720,
    poster: names.poster,
    captionsVtt: names.captionsVtt,
    captionsSrt: names.captionsSrt,
    chapters: cutTl.chapters,
    transcript,
    files,
  };
  const markdown = buildMarkdownTranscript(cutDef, cutTl, transcript);
  return { data, markdown };
}

export function writeTimelineJson(result) {
  fs.mkdirSync(path.dirname(TIMELINE_JSON), { recursive: true });
  fs.writeFileSync(TIMELINE_JSON, JSON.stringify(result.data, null, 2) + '\n', 'utf8');
}
