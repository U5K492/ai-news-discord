import { fileURLToPath } from "node:url";
import { bindings } from "cf/config";
import production from "../../../../cloudflare.config.ts";

export default {
  ...production,
  worker: {
    ...production.worker,
    entrypoint: fileURLToPath(new URL("entry.ts", import.meta.url)),
    env: {
      ...production.worker.env,
      VERIFY_STAND_IN: bindings.secret(),
      VERIFY_RUN: bindings.secret(),
      VERIFY_FAKE_WEBHOOK: bindings.secret()
    }
  }
};
