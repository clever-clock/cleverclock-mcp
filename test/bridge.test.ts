import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runBridge } from "./bridge.ts";

/** A scripted MCP endpoint: answers by method, and records the headers it was sent. */
const seen: IncomingMessage["headers"][] = [];
let server: Server;
let url: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      seen.push(req.headers);
      const message = JSON.parse(body);
      switch (message.method) {
        case "initialize":
          // Slow, so messages sent right after it would overtake it without the bridge's wait.
          setTimeout(() => {
            res.writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "s-1" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: message.id,
                result: { protocolVersion: "2025-06-18" },
              }),
            );
          }, 300);
          return;
        case "notifications/initialized":
          res.writeHead(202).end();
          return;
        case "tools/list":
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.end(
            `event: message\ndata: {"jsonrpc":"2.0","id":${message.id},\ndata: "result":{"tools":[]}}\n\n`,
          );
          return;
        default:
          res.writeHead(500, { "Content-Type": "text/plain" }).end("boom");
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("cleverclock-mcp stdio bridge", () => {
  it("forwards messages, keeps the session and protocol version, and sends the key", async () => {
    seen.length = 0;
    const { out, code } = await runBridge(
      [
        '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}',
        '{"jsonrpc":"2.0","method":"notifications/initialized"}',
        '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
        '{"jsonrpc":"2.0","id":3,"method":"tools/call"}',
        "not json",
      ],
      { CLEVER_CLOCK_MCP_URL: url, CLEVER_CLOCK_API_KEY: "cc_live_test" },
    );
    expect(code).toBe(0);
    // Answers may arrive in any order; compare them by id (the parse error, id null, last).
    const order = (m: unknown) => (m as { id: number | null }).id ?? 99;
    expect([...out].sort((a, b) => order(a) - order(b))).toEqual([
      { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", id: 2, result: { tools: [] } }, // from a multi-line SSE event
      {
        jsonrpc: "2.0",
        id: 3,
        error: { code: -32603, message: "Clever Clock answered HTTP 500: boom" },
      },
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: each line must be one JSON-RPC message." },
      },
    ]);
    expect(seen[0]?.authorization).toBe("Bearer cc_live_test");
    expect(seen[0]?.["mcp-protocol-version"]).toBeUndefined();
    expect(seen[2]?.["mcp-protocol-version"]).toBe("2025-06-18");
    expect(seen[2]?.["mcp-session-id"]).toBe("s-1");
    expect(seen[2]?.accept).toBe("application/json, text/event-stream");
  });

  it("holds messages sent right after initialize until it is answered", async () => {
    seen.length = 0;
    const { out } = await runBridge(
      [
        '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}',
        '{"jsonrpc":"2.0","method":"notifications/initialized"}',
        '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
      ],
      { CLEVER_CLOCK_MCP_URL: url },
      0,
    );
    expect(out).toHaveLength(2);
    expect(seen).toHaveLength(3);
    for (const headers of seen.slice(1)) {
      expect(headers["mcp-protocol-version"]).toBe("2025-06-18");
      expect(headers["mcp-session-id"]).toBe("s-1");
    }
  });

  it("answers requests with an error when the server can't be reached", async () => {
    const { out, err } = await runBridge(['{"jsonrpc":"2.0","id":7,"method":"tools/list"}'], {
      CLEVER_CLOCK_MCP_URL: "http://127.0.0.1:9/mcp",
    });
    expect(out).toMatchObject([{ id: 7, error: { code: -32603 } }]);
    expect((out[0] as { error: { message: string } }).error.message).toMatch(
      /^Can't reach Clever Clock/,
    );
    expect(err).toContain("cleverclock-mcp:");
  });
});
