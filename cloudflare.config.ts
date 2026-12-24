import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "ai-news-discord",
    entrypoint,
    compatibilityDate: "2026-10-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    observability: { enabled: true, headSamplingRate: 1 },
    triggers: [triggers.scheduled({ schedule: "0 7,15,23 * * *" })],
    env: {
      ARTICLE_LIMIT: bindings.text("5"),
      LOOKBACK_HOURS: bindings.text("48"),
      DISCORD_WEBHOOK_URL: bindings.secret(),
      ADMIN_TOKEN: bindings.secret()
    },
    exports: { DigestDelivery: exports.durableObject({ storage: "sqlite" }) }
  }
});
