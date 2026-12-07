import { fail, json, live } from "@/lib/http";
import { openSample } from "@/lib/store";

/** Creates a private sample room (new code + host key). Never returns the shared DEMO host key. */
export async function POST() {
  try {
    await live();
    return json(await openSample());
  } catch (error) {
    return fail(error);
  }
}
