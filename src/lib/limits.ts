import { ChorusError } from "@/lib/errors";

export const LIMITS = {
  maxRooms: 120,
  /** Private sample copies; does not count against maxRooms. */
  maxSampleRooms: 24,
  maxParticipantsPerRoom: 100,
  maxResponsesPerRound: 600,
  maxSortRunsPerRound: 100,
  maxRoundsPerRoom: 40,
  roomCodeLength: 8,
  createRoomPerHour: 12,
  createRoomGlobalPerHour: 40,
  openSamplePerHour: 20,
  openSampleGlobalPerHour: 60,
  joinPerMinute: 40,
  joinGlobalPerMinute: 200,
  writePerMinute: 90,
  writeGlobalPerMinute: 240,
  analyzePerRoomPerHour: 8,
  analyzeGlobalPerHour: 40,
  hostActionPerRoomPerHour: 60,
  hostActionGlobalPerHour: 200,
  openRoundPerRoomPerHour: 20,
} as const;

type Bucket = { times: number[] };

const buckets = new Map<string, Bucket>();

function prune(times: number[], windowMs: number, now: number) {
  const cut = now - windowMs;
  let i = 0;
  while (i < times.length && times[i]! < cut) i += 1;
  if (i > 0) times.splice(0, i);
}

/** Sliding-window rate limit. `key` should include action + client identity. */
export function assertRateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { times: [] };
    buckets.set(key, bucket);
  }
  prune(bucket.times, windowMs, now);
  if (bucket.times.length >= max) {
    throw new ChorusError("Too many requests. Wait a moment and try again.", 429);
  }
  bucket.times.push(now);
  // Bound map growth in long-lived processes.
  if (buckets.size > 5000) {
    for (const [id, entry] of buckets) {
      prune(entry.times, windowMs, now);
      if (entry.times.length === 0) buckets.delete(id);
    }
  }
}

export function resetRateLimitsForTests() {
  buckets.clear();
}
