import { readFile } from "node:fs/promises";
import { URL as NodeURL } from "node:url";

const [base, action, articleUrl] = process.argv.slice(2);
if (!base || !["preview", "run", "status", "resolve-sent", "resolve-not-sent"].includes(action)) throw new Error("Worker URL と preview / run / status / resolve-sent / resolve-not-sent を指定してください");
const resolve = action.startsWith("resolve-");
if (resolve && !articleUrl) throw new Error("確認結果を記録する記事 URL を指定してください");
const endpoint = new URL(`/${resolve ? "resolve" : action}`, base);
if (endpoint.hostname !== "localhost" && endpoint.hostname !== "127.0.0.1") {
  if (endpoint.protocol !== "https:") throw new Error("HTTPS の Worker URL を指定してください");
  const path = process.env.AI_NEWS_WORKER_URL_FILE ?? new NodeURL("../.worker-url", import.meta.url);
  let registered: string;
  try {
    registered = new URL((await readFile(path, "utf8")).trim()).origin;
  } catch {
    throw new Error("Worker の URL が登録されていません。デプロイ時に表示された URL を .worker-url に書いてください");
  }
  if (endpoint.origin !== registered) throw new Error(`指定した接続先 ${endpoint.origin} は、登録した Worker の URL と違います。打ち間違いでなければ .worker-url を直してください`);
}
let token = process.env.ADMIN_TOKEN;
if (!token) {
  const path = process.env.AI_NEWS_SECRETS_FILE ?? new NodeURL("../.secrets.json", import.meta.url);
  let secrets: { ADMIN_TOKEN?: unknown };
  try {
    secrets = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new Error("秘密設定を読み込めません。.secrets.json または AI_NEWS_SECRETS_FILE を確認してください");
  }
  if (!secrets || typeof secrets.ADMIN_TOKEN !== "string" || !secrets.ADMIN_TOKEN.trim()) throw new Error("ADMIN_TOKEN が未設定です");
  token = secrets.ADMIN_TOKEN;
}
let response: Response;
try {
  response = await fetch(endpoint, { method: action === "status" ? "GET" : "POST", redirect: "error",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: resolve ? JSON.stringify({ url: articleUrl, outcome: action === "resolve-sent" ? "sent" : "not_sent" }) : undefined,
    signal: AbortSignal.timeout(300_000) });
} catch {
  throw new Error("Worker の応答を確認できませんでした");
}
console.log(JSON.stringify(await response.json(), null, 2));
if (!response.ok) process.exitCode = 1;
