import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const BIN = fileURLToPath(new URL("../bin/cleverclock-mcp.js", import.meta.url));

/** Runs the bridge, feeds it these lines, and returns what it wrote to stdout, line by line. */
export function runBridge(
  lines: string[],
  env: Record<string, string>,
  delayMs = 150,
): Promise<{ out: unknown[]; err: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN], {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk) => {
      err += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({
        out: out
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
        err,
        code,
      }),
    );
    // Spaced out by default; delayMs 0 sends everything at once, as a pipelining client might.
    (async () => {
      for (const line of lines) {
        child.stdin.write(`${line}\n`);
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      }
      child.stdin.end();
    })();
  });
}
