// Writes a placeholder src/features/tutorial/timeline.json from the timeline config
// (no transcripts, no file sizes). build-video.mjs overwrites it with the real timings.
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, makeTimelineJson, writeTimelineJson } from './timeline-lib.mjs';

const sizes = {};
const mediaDir = path.join(ROOT, 'public', 'media', 'tutorial');
if (fs.existsSync(mediaDir)) {
  for (const f of fs.readdirSync(mediaDir)) sizes[f] = fs.statSync(path.join(mediaDir, f)).size;
}
const result = makeTimelineJson(null, sizes, { source: 'placeholder' });
writeTimelineJson(result);
console.log('Wrote placeholder timeline.json:', Object.values(result.data.cuts).map((c) => `${c.id} ${c.durationLabel} (${c.description || c.duration}s)`).join(', '));
