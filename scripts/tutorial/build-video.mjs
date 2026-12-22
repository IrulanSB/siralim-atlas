#!/usr/bin/env node
/**
 * Builds the two final tutorial cuts from captured frames + original music.
 *
 *   node scripts/tutorial/build-video.mjs                  # both cuts, full pipeline
 *   node scripts/tutorial/build-video.mjs --cut=highlight  # only one cut
 *   node scripts/tutorial/build-video.mjs --music          # force music regeneration
 *   node scripts/tutorial/build-video.mjs --posters-only   # only refresh posters/thumbs/gif/timeline
 *
 * Reads   <TUTORIAL_WORK>/manifest.json + raw frames (from capture-tutorial.mjs)
 * Writes  public/media/tutorial/<stable asset names>, src/features/tutorial/timeline.json
 * Needs   ffmpeg/ffprobe (FFMPEG / FFPROBE env or the portable build under C:/Windows/Temp/opencode/video-prod)
 *         python + numpy for generate-music.py
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { CUTS, allShots, computeTimeline, FPS, WIDTH, HEIGHT } from './timeline.config.mjs';
import {
  ROOT, MEDIA_REL, makeTimelineJson, writeTimelineJson, buildCaptionCues, toVtt, toSrt, formatClock,
} from './timeline-lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d = '') => { const hit = args.find((a) => a.startsWith(`--${n}=`)); return hit ? hit.slice(n.length + 3) : d; };

const FFMPEG = process.env.FFMPEG || firstExisting([
  'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe',
  'ffmpeg',
]);
const FFPROBE = process.env.FFPROBE || firstExisting([
  'C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffprobe.exe',
  'ffprobe',
]);
const PYTHON = process.env.PYTHON || 'python';

function firstExisting(cands) {
  for (const c of cands) {
    if (c === 'ffmpeg' || c === 'ffprobe') return c;
    if (fs.existsSync(c)) return c;
  }
  return cands[cands.length - 1];
}

const WORK = process.env.TUTORIAL_WORK || 'C:/Windows/Temp/opencode/video-prod/tutorial';
const RAW = path.join(WORK, 'raw');
const CACHE = path.join(WORK, 'cache');
const CUTS_DIR = path.join(WORK, 'cuts');
const AUDIO_DIR = path.join(WORK, 'audio');
const MANIFEST_PATH = path.join(WORK, 'manifest.json');
const MEDIA = path.join(ROOT, 'public', 'media', 'tutorial');
for (const d of [CACHE, CUTS_DIR, AUDIO_DIR, MEDIA]) fs.mkdirSync(d, { recursive: true });

// Size budgets (bytes). Keep every file well under GitHub's 50 MB limit and the media folder under ~120 MB.
const BUDGET = {
  highlight: { v1080: 20 * 1024 * 1024, v720: 10 * 1024 * 1024 },
  full: { v1080: 42 * 1024 * 1024, v720: 24 * 1024 * 1024 },
};
/** AAC audio bitrate per cut/resolution (48 kHz stereo). 1080p uses 160k for the tour, 128k for the long cut. */
function audioKbpsFor(cutId, width) {
  if (cutId === 'highlight' && width === 1920) return 160;
  return 128;
}

function log(...a) { console.log(...a); }

function run(bin, argv, opts = {}) {
  const res = spawnSync(bin, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  if (res.status !== 0) {
    const tail = `${res.stdout || ''}\n${res.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
    throw new Error(`${path.basename(bin)} ${argv.slice(0, 8).join(' ')} … failed (${res.status}):\n${tail}`);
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

function fileHash(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
}

function concatQuote(p) {
  return `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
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
  // concat demuxer needs the last file repeated to honour its duration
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
  const total = writeFrameConcat(meta, framesDir, start, dur, concatFile);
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

function ensureMusic(cuts, force) {
  const script = path.join(ROOT, 'scripts', 'tutorial', 'generate-music.py');
  const scriptTime = fs.statSync(script).mtimeMs;
  const need = cuts.filter((c) => {
    const f = path.join(AUDIO_DIR, `music-${c}.wav`);
    return force || !fs.existsSync(f) || fs.statSync(f).mtimeMs < scriptTime;
  });
  if (need.length) {
    log(`[music] generating ${need.join(', ')} with numpy…`);
    run(PYTHON, [script, '--out', AUDIO_DIR, '--cuts', need.join(',')], { stdio: 'inherit' });
  }
}

/** Measures LUFS / true peak of an audio file via loudnorm's JSON report. */
function measureLoudness(file) {
  const res = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const text = `${res.stderr || ''}`;
  const m = text.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) throw new Error('loudnorm report not found');
  const data = JSON.parse(m[0]);
  return { inputI: Number(data.input_i), inputTp: Number(data.input_tp), inputLra: Number(data.input_lra) };
}

/** Muxes the final MP4 (video master + normalized music), two-pass ABR only when CRF overshoots. */
function encodeFinal({ master, music, duration, outFile, width, height, maxBytes, audioKbps, label }) {
  const mezz = path.join(CUTS_DIR, `${label}-audio.m4a`);
  const wavTmp = path.join(CUTS_DIR, `${label}-music.wav`);
  // 1) Loudness-normalize to -14 LUFS with true peak <= -1 dBTP, fade edges, exact duration.
  const meas = measureLoudness(music);
  const gainDb = -14.0 - meas.inputI;
  const needsLimiter = meas.inputTp + gainDb > -1.15;
  const fadeOut = 1.8;
  const limiter = needsLimiter ? ',alimiter=limit=0.85:attack=5:release=60:level=0' : '';
  const af = `atrim=0:${duration.toFixed(3)},asetpts=PTS-STARTPTS,volume=${gainDb.toFixed(2)}dB${limiter},afade=t=in:st=0:d=0.5,afade=t=out:st=${(duration - fadeOut).toFixed(3)}:d=${fadeOut},aresample=48000`;
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', music, '-af', af, '-c:a', 'pcm_s16le', wavTmp]);
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', wavTmp, '-c:a', 'aac', '-b:a', `${audioKbps}k`, '-ar', '48000', '-ac', '2', mezz]);
  fs.rmSync(wavTmp, { force: true });
  log(`[audio ${label}] ${meas.inputI.toFixed(2)} LUFS / TP ${meas.inputTp.toFixed(2)} dB → gain ${gainDb.toFixed(2)} dB${needsLimiter ? ' + limiter' : ''} → AAC ${audioKbps}k`);

  // 2) Two-pass ABR under the byte budget (CRF overshoots these budgets by 2–3x on 1080p UI capture).
  const totalKbps = Math.floor((maxBytes * 8) / duration / 1000 * 0.992);
  const vKbps = Math.max(120, totalKbps - audioKbps - 3);
  // Masters are full-range (yuvj420p) from JPEG frames; deliver standard limited-range BT.709 yuv420p.
  const colorChain = `in_range=full:in_color_matrix=bt601:out_range=limited:out_color_matrix=bt709:flags=lanczos,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709`;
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
  log(`[encode ${label}] two-pass ${vKbps}k video + ${audioKbps}k audio → ${(size / 1048576).toFixed(1)} MB (budget ${(maxBytes / 1048576).toFixed(1)} MB)`);
  return { mode: `2pass-${vKbps}k`, size };
}

function extractJpeg(srcFile, timeSec, width, height, outFile, quality = 4) {
  run(FFMPEG, ['-y', '-loglevel', 'error', '-ss', Math.max(0, timeSec).toFixed(3), '-i', srcFile, '-frames:v', '1', '-vf', `scale=${width}:${height}:flags=lanczos`, '-q:v', String(quality), outFile]);
}

/** Extracts a frame from a raw captured shot at `offset` seconds into the trimmed clip. */
function extractRawFrame(manifest, shotId, offset, width, height, outFile, quality = 4) {
  const meta = shotMeta(manifest, shotId);
  const start = meta.in + offset;
  // Pick the frame at/just before `start` and render it through ffmpeg.
  let pick = meta.frames[0];
  for (const f of meta.frames) {
    if (f.t / 1000 <= start) pick = f; else break;
  }
  const src = path.join(RAW, shotId, 'frames', pick.file);
  run(FFMPEG, ['-y', '-loglevel', 'error', '-i', src, '-frames:v', '1', '-vf', `scale=${width}:${height}:flags=lanczos`, '-q:v', String(quality), outFile]);
}

function buildCutMaster(cutId, manifest, cutTl) {
  const segFiles = [];
  const segDir = path.join(CACHE, `seg-${cutId}`);
  fs.mkdirSync(segDir, { recursive: true });
  for (const entry of cutTl.entries) {
    if (entry.kind === 'card') {
      const key = entry.cardKey === 'intro' ? 'intro' : entry.cardKey === 'outro' ? 'outro' : entry.key;
      const meta = cardMeta(manifest, key);
      // The intro card opens the film: skip its 1 s entrance animation so frame 0 is the finished title card
      // (also what the Tutorial page shows before playback) and skip the fade from black.
      const isIntro = key === 'intro';
      let start = 0;
      let fadeIn = 0.2;
      if (isIntro) {
        start = Math.max(0, Math.min(0.93, meta.duration - entry.duration - 0.03));
        fadeIn = 0;
        if (start + entry.duration > meta.duration + 0.02) throw new Error(`intro card: duration ${entry.duration}s does not fit raw card (${meta.duration.toFixed(2)}s)`);
      }
      const label = `card-${key.replace(/[^a-z0-9]+/gi, '-')}-${entry.duration}-${start.toFixed(2)}-${fadeIn}`;
      const mp4 = renderSegment({ framesDir: path.join(RAW, 'cards', key.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), 'frames'), meta, start, dur: entry.duration, outFile: null, label, fadeIn });
      segFiles.push({ type: 'card', key, mp4, entry });
    } else {
      const meta = shotMeta(manifest, entry.key);
      const target = entry.duration;
      const avail = meta.duration - meta.in;
      if (avail + 0.02 < target) {
        throw new Error(`shot ${entry.key}: target ${target}s does not fit raw clip (in=${meta.in.toFixed(2)} duration=${meta.duration.toFixed(2)} → ${avail.toFixed(2)}s available). Re-capture with a longer hold or shorten the target.`);
      }
      const label = `${entry.key}-${target}`;
      const mp4 = renderSegment({ framesDir: path.join(RAW, entry.key, 'frames'), meta, start: meta.in, dur: target, label });
      segFiles.push({ type: 'shot', key: entry.key, mp4, entry });
    }
  }
  // Concat video-only master with stream copy (all intermediates share encoder settings).
  const listFile = path.join(CUTS_DIR, `${cutId}-concat.txt`);
  fs.writeFileSync(listFile, segFiles.map((s) => `file ${concatQuote(s.mp4)}`).join('\n'));
  const master = path.join(CUTS_DIR, `${cutId}-video-1080p.mp4`);
  run(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', master]);
  const probe = ffprobeJson(master);
  const dur = Number(probe.format.duration);
  if (Math.abs(dur - cutTl.duration) > 0.25) {
    log(`[master ${cutId}] concat duration ${dur.toFixed(2)}s differs from timeline ${cutTl.duration}s → re-encoding master from segments`);
    const inputs = segFiles.flatMap((s) => ['-i', s.mp4]);
    const n = segFiles.length;
    const fc = `${segFiles.map((_, i) => `[${i}:v]`).join('')}concat=n=${n}:v=1:a=0[v]`;
    run(FFMPEG, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-t', cutTl.duration.toFixed(3), '-movflags', '+faststart', master]);
  }
  const p2 = ffprobeJson(master);
  log(`[master ${cutId}] ${Number(p2.format.duration).toFixed(3)}s · ${p2.streams[0].width}x${p2.streams[0].height} · ${p2.streams[0].r_frame_rate} · ${(fs.statSync(master).size / 1048576).toFixed(1)} MB`);
  return { master, segFiles };
}

function buildPostersAndThumbs(manifest) {
  const files = [];
  // Poster frames: strong UI moments (raw shots keep text crisp; scaled to 1280×720).
  const posters = [
    { shot: 'c4-fusion', offset: 6.4, out: 'poster-highlight.jpg' },   // Unified Workbench + live fusion preview
    { shot: 'c8-matrix', offset: 6.6, out: 'poster-full.jpg' },        // Compare arena verdict + Why cards
  ];
  for (const p of posters) {
    const out = path.join(MEDIA, p.out);
    extractRawFrame(manifest, p.shot, p.offset, 1280, 720, out, 4);
    // Keep posters <= 250 KB.
    let q = 4;
    while (fs.statSync(out).size > 250 * 1024 && q < 12) {
      q += 2;
      extractRawFrame(manifest, p.shot, p.offset, 1280, 720, out, q);
    }
    files.push(p.out);
    log(`[poster] ${p.out} ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
  }
  const thumbs = [
    ['shot-home.jpg', 'c1-home', 4.6],
    ['shot-workbench.jpg', 'c4-fusion', 6.4],
    ['shot-numbers.jpg', 'c6-overview', 5.2],
    ['shot-compare.jpg', 'c8-matrix', 6.6],
    ['shot-optimize.jpg', 'c7-results', 4.2],
    ['shot-upgrade.jpg', 'c5-plan', 5.0],
    ['shot-playbook.jpg', 'c9-rail', 5.6],
    ['shot-codex.jpg', 'c10-search', 8.6],
    ['shot-data.jpg', 'c11-data', 4.4],
    ['shot-submit.jpg', 'c12-form', 8.0],
  ];
  for (const [name, shot, offset] of thumbs) {
    const out = path.join(MEDIA, name);
    extractRawFrame(manifest, shot, Math.min(offset, Math.max(0.5, (manifest.shots[shot]?.actionLength ?? offset) - 0.5)), 640, 360, out, 5);
    files.push(name);
  }
  // Remove obsolete feature thumbnails from earlier UI generations.
  for (const oldName of ['shot-guides.jpg']) {
    const oldPath = path.join(MEDIA, oldName);
    if (fs.existsSync(oldPath)) {
      fs.rmSync(oldPath, { force: true });
      log(`[thumbs] removed obsolete ${oldName}`);
    }
  }
  log(`[thumbs] ${thumbs.length} feature cards written`);
  return files;
}

function buildPreviewGif(picksIn) {
  // Short looped montage from the final cut masters.
  const masters = {};
  for (const id of ['highlight', 'full']) {
    const f = path.join(CUTS_DIR, `${id}-video-1080p.mp4`);
    if (fs.existsSync(f)) masters[id] = f;
  }
  if (!Object.keys(masters).length) { log('[gif] no masters available; skipping preview.gif'); return; }
  const cut = Object.keys(masters)[0];
  let picks = (picksIn || []).filter((p) => masters[p.cut]);
  if (!picks.length) picks = [{ cut: 'highlight', time: 0.6, dur: 1.4 }];
  const inputs = [];
  picks.forEach((p) => { inputs.push('-ss', p.time.toFixed(2), '-t', p.dur.toFixed(2), '-i', masters[p.cut]); });
  const outPath = path.join(MEDIA, 'preview.gif');
  let fps = 12;
  let colors = 128;
  for (let attempt = 0; attempt < 4; attempt++) {
    const n = picks.length;
    const parts = picks.map((_, i) => `[${i}:v]fps=${fps},scale=960:-2:flags=lanczos,setpts=PTS-STARTPTS[c${i}]`).join(';');
    const concat = `${picks.map((_, i) => `[c${i}]`).join('')}concat=n=${n}:v=1:a=0,split[s1][s2]`;
    const fc = `${parts};${concat};[s1]palettegen=max_colors=${colors}:stats_mode=diff[p];[s2][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
    run(FFMPEG, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-loop', '0', '-gifflags', '+transdiff', '-f', 'gif', outPath]);
    const size = fs.statSync(outPath).size;
    if (size <= 4.8 * 1024 * 1024) break;
    if (attempt % 2 === 0) colors = Math.max(48, colors - 32); else fps = Math.max(10, fps - 1);
  }
  log(`[gif] preview.gif ${(fs.statSync(outPath).size / 1024).toFixed(0)} KB · ${picks.length} clips · ${fps} fps`);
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
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
if (!manifest.shots || !manifest.cards) throw new Error('manifest.json missing shots/cards — run capture-tutorial.mjs first');
const cutArg = opt('cut', 'both');
const cutIds = cutArg === 'both' ? ['highlight', 'full'] : [cutArg];
for (const c of cutIds) if (!CUTS[c]) throw new Error(`unknown cut ${c}`);
const cardRaw = {
  intro: manifest.cards.intro?.duration ?? 4,
  outro: manifest.cards.outro?.duration ?? 10,
};
// Sanity: every outro fits.
const timelines = {};
for (const c of cutIds) timelines[c] = computeTimeline(c, cardRaw);

const tStart = Date.now();
if (!flag('posters-only')) {
  ensureMusic(cutIds, flag('music'));
  for (const cutId of cutIds) {
    const cut = CUTS[cutId];
    const cutTl = timelines[cutId];
    log(`\n=== ${cut.label} (${cutId}) · ${formatClock(cutTl.duration)} · ${cutTl.entries.length} segments ===`);
    const { master } = buildCutMaster(cutId, manifest, cutTl);
    const music = path.join(AUDIO_DIR, `music-${cutId}.wav`);
    const b = BUDGET[cutId];
    encodeFinal({ master, music, duration: cutTl.duration, outFile: path.join(MEDIA, `${cut.fileBase}-1080p.mp4`), width: 1920, height: 1080, maxBytes: b.v1080, audioKbps: audioKbpsFor(cutId, 1920), label: `${cutId}-1080p` });
    encodeFinal({ master, music, duration: cutTl.duration, outFile: path.join(MEDIA, `${cut.fileBase}-720p.mp4`), width: 1280, height: 720, maxBytes: b.v720, audioKbps: audioKbpsFor(cutId, 1280), label: `${cutId}-720p` });
    verifyFinal(`${cutId}-1080p`, path.join(MEDIA, `${cut.fileBase}-1080p.mp4`), cutTl.duration);
    verifyFinal(`${cutId}-720p`, path.join(MEDIA, `${cut.fileBase}-720p.mp4`), cutTl.duration);
    // Soft captions
    const cues = buildCaptionCues(manifest, cutId, cutTl);
    fs.writeFileSync(path.join(MEDIA, `${cut.fileBase}.en.vtt`), toVtt(cues));
    fs.writeFileSync(path.join(MEDIA, `${cut.fileBase}.en.srt`), toSrt(cues));
    log(`[captions ${cutId}] ${cues.length} cues → ${cut.fileBase}.en.vtt / .srt`);
  }
}

buildPostersAndThumbs(manifest);

// timeline.json + transcripts + timeline-state for gif picks
const fileSizes = {};
for (const f of fs.readdirSync(MEDIA)) {
  if (f === 'preview.gif') continue;
  fileSizes[f] = fs.statSync(path.join(MEDIA, f)).size;
}
// Preview GIF moments: offsets live in scripts/tutorial/timeline-state.json, resolved against the final timeline.
const statePath = path.join(ROOT, 'scripts', 'tutorial', 'timeline-state.json');
let gifPicks = [];
try {
  const gifState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const tlFull = computeTimeline('full', cardRaw);
  const tlHi = computeTimeline('highlight', cardRaw);
  const tlMap = { full: tlFull, highlight: tlHi };
  gifPicks = (gifState.gifOffsets || []).map((g) => {
    const tl = tlMap[g.cut];
    const e = tl?.entries.find((x) => x.key === g.key);
    return e ? { cut: g.cut, time: e.start + g.offset, dur: g.dur } : null;
  }).filter(Boolean);
} catch (e) { log('[gif] offsets unreadable:', e.message); }
try { buildPreviewGif(gifPicks); } catch (e) { log('[gif] skipped:', e.message); }
fileSizes['preview.gif'] = fs.existsSync(path.join(MEDIA, 'preview.gif')) ? fs.statSync(path.join(MEDIA, 'preview.gif')).size : 0;

const tlResult = makeTimelineJson(manifest, fileSizes, { source: 'build-video' });
writeTimelineJson(tlResult);
fs.writeFileSync(path.join(MEDIA, 'transcript.md'), [
  '# Siralim Atlas Tutorial — Transcript',
  '',
  'Both cuts use burned-in bold captions plus soft WebVTT/SRT tracks, with an original music bed and no voice narration.',
  '',
  ...['highlight', 'full'].map((id) => tlResult.markdownByCut[id]),
].join('\n'));
log(`\n[timeline] wrote src/features/tutorial/timeline.json (${['highlight', 'full'].map((id) => `${id} ${tlResult.data.cuts[id].durationLabel}`).join(', ')})`);
const totalBytes = fs.readdirSync(MEDIA).reduce((n, f) => n + fs.statSync(path.join(MEDIA, f)).size, 0);
log(`[media] public/media/tutorial: ${(totalBytes / 1048576).toFixed(1)} MB across ${fs.readdirSync(MEDIA).length} files`);
for (const f of fs.readdirSync(MEDIA).sort()) log(`  ${f.padEnd(34)} ${(fs.statSync(path.join(MEDIA, f)).size / 1048576).toFixed(2)} MB`);
log(`Done in ${((Date.now() - tStart) / 60000).toFixed(1)} min.`);
