import { clientIdOf, fail, json, live, readJson } from "@/lib/http";
import { createRoom } from "@/lib/store";

export async function POST(request: Request) {
  try {
    await live();
    const body = await readJson(request);
    const kind = body.kind === "sort_race" ? "sort_race" : "discussion";
    const sortRace =
      kind === "sort_race" && body.sortRace && typeof body.sortRace === "object"
        ? {
            labels: Array.isArray((body.sortRace as { labels?: unknown }).labels)
              ? ((body.sortRace as { labels: unknown[] }).labels).map(String)
              : [],
            items: Array.isArray((body.sortRace as { items?: unknown }).items)
              ? ((body.sortRace as { items: unknown[] }).items).map((item) => {
                  const row = (item && typeof item === "object" ? item : {}) as Record<
                    string,
                    unknown
                  >;
                  return {
                    text: String(row.text ?? ""),
                    correctLabel:
                      row.correctLabel == null || row.correctLabel === ""
                        ? null
                        : String(row.correctLabel),
                  };
                })
              : [],
          }
        : undefined;
    const room = await createRoom(
      {
        title: String(body.title ?? ""),
        prompt: String(body.prompt ?? ""),
        showCloudToStudents: body.showCloudToStudents === true,
        askForNames: body.askForNames !== false,
        maxPerPerson: Number(body.maxPerPerson),
        kind,
        sortRace,
      },
      clientIdOf(request),
    );
    return json(room, 201);
  } catch (error) {
    return fail(error);
  }
}
