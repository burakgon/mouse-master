// What a mouse can tap into the hand, by the names of the real ones: when, in ms, and how hard.
export interface Tap { id: string; name: string; beats: [ms: number, hard: number][] }
const every = (n: number, ms: number, hard: (i: number) => number, from = 0): [number, number][] => Array.from({ length: n }, (_, i) => [from + i * ms, hard(i)]);
export const TAPS: Tap[] = [
  { id: 'sharp', name: 'Sharp', beats: [[0, 1]] },
  { id: 'damp', name: 'Soft', beats: [[0, 0.5], [46, 0.22]] },
  { id: 'bump', name: 'Bump', beats: [[0, 1], [64, 0.5]] },
  { id: 'cushion', name: 'Cushion', beats: [[0, 0.6], [76, 0.34], [150, 0.16]] },
  { id: 'subtle', name: 'Subtle', beats: [[0, 0.34]] },
  { id: 'whisper', name: 'Whisper', beats: [[0, 0.18]] },
  { id: 'happy', name: 'Happy', beats: [[0, 0.45], [120, 0.7], [240, 1]] },
  { id: 'angry', name: 'Angry', beats: every(4, 74, () => 1) },
  { id: 'done', name: 'Done', beats: [[0, 0.5], [160, 1]] },
  { id: 'square', name: 'Square', beats: every(4, 190, () => 0.75) },
  { id: 'wave', name: 'Wave', beats: every(7, 84, (i) => 0.2 + 0.7 * Math.sin((i / 6) * Math.PI)) },
  { id: 'firework', name: 'Firework', beats: [[0, 0.3], [300, 1], [348, 0.7], [402, 0.5], [470, 0.34], [560, 0.2]] },
  { id: 'mad', name: 'Mad', beats: [[0, 1], [60, 0.6], [150, 1], [190, 0.8], [290, 1], [340, 0.5], [400, 1]] },
  { id: 'knock', name: 'Knock', beats: [[0, 1], [170, 0.9], [480, 1]] },
  { id: 'jingle', name: 'Jingle', beats: [[0, 0.5], [110, 0.8], [220, 0.5], [330, 1]] },
  { id: 'ringing', name: 'Ringing', beats: [...every(5, 52, () => 0.8), ...every(5, 52, () => 0.8, 480)] },
];
