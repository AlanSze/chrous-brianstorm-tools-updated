import { fail, hostKeyOf, json, live, readJson } from "@/lib/http";
import { analyzeRound } from "@/lib/store";

type Ctx = { params: Promise<{ code: string }> };

export async function POST(request: Request, ctx: Ctx) {
  try {
    await live();
    const { code } = await ctx.params;
    const body = await readJson(request);
    const roundId = typeof body.roundId === "string" ? body.roundId : null;
    const lensId = typeof body.lensId === "string" ? body.lensId : null;
    const buckets = Array.isArray(body.buckets)
      ? body.buckets.filter((item: unknown): item is string => typeof item === "string")
      : null;
    return json(await analyzeRound(code, hostKeyOf(request), roundId, { lensId, buckets }));
  } catch (error) {
    return fail(error);
  }
}
