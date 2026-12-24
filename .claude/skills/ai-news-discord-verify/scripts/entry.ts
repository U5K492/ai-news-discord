import { env } from "cloudflare:workers";
import worker, { DigestDelivery } from "../../../../src/index";

export { DigestDelivery };

const vars = env as unknown as Record<string, string | undefined>;
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  if (!vars.VERIFY_STAND_IN) throw new Error("VERIFY_STAND_IN is not set; refusing to send anything");
  const request = new Request(input, init);
  const headers = new Headers(request.headers);
  headers.set("X-Original-Url", request.url);
  return realFetch(vars.VERIFY_STAND_IN, {
    method: "POST",
    redirect: request.redirect,
    signal: request.signal,
    headers,
    body: JSON.stringify({ method: request.method, body: await request.text() })
  });
};

export default {
  ...worker,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/__verify") return worker.fetch(request, env, ctx);
    const echo = await fetch("https://doctor.invalid/ping");
    return Response.json({ run: vars.VERIFY_RUN, webhookIsFake: env.DISCORD_WEBHOOK_URL === vars.VERIFY_FAKE_WEBHOOK, echo: await echo.json() });
  }
} satisfies ExportedHandler<Env>;
