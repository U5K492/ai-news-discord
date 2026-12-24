#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));
const runs = join(repo, ".wrangler", "verify");
const FAKE_WEBHOOK = "https://discord.com/api/webhooks/1/verify-stand-in";
const USAGE = `usage: app.mjs start
       app.mjs doctor|status|preview|run|cron|outbound|stop <run>
       app.mjs resolve-sent|resolve-not-sent <run> <article URL>
       app.mjs set <run> [discord=ok|rate-limit-once|reject|server-error|server-error-after-2] [failFeeds=<host>,<host>|none]`;

const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await sleep(100);
  }
  return null;
};

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const portOpen = (port) => new Promise((resolve) => {
  const socket = connect(port, "127.0.0.1");
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

const dirOf = (run) => join(runs, run);
const load = (run) => {
  if (!run || !/^[\w-]+$/.test(run)) fail(USAGE);
  const file = join(dirOf(run), "run.json");
  if (!existsSync(file)) fail(`no run ${run} under ${runs}`);
  return JSON.parse(readFileSync(file, "utf8"));
};
const save = (state) => writeFileSync(join(dirOf(state.run), "run.json"), JSON.stringify(state, null, 2));

const members = (state) => {
  const table = spawnSync("ps", ["-A", "-o", "pid=,pgid=,command="], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).stdout
    .split("\n").map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, pgid, command]) => ({ pid: Number(pid), pgid: Number(pgid), command }));
  return state.groups.flatMap((group) => {
    const found = table.filter((process) => process.pgid === group);
    return found.some((process) => process.command.includes(state.run)) ? found : [];
  });
};

const signal = (state, name) => {
  for (const { pid } of members(state)) {
    try {
      process.kill(pid, name);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
};

const stop = async (state) => {
  signal(state, "SIGTERM");
  if (!await until(() => members(state).length === 0, 5_000)) signal(state, "SIGKILL");
  const gone = await until(() => members(state).length === 0, 5_000);
  const open = [];
  for (const port of state.ports) if (await portOpen(port)) open.push(port);
  if (!gone || open.length) fail(`cleanup incomplete: processes ${members(state).map((p) => p.pid).join(", ") || "none"}, open ports ${open.join(", ") || "none"}`);
  rmSync(join(dirOf(state.run), "state"), { recursive: true, force: true });
  console.log(`stopped ${state.run}: processes gone, ports closed, state removed\nevidence: ${join(dirOf(state.run), "evidence")}`);
};

const launch = (state, name, args, cwd = repo) => {
  const out = openSync(join(dirOf(state.run), "evidence", `${name}.log`), "a");
  const { ADMIN_TOKEN, ...env } = process.env;
  const child = spawn(process.execPath, args, { cwd, detached: true, stdio: ["ignore", out, out], env: { ...env, CLOUDFLARE_SEND_METRICS: "false", WRANGLER_SEND_METRICS: "false" } });
  child.unref();
  state.groups.push(child.pid);
  save(state);
  return child;
};

const inspect = async (state) => {
  const response = await fetch(`${state.base}/__verify`, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) return [`/__verify answered HTTP ${response.status}`];
  const seen = await response.json();
  const problems = [];
  if (seen.run !== state.run) problems.push(`port belongs to run ${seen.run}`);
  if (!seen.webhookIsFake) problems.push("the Worker holds a webhook this run did not set");
  if (seen.echo.standIn !== state.run) problems.push("outbound requests do not reach this run's stand-in");
  return problems;
};

const start = async () => {
  if (!existsSync(join(repo, "node_modules", "cf"))) fail("dependencies are missing; run pnpm install --frozen-lockfile first");
  const run = `${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(2).toString("hex")}`;
  const dir = dirOf(run);
  mkdirSync(join(dir, "state"), { recursive: true });
  mkdirSync(join(dir, "evidence"));
  const state = { run, base: "", ports: [], groups: [] };
  try {
    launch(state, "stand-in", [join(here, "stand-in.mjs"), dir, run]);
    const portFile = join(dir, "state", "stand-in.port");
    const standIn = Number(await until(() => existsSync(portFile) && readFileSync(portFile, "utf8"), 5_000));
    if (!standIn) throw new Error("the stand-in did not start");
    const [port, inspector] = [await freePort(), await freePort()];
    Object.assign(state, { base: `http://127.0.0.1:${port}`, standIn: `http://127.0.0.1:${standIn}`, ports: [standIn, port, inspector] });
    const token = randomBytes(24).toString("hex");
    writeFileSync(join(dir, "state", "secrets.json"), JSON.stringify({ ADMIN_TOKEN: token }), { mode: 0o600 });
    const vars = { DISCORD_WEBHOOK_URL: FAKE_WEBHOOK, ADMIN_TOKEN: token, VERIFY_STAND_IN: state.standIn, VERIFY_RUN: run, VERIFY_FAKE_WEBHOOK: FAKE_WEBHOOK };
    const envFile = join(dir, "state", "run.env");
    writeFileSync(envFile, Object.entries(vars).map(([key, value]) => `${key}=${value}\n`).join(""), { mode: 0o600 });
    const project = join(dir, "state", "project");
    mkdirSync(project);
    symlinkSync(join(repo, "node_modules"), join(project, "node_modules"));
    copyFileSync(join(repo, "package.json"), join(project, "package.json"));
    writeFileSync(join(project, "cloudflare.config.ts"), `export { default } from ${JSON.stringify(join(here, "verify.config.ts"))};\n`);
    const worker = launch(state, "worker", [join(repo, "node_modules", "cf", "bin", "cf"), "dev", "--", "--env-file", envFile, "--persist-to", join(dir, "state", "storage"),
      "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", String(inspector), "--test-scheduled", "--show-interactive-dev-session=false"], project);
    const workerLog = join(dir, "evidence", "worker.log");
    let problems = ["no answer"];
    await until(async () => {
      if (worker.exitCode !== null) {
        problems = [`cf dev exited with ${worker.exitCode}, see ${workerLog}`];
        return true;
      }
      if (/Build failed/.test(readFileSync(workerLog, "utf8"))) {
        problems = [`the build failed, see ${workerLog}`];
        return true;
      }
      problems = await inspect(state).catch((error) => [error.message]);
      return problems.length === 0;
    }, 40_000);
    if (problems.length) throw new Error(`the Worker is not usable: ${problems.join("; ")}`);
    console.log(`run: ${run}\nurl: ${state.base}\nevidence: ${join(dir, "evidence")}`);
  } catch (error) {
    process.stderr.write(`${error.message}\nlogs: ${join(dir, "evidence")}\n`);
    await stop(state);
    process.exitCode = 1;
  }
};

const record = (state, name, text) => {
  const evidence = join(dirOf(state.run), "evidence");
  const number = String(readdirSync(evidence).filter((file) => /^\d+-/.test(file)).length + 1).padStart(2, "0");
  writeFileSync(join(evidence, `${number}-${name}.txt`), text);
  process.stdout.write(text);
};

const control = (state, action, url) => {
  const { ADMIN_TOKEN, ...env } = process.env;
  const args = ["--import", "tsx", "scripts/control.ts", state.base, action, ...(url ? [url] : [])];
  const result = spawnSync(process.execPath, args, { cwd: repo, encoding: "utf8", env: { ...env, AI_NEWS_SECRETS_FILE: join(dirOf(state.run), "state", "secrets.json") } });
  record(state, action, `$ pnpm control ${args.slice(3).join(" ")}\n${result.stdout}${result.stderr}exit ${result.status}\n`);
  process.exitCode = result.status ?? 1;
};

const cron = async (state) => {
  const response = await fetch(`${state.base}/__scheduled?cron=${encodeURIComponent("0 7,15,23 * * *")}`);
  record(state, "cron", `scheduled event: HTTP ${response.status} ${await response.text()}\n`);
  if (!response.ok) process.exitCode = 1;
};

const set = async (state, pairs) => {
  const next = Object.fromEntries(pairs.map((pair) => pair.split("=")));
  if (next.failFeeds !== undefined) next.failFeeds = next.failFeeds === "none" ? [] : next.failFeeds.split(",");
  const response = await fetch(`${state.standIn}/settings`, { method: "POST", body: JSON.stringify(next) });
  record(state, "set", `stand-in: ${await response.text()}\n`);
  if (!response.ok) process.exitCode = 1;
};

const outbound = (state) => {
  const file = join(dirOf(state.run), "evidence", "outbound.jsonl");
  const sent = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  const posts = sent.filter((entry) => new URL(entry.url).hostname === "discord.com");
  for (const post of posts) console.log(`--- Discord HTTP ${post.status}\n${JSON.parse(post.body).content}`);
  console.log(`=== ${posts.length} Discord posts, ${sent.length - posts.length} other requests (${file})`);
};

const doctor = async (state) => {
  const alive = members(state).length;
  const problems = alive ? await inspect(state).catch((error) => [error.message]) : ["no process of this run is alive"];
  if (problems.length) fail(`not worth driving: ${problems.join("; ")}`);
  console.log(`ok: ${state.base} is run ${state.run} (${alive} processes); webhook is fake; outbound requests end at ${state.standIn}`);
};

const [command, run, ...rest] = process.argv.slice(2);
if (command === "start") await start();
else {
  const actions = { doctor, cron, outbound, stop, set: (state) => set(state, rest) };
  for (const action of ["status", "preview", "run", "resolve-sent", "resolve-not-sent"]) actions[action] = (state) => control(state, action, rest[0]);
  if (!Object.hasOwn(actions, command ?? "")) fail(USAGE);
  await actions[command](load(run));
}
