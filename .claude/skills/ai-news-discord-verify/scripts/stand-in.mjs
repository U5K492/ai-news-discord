import { appendFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const [runDir, run] = process.argv.slice(2);
const log = join(runDir, "evidence", "outbound.jsonl");
const DISCORD = ["ok", "rate-limit-once", "reject", "server-error", "server-error-after-2"];
const settings = { discord: "ok", failFeeds: [] };
let posted = 0;
let limited = false;
let accepted = 0;

const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const item = ({ title, link, hours, summary = "" }) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${hoursAgo(hours)}</pubDate><description>${summary}</description></item>`;
const rss = (items) => `<rss><channel>${items.map(item).join("")}</channel></rss>`;

const FEEDS = {
  "openai.com": () => rss([
    { title: "Agent model release guide", link: "https://example.org/openai/agent?utm_source=rss", hours: 1, summary: "Ping @everyone about *agents*." },
    { title: "Agent model release guide", link: "https://example.org/openai/agent", hours: 1, summary: "Same article without the tracking parameter." },
    { title: "Reasoning benchmark research", link: "https://example.org/openai/reasoning", hours: 2 },
    { title: "Third LLM post from one source", link: "https://example.org/openai/third", hours: 3 },
    { title: "Agent model release from last week", link: "https://example.org/openai/old", hours: 24 * 7 }
  ]),
  "deepmind.google": () => rss([
    { title: "Gemini agents in practice", link: "https://example.org/deepmind/gemini", hours: 4, summary: "A summary." },
    { title: "Office opening hours", link: "https://example.org/deepmind/off-topic", hours: 1, summary: "Nothing relevant here." }
  ]),
  "huggingface.co": () => rss([{ title: "Fine-tuning Qwen", link: "https://example.org/hf/qwen", hours: 5, summary: "A summary." }]),
  "rss.arxiv.org": () => rss([{ title: "Multimodal alignment", link: "https://arxiv.org/abs/2612.00001v2", hours: 6, summary: "An abstract." }]),
  "github.com": () => `<feed><entry><title>v9.9.9</title><link rel="alternate" href="https://github.com/anthropics/claude-code/releases/tag/v9.9.9"/><updated>${hoursAgo(1)}</updated><content>Claude fixes.</content></entry></feed>`
};

const json = (status, body, headers = {}) => ({ status, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

const discord = () => {
  if (settings.discord === "reject") return json(403, { message: "Missing Permissions" });
  if (settings.discord === "server-error" || (settings.discord === "server-error-after-2" && accepted >= 2)) return json(500, {});
  if (settings.discord === "rate-limit-once" && !limited) {
    limited = true;
    return json(429, { retry_after: 0.2 });
  }
  posted += 1;
  accepted += 1;
  return json(200, { id: `stand-in-${posted}` });
};

const answer = (url) => {
  if (url.hostname === "doctor.invalid") return json(200, { standIn: run });
  if (url.hostname === "discord.com") return discord();
  const feed = FEEDS[url.hostname];
  if (!feed) return json(404, { error: `no stand-in for ${url.hostname}` });
  if (settings.failFeeds.includes(url.hostname)) return json(503, {});
  return { status: 200, headers: { "Content-Type": "application/xml" }, body: feed() };
};

const configure = (next) => {
  if (next.discord !== undefined) {
    if (!DISCORD.includes(next.discord)) return json(400, { error: `discord must be one of ${DISCORD.join(", ")}` });
    settings.discord = next.discord;
    limited = false;
    accepted = 0;
  }
  if (next.failFeeds !== undefined) {
    const unknown = next.failFeeds.filter((host) => !FEEDS[host]);
    if (unknown.length) return json(400, { error: `unknown feed host ${unknown.join(", ")}; use ${Object.keys(FEEDS).join(", ")}` });
    settings.failFeeds = next.failFeeds;
  }
  return json(200, settings);
};

const server = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  let result;
  if (request.url === "/settings") result = configure(JSON.parse(text));
  else {
    const url = new URL(request.headers["x-original-url"]);
    const sent = JSON.parse(text);
    result = answer(url);
    appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), method: sent.method, url: url.href, status: result.status, body: sent.body })}\n`);
  }
  response.writeHead(result.status, result.headers);
  response.end(result.body);
});

server.listen(0, "127.0.0.1", () => writeFileSync(join(runDir, "state", "stand-in.port"), String(server.address().port)));
