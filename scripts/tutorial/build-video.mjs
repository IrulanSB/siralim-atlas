#!/usr/bin/env node
/**
 * Builds the ONE v4 tutorial walkthrough (1080p + 720p MP4, poster, captions, transcript,
 * timeline.json) from captured frames + original music.
 *
 *   node scripts/tutorial/build-video.mjs               # full pipeline
 *   node scripts/tutorial/build-video.mjs --music       # force music regeneration
 *   node scripts/tutorial/build-video.mjs --posters-only # refresh poster/captions/timeline only
 *
 * Reads   <TUTORIAL_WORK>/manifest.json + raw frames (from capture-tutorial.mjs)
 * Writes  public/media/tutorial/tutorial-walkthrough-{1080p,720p}.mp4, poster-walkthrough.jpg,
 *         tutorial-walkthrough.en.{vtt,srt}, transcript.md, src/features/tutorial/timeline.json
 * Needs   ffmpeg/ffprobe (FFMPEG / FFPROBE env or the portable build under C:/Windows/Temp/opencode/video-prod)
 *         python + numpy for generate-music.py
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { CUTS, computeTimeline, FPS, WIDTH, HEIGHT } from './timeline.config.mjs';
import {
  ROOT, makeTimelineJson, writeTimelineJson, buildCaptionCues, toVtt, toSrt, formatClock,
} from './timeline-lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);

function firstExisting(cands) {
  for (const c of cands) {
    if (c === 'ffmpeg' || c === 'ffprobe') return c;
    if (fs.existsSync(c)) return c;
  }
  return cands[cands.length - 1];
}

const FFMPEG = process.env.FFMPEG || firstExisting([
  'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe',
  'ffmpeg',
]);
const FFPROBE = process.env.FFPROBE || firstExisting([
  'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffprobe.exe',
  'ffprobe',
]);
const PYTHON = process.env.PYTHON || firstExisting([
  'C:/Users/iru/AppData/Roaming/uv/python/cpython-3.13-windows-x86_64-none/python.exe',
  'python',
]);

const WORK = process.env.TUTORIAL_WORK || 'C:/Windows/Temp/opencode/video-prod/tutorial-v4';
const RAW = path.join(WORK, 'raw');
const CACHE = path.join(WORK, 'cache');
const CUTS_DIR = path.join(WORK, 'cuts');
const AUDIO_DIR = path.join(WORK, 'audio');
const MANIFEST_PATH = path.join(WORK, 'manifest.json');
const MEDIA = path.join(ROOT, 'public', 'media', 'tutorial');
for (const d of [CACHE, CUTS_DIR, AUDIO_DIR, MEDIA]) fs.mkdirSync(d, { recursive: true });

const CUT = CUTS.walkthrough;
const BUDGET = { v1080: 16 * 1024 * 1024, v720: 8 * 1024 * 1024 };

function log(...a) { console.log(...a); }

function run(bin, argv, opts = {}) {
  const res = spawnSync(bin, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  if (res.status !== 0) {
    const tail = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
    throw new Error(`${path.basename(bin)} ${argv.slice(0, 8).join(' ')} failed (${res.status}):\n${tail}`);
  }
  return res;
}

function ffprobeJson(file) {
  const res = run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  return JSON.parse(res.stdout);
}

function sha1(text, len = 10) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, len);
}

function concatQuote(p) {
  return `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
}

/** Removes stale assets from earlier two-cut generations (keeps step-*.jpg visuals). */
function cleanStaleMedia() {
  if (!fs.existsSync(MEDIA)) return;
  for (const f of fs.readdirSync(MEDIA)) {
    const stale = /^tutorial-(full|highlight)/.test(f)
      || /^poster-(full|highlight)\./.test(f)
      || f === 'preview.gif'
      || /^shot-.*\.jpg$/.test(f)
      || f === 'transcript.md';
    if (stale) {
      fs.rmSync(path.join(MEDIA, f), { force: true });
      log(`[clean] removed stale ${f}`);
    }
  }
}

/** Builds an ffconcat list of frames covering [start, start+dur) of a raw clip. */
function writeFrameConcat(meta, framesDir, start, dur, outFile) {
  const winEnd = start + dur;
  const frames = meta.frames || [];
  if (!frames.length) throw new Error('no frames');
  const lines = ['ffconcat version 1.0'];
  let total = 0;
  let first = true;
  for (let i = 0; i < frames.length; i++) {
    const t = frames[i].t / 1000;
    const next = i + 1 < frames.length ? frames[i + 1].t / 1000 : meta.duration;
    const a = Math.max(t, start);
    const b = Math.min(next, winEnd);
    if (b - a <= 0.0005) {
      if (t > winEnd) break;
      continue;
    }
    if (t > winEnd) break;
    lines.push(`file ${concatQuote(path.join(framesDir, frames[i].file))}`);
    lines.push(`duration ${(b - a).toFixed(4)}`);
    total += b - a;
    first = false;
  }
  if (first) throw new Error(`no frames inside window ${start}..${winEnd}`);
  lines.push(`file ${concatQuote(path.join(framesDir, frames[frames.length - 1].file))}`);
  fs.writeFileSync(outFile, lines.join('\n'));
  return total;
}

/** Renders an intermediate 1080p30 clip (H.264 CRF 15) for one trimmed segment. */
function renderSegment({ framesDir, meta, start, dur, outFile, label, fadeIn = 0.2 }) {
  const base = path.join(CACHE, `${label}-${sha1(JSON.stringify({ n: meta.frames.length, f0: meta.frames[0]?.t, last: meta.frames[meta.frames.length - 1]?.t, stop: meta.duration, start, dur, fadeIn }))}`);
  const concatFile = `${base}.ffconcat`;
  const mp4 = `${base}.mp4`;
  if (fs.existsSync(mp4) && fs.statSync(mp4).size > 10000) return mp4;
  writeFrameConcat(meta, framesDir, start, dur, concatFile);
  const fadeOut = 0.2;
  const vf = [
    `fps=${FPS}`,
    `scale=${WIDTH}:${HEIGHT}:flags=lanczos`,
    'format=yuv420p',
    ...(fadeIn > 0 ? [`fade=t=in:st=0:d=${fadeIn}`] : []),
    `fade=t=out:st=${Math.max(0, dur - fadeOut).toFixed(3)}:d=${fadeOut}`,
  ].join(',');
  run(FFMPEG, [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatFile,
    '-vf', vf, '-r', String(FPS), '-t', dur.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p',
    '-profile:v', 'high', '-level', '4.1', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-bf', '2',
    '-movflags', '+faststart', '-an', mp4,
  ]);
  return mp4;
}

function cardMeta(manifest, key) {
  const meta = manifest.cards[key];
  if (!meta || !meta.frames || !meta.frames.length) throw new Error(`missing captured title card ${key}`);
  return meta;
}

function shotMeta(manifest, id) {
  const meta = manifest.shots[id];
  if (!meta) throw new Error(`missing captured shot ${id}`);
  if (meta.error) throw new Error(`shot ${id} failed during capture: ${meta.error}`);
  if (!meta.frames || !meta.frames.length) throw new Error(`shot ${id} has no frames`);
  return meta;
}

function ensureMusic(force) {
  const script = path.join(ROOT, 'scripts', 'tutorial', 'generate-music.py');
  const scriptTime = fs.statSync(script).mtimeMs;
  const f = path.join(AUDIO_DIR, 'music-walkthrough.wav');
  if (force || !fs.existsSync(f) || fs.statSync(f).mtimeMs < scriptTime) {
    log('[music] generating walkthrough bed with numpy.');
    run(PYTHON, [script, '--out', AUDIO_DIR, '--cuts', 'walkthrough'], { stdio: 'inherit' });
  }
}

function measureLoudness(file) {
  const res = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const text = `${res.stderr || ''}`;
  const m = text.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) throw new Error('loudnorm report not found');
  const data = JSON.parse(m[0]);
  return { inputI: Number(data.input_i), inputTp: Number(data.input_tp), inputLra: Number(data.input_lra) };
}

/** Muxes the final MP4 (video master + normalized music), two-pass ABR under the byte budget. */
function encodeFinal({ master, music, duration, outFile, width, height, maxBytes, audioKbps, label }) {
  const mezz = path.join(CUTS_DIR, `${label}-audio.m4a`);
  const wavTmp = path.join(CUTS_DIR, `${label}-music.wav`);
  const meas = measureLoudness(music);
  const gainDb = -14.0 - meas.inputI;
  const needsLimiter = meas.inputTp + gainDb > -1.15;
  const fadeOut = 1.8;
  const limiter = needsLimiter ? ',alimiter=limit=0.85:attack=5:release=60:level=0' : '';
  const af = `atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,volume=${gainDb.toFixed(2)}dB${limiter},afade=t=in:st=0:d=0.5,afade=t=out:st=${(duration - fadeOut).toFixed(3)}:d=${fadeOut},aresample=48000`;
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', music, '-af', af, '-c:a', 'pcm_s16le', wavTmp]);
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', wavTmp, '-c:a', 'aac', '-b:a', `${audioKbps}k`, '-ar', '48000', '-ac', '2', mezz]);
  fs.rmSync(wavTmp, { force: true });
  log(`[audio ${label}] ${meas.inputI.toFixed(2)} LUFS / TP ${meas.inputTp.toFixed(2)} dB -> gain ${gainDb.toFixed(2)} dB${needsLimiter ? ' + limiter' : ''} -> AAC ${audioKbps}k`);

  const totalKbps = Math.floor((maxBytes * 8) / duration / 1000 * 0.992);
  const vKbps = Math.max(160, totalKbps - audioKbps - 3);
  const colorChain = 'in_range=full:in_color_matrix=bt601:out_range=limited:out_color_matrix=bt709:flags=lanczos,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
  const scale = ['-vf', width === WIDTH ? `scale=${colorChain}` : `scale=${width}:${height}:${colorChain}`];
  const base = [
    '-c:v', 'libx264', '-preset', 'slower', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-g', '60', '-keyint_min', '30', '-bf', '5',
    '-x264-params', 'aq-mode=3:aq-strength=1.0:ref=5:deblock=1,1:rc-lookahead=60:me=umh:subme=8:trellis=2',
    ...(width === WIDTH ? ['-level', '4.1'] : ['-level', '3.1']),
  ];
  const passlog = path.join(CUTS_DIR, `${label}-2pass`);
  const nullOut = process.platform === 'win32' ? 'NUL' : '/dev/null';
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', master, ...scale, ...base, '-b:v', `${vKbps}k`, '-maxrate', `${Math.round(vKbps * 1.5)}k`, '-bufsize', `${Math.round(vKbps * 2.4)}k`, '-pass', '1', '-passlogfile', passlog, '-r', String(FPS), '-t', duration.toFixed(3), '-an', '-f', 'null', nullOut]);
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', master, '-i', mezz, ...scale, ...base, '-b:v', `${vKbps}k`, '-maxrate', `${Math.round(vKbps * 1.5)}k`, '-bufsize', `${Math.round(vKbps * 2.4)}k`, '-pass', '2', '-passlogfile', passlog, '-r', String(FPS), '-t', duration.toFixed(3), '-c:a', 'copy', '-movflags', '+faststart', '-shortest', outFile]);
  for (const f of fs.readdirSync(CUTS_DIR)) if (f.startsWith(`${label}-2pass`)) fs.rmSync(path.join(CUTS_DIR, f), { force: true });
  const size = fs.statSync(outFile).size;
  log(`[encode ${label}] two-pass ${vKbps}k video + ${audioKbps}k audio -> ${(size / 1048576).toFixed(1)} MB (budget ${(maxBytes / 1048576).toFixed(1)} MB)`);
  return { mode: `2pass-${vKbps}k`, size };
}

function extractJpeg(srcFile, timeSec, width, height, outFile, quality = 4) {
  run(FFMPEG, ['-y', '-loglevel', 'error', '-ss', Math.max(0, timeSec).toFixed(3), '-i', srcFile, '-frames:v', '1', '-vf', `scale=${width}:${height}:flags=lanczos`, '-q:v', String(quality), outFile]);
}

function buildMaster(manifest, cutTl) {
  const segFiles = [];
  const segDir = path.join(CACHE, 'seg');
  fs.mkdirSync(segDir, { recursive: true });
  for (const entry of cutTl.entries) {
    if (entry.kind === 'card') {
      const key = entry.key;
      const meta = cardMeta(manifest, key);
      const isIntro = key === 'intro';
      let start = 0;
      let fadeIn = 0.2;
      if (isIntro) {
        // Skip the card's entrance animation so frame 0 is the finished title card (also the poster fallback).
        start = Math.max(0, Math.min(0.72, meta.duration - entry.duration - 0.05));
        fadeIn = 0;
        if (start + entry.duration > meta.duration + 0.05) throw new Error(`intro card: duration ${entry.duration}s does not fit raw card (${meta.duration.toFixed(2)}s)`);
      } else if (entry.duration > meta.duration + 0.05) {
        throw new Error(`outro card: duration ${entry.duration}s does not fit raw card (${meta.duration.toFixed(2)}s)`);
      }
      const label = `card-${key}-${entry.duration}-${start.toFixed(2)}-${fadeIn}`;
      const mp4 = renderSegment({ framesDir: path.join(RAW, 'cards', key, 'frames'), meta, start, dur: entry.duration, outFile: null, label, fadeIn });
      segFiles.push({ type: 'card', key, mp4, entry });
    } else {
      const meta = shotMeta(manifest, entry.key);
      const target = entry.duration;
      const avail = meta.duration - meta.in;
      if (avail + 0.03 < target) {
        throw new Error(`shot ${entry.key}: target ${target}s does not fit raw clip (in=${meta.in.toFixed(2)} duration=${meta.duration.toFixed(2)} -> ${avail.toFixed(2)}s available). Re-capture.`);
      }
      const label = `${entry.key}-${target}`;
      const mp4 = renderSegment({ framesDir: path.join(RAW, entry.key, 'frames'), meta, start: meta.in, dur: target, label });
      segFiles.push({ type: 'shot', key: entry.key, mp4, entry });
    }
  }
  const listFile = path.join(CUTS_DIR, 'walkthrough-concat.txt');
  fs.writeFileSync(listFile, segFiles.map((s) => `file ${concatQuote(s.mp4)}`).join('\n'));
  const master = path.join(CUTS_DIR, 'walkthrough-video-1080p.mp4');
  run(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', master]);
  const probe = ffprobeJson(master);
  const dur = Number(probe.format.duration);
  if (Math.abs(dur - cutTl.duration) > 0.25) {
    log(`[master] concat duration ${dur.toFixed(2)}s differs from timeline ${cutTl.duration}s -> re-encoding master from segments`);
    const inputs = segFiles.flatMap((s) => ['-i', s.mp4]);
    const n = segFiles.length;
    const fc = `${segFiles.map((_, i) => `[${i}:v]`).join('')}concat=n=${n}:v=1:a=0[v]`;
    run(FFMPEG, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-t', cutTl.duration.toFixed(3), '-movflags', '+faststart', master]);
  }
  const p2 = ffprobeJson(master);
  log(`[master] ${Number(p2.format.duration).toFixed(3)}s · ${p2.streams[0].width}x${p2.streams[0].height} · ${p2.streams[0].r_frame_rate} · ${(fs.statSync(master).size / 1048576).toFixed(1)} MB`);
  return { master };
}

function buildPoster(master, cutTl) {
  // Strong UI moment: Workbench docked fusion preview with live callout (well inside the chapter).
  const ch = cutTl.chapters.find((c) => c.id === 'workbench') ?? cutTl.chapters[0];
  const at = ch.start + 4.9;
  const out = path.join(MEDIA, 'poster-walkthrough.jpg');
  let q = 4;
  extractJpeg(master, at, 1280, 720, out, q);
  while (fs.statSync(out).size > 250 * 1024 && q < 12) {
    q += 2;
    extractJpeg(master, at, 1280, 720, out, q);
  }
  log(`[poster] poster-walkthrough.jpg ${(fs.statSync(out).size / 1024).toFixed(0)} KB (t=${at.toFixed(1)}s, q=${q})`);
}

function verifyFinal(label, file, expectDuration) {
  const p = ffprobeJson(file);
  const v = p.streams.find((s) => s.codec_type === 'video');
  const a = p.streams.find((s) => s.codec_type === 'audio');
  const dur = Number(p.format.duration);
  const size = fs.statSync(file).size;
  const info = {
    file: path.basename(file), duration: dur, sizeMB: +(size / 1048576).toFixed(2),
    video: v ? `${v.codec_name}/${v.profile}/${v.pix_fmt}/${v.width}x${v.height}/${v.r_frame_rate}` : 'none',
    audio: a ? `${a.codec_name}/${a.sample_rate}Hz/${a.channels}ch/${Math.round(Number(a.bit_rate) / 1000)}kbps` : 'none',
  };
  log(`[verify ${label}] ${JSON.stringify(info)}`);
  if (Math.abs(dur - expectDuration) > 0.35) throw new Error(`${label}: duration ${dur} deviates from ${expectDuration}`);
  if (!v || v.codec_name !== 'h264') throw new Error(`${label}: video stream missing/not H.264`);
  if (!a || a.codec_name !== 'aac') throw new Error(`${label}: audio stream missing/not AAC`);
  if (size > 49 * 1024 * 1024) throw new Error(`${label}: file exceeds 49 MB (${(size / 1048576).toFixed(1)} MB)`);
  return info;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
cleanStaleMedia();
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
if (!manifest.shots || !manifest.cards) throw new Error('manifest.json missing shots/cards - run capture-tutorial.mjs first');
const cardRaw = {
  intro: manifest.cards.intro?.duration ?? 4,
  outro: manifest.cards.outro?.duration ?? 6,
};
const cutTl = computeTimeline(cardRaw);
const tStart = Date.now();

if (!flag('posters-only')) {
  ensureMusic(flag('music'));
  log(`\n=== ${CUT.label} (${formatClock(cutTl.duration)}) — ${cutTl.entries.length} segments ===`);
  const { master } = buildMaster(manifest, cutTl);
  const music = path.join(AUDIO_DIR, 'music-walkthrough.wav');
  encodeFinal({ master, music, duration: cutTl.duration, outFile: path.join(MEDIA, `${CUT.fileBase}-1080p.mp4`), width: 1920, height: 1080, maxBytes: BUDGET.v1080, audioKbps: 160, label: 'walkthrough-1080p' });
  encodeFinal({ master, music, duration: cutTl.duration, outFile: path.join(MEDIA, `${CUT.fileBase}-720p.mp4`), width: 1280, height: 720, maxBytes: BUDGET.v720, audioKbps: 128, label: 'walkthrough-720p' });
  verifyFinal('walkthrough-1080p', path.join(MEDIA, `${CUT.fileBase}-1080p.mp4`), cutTl.duration);
  verifyFinal('walkthrough-720p', path.join(MEDIA, `${CUT.fileBase}-720p.mp4`), cutTl.duration);
  const cues = buildCaptionCues(manifest, cutTl);
  fs.writeFileSync(path.join(MEDIA, `${CUT.fileBase}.en.vtt`), toVtt(cues));
  fs.writeFileSync(path.join(MEDIA, `${CUT.fileBase}.en.srt`), toSrt(cues));
  log(`[captions] ${cues.length} cues -> ${CUT.fileBase}.en.vtt / .srt`);
  buildPoster(master, cutTl);
} else {
  const master = path.join(CUTS_DIR, 'walkthrough-video-1080p.mp4');
  if (fs.existsSync(master)) buildPoster(master, cutTl);
}

// timeline.json + transcript (file sizes from the media directory)
const fileSizes = {};
for (const f of fs.readdirSync(MEDIA)) fileSizes[f] = fs.statSync(path.join(MEDIA, f)).size;
let tlResult = makeTimelineJson(manifest, fileSizes, { source: 'build-video' });
fs.writeFileSync(path.join(MEDIA, 'transcript.md'), tlResult.markdown + '\n');
fileSizes['transcript.md'] = fs.statSync(path.join(MEDIA, 'transcript.md')).size;
tlResult = makeTimelineJson(manifest, fileSizes, { source: 'build-video' });
writeTimelineJson(tlResult);
log(`\n[timeline] wrote src/features/tutorial/timeline.json (${tlResult.data.durationLabel}, ${tlResult.data.chapters.length} chapters)`);
const totalBytes = fs.readdirSync(MEDIA).reduce((n, f) => n + fs.statSync(path.join(MEDIA, f)).size, 0);
log(`[media] public/media/tutorial: ${(totalBytes / 1048576).toFixed(1)} MB across ${fs.readdirSync(MEDIA).length} files`);
for (const f of fs.readdirSync(MEDIA).sort()) log(`  ${f.padEnd(36)} ${(fs.statSync(path.join(MEDIA, f)).size / 1024).toFixed(0)} KB`);
log(`Done in ${((Date.now() - tStart) / 60000).toFixed(1)} min.`);
