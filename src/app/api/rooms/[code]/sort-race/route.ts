import { ChorusError } from "@/lib/errors";
import { clientIdOf, fail, hostKeyOf, json, live, readJson, seatOf } from "@/lib/http";
import { openSortRace, startSortRace, submitSortRace } from "@/lib/store";

type Ctx = { params: Promise<{ code: string }> };

export async function POST(request: Request, ctx: Ctx) {
  try {
    await live();
    const { code } = await ctx.params;
    const body = await readJson(request);
    const action = String(body.action ?? "");

    if (action === "open") {
      const labels = Array.isArray(body.labels) ? body.labels.map(String) : [];
      const items = Array.isArray(body.items)
        ? body.items.map((item) => {
            if (!item || typeof item !== "object") return { text: "" };
            const row = item as Record<string, unknown>;
            return {
              text: String(row.text ?? ""),
              correctLabel:
                row.correctLabel == null || row.correctLabel === ""
                  ? null
                  : String(row.correctLabel),
            };
          })
        : [];
      return json(
        await openSortRace(code, hostKeyOf(request), {
          prompt: String(body.prompt ?? ""),
          labels,
          items,
        }),
        201,
      );
    }

    if (action === "start") {
      return json(await startSortRace(code, hostKeyOf(request)));
    }

    if (action === "submit") {
      const token = seatOf(request);
      if (!token) throw new ChorusError("Join the room before racing.", 401);
      const assignments = Array.isArray(body.assignments)
        ? body.assignments.map((item) => {
            const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
            return { itemId: String(row.itemId ?? ""), labelId: String(row.labelId ?? "") };
          })
        : [];
      return json(
        await submitSortRace(
          code,
          token,
          {
            startedAt: Number(body.startedAt),
            assignments,
          },
          clientIdOf(request),
        ),
      );
    }

    throw new ChorusError("Choose open, start, or submit.", 400);
  } catch (error) {
    return fail(error);
  }
}
