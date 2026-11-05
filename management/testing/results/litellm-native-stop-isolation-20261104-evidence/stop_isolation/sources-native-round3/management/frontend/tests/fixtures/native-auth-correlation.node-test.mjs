import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { finished } from "node:stream/promises";
import test from "node:test";
import { observeNativeAuthCorrelation } from "./native-auth-correlation.mjs";
import { observeNativeAuth } from "./native-auth-diagnostics.mjs";

async function fixture(run) {
  const root = await mkdtemp(
    join(tmpdir(), "daswork-native-session-desktop-correlation-"),
  );
  const before = {
    session: process.env.MANAGEMENT_NATIVE_SESSION,
    correlation: process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION,
  };
  process.env.MANAGEMENT_NATIVE_SESSION = "true";
  process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION = "true";
  const input = new PassThrough(),
    output = new PassThrough(),
    stderr = new PassThrough();
  try {
    const observer = observeNativeAuthCorrelation(input, output, root, 1234);
    observeNativeAuth(stderr, root, 1234, observer.authFailure);
    await run({ root, input, output, stderr, observer });
  } finally {
    for (const stream of [input, output, stderr]) stream.destroy();
    if (before.session === undefined)
      delete process.env.MANAGEMENT_NATIVE_SESSION;
    else process.env.MANAGEMENT_NATIVE_SESSION = before.session;
    if (before.correlation === undefined)
      delete process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION;
    else process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION = before.correlation;
    await rm(root, { recursive: true, force: true });
  }
}

test("locates auth failures during initialize without retaining handshake data", async () =>
  fixture(async (f) => {
    const secret = "sk-initialize-do-not-retain";
    const bytes = Buffer.from(
      JSON.stringify({
        id: secret,
        method: "initialize",
        params: { clientInfo: secret },
      }) + "\n",
    );
    const forwarded = [];
    f.input.on("data", (chunk) => forwarded.push(chunk));
    f.input.write(bytes);
    f.observer.authFailure({
      classification: "COMMAND_TIMEOUT",
      commandExitCode: null,
    });
    f.output.write(
      JSON.stringify({ id: secret, result: { userAgent: secret } }) + "\n",
    );
    f.observer.close();
    const raw = await readFile(
      join(f.root, "native-auth-correlation.jsonl"),
      "utf8",
    );
    const rows = raw.trim().split("\n").map(JSON.parse);
    assert.deepEqual(Buffer.concat(forwarded), bytes);
    assert(!raw.includes(secret));
    assert.deepEqual(
      rows.map((row) => row.phase),
      [
        "CREATED",
        "INITIALIZE_PENDING",
        "INITIALIZE_PENDING",
        "INITIALIZED",
        "INITIALIZED",
      ],
    );
    assert.deepEqual(
      rows.find((row) => row.kind === "AUTH_FAILURE").pendingMethods,
      ["initialize"],
    );
    assert.equal(
      rows.find((row) => row.kind === "RPC_RESPONSE").succeeded,
      true,
    );
  }));

test("correlates protocol stages without retaining ids, credentials, payloads or native text", async () =>
  fixture(async (f) => {
    const secret = "sk-correlation-never-retain-私密";
    const bytes = Buffer.from(
      JSON.stringify({
        id: secret,
        method: "thread/start",
        params: { secret },
      }) + "\n",
    );
    const forwarded = [];
    f.input.on("data", (chunk) => forwarded.push(chunk));
    for (const byte of bytes) f.input.write(Buffer.from([byte]));
    assert.deepEqual(Buffer.concat(forwarded), bytes);
    f.stderr.write(
      "ERROR Failed to resolve external auth: provider auth command `/private/secret` exited with status exit status: 1: " +
        secret +
        "\n",
    );
    f.output.write(JSON.stringify({ id: secret, result: { secret } }) + "\n");
    f.input.write(
      JSON.stringify({ id: 2, method: "turn/start", params: { secret } }) +
        "\n",
    );
    f.output.write(JSON.stringify({ id: 2, result: { secret } }) + "\n");
    f.output.write(
      JSON.stringify({
        method: "turn/completed",
        params: { turn: { status: "completed", secret } },
      }),
    );
    for (const stream of [f.input, f.output, f.stderr]) stream.end();
    await Promise.all([
      finished(f.input),
      finished(f.output),
      finished(f.stderr),
    ]);
    f.observer.close();
    f.observer.close();
    const path = join(f.root, "native-auth-correlation.jsonl");
    const raw = await readFile(path, "utf8"),
      rows = raw.trim().split("\n").map(JSON.parse);
    assert(!raw.includes(secret));
    assert(!raw.includes("/private/secret"));
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const failure = rows.find((row) => row.kind === "AUTH_FAILURE");
    assert.equal(failure.phase, "THREAD_START_PENDING");
    assert.deepEqual(failure.pendingMethods, ["thread/start"]);
    assert.equal(failure.classification, "COMMAND_EXITED");
    assert.equal(failure.commandExitCode, 1);
    assert.equal(
      rows.find((row) => row.kind === "TURN_COMPLETED").status,
      "completed",
    );
    assert.equal(rows.at(-1).kind, "CORRELATION_CLOSED");
    assert.equal(rows.at(-1).discardedLines, 0);
    assert.equal(rows.at(-1).droppedEvents, 0);
  }));

test("bounds malformed lines, pending ids and retained observations while forwarding bytes", async () =>
  fixture(async (f) => {
    f.input.write("x".repeat(2 * 1024 * 1024 + 1) + "\n");
    f.output.write("{malformed}\n");
    for (let id = 0; id < 33; id++)
      f.input.write(JSON.stringify({ id, method: "thread/start" }) + "\n");
    for (let id = 0; id < 32; id++)
      f.output.write(
        JSON.stringify({ id, error: { secret: "not-retained" } }) + "\n",
      );
    for (let n = 0; n < 300; n++)
      f.output.write(
        '{"method":"turn/completed","params":{"turn":{"status":"unsafe-secret"}}}\n',
      );
    for (const stream of [f.input, f.output, f.stderr]) stream.end();
    await Promise.all([
      finished(f.input),
      finished(f.output),
      finished(f.stderr),
    ]);
    f.observer.close();
    const raw = await readFile(
      join(f.root, "native-auth-correlation.jsonl"),
      "utf8",
    );
    const rows = raw.trim().split("\n").map(JSON.parse);
    assert.equal(rows.length, 257);
    assert.equal(rows.at(-1).discardedLines, 3);
    assert(rows.at(-1).droppedEvents > 0);
    assert.equal(rows.at(-1).pendingMethods.length, 0);
    assert(!raw.includes("unsafe-secret"));
    assert(!raw.includes("not-retained"));
    assert(raw.length < 160000);
  }));

test("requires explicit opt-in even for an owned test root", async () =>
  fixture(async (f) => {
    delete process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION;
    assert.throws(
      () => observeNativeAuthCorrelation(f.input, f.output, f.root, 1234),
      /OWNED_NATIVE_AUTH_CORRELATION_REQUIRED/,
    );
    f.observer.close();
  }));
