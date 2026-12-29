import { timingSafeEqual, createHash, randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join, sep, dirname, basename, delimiter } from "node:path";
import { withFileLock } from "@deepseek-ai/dsh-atomic-write";
import { P as PROFILE_USE_FILENAME, a as PROFILE_REPAIR_PENDING_FILENAME, p as parseDeclaredHostPlugins, S as SAFE_MODE_PROFILE } from "./chunks/host-plugin-name-B2AaCSnc.js";
import { StartupError, loadProfileDirectory, reportSkippedBundles, loadLayeredEnv } from "@deepseek-ai/dsh-app-boot";
import { runProfile } from "@deepseek-ai/dsh/profile-boot";
import { readFileSync, realpathSync } from "node:fs";
import { readPluginInventory } from "@deepseek-ai/dsh-host-plugin-inventory";
import { parseFileAddress } from "@deepseek-ai/dsh-util-workspace-path";
import { SessionId } from "@deepseek-ai/dsh-session/types";
import { parsePluginOperationRecord } from "@deepseek-ai/dsh-plugin-manager/diagnostic";
import { pathToFileURL, fileURLToPath } from "node:url";
import { registerHooks } from "node:module";
import { HIDE_CONSOLE_BOOTSTRAP_ENV } from "dsh-desktop-market-installer/windows-hide-console";
class DesktopAuthenticationEnd extends Error {
  constructor(kind) {
    super(kind === "shutdown" ? "Desktop authentication cancelled by shutdown" : "Desktop authentication channel disconnected");
    this.kind = kind;
    this.name = "DesktopAuthenticationEnd";
  }
  kind;
}
function receiveDesktopSecret(channel, timeoutMs = 1e4) {
  let resolveSecret = () => {
  };
  let rejectSecret = () => {
  };
  const secret = new Promise((resolve, reject) => {
    resolveSecret = resolve;
    rejectSecret = reject;
  });
  const lifetime = new AbortController();
  let received = false;
  const timer = setTimeout(() => {
    end(new Error("Desktop authentication credential timed out"));
  }, timeoutMs);
  const detach = () => {
    clearTimeout(timer);
    channel.off("message", onMessage);
    channel.off("disconnect", onDisconnect);
  };
  const end = (error) => {
    if (lifetime.signal.aborted) return;
    detach();
    lifetime.abort(error);
    rejectSecret(error);
  };
  const onDisconnect = () => {
    end(new DesktopAuthenticationEnd("disconnected"));
  };
  const onMessage = (message) => {
    if (typeof message !== "object" || message === null || !("type" in message)) return;
    if (message.type === "shutdown") {
      end(new DesktopAuthenticationEnd("shutdown"));
      return;
    }
    if (message.type !== "desktop-auth") return;
    if (received) {
      end(new Error("Desktop authentication credential already received"));
      return;
    }
    if (Array.isArray(message) || Object.keys(message).length !== 2 || !("secret" in message) || typeof message.secret !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(message.secret) || Buffer.from(message.secret, "base64url").toString("base64url") !== message.secret) {
      end(new Error("Desktop authentication message is invalid"));
      return;
    }
    clearTimeout(timer);
    received = true;
    resolveSecret(message.secret);
  };
  channel.on("message", onMessage);
  channel.on("disconnect", onDisconnect);
  if (!channel.connected) onDisconnect();
  return {
    secret,
    signal: lifetime.signal,
    dispose() {
      end(new Error("Desktop authentication receiver disposed"));
    }
  };
}
async function assertRepairCompleted(projectDirectory) {
  try {
    await lstat(join(projectDirectory, PROFILE_REPAIR_PENDING_FILENAME));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error("Profile installer completion is unknown; resolve the pending repair before starting this Profile");
}
async function withHostProfileUse(projectDirectory, start) {
  await withFileLock(join(projectDirectory, PROFILE_USE_FILENAME), async () => {
    await assertRepairCompleted(projectDirectory);
    let release = () => {
    };
    const drained = new Promise((resolve) => {
      release = resolve;
    });
    process.once("beforeExit", release);
    try {
      await start();
      await drained;
    } finally {
      process.removeListener("beforeExit", release);
    }
  }, { waitMs: 0 });
}
function acceptsDesktopCookie(cookie, secret) {
  if (typeof cookie !== "string") return false;
  let value;
  for (const part of cookie.split(";")) {
    const equals = part.indexOf("=");
    if (equals < 0 || part.slice(0, equals).trim() !== "dsh-desktop-session") continue;
    if (value !== void 0) return false;
    value = part.slice(equals + 1).trim();
  }
  if (value === void 0 || !/^[A-Za-z0-9_-]{43}$/u.test(value)) return false;
  const actual = Buffer.from(value, "ascii");
  const expected = Buffer.from(secret, "ascii");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function readInstallationPlugins(runtimeDir, safeMode) {
  if (safeMode) return void 0;
  const anchor = join(runtimeDir, "package.json");
  const manifest = JSON.parse(readFileSync(anchor, "utf8"));
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Desktop application manifest must hold an object");
  }
  const names = parseDeclaredHostPlugins(manifest);
  if (names === void 0) return void 0;
  return { anchor, names };
}
function runHostProfile(runtimeDir, options, resolvedProfile) {
  return runProfile({
    ...options,
    resolvedProfile: {
      ...resolvedProfile,
      installationPlugins: readInstallationPlugins(runtimeDir, options.profile === SAFE_MODE_PROFILE)
    }
  });
}
async function authenticateDesktopHost(ctx, secret) {
  await ctx.plugin({
    name: "desktop-parent-authentication",
    inject: ["connection", "connection.authentication"],
    apply(scope) {
      const peer = scope.connection.createPeer({ principal: { kind: "owner" } });
      scope.connection.authentication.register({
        authenticate(request) {
          const cookie = request.headers instanceof Headers ? request.headers.get("cookie") : request.headers.cookie;
          return acceptsDesktopCookie(cookie, secret) ? peer : void 0;
        }
      });
    }
  }).await();
  const admission = ctx.connection.authentication.authenticate({ headers: { cookie: `dsh-desktop-session=${secret}` } });
  if ("rejection" in admission) throw new Error("Desktop authentication provider did not accept its startup credential");
  return ctx.webServer.collectIndexInjections(admission.peer);
}
function subscribePluginOperations(ctx, listener) {
  ctx.on("plugin-manager/operation", listener);
}
function disposeWithContext(ctx, dispose) {
  ctx.effect(() => async () => {
    await dispose();
  });
}
function sessionDragAddress(address) {
  const parsed = parseFileAddress(address);
  if (parsed?.scope !== "session") return void 0;
  return { sessionId: SessionId(parsed.sessionId), path: parsed.path };
}
const UNSTABLE_ENTRY_ID = /^[0-9a-f]{8}$/u;
async function enabledPluginIds(ctx) {
  const snapshot = await readPluginInventory(ctx);
  return snapshot.entries.flatMap((entry) => {
    if (!entry.enabled) return [];
    return [UNSTABLE_ENTRY_ID.test(entry.entryId) ? entry.moduleName : entry.entryId];
  }).sort();
}
function pluginOperationHost(ctx) {
  return {
    on(name, listener) {
      ctx.on(name, listener);
    },
    effect(execute) {
      ctx.effect(execute);
    }
  };
}
function quitInspectionHost(ctx) {
  return {
    loadedAgents: () => ctx.get("agents")?.list(),
    jobs: (sessionId) => ctx.get("jobs")?.list(sessionId === void 0 ? void 0 : SessionId(sessionId)),
    activity: (sessionId) => ctx.waterfall("workspace/session-activity", { sessionId: SessionId(sessionId) }, () => Promise.resolve([])),
    onDispose(dispose) {
      ctx.effect(() => dispose);
    }
  };
}
async function localDragResource(ctx, address, cancellation) {
  const resource = sessionDragAddress(address);
  if (resource === void 0) throw new Error("File drag requires a Session resource");
  const fs = ctx.get("fs");
  const sessions = ctx.get("sessions");
  const persistence = ctx.get("sessionPersistence");
  const policy = ctx.get("sandboxPolicy");
  if (fs === void 0 || sessions === void 0 || policy === void 0) throw new Error("File access unavailable");
  const sessionId = resource.sessionId;
  const header = sessions.get(sessionId)?.header ?? (await persistence?.stat(sessionId))?.header;
  if (header === void 0) throw new Error("File drag Session unavailable");
  const signal = cancellation === void 0 ? AbortSignal.timeout(1e4) : AbortSignal.any([cancellation, AbortSignal.timeout(1e4)]);
  signal.throwIfAborted();
  const cwd = header.cwd ?? policy.workspaceRoot;
  const entry = await fs.lstat(resource.path, { cwd }, signal);
  if (entry?.type !== "file") return null;
  const target = await fs.resolve(resource.path, { cwd, signal });
  const path = fs.processPath(target);
  const mapped = fs.processPathFromHostPath(path);
  if (mapped === void 0) return null;
  const roundTrip = await fs.resolve(mapped, { signal });
  if (roundTrip.targetKey !== target.targetKey) return null;
  const info = await fs.stat(target, signal);
  if (info?.type !== "file" || info.size === void 0) return null;
  const hash = createHash("sha256");
  let size = 0;
  while (size < info.size) {
    signal.throwIfAborted();
    const data = await fs.readByteRange(target, { offset: size, length: Math.min(64 * 1024, info.size - size) }, signal);
    if (data.length === 0) return null;
    hash.update(data);
    size += data.length;
  }
  if (size === 0) await fs.readByteRange(target, { offset: 0, length: 1 }, signal);
  const after = await fs.stat(target, signal);
  signal.throwIfAborted();
  if (after?.version !== info.version || after.size !== size) return null;
  return { path, size, sha256: hash.digest("hex") };
}
function installOperationDiagnostics(ctx, send, maxPending, runId) {
  if (!Number.isSafeInteger(maxPending) || maxPending < 1) throw new RangeError("Invalid diagnostic delivery budget");
  const pending = /* @__PURE__ */ new Set();
  let dropped = 0;
  let closed = false;
  subscribePluginOperations(ctx, (operation) => {
    if (closed || pending.size >= maxPending) {
      dropped += 1;
      return;
    }
    const record = parsePluginOperationRecord({ runId, operation, transportDropped: dropped });
    if (record === void 0) {
      dropped += 1;
      return;
    }
    const delivery = Promise.resolve().then(async () => {
      try {
        await send(record);
      } catch {
        dropped += 1;
      }
    });
    pending.add(delivery);
    void delivery.then(() => {
      pending.delete(delivery);
    });
  });
  disposeWithContext(ctx, async () => {
    closed = true;
    await Promise.allSettled(pending);
  });
}
const ENGINE_PACKAGE = /^@deepseek-ai\/libreoffice-kit-(?:(?:darwin|win32|linux)-|wasm(?:\/|$))/u;
function packagedArchiveRoot(dshEntryPath) {
  const root = dirname(dirname(dirname(dirname(dirname(dshEntryPath)))));
  return basename(root) === "app.asar" ? root : void 0;
}
function registerOfficeEngineResolution(dshEntryPath) {
  const entryArchive = packagedArchiveRoot(dshEntryPath);
  if (entryArchive === void 0) return void 0;
  const archive = realpathSync(entryArchive);
  const engines = join(archive, "node_modules", "@deepseek-ai", "libreoffice-kit-");
  const source = pathToFileURL(engines).href;
  const destination = pathToFileURL(join(`${archive}.unpacked`, "node_modules", "@deepseek-ai", "libreoffice-kit-")).href;
  const archivePrefix = pathToFileURL(archive + sep).href;
  return registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      if (!ENGINE_PACKAGE.test(specifier) || !resolved.url.startsWith("file:")) return resolved;
      const canonical = pathToFileURL(realpathSync(fileURLToPath(resolved.url))).href;
      if (!canonical.startsWith(source)) {
        if (canonical.startsWith(archivePrefix)) {
          throw new Error(`Office engine resolved outside the packaged engine directory: ${resolved.url}`);
        }
        return resolved;
      }
      const physical = realpathSync(fileURLToPath(destination + canonical.slice(source.length)));
      return { ...resolved, url: pathToFileURL(physical).href };
    }
  });
}
const MAX_FATAL_DIAGNOSTIC_BYTES = 64 * 1024;
function clip(text, byteLimit) {
  if (Buffer.byteLength(text, "utf8") <= byteLimit) return text;
  const notice = "\n… (truncated)";
  const contentLimit = byteLimit - Buffer.byteLength(notice, "utf8");
  let size = 0;
  let end = 0;
  for (const character of text) {
    const nextSize = size + Buffer.byteLength(character, "utf8");
    if (nextSize > contentLimit) break;
    size = nextSize;
    end += character.length;
  }
  return text.slice(0, end) + notice;
}
function scalar(value) {
  if (typeof value === "string") return clip(value, 512);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean" || value === null) return value;
  return void 0;
}
function errorRow(value, relation) {
  if (!(value instanceof Error)) {
    if (typeof value !== "object" || value === null) return { relation, value: scalar(value) ?? String(value) };
    const row2 = { relation, type: "non-Error cause" };
    for (const key of ["name", "message", "code", "path", "syscall"]) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor !== void 0 && "value" in descriptor) row2[key] = scalar(descriptor.value);
    }
    return row2;
  }
  const row = {
    relation,
    name: clip(value.name, 128),
    message: clip(value.message, 1024),
    stack: clip(value.stack ?? "", 1024)
  };
  for (const key of ["code", "path", "syscall"]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== void 0 && "value" in descriptor) row[key] = scalar(descriptor.value);
  }
  return row;
}
function section(title, rows, budget) {
  const output = [title];
  let size = Buffer.byteLength(title, "utf8");
  let omitted = 0;
  for (const row of rows) {
    const rowBytes = Buffer.byteLength(row, "utf8");
    if (size + rowBytes + 100 > budget) {
      omitted++;
      continue;
    }
    output.push(row);
    size += rowBytes + 1;
  }
  if (omitted > 0) output.push("… (" + omitted + " rows omitted by section budget)");
  return output.join("\n");
}
function formatFatalDiagnostic(error) {
  const errors = [];
  const entries = [];
  const services = [];
  const plugins = [];
  const sources = [];
  const seen = /* @__PURE__ */ new Set();
  const queue = [{ value: error, relation: "original" }];
  let visited = 0;
  while (queue.length > 0 && visited < 128) {
    const item = queue.shift();
    if (item === void 0) break;
    const { value, relation } = item;
    if (seen.has(value)) continue;
    seen.add(value);
    visited++;
    errors.push(JSON.stringify(errorRow(value, relation)));
    if (value instanceof StartupError) {
      if (value.startup !== void 0) sources.push("Configuration file: " + clip(value.startup.configurationPath, 2048));
      for (const entry of value.entries) {
        const outcome = entry.outcome;
        entries.push(JSON.stringify({
          id: clip(entry.id, 512),
          module: clip(entry.module, 1024),
          required: entry.required,
          fiberState: entry.fiberState,
          outcome: outcome.kind,
          ...outcome.kind === "pending" ? { missing: outcome.missing.map((name) => clip(name, 256)) } : { phase: outcome.phase }
        }));
        if (outcome.kind === "failed") queue.push({ value: outcome.error, relation: "entry " + clip(entry.id, 256) });
      }
      const composition = value.composition;
      if (composition === void 0) sources.push("Startup composition diagnostic unavailable.");
      else {
        sources.push("Omitted plugin rows: " + composition.omittedPlugins + "; omitted missing-service observations: " + composition.omittedServices + ".");
        sources.push("Providers are observed registrations; an empty list means unknown. Source identifies the Loader tree, not the overriding patch.");
        const sourceIndexes = /* @__PURE__ */ new Map();
        for (const plugin of composition.plugins) {
          if (!sourceIndexes.has(plugin.source)) {
            const index = sourceIndexes.size;
            sourceIndexes.set(plugin.source, index);
            sources.push(JSON.stringify({ index, source: clip(plugin.source, 2048) }));
          }
        }
        for (const service of composition.services) services.push(JSON.stringify({
          consumer: clip(service.consumer, 512),
          service: clip(service.service, 512),
          providers: service.providers.map((provider) => ({
            entry: clip(provider.entry, 512),
            state: clip(provider.state, 128),
            visibility: provider.visibility
          }))
        }));
        const ordered = [...composition.plugins].sort((a, b) => Number(a.state === "active") - Number(b.state === "active"));
        for (const plugin of ordered) plugins.push(JSON.stringify({
          id: clip(plugin.id, 512),
          module: clip(plugin.module, 1024),
          version: clip(plugin.version, 128),
          state: plugin.state,
          missing: plugin.missing.map((name) => clip(name, 256)),
          sourceIndex: sourceIndexes.get(plugin.source)
        }));
      }
    }
    if (value instanceof Error) {
      if (value.cause !== void 0) queue.push({ value: value.cause, relation: relation + ".cause" });
      if (value instanceof AggregateError) value.errors.forEach((member, index) => {
        queue.push({ value: member, relation: relation + ".errors[" + index + "]" });
      });
    }
  }
  if (queue.length > 0) errors.push("… (error traversal limited to 128 values)");
  return clip([
    section("--- original error and causes ---", errors, 8 * 1024),
    section("--- startup entries ---", entries, 8 * 1024),
    section("--- startup composition: missing services ---", services, 16 * 1024),
    section("--- plugin sources (sourceIndex) ---", sources, 8 * 1024),
    section("--- plugins (inactive first) ---", plugins, 20 * 1024)
  ].join("\n"), MAX_FATAL_DIAGNOSTIC_BYTES);
}
function installDesktopQuitInspection(host) {
  let stopped = false;
  host.onDispose(() => {
    stopped = true;
  });
  return async () => {
    if (stopped) throw new Error("desktop quit: Host is stopping");
    const agents = host.loadedAgents();
    if (agents === void 0) throw new Error("desktop quit: agents unavailable");
    let activeTasks = agents.some((agent) => agent.status === "running" || agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0);
    for (const id of [void 0, ...agents.map((agent) => agent.id)]) {
      const jobs = host.jobs(id);
      if (jobs === void 0) throw new Error("desktop quit: jobs unavailable");
      activeTasks ||= jobs.some((job) => job.status === "running" || job.status === "stopping");
    }
    let scheduledTasks = false;
    for (const agent of agents) {
      const activity = await host.activity(agent.id);
      if (stopped) throw new Error("desktop quit: Host is stopping");
      if (activity.some((entry) => entry.kind === "schedule")) {
        scheduledTasks = true;
        break;
      }
    }
    return { activeTasks, scheduledTasks };
  };
}
const PROFILE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/u;
function packageManagerEnvironment(environment, executable, nodeBin) {
  return {
    ELECTRON_RUN_AS_NODE: "1",
    DSH_DESKTOP_NODE_EXECUTABLE: executable,
    PATH: `${nodeBin}${delimiter}${environment.PATH ?? ""}`,
    ...environment[HIDE_CONSOLE_BOOTSTRAP_ENV] === void 0 ? {} : { [HIDE_CONSOLE_BOOTSTRAP_ENV]: environment[HIDE_CONSOLE_BOOTSTRAP_ENV] }
  };
}
async function main() {
  const runId = randomUUID();
  const authentication = receiveDesktopSecret(process);
  sendIpc({ type: "starting", runId }, (error) => {
    if (error !== null) authentication.dispose();
  });
  let secret;
  try {
    secret = await authentication.secret;
    authentication.signal.throwIfAborted();
  } catch (error) {
    if (!(error instanceof DesktopAuthenticationEnd)) throw error;
    if (error.kind === "shutdown") sendIpc({ type: "shutdown-complete" });
    if (process.connected) process.disconnect();
    return;
  }
  const runtimeDir = process.argv[2];
  const projectDir = process.argv[3];
  if (runtimeDir === void 0 || projectDir === void 0) {
    throw new Error("dsh desktop host: runtime and project directories are required");
  }
  process.env.DSH_PRIMARY_RUNTIME = process.argv[4] || join(runtimeDir, "..", "runtime", "primary-runtime");
  registerOfficeEngineResolution(join(runtimeDir, "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js"));
  const installAnchor = join(runtimeDir, "node_modules", "@deepseek-ai", "dsh", "package.json");
  const profile = loadProfileDirectory("dsh", projectDir, installAnchor);
  reportSkippedBundles("dsh", profile);
  const packageManager = process.argv[5] === void 0 ? void 0 : {
    command: process.execPath,
    args: ["--expose-internals", process.argv[5]],
    env: packageManagerEnvironment(process.env, process.execPath, process.argv[6] ?? "")
  };
  const application = runHostProfile(runtimeDir, {
    environment: loadLayeredEnv("dsh"),
    profile: profileName(),
    patchFiles: productPatchFiles(),
    args: ["--no-open", "--host", "127.0.0.1", "--port", "0"],
    ...packageManager === void 0 ? {} : { packageManager }
  }, { profile, installAnchor });
  let stopping;
  let inspectQuit;
  const dragReads = /* @__PURE__ */ new Map();
  const dragTasks = /* @__PURE__ */ new Set();
  const send = (message) => new Promise((resolve, reject) => {
    sendIpc(message, (error) => {
      if (error === null) resolve();
      else reject(error);
    });
  });
  const stop = () => stopping ??= (async () => {
    for (const abort of dragReads.values()) abort.abort();
    await Promise.allSettled(dragTasks);
    const running = await application.catch(() => void 0);
    await running?.shutdown.shutdown(0);
    if (process.connected) await send({ type: "shutdown-complete" });
    if (process.connected) process.disconnect();
    if (running !== void 0) process.exit();
  })();
  process.on("message", (message) => {
    if (typeof message !== "object" || message === null || !("type" in message)) return;
    if (message.type === "shutdown") {
      void stop();
      return;
    }
    if (message.type === "quit-inspection") {
      if (!("requestId" in message) || typeof message.requestId !== "number" || !Number.isSafeInteger(message.requestId) || message.requestId <= 0) return;
      const requestId2 = message.requestId;
      const inspector = inspectQuit;
      if (inspector === void 0 || stopping !== void 0) {
        sendIpc({ type: "quit-inspection", requestId: requestId2, activeTasks: false, scheduledTasks: false, error: "Host task status is unavailable" });
        return;
      }
      void inspector().then((result) => {
        sendIpc({ type: "quit-inspection", requestId: requestId2, ...result });
      }, () => {
        sendIpc({ type: "quit-inspection", requestId: requestId2, activeTasks: false, scheduledTasks: false, error: "Host task inspection failed" });
      });
      return;
    }
    if (message.type === "file-drag-cancel") {
      if ("requestId" in message && typeof message.requestId === "number") dragReads.get(message.requestId)?.abort();
      return;
    }
    if (message.type !== "file-drag-resource") return;
    if (!("requestId" in message) || typeof message.requestId !== "number" || !Number.isSafeInteger(message.requestId) || !("address" in message) || typeof message.address !== "string") return;
    const requestId = message.requestId;
    const address = message.address;
    const abort = new AbortController();
    dragReads.set(requestId, abort);
    const task = (async () => {
      try {
        if (stopping !== void 0) throw new Error("Host stopping");
        const { ctx: ctx2 } = await application;
        const resource = await localDragResource(ctx2, address, abort.signal);
        await send({ type: "file-drag-resource", requestId, resource });
      } catch (error) {
        if (!abort.signal.aborted) console.error(error);
        await send({ type: "file-drag-resource", requestId, resource: null, error: "File drag resource unavailable" });
      } finally {
        dragReads.delete(requestId);
      }
    })().catch((error) => {
      console.error(error);
    });
    dragTasks.add(task);
    void task.finally(() => {
      dragTasks.delete(task);
    });
  });
  const onAuthenticationEnd = () => {
    const reason = authentication.signal.reason;
    if (!(reason instanceof DesktopAuthenticationEnd) && process.connected) {
      sendIpc({ type: "fatal", message: reason instanceof Error ? reason.message : "Desktop authentication ended" });
    }
    void stop().catch((error) => {
      console.error("Desktop authentication teardown failed", error);
      process.exitCode = 1;
    });
  };
  authentication.signal.addEventListener("abort", onAuthenticationEnd, { once: true });
  if (authentication.signal.aborted) onAuthenticationEnd();
  process.once("disconnect", () => {
    void stop();
  });
  const { ctx } = await application;
  inspectQuit = installDesktopQuitInspection(quitInspectionHost(ctx));
  const canPublish = () => stopping === void 0 && process.connected && !authentication.signal.aborted;
  if (!canPublish()) return;
  ctx.effect(() => () => {
    authentication.signal.removeEventListener("abort", onAuthenticationEnd);
    authentication.dispose();
  });
  installOperationDiagnostics(pluginOperationHost(ctx), async (record) => {
    await send({ type: "plugin-operation", record });
  }, 32, runId);
  const injections = await authenticateDesktopHost(ctx, secret);
  if (!canPublish()) return;
  const url = `${ctx.webServer.protocol}//127.0.0.1:${String(ctx.webServer.port)}/`;
  const enabledPlugins = await enabledPluginIds(ctx);
  if (!canPublish()) return;
  sendIpc({
    type: "ready",
    url,
    injections,
    // Named Loader ids, with anonymous ids replaced by their module name.
    enabledPlugins
  });
}
function sendIpc(message, callback) {
  if (!process.connected || process.send === void 0) {
    callback?.(new Error("Desktop parent IPC is disconnected"));
    return;
  }
  process.send(message, void 0, void 0, (error) => {
    if (error !== null) console.error(error);
    callback?.(error);
  });
}
function productPatchFiles() {
  const configured = process.env.DSH_DESKTOP_PATCH_FILE;
  if (configured === void 0 || configured === "") return [];
  return [configured];
}
function profileName() {
  const configured = process.env.DSH_DESKTOP_PROFILE;
  if (configured === void 0 || configured === "") return "desktop";
  if (!PROFILE_NAME.test(configured)) throw new Error("dsh desktop host: DSH_DESKTOP_PROFILE must be a short lowercase name");
  return configured;
}
function isDirectRun() {
  const entry = process.argv[1];
  if (entry === void 0) return false;
  return pathToFileURL(entry).href === import.meta.url;
}
if (isDirectRun()) {
  const projectDirectory = process.argv[3];
  const startup = projectDirectory === void 0 ? main() : withHostProfileUse(projectDirectory, main);
  startup.catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic = formatFatalDiagnostic(error);
    sendIpc({ type: "fatal", message, diagnostic });
    console.error(error);
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  });
}
export {
  formatFatalDiagnostic,
  packageManagerEnvironment
};
