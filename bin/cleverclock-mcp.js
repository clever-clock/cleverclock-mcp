#!/usr/bin/env node
/**
 * A stdio bridge to Clever Clock's remote MCP server, for MCP clients that can only start local
 * servers. Each JSON-RPC message read from stdin (one per line) is POSTed to the server; each
 * answer is written to stdout as one line. Diagnostics go to stderr.
 *
 * Environment:
 *   CLEVER_CLOCK_API_KEY   optional API key (cc_live_…), sent as Authorization: Bearer
 *   CLEVER_CLOCK_MCP_URL   the server, default https://mcp.cleverclock.dev/mcp
 */
import { createInterface } from "node:readline";

const VERSION = "0.1.0";
const endpoint = process.env.CLEVER_CLOCK_MCP_URL || "https://mcp.cleverclock.dev/mcp";
const key = process.env.CLEVER_CLOCK_API_KEY?.trim();

/** @type {string | undefined} */
let sessionId;
/** @type {string | undefined} */
let protocolVersion;
/** @type {Set<Promise<void>>} */
const pending = new Set();
/**
 * Settles when the last `initialize` has been answered: later messages wait for it, so they carry
 * the session and protocol version it set. After that, messages are forwarded concurrently.
 * @type {Promise<void>}
 */
let initialized = Promise.resolve();

/** @param {unknown} message */
function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

/**
 * @param {unknown} id
 * @param {number} code
 * @param {string} message
 */
function writeError(id, code, message) {
  write({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

/**
 * The JSON-RPC messages in a server-sent event stream (each event's data lines joined).
 * @param {string} text
 * @returns {unknown[]}
 */
function eventMessages(text) {
  const messages = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data.trim()) messages.push(JSON.parse(data));
  }
  return messages;
}

/** @param {string} line */
async function forward(line) {
  /** @type {{ id?: unknown, method?: string } | undefined} */
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    writeError(null, -32700, "Parse error: each line must be one JSON-RPC message.");
    return;
  }
  const id = Array.isArray(message) ? undefined : message?.id;
  /** @type {Record<string, string>} */
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": `cleverclock-mcp/${VERSION} (stdio bridge)`,
  };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (protocolVersion) headers["MCP-Protocol-Version"] = protocolVersion;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  try {
    const res = await fetch(endpoint, { method: "POST", headers, body: line });
    sessionId = res.headers.get("mcp-session-id") ?? sessionId;
    if (res.status === 202 || res.status === 204) return; // a notification or response: no answer
    const text = await res.text();
    const type = res.headers.get("content-type") ?? "";
    /** @type {unknown[]} */
    let answers;
    try {
      answers = type.includes("text/event-stream") ? eventMessages(text) : [JSON.parse(text)];
    } catch {
      if (id !== undefined) {
        writeError(id, -32603, `Clever Clock answered HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      return;
    }
    for (const answer of answers) {
      const result = /** @type {{ result?: { protocolVersion?: string } }} */ (answer).result;
      if (message?.method === "initialize" && result?.protocolVersion) {
        protocolVersion = result.protocolVersion;
      }
      write(answer);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`cleverclock-mcp: ${endpoint}: ${reason}\n`);
    if (id !== undefined) writeError(id, -32603, `Can't reach Clever Clock: ${reason}`);
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
input.on("line", (line) => {
  if (!line.trim()) return;
  const isInitialize = /"method"\s*:\s*"initialize"/.test(line);
  const task = initialized.then(() => forward(line)).finally(() => pending.delete(task));
  if (isInitialize) initialized = task;
  pending.add(task);
});
input.on("close", async () => {
  await Promise.all(pending);
  process.exit(0);
});
