import { randomBytes } from "crypto";
import { DEMO_CODE } from "@/lib/demo";
import { ChorusError } from "@/lib/errors";
import { liveConcepts } from "@/lib/group";
import {
  groupLocallyWithLens,
  isLensId,
  lensById,
  publicCategories,
  publicLenses,
} from "@/lib/lenses";
import { assertRateLimit, LIMITS, resetRateLimitsForTests } from "@/lib/limits";
import { groupWithModel, llmConfig } from "@/lib/llm";
import {
  clearPayloadForTests,
  loadVersionedPayload,
  savePayloadIfVersion,
  type ChorusPayload,
} from "@/lib/persistence";
import { SAMPLE_LINES, SAMPLE_PROMPT, SAMPLE_TITLE, type SampleLine } from "@/lib/sample";
import { hashSecret, hashedForm, mintSecret, secretsMatch } from "@/lib/secrets";
import {
  buildSortResults,
  scoreRun,
  shuffleOrder,
  type SortRaceConfig,
  type SortRun,
} from "@/lib/sort-race";
import type {
  Analysis,
  Concept,
  CreateRoomInput,
  HostSnapshot,
  LensId,
  OpenSortRaceInput,
  RoundKind,
  RoundStatus,
  StudentSnapshot,
} from "@/lib/types";

type Room = {
  id: string;
  code: string;
  /** SHA-256 of the host key (or legacy plaintext hex during migration). */
  hostKey: string;
  title: string;
  createdAt: number;
  isDemo: boolean;
  showCloudToStudents: boolean;
  maxPerPerson: number;
  askForNames: boolean;
};

type Round = {
  id: string;
  roomId: string;
  index: number;
  prompt: string;
  status: RoundStatus;
  kind: RoundKind;
  createdAt: number;
  sortRace: SortRaceConfig | null;
};

type Participant = {
  id: string;
  roomId: string;
  /** SHA-256 of the seat token (or legacy plaintext hex during migration). */
  token: string;
  /** Stable device identity hash so rejoining cannot reset per-person caps. */
  clientKeyHash: string | null;
  displayName: string | null;
  unnamedIndex: number | null;
  scriptKey: string | null;
  createdAt: number;
};

type ResponseRow = {
  id: string;
  roundId: string;
  participantId: string;
  text: string;
  hidden: boolean;
  createdAt: number;
};

type DB = {
  rooms: Room[];
  rounds: Round[];
  participants: Participant[];
  responses: ResponseRow[];
  analyses: Analysis[];
  sortRuns: SortRun[];
};

type ReplayState = {
  cursor: number;
  total: number;
  code: string;
  timer: ReturnType<typeof setInterval> | null;
};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function runtime() {
  const globalStore = globalThis as typeof globalThis & {
    __chorusRuntime?: { replay: ReplayState | null };
  };
  if (!globalStore.__chorusRuntime) globalStore.__chorusRuntime = { replay: null };
  return globalStore.__chorusRuntime;
}

function emptyDb(): DB {
  return { rooms: [], rounds: [], participants: [], responses: [], analyses: [], sortRuns: [] };
}

function normalizeAnalysis(raw: Analysis): Analysis {
  const lens = lensById(raw.lensId);
  return {
    ...raw,
    lensId: lens.id,
    layout: raw.layout ?? lens.layout,
    bucketLabels: raw.bucketLabels ?? null,
    pairs: raw.pairs ?? [],
  };
}

function normalizeDb(raw: DB): DB {
  return {
    rooms: raw.rooms ?? [],
    rounds: (raw.rounds ?? []).map((round) => ({
      ...round,
      kind: round.kind ?? "discussion",
      sortRace: round.sortRace ?? null,
    })),
    participants: (raw.participants ?? []).map((participant) => ({
      ...participant,
      clientKeyHash: participant.clientKeyHash ?? null,
    })),
    responses: raw.responses ?? [],
    analyses: (raw.analyses ?? []).map((analysis) => normalizeAnalysis(analysis)),
    sortRuns: raw.sortRuns ?? [],
  };
}

function analysisForRound(db: DB, roundId: string, preferred?: LensId | null) {
  const rows = db.analyses.filter((item) => item.roundId === roundId);
  if (preferred) {
    const match = [...rows].reverse().find((item) => item.lensId === preferred);
    if (match) return match;
  }
  return rows.at(-1) ?? null;
}

type LoadedDb = { db: DB; version: number };

let writeChain: Promise<unknown> = Promise.resolve();

async function readDb(): Promise<DB> {
  return (await readVersionedDb()).db;
}

async function readVersionedDb(): Promise<LoadedDb> {
  const envelope = await loadVersionedPayload();
  if (!envelope) {
    const db = emptyDb();
    if (process.env.CHORUS_SKIP_SEED !== "1") insertSampleRoom(db, "full", { code: DEMO_CODE });
    const saved = await savePayloadIfVersion(db as unknown as ChorusPayload, 0);
    if (!saved) return readVersionedDb();
    return { db, version: 1 };
  }
  return { db: normalizeDb(envelope.payload as DB), version: envelope.version };
}

/**
 * Serialize writers in-process and compare-and-swap the durable version so
 * overlapping requests cannot silently overwrite each other.
 */
async function updateDb<T>(fn: (db: DB) => T | Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { db, version } = await readVersionedDb();
      const result = await fn(db);
      const saved = await savePayloadIfVersion(db as unknown as ChorusPayload, version);
      if (saved) return result;
    }
    throw new ChorusError("The room is busy. Try again in a moment.", 409);
  };
  const next = writeChain.then(run, run);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function rid(prefix: string) {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

function cleanClientKey(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new ChorusError("That device key is not valid.", 400);
  const text = value.trim();
  if (text.length < 16 || text.length > 80) {
    throw new ChorusError("That device key is not valid.", 400);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new ChorusError("That device key is not valid.", 400);
  }
  return text;
}

function cleanLine(value: unknown, label: string, max: number) {
  if (typeof value !== "string") throw new ChorusError(`${label} is missing.`, 400);
  const text = value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length < 1 || text.length > max) {
    throw new ChorusError(`${label} needs 1–${max} characters.`, 400);
  }
  return text;
}

function cleanResponse(value: unknown) {
  if (typeof value !== "string") throw new ChorusError("Write a response first.", 400);
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) throw new ChorusError("Write a response first.", 400);
  if (text.length > 500) throw new ChorusError("Keep it to 500 characters.", 400);
  return text;
}

function cleanName(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") throw new ChorusError("That name is not valid.", 400);
  const text = value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length > 40) throw new ChorusError("Names can be at most 40 characters.", 400);
  return text;
}

function mustRoom(db: DB, code: string) {
  const normalized = code.trim().toUpperCase();
  const room = db.rooms.find((item) => item.code === normalized);
  if (!room) throw new ChorusError("No room with that code.", 404);
  return room;
}

function mustHost(db: DB, code: string, hostKey: string) {
  const room = mustRoom(db, code);
  if (!secretsMatch(hostKey, room.hostKey)) {
    throw new ChorusError("That host key does not open this room.", 401);
  }
  room.hostKey = hashedForm(hostKey);
  return room;
}

function latestRound(db: DB, room: Room) {
  const rounds = db.rounds.filter((round) => round.roomId === room.id);
  if (rounds.length === 0) throw new ChorusError("This room has no question yet.", 404);
  return rounds.reduce((latest, round) => (round.index > latest.index ? round : latest));
}

function mustParticipant(db: DB, room: Room, token: string) {
  const participant = db.participants.find(
    (item) => item.roomId === room.id && secretsMatch(token, item.token),
  );
  if (!participant) throw new ChorusError("This seat is no longer valid. Join again.", 401);
  participant.token = hashedForm(token);
  return participant;
}

function labelFor(participant: Participant) {
  if (participant.displayName) return participant.displayName;
  return `Unnamed · ${participant.unnamedIndex ?? 1}`;
}

function publicParticipant(participant: Participant) {
  return {
    id: participant.id,
    label: labelFor(participant),
    sharedName: participant.displayName !== null,
  };
}

function stopReplay() {
  const state = runtime();
  if (state.replay?.timer) clearInterval(state.replay.timer);
  state.replay = null;
}

function addScripted(db: DB, line: SampleLine, createdAt: number, code: string) {
  const room = db.rooms.find((item) => item.code === code);
  if (!room) return;
  const round = latestRound(db, room);
  let participant = db.participants.find(
    (item) => item.roomId === room.id && item.scriptKey === line.who,
  );
  if (!participant) {
    participant = {
      id: rid("p"),
      roomId: room.id,
      token: hashSecret(mintSecret()),
      clientKeyHash: null,
      displayName: line.name,
      unnamedIndex: line.name
        ? null
        : db.participants.filter((item) => item.roomId === room.id && !item.displayName).length +
          1,
      scriptKey: line.who,
      createdAt,
    };
    db.participants.push(participant);
  }
  db.responses.push({
    id: rid("r"),
    roundId: round.id,
    participantId: participant.id,
    text: line.text,
    hidden: false,
    createdAt,
  });
}

function insertSampleRoom(
  db: DB,
  mode: "full" | "shell",
  options: { code: string; hostKey?: string },
) {
  const now = Date.now();
  const plaintextHost =
    options.hostKey && options.hostKey.length >= 24 ? options.hostKey : mintSecret();
  const room: Room = {
    id: rid("room"),
    code: options.code,
    hostKey: hashSecret(plaintextHost),
    title: SAMPLE_TITLE,
    createdAt: now,
    isDemo: true,
    showCloudToStudents: false,
    maxPerPerson: 4,
    askForNames: true,
  };
  const started = now - SAMPLE_LINES.length * 20_000;
  db.rooms.push(room);
  db.rounds.push({
    id: rid("round"),
    roomId: room.id,
    index: 1,
    prompt: SAMPLE_PROMPT,
    status: "open",
    kind: "discussion",
    createdAt: started,
    sortRace: null,
  });
  if (mode === "shell") return { room, hostKey: plaintextHost };
  SAMPLE_LINES.forEach((line, index) =>
    addScripted(db, line, started + (index + 1) * 20_000, room.code),
  );
  const round = latestRound(db, room);
  const items = db.responses
    .filter((response) => response.roundId === round.id && !response.hidden)
    .map((response) => ({ id: response.id, text: response.text }));
  const lens = lensById("themes");
  const draft = groupLocallyWithLens(lens, round.prompt, items, null);
  db.analyses.push({
    ...draft,
    pairs: draft.pairs ?? [],
    id: rid("an"),
    roundId: round.id,
    createdAt: now,
    source: "local",
    model: null,
    warning: null,
    lensId: lens.id,
    layout: lens.layout,
    bucketLabels: null,
  });
  return { room, hostKey: plaintextHost };
}

function clearSampleRoom(db: DB, code: string): boolean {
  const room = db.rooms.find((item) => item.code === code && item.isDemo);
  if (!room) return false;
  const roundIds = new Set(
    db.rounds.filter((round) => round.roomId === room.id).map((round) => round.id),
  );
  db.responses = db.responses.filter((response) => !roundIds.has(response.roundId));
  db.analyses = db.analyses.filter((analysis) => !roundIds.has(analysis.roundId));
  db.sortRuns = db.sortRuns.filter((run) => !roundIds.has(run.roundId));
  db.rounds = db.rounds.filter((round) => round.roomId !== room.id);
  db.participants = db.participants.filter((participant) => participant.roomId !== room.id);
  db.rooms = db.rooms.filter((item) => item.id !== room.id);
  return true;
}

function buildSortConfig(input: OpenSortRaceInput): SortRaceConfig {
  const labels = input.labels
    .map((name) => name.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 8);
  if (labels.length < 2) throw new ChorusError("Add at least two labels for the race.", 400);
  const uniqueLabels = [...new Set(labels.map((name) => name.toLowerCase()))];
  if (uniqueLabels.length !== labels.length) {
    throw new ChorusError("Each label needs a different name.", 400);
  }
  const labelRows = labels.map((name) => ({ id: rid("lab"), name }));
  const byName = new Map(labelRows.map((label) => [label.name.toLowerCase(), label.id]));
  const items = input.items
    .map((item) => {
      const text = item.text.replace(/\s+/g, " ").trim();
      if (!text) return null;
      const correct =
        item.correctLabel == null || item.correctLabel === ""
          ? null
          : (byName.get(item.correctLabel.replace(/\s+/g, " ").trim().toLowerCase()) ?? null);
      if (item.correctLabel && !correct) {
        throw new ChorusError(`No label matches the answer key for “${text}”.`, 400);
      }
      return { id: rid("itm"), text: text.slice(0, 160), correctLabelId: correct };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 40);
  if (items.length < 3) throw new ChorusError("Add at least three items to sort.", 400);
  return { labels: labelRows, items, startedAt: null };
}

function hostSortRace(db: DB, round: Round) {
  if (!round.sortRace) return null;
  const runs = db.sortRuns.filter((run) => run.roundId === round.id);
  const participants = db.participants
    .filter((participant) => participant.roomId === round.roomId)
    .map((participant) => publicParticipant(participant));
  return {
    labels: round.sortRace.labels,
    items: round.sortRace.items,
    startedAt: round.sortRace.startedAt,
    itemOrder: round.sortRace.items.map((item) => item.id),
    results: buildSortResults(round.sortRace, runs, participants),
  };
}

function studentSortRace(db: DB, round: Round, participantId: string | null, seed: string) {
  if (!round.sortRace) return null;
  const run = participantId
    ? db.sortRuns.find((item) => item.roundId === round.id && item.participantId === participantId)
    : null;
  const scored = run ? scoreRun(round.sortRace, run) : null;
  return {
    labels: round.sortRace.labels,
    items: round.sortRace.items.map((item) => ({ id: item.id, text: item.text })),
    startedAt: round.sortRace.startedAt,
    itemOrder: shuffleOrder(
      round.sortRace.items.map((item) => item.id),
      seed,
    ),
    submitted: Boolean(run),
    myResult: run
      ? {
          correct: scored?.correct ?? null,
          total: scored?.total ?? round.sortRace.items.length,
          durationMs: Math.max(0, run.finishedAt - run.startedAt),
        }
      : null,
  };
}

function visibleItems(db: DB, roundId: string) {
  return db.responses
    .filter((response) => response.roundId === roundId && !response.hidden)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((response) => ({ id: response.id, text: response.text }));
}

function conceptsFor(prompt: string, items: { id: string; text: string }[], analysis: Analysis | null) {
  if (!analysis) return { concepts: liveConcepts(prompt, items), freshCount: 0 };
  const covered = new Set(analysis.themes.flatMap((theme) => theme.responseIds));
  const fresh = items.filter((item) => !covered.has(item.id));
  const extra: Concept[] = liveConcepts(prompt, fresh).map((concept) => ({
    ...concept,
    themeId: "fresh",
    weight: Math.min(4, concept.weight),
  }));
  return { concepts: [...analysis.concepts, ...extra], freshCount: fresh.length };
}

function roundViews(db: DB, room: Room) {
  return db.rounds
    .filter((round) => round.roomId === room.id)
    .sort((a, b) => a.index - b.index)
    .map((round) => {
      const analysis = analysisForRound(db, round.id);
      const cloud =
        round.kind === "sort_race"
          ? { concepts: [], freshCount: 0 }
          : conceptsFor(round.prompt, visibleItems(db, round.id), analysis);
      return {
        id: round.id,
        index: round.index,
        prompt: round.prompt,
        status: round.status,
        kind: round.kind ?? "discussion",
        createdAt: round.createdAt,
        concepts: cloud.concepts,
        freshCount: cloud.freshCount,
        sortRace: round.kind === "sort_race" ? hostSortRace(db, round) : null,
      };
    });
}

function makeCode(db: DB) {
  const length = LIMITS.roomCodeLength;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const code = [...randomBytes(length)]
      .map((byte) => ALPHABET[byte % ALPHABET.length])
      .join("")
      .slice(0, length);
    if (code === DEMO_CODE) continue;
    if (!db.rooms.some((room) => room.code === code)) return code;
  }
  throw new ChorusError("Could not open a room code. Try again.", 500);
}

function assertRoomCapacity(db: DB) {
  // Sample/demo rooms have their own cap and must not fill the real-room budget.
  const live = db.rooms.filter((room) => !room.isDemo).length;
  if (live >= LIMITS.maxRooms) {
    throw new ChorusError("This server is holding as many rooms as it can. Try again later.", 503);
  }
}

function pruneSampleRooms(db: DB) {
  const samples = db.rooms
    .filter((room) => room.isDemo && room.code !== DEMO_CODE)
    .sort((a, b) => a.createdAt - b.createdAt);
  while (samples.length >= LIMITS.maxSampleRooms) {
    const oldest = samples.shift();
    if (!oldest) break;
    clearSampleRoom(db, oldest.code);
  }
}

function participantIdsForCap(db: DB, room: Room, participant: Participant) {
  if (!participant.clientKeyHash) return new Set([participant.id]);
  return new Set(
    db.participants
      .filter(
        (item) => item.roomId === room.id && item.clientKeyHash === participant.clientKeyHash,
      )
      .map((item) => item.id),
  );
}

export async function resetStoreForTests() {
  stopReplay();
  resetRateLimitsForTests();
  await clearPayloadForTests();
}

export async function createRoom(input: CreateRoomInput, clientId = "local") {
  assertRateLimit(`create:${clientId}`, LIMITS.createRoomPerHour, 60 * 60 * 1000);
  assertRateLimit("create:global", LIMITS.createRoomGlobalPerHour, 60 * 60 * 1000);
  const title = cleanLine(input.title, "The title", 80);
  const prompt = cleanLine(input.prompt, "The prompt", 280);
  const kind: RoundKind = input.kind === "sort_race" ? "sort_race" : "discussion";
  if (kind === "discussion" && ![1, 3, 8].includes(input.maxPerPerson)) {
    throw new ChorusError("Responses per person must be 1, 3, or 8.", 400);
  }
  const sortRace =
    kind === "sort_race"
      ? buildSortConfig({
          prompt,
          labels: input.sortRace?.labels ?? [],
          items: input.sortRace?.items ?? [],
        })
      : null;
  return await updateDb((db) => {
    assertRoomCapacity(db);
    const plaintextHost = mintSecret();
    const room: Room = {
      id: rid("room"),
      code: makeCode(db),
      hostKey: hashSecret(plaintextHost),
      title,
      createdAt: Date.now(),
      isDemo: false,
      showCloudToStudents: input.showCloudToStudents,
      maxPerPerson: kind === "sort_race" ? 1 : input.maxPerPerson,
      askForNames: input.askForNames,
    };
    db.rooms.push(room);
    db.rounds.push({
      id: rid("round"),
      roomId: room.id,
      index: 1,
      prompt,
      status: "open",
      kind,
      createdAt: Date.now(),
      sortRace,
    });
    return { code: room.code, hostKey: plaintextHost, title: room.title, kind };
  });
}

export async function joinRoom(
  code: string,
  displayName: string | null,
  options?: { clientKey?: unknown; clientId?: string },
) {
  assertRateLimit(
    `join:${options?.clientId ?? "local"}`,
    LIMITS.joinPerMinute,
    60 * 1000,
  );
  assertRateLimit("join:global", LIMITS.joinGlobalPerMinute, 60 * 1000);
  const clientKey = cleanClientKey(options?.clientKey);
  const clientKeyHash = clientKey ? hashSecret(clientKey) : null;
  return await updateDb((db) => {
    const room = mustRoom(db, code);
    const name = room.askForNames ? cleanName(displayName) : null;
    const existing =
      clientKeyHash == null
        ? null
        : db.participants.find(
            (item) => item.roomId === room.id && item.clientKeyHash === clientKeyHash,
          );
    if (existing) {
      const plaintextToken = mintSecret();
      existing.token = hashSecret(plaintextToken);
      if (room.askForNames && name) existing.displayName = name;
      return { token: plaintextToken, participant: publicParticipant(existing) };
    }
    const seated = db.participants.filter((item) => item.roomId === room.id).length;
    if (seated >= LIMITS.maxParticipantsPerRoom) {
      throw new ChorusError("This room is full.", 403);
    }
    const plaintextToken = mintSecret();
    const participant: Participant = {
      id: rid("p"),
      roomId: room.id,
      token: hashSecret(plaintextToken),
      clientKeyHash,
      displayName: name,
      unnamedIndex: name
        ? null
        : db.participants.filter((item) => item.roomId === room.id && !item.displayName).length +
          1,
      scriptKey: null,
      createdAt: Date.now(),
    };
    db.participants.push(participant);
    return { token: plaintextToken, participant: publicParticipant(participant) };
  });
}

export async function submitResponse(
  code: string,
  token: string,
  text: string,
  clientId = "local",
) {
  assertRateLimit(`write:${clientId}`, LIMITS.writePerMinute, 60 * 1000);
  assertRateLimit("write:global", LIMITS.writeGlobalPerMinute, 60 * 1000);
  const clean = cleanResponse(text);
  return await updateDb((db) => {
    const room = mustRoom(db, code);
    const participant = mustParticipant(db, room, token);
    const round = latestRound(db, room);
    if (round.kind === "sort_race") {
      throw new ChorusError("This round is a sort race. Assign the cards instead.", 400);
    }
    if (round.status !== "open") throw new ChorusError("This round is closed.", 409);
    const roundResponses = db.responses.filter((response) => response.roundId === round.id);
    if (roundResponses.length >= LIMITS.maxResponsesPerRound) {
      throw new ChorusError("This round already has as many responses as it can hold.", 403);
    }
    const seats = participantIdsForCap(db, room, participant);
    const sent = roundResponses.filter((response) => seats.has(response.participantId)).length;
    if (sent >= room.maxPerPerson) {
      throw new ChorusError(
        room.maxPerPerson === 1
          ? "You've already sent your response for this round."
          : `You've sent your ${room.maxPerPerson} responses for this round.`,
        409,
      );
    }
    const response: ResponseRow = {
      id: rid("r"),
      roundId: round.id,
      participantId: participant.id,
      text: clean,
      hidden: false,
      createdAt: Date.now(),
    };
    db.responses.push(response);
    return { id: response.id, text: response.text };
  });
}

export async function setResponseHidden(code: string, hostKey: string, responseId: string, hidden: boolean) {
  await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    const roundIds = new Set(
      db.rounds.filter((round) => round.roomId === room.id).map((round) => round.id),
    );
    const response = db.responses.find((item) => item.id === responseId);
    if (!response || !roundIds.has(response.roundId)) {
      throw new ChorusError("That response is not in this room.", 404);
    }
    response.hidden = hidden;
  });
}

export async function setCloudVisibility(code: string, hostKey: string, showCloudToStudents: boolean) {
  await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    room.showCloudToStudents = showCloudToStudents;
  });
}

export async function setLatestLocked(code: string, hostKey: string, locked: boolean) {
  await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    latestRound(db, room).status = locked ? "locked" : "open";
  });
}

function assertCanOpenRound(db: DB, room: Room) {
  const count = db.rounds.filter((round) => round.roomId === room.id).length;
  if (count >= LIMITS.maxRoundsPerRoom) {
    throw new ChorusError("This room already has as many rounds as it can hold.", 403);
  }
  assertRateLimit(`round:room:${room.id}`, LIMITS.openRoundPerRoomPerHour, 60 * 60 * 1000);
  assertRateLimit(`host:${room.id}`, LIMITS.hostActionPerRoomPerHour, 60 * 60 * 1000);
  assertRateLimit("host:global", LIMITS.hostActionGlobalPerHour, 60 * 60 * 1000);
}

export async function openRound(code: string, hostKey: string, prompt: string) {
  const clean = cleanLine(prompt, "The prompt", 280);
  return await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    assertCanOpenRound(db, room);
    for (const round of db.rounds) {
      if (round.roomId === room.id && round.status === "open") round.status = "locked";
    }
    const index =
      db.rounds
        .filter((round) => round.roomId === room.id)
        .reduce((max, round) => Math.max(max, round.index), 0) + 1;
    const round: Round = {
      id: rid("round"),
      roomId: room.id,
      index,
      prompt: clean,
      status: "open",
      kind: "discussion",
      createdAt: Date.now(),
      sortRace: null,
    };
    db.rounds.push(round);
    return { id: round.id, index: round.index, prompt: round.prompt, kind: round.kind };
  });
}

export async function openSortRace(code: string, hostKey: string, input: OpenSortRaceInput) {
  const prompt = cleanLine(input.prompt, "The prompt", 280);
  const sortRace = buildSortConfig({ ...input, prompt });
  return await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    assertCanOpenRound(db, room);
    for (const round of db.rounds) {
      if (round.roomId === room.id && round.status === "open") round.status = "locked";
    }
    const index =
      db.rounds
        .filter((round) => round.roomId === room.id)
        .reduce((max, round) => Math.max(max, round.index), 0) + 1;
    const round: Round = {
      id: rid("round"),
      roomId: room.id,
      index,
      prompt,
      status: "open",
      kind: "sort_race",
      createdAt: Date.now(),
      sortRace,
    };
    db.rounds.push(round);
    return { id: round.id, index: round.index, prompt: round.prompt, kind: round.kind };
  });
}

export async function startSortRace(code: string, hostKey: string) {
  return await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    const round = latestRound(db, room);
    if (round.kind !== "sort_race" || !round.sortRace) {
      throw new ChorusError("This round is not a sort race.", 400);
    }
    if (round.status !== "open") throw new ChorusError("This round is closed.", 409);
    if (!round.sortRace.startedAt) round.sortRace.startedAt = Date.now();
    return { startedAt: round.sortRace.startedAt };
  });
}

export async function submitSortRace(
  code: string,
  token: string,
  payload: { startedAt: number; assignments: { itemId: string; labelId: string }[] },
  clientId = "local",
) {
  assertRateLimit(`write:${clientId}`, LIMITS.writePerMinute, 60 * 1000);
  assertRateLimit("write:global", LIMITS.writeGlobalPerMinute, 60 * 1000);
  return await updateDb((db) => {
    const room = mustRoom(db, code);
    const participant = mustParticipant(db, room, token);
    const round = latestRound(db, room);
    if (round.kind !== "sort_race" || !round.sortRace) {
      throw new ChorusError("This round is not a sort race.", 400);
    }
    if (round.status !== "open") throw new ChorusError("This round is closed.", 409);
    if (!round.sortRace.startedAt) {
      throw new ChorusError("Wait for the teacher to start the race.", 409);
    }
    const seats = participantIdsForCap(db, room, participant);
    const roundRuns = db.sortRuns.filter((run) => run.roundId === round.id);
    if (roundRuns.length >= LIMITS.maxSortRunsPerRound) {
      throw new ChorusError("This race already has as many finishes as it can hold.", 403);
    }
    if (roundRuns.some((run) => seats.has(run.participantId))) {
      throw new ChorusError("You already finished this race.", 409);
    }
    const labelIds = new Set(round.sortRace.labels.map((label) => label.id));
    const itemIds = new Set(round.sortRace.items.map((item) => item.id));
    const seen = new Set<string>();
    const assignments = [];
    for (const entry of payload.assignments) {
      if (!itemIds.has(entry.itemId) || !labelIds.has(entry.labelId) || seen.has(entry.itemId)) continue;
      seen.add(entry.itemId);
      assignments.push({ itemId: entry.itemId, labelId: entry.labelId });
    }
    if (assignments.length !== round.sortRace.items.length) {
      throw new ChorusError("Sort every card before finishing.", 400);
    }
    const startedAt = Math.min(
      Math.max(Number(payload.startedAt) || round.sortRace.startedAt, round.sortRace.startedAt),
      Date.now(),
    );
    const finishedAt = Date.now();
    const run: SortRun = {
      id: rid("run"),
      roundId: round.id,
      participantId: participant.id,
      startedAt,
      finishedAt,
      assignments,
    };
    db.sortRuns.push(run);
    const scored = scoreRun(round.sortRace, run);
    return {
      correct: scored.correct,
      total: scored.total,
      durationMs: Math.max(0, finishedAt - startedAt),
    };
  });
}

export async function deleteRoom(code: string, hostKey: string) {
  await updateDb((db) => {
    const room = mustHost(db, code, hostKey);
    if (room.code === DEMO_CODE) {
      throw new ChorusError("The shared sample room stays. Replay it instead.", 400);
    }
    const roundIds = new Set(
      db.rounds.filter((round) => round.roomId === room.id).map((round) => round.id),
    );
    db.responses = db.responses.filter((response) => !roundIds.has(response.roundId));
    db.analyses = db.analyses.filter((analysis) => !roundIds.has(analysis.roundId));
    db.sortRuns = db.sortRuns.filter((run) => !roundIds.has(run.roundId));
    db.rounds = db.rounds.filter((round) => round.roomId !== room.id);
    db.participants = db.participants.filter((participant) => participant.roomId !== room.id);
    db.rooms = db.rooms.filter((item) => item.id !== room.id);
  });
}

export async function studentView(code: string, token: string | null): Promise<StudentSnapshot> {
  const db = await readDb();
  const room = mustRoom(db, code);
  const round = latestRound(db, room);
  const participant = token ? mustParticipant(db, room, token) : null;
  const llm = llmConfig();
  // Unauthenticated peek: confirm the room exists without leaking the prompt,
  // sort-race cards, or response counts that make short codes worth enumerating.
  if (!participant) {
    return {
      room: {
        code: room.code,
        title: room.title,
        askForNames: room.askForNames,
        maxPerPerson: room.maxPerPerson,
        showCloudToStudents: false,
      },
      round: {
        id: round.id,
        index: round.index,
        prompt: "",
        status: round.status,
        kind: round.kind ?? "discussion",
      },
      joined: false,
      me: null,
      myResponses: [],
      responseCount: 0,
      concepts: null,
      legend: null,
      sortRace: null,
      usesExternalModel: llm.configured,
    };
  }
  const seats = participantIdsForCap(db, room, participant);
  const mine = db.responses.filter((response) => seats.has(response.participantId));
  const analysis = analysisForRound(db, round.id);
  const visible = visibleItems(db, round.id);
  const cloud =
    round.kind === "sort_race"
      ? { concepts: [] as Concept[], freshCount: 0 }
      : conceptsFor(round.prompt, visible, analysis);
  const show = room.showCloudToStudents && round.kind !== "sort_race";
  return {
    room: {
      code: room.code,
      title: room.title,
      askForNames: room.askForNames,
      maxPerPerson: room.maxPerPerson,
      showCloudToStudents: room.showCloudToStudents,
    },
    round: {
      id: round.id,
      index: round.index,
      prompt: round.prompt,
      status: round.status,
      kind: round.kind ?? "discussion",
    },
    joined: true,
    me: publicParticipant(participant),
    myResponses: mine.map((response) => {
      const owner = db.rounds.find((item) => item.id === response.roundId);
      return {
        id: response.id,
        roundId: response.roundId,
        roundIndex: owner?.index ?? 1,
        prompt: owner?.prompt ?? "",
        text: response.text,
      };
    }),
    responseCount:
      round.kind === "sort_race"
        ? db.sortRuns.filter((run) => run.roundId === round.id).length
        : visible.length,
    concepts: show ? cloud.concepts : null,
    legend:
      show && analysis
        ? [
            ...analysis.themes.map((theme) => ({ id: theme.id, label: theme.label })),
            ...(cloud.freshCount > 0 ? [{ id: "fresh", label: "Since the grouping" }] : []),
          ]
        : null,
    sortRace:
      round.kind === "sort_race"
        ? studentSortRace(db, round, participant.id, participant.id)
        : null,
    usesExternalModel: llm.configured,
  };
}

export async function hostView(code: string, hostKey: string): Promise<HostSnapshot> {
  const db = await readDb();
  const room = mustHost(db, code, hostKey);
  const rounds = roundViews(db, room);
  const active = latestRound(db, room);
  const replay = runtime().replay;
  return {
    room: {
      code: room.code,
      title: room.title,
      createdAt: room.createdAt,
      isDemo: room.isDemo,
      showCloudToStudents: room.showCloudToStudents,
      maxPerPerson: room.maxPerPerson,
      askForNames: room.askForNames,
    },
    rounds,
    activeRoundId: active.id,
    responses: db.responses
      .filter((response) => rounds.some((round) => round.id === response.roundId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((response) => {
        const participant = db.participants.find((item) => item.id === response.participantId);
        return {
          id: response.id,
          roundId: response.roundId,
          text: response.text,
          hidden: response.hidden,
          createdAt: response.createdAt,
          participant: participant
            ? publicParticipant(participant)
            : { id: "gone", label: "Left the room", sharedName: false },
        };
      }),
    analyses: db.analyses.filter((analysis) => rounds.some((round) => round.id === analysis.roundId)),
    lenses: publicLenses(),
    lensCategories: publicCategories(),
    llm: { configured: llmConfig().configured, model: llmConfig().model },
    replay:
      replay && replay.code === room.code
        ? { running: true, cursor: replay.cursor, total: replay.total }
        : null,
  };
}

export async function analyzeRound(
  code: string,
  hostKey: string,
  roundId?: string | null,
  options?: { lensId?: string | null; buckets?: string[] | null },
) {
  const db = await readDb();
  const room = mustHost(db, code, hostKey);
  assertRateLimit(`analyze:room:${room.id}`, LIMITS.analyzePerRoomPerHour, 60 * 60 * 1000);
  assertRateLimit("analyze:global", LIMITS.analyzeGlobalPerHour, 60 * 60 * 1000);
  const round = roundId
    ? db.rounds.find((item) => item.id === roundId && item.roomId === room.id)
    : latestRound(db, room);
  if (!round) throw new ChorusError("That round is not in this room.", 404);
  if (round.kind === "sort_race") {
    throw new ChorusError("Sort races do not use AI grouping. Read the standings and common errors.", 400);
  }
  const lens = lensById(isLensId(options?.lensId) ? options?.lensId : "themes");
  let bucketLabels: string[] | null = null;
  if (lens.needsCustomBuckets) {
    bucketLabels = (options?.buckets ?? [])
      .map((label) => label.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 5);
    if (bucketLabels.length < 2 || bucketLabels.length > 5) {
      throw new ChorusError("Custom buckets need between 2 and 5 labels.", 400);
    }
    const unique = new Set(bucketLabels.map((label) => label.toLowerCase()));
    if (unique.size !== bucketLabels.length) {
      throw new ChorusError("Each bucket needs a different name.", 400);
    }
  } else if (lens.fixedBuckets) {
    bucketLabels = [...lens.fixedBuckets];
  }
  const items = visibleItems(db, round.id);
  if (items.length < 2) {
    throw new ChorusError("Wait for at least two visible responses before grouping.", 400);
  }
  const modelResult = await groupWithModel(round.prompt, items, { lens, bucketLabels });
  const draft =
    modelResult.draft ?? groupLocallyWithLens(lens, round.prompt, items, bucketLabels);
  const analysis: Analysis = {
    ...draft,
    pairs: draft.pairs ?? [],
    id: rid("an"),
    roundId: round.id,
    createdAt: Date.now(),
    source: modelResult.draft ? "llm" : "local",
    model: modelResult.model,
    warning: modelResult.draft ? null : modelResult.warning,
    lensId: lens.id,
    layout: lens.layout,
    bucketLabels,
  };
  return await updateDb((next) => {
    if (!next.rounds.some((item) => item.id === round.id)) {
      throw new ChorusError("That round is not in this room.", 404);
    }
    next.analyses = next.analyses.filter(
      (item) => !(item.roundId === round.id && item.lensId === lens.id),
    );
    next.analyses.push(analysis);
    return analysis;
  });
}

async function tickReplay() {
  const state = runtime();
  if (!state.replay) return;
  if (state.replay.cursor >= SAMPLE_LINES.length) {
    stopReplay();
    return;
  }
  const line = SAMPLE_LINES[state.replay.cursor]!;
  state.replay.cursor += 1;
  const code = state.replay.code;
  await updateDb((db) => addScripted(db, line, Date.now(), code));
  if (state.replay && state.replay.cursor >= SAMPLE_LINES.length) stopReplay();
}

export async function startReplay(code: string, hostKey: string, options?: { timer?: boolean }) {
  const db = await readDb();
  const room = mustHost(db, code, hostKey);
  if (!room.isDemo) throw new ChorusError("Replay is only available on a sample room.", 400);
  const roomCode = room.code;
  stopReplay();
  await updateDb((next) => {
    mustHost(next, roomCode, hostKey);
    clearSampleRoom(next, roomCode);
    insertSampleRoom(next, "shell", { code: roomCode, hostKey });
  });
  const replay: ReplayState = {
    cursor: 0,
    total: SAMPLE_LINES.length,
    code: roomCode,
    timer: null,
  };
  runtime().replay = replay;
  if (options?.timer !== false) {
    replay.timer = setInterval(() => {
      void tickReplay();
    }, 800);
  }
  return { total: SAMPLE_LINES.length };
}

export async function pumpReplay() {
  const state = runtime();
  if (!state.replay) return false;
  await tickReplay();
  return runtime().replay !== null;
}

export async function restoreDemo(code: string, hostKey: string) {
  const db = await readDb();
  const room = mustHost(db, code, hostKey);
  if (!room.isDemo) {
    throw new ChorusError("Replay is only available on a sample room.", 400);
  }
  const roomCode = room.code;
  stopReplay();
  await updateDb((next) => {
    mustHost(next, roomCode, hostKey);
    clearSampleRoom(next, roomCode);
    insertSampleRoom(next, "full", { code: roomCode, hostKey });
  });
}

export async function ensureDemo() {
  await updateDb((db) => {
    // Shared DEMO exists for students to join; its host key is never returned by an API.
    if (!db.rooms.some((room) => room.code === DEMO_CODE)) {
      insertSampleRoom(db, "full", { code: DEMO_CODE });
    }
  });
}

/**
 * Open a private copy of the sample seminar for the teacher desk.
 * Does not return the shared DEMO room host key — each open gets a fresh room + key,
 * the same pattern as creating any other room.
 */
export async function openSample(clientId = "local") {
  assertRateLimit(`sample:${clientId}`, LIMITS.openSamplePerHour, 60 * 60 * 1000);
  assertRateLimit("sample:global", LIMITS.openSampleGlobalPerHour, 60 * 60 * 1000);
  return await updateDb((db) => {
    pruneSampleRooms(db);
    const sample = insertSampleRoom(db, "full", { code: makeCode(db) });
    return { code: sample.room.code, hostKey: sample.hostKey, title: sample.room.title };
  });
}

export async function assertRoom(code: string) {
  mustRoom(await readDb(), code);
}
