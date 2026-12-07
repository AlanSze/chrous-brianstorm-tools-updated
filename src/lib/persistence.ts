import fs from "fs";
import os from "os";
import path from "path";
import { resetLocalDatabaseForTests, sql, usingRemoteDatabase } from "@/lib/db";
import { ChorusError } from "@/lib/errors";

export type ChorusPayload = {
  rooms: unknown[];
  rounds: unknown[];
  participants: unknown[];
  responses: unknown[];
  analyses: unknown[];
  sortRuns: unknown[];
};

export type VersionedPayload = {
  payload: ChorusPayload;
  version: number;
};

export function emptyPayload(): ChorusPayload {
  return {
    rooms: [],
    rounds: [],
    participants: [],
    responses: [],
    analyses: [],
    sortRuns: [],
  };
}

function filePath() {
  if (process.env.CHORUS_DATA) return process.env.CHORUS_DATA;
  const primary = path.join(process.cwd(), "data", "chorus.json");
  try {
    fs.mkdirSync(path.dirname(primary), { recursive: true });
    const probe = `${primary}.probe`;
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return primary;
  } catch {
    return path.join(os.tmpdir(), "chorus-app", "chorus.json");
  }
}

function prefersFileStore() {
  // Vitest sets CHORUS_DATA. Published apps use DATABASE_URL → SQL.
  // Local next without either uses SQL via PGlite.
  return Boolean(process.env.CHORUS_DATA?.trim());
}

type FileEnvelope = {
  version?: number;
  payload?: ChorusPayload;
  rooms?: unknown[];
};

function readFileEnvelope(file: string): VersionedPayload | null {
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as FileEnvelope;
    if (raw && Array.isArray(raw.rooms)) {
      return { payload: raw as ChorusPayload, version: 0 };
    }
    if (raw?.payload && typeof raw.version === "number") {
      return { payload: raw.payload, version: raw.version };
    }
    throw new Error("bad shape");
  } catch {
    throw new ChorusError("The discussion file on this server could not be read.", 500);
  }
}

function writeFileEnvelope(file: string, envelope: VersionedPayload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(
    tmp,
    JSON.stringify({ version: envelope.version, payload: envelope.payload }, null, 2),
  );
  fs.renameSync(tmp, file);
}

async function readSqlEnvelope(): Promise<VersionedPayload | null> {
  const rows = await sql<{ payload: ChorusPayload; version: number }>(
    "select payload, version from chorus_store where id = 1 limit 1",
  );
  const row = rows[0];
  if (!row) return null;
  const payload =
    typeof row.payload === "string"
      ? (JSON.parse(row.payload) as ChorusPayload)
      : row.payload;
  return { payload, version: Number(row.version) || 0 };
}

/**
 * Compare-and-swap write. Returns true when this version won,
 * false when another writer moved the version first.
 */
export async function savePayloadIfVersion(
  payload: ChorusPayload,
  expectedVersion: number,
): Promise<boolean> {
  const nextVersion = expectedVersion + 1;
  if (prefersFileStore()) {
    try {
      return writeFileIfVersion(filePath(), payload, expectedVersion, nextVersion);
    } catch {
      const fallback = path.join(os.tmpdir(), "chorus-app", "chorus.json");
      try {
        return writeFileIfVersion(fallback, payload, expectedVersion, nextVersion);
      } catch {
        throw new ChorusError("This server cannot save rooms right now.", 500);
      }
    }
  }
  if (expectedVersion === 0) {
    const inserted = await sql<{ version: number }>(
      `insert into chorus_store (id, payload, version, updated_at)
       values (1, $1::jsonb, 1, now())
       on conflict (id) do nothing
       returning version`,
      [JSON.stringify(payload)],
    );
    if (inserted[0]) return true;
  }
  const updated = await sql<{ version: number }>(
    `update chorus_store
     set payload = $1::jsonb, version = version + 1, updated_at = now()
     where id = 1 and version = $2
     returning version`,
    [JSON.stringify(payload), expectedVersion],
  );
  return Boolean(updated[0]);
}

function writeFileIfVersion(
  file: string,
  payload: ChorusPayload,
  expectedVersion: number,
  nextVersion: number,
) {
  const current = readFileEnvelope(file);
  if (!current) {
    if (expectedVersion !== 0) return false;
    writeFileEnvelope(file, { payload, version: nextVersion });
    return true;
  }
  if (current.version !== expectedVersion) return false;
  writeFileEnvelope(file, { payload, version: nextVersion });
  return true;
}

export async function loadPayload(): Promise<ChorusPayload | null> {
  const envelope = await loadVersionedPayload();
  return envelope?.payload ?? null;
}

export async function loadVersionedPayload(): Promise<VersionedPayload | null> {
  if (prefersFileStore()) return readFileEnvelope(filePath());
  return readSqlEnvelope();
}

export async function savePayload(payload: ChorusPayload): Promise<void> {
  const current = await loadVersionedPayload();
  const ok = await savePayloadIfVersion(payload, current?.version ?? 0);
  if (!ok) {
    throw new ChorusError("The room changed while saving. Try again.", 409);
  }
}

export async function clearPayloadForTests(): Promise<void> {
  if (prefersFileStore()) {
    const file = filePath();
    for (const target of [file, `${file}.tmp`]) {
      try {
        if (fs.existsSync(target)) fs.unlinkSync(target);
      } catch {
        // ignore
      }
    }
    return;
  }
  if (usingRemoteDatabase()) {
    await sql("delete from chorus_store where id = 1");
    return;
  }
  await resetLocalDatabaseForTests();
}
