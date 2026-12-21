/** Aggregates every scene module (shot id → { topic, run(ctx) }). */
import { PART1 } from './scenes/part1.mjs';
import { PART2 } from './scenes/part2.mjs';
import { PART3 } from './scenes/part3.mjs';
import { PART4 } from './scenes/part4.mjs';

export const SCENES = {
  ...PART1,
  ...PART2,
  ...PART3,
  ...PART4,
};
