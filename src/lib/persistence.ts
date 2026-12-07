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

function readFilePayload(file: string): ChorusPayload | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as ChorusPayload;
  } catch {
    throw new ChorusError("The discussion file on this server could not be read.", 500);
  }
}

function writeFilePayload(file: string, payload: ChorusPayload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
  fs.renameSync(tmp, file);
}

async function readSqlPayload(): Promise<ChorusPayload | null> {
  const rows = await sql<{ payload: ChorusPayload }>(
    "select payload from chorus_store where id = 1 limit 1",
  );
  const row = rows[0];
  if (!row) return null;
  return typeof row.payload === "string"
    ? (JSON.parse(row.payload) as ChorusPayload)
    : row.payload;
}

async function writeSqlPayload(payload: ChorusPayload) {
  await sql(
    `insert into chorus_store (id, payload, updated_at)
     values (1, $1::jsonb, now())
     on conflict (id) do update
     set payload = excluded.payload, updated_at = now()`,
    [JSON.stringify(payload)],
  );
}

export async function loadPayload(): Promise<ChorusPayload | null> {
  if (prefersFileStore()) return readFilePayload(filePath());
  return readSqlPayload();
}

export async function savePayload(payload: ChorusPayload): Promise<void> {
  if (prefersFileStore()) {
    try {
      writeFilePayload(filePath(), payload);
      return;
    } catch {
      const fallback = path.join(os.tmpdir(), "chorus-app", "chorus.json");
      try {
        writeFilePayload(fallback, payload);
        return;
      } catch {
        throw new ChorusError("This server cannot save rooms right now.", 500);
      }
    }
  }
  await writeSqlPayload(payload);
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
