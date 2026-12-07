import { fail, json, live } from "@/lib/http";
import { openSample } from "@/lib/store";

export async function POST() {
  try {
    await live();
    return json(openSample());
  } catch (error) {
    return fail(error);
  }
}
