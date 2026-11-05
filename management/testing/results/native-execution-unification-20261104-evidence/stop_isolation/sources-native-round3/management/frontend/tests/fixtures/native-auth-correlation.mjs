// Opt-in test observation only. Never write JSON-RPC ids, params, results or native text.
import { appendFileSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { StringDecoder } from "node:string_decoder";

const methods = new Set([
  "initialize",
  "thread/start",
  "thread/resume",
  "turn/start",
]);
const terminalStates = new Set(["completed", "interrupted", "failed"]);
const maximumLine = 2 * 1024 * 1024;

export function observeNativeAuthCorrelation(
  input,
  output,
  rootArgument,
  nativePid,
) {
  const root = realpathSync(rootArgument);
  if (
    process.env.MANAGEMENT_NATIVE_SESSION !== "true" ||
    process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION !== "true" ||
    !basename(root).startsWith("daswork-native-session-desktop-") ||
    !Number.isSafeInteger(nativePid) ||
    nativePid <= 1
  )
    throw new Error("OWNED_NATIVE_AUTH_CORRELATION_REQUIRED");
  const path = join(root, "native-auth-correlation.jsonl");
  const started = performance.now();
  const pending = new Map();
  let phase = "CREATED",
    sequence = 0,
    droppedEvents = 0,
    discardedLines = 0,
    closed = false;
  const write = (fields) => {
    if (sequence >= 256 && fields.kind !== "CORRELATION_CLOSED") {
      droppedEvents++;
      return;
    }
    appendFileSync(
      path,
      JSON.stringify({
        schemaVersion: 1,
        nativePid,
        sequence: ++sequence,
        observedAt: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - started),
        phase,
        pendingMethods: [...pending.values()].sort(),
        ...fields,
      }) + "\n",
      { mode: 0o600 },
    );
  };
  const accept = (line, direction) => {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      discardedLines++;
      return;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    if (
      direction === "INPUT" &&
      methods.has(value.method) &&
      (typeof value.id === "string" || Number.isSafeInteger(value.id))
    ) {
      if (pending.size >= 32 || pending.has(value.id)) {
        discardedLines++;
        return;
      }
      pending.set(value.id, value.method);
      phase =
        value.method === "initialize"
          ? "INITIALIZE_PENDING"
          : value.method === "turn/start"
            ? "TURN_START_PENDING"
            : "THREAD_START_PENDING";
      write({ kind: "RPC_REQUEST", method: value.method });
    } else if (direction === "OUTPUT" && pending.has(value.id)) {
      const method = pending.get(value.id);
      pending.delete(value.id);
      const succeeded =
        Object.hasOwn(value, "result") && !Object.hasOwn(value, "error");
      phase = succeeded
        ? method === "initialize"
          ? "INITIALIZED"
          : method === "turn/start"
            ? "TURN_ACTIVE"
            : "THREAD_READY"
        : "RPC_FAILED";
      write({ kind: "RPC_RESPONSE", method, succeeded });
    } else if (direction === "OUTPUT" && value.method === "turn/completed") {
      phase = "TURN_COMPLETED";
      const status = value.params?.turn?.status;
      write({
        kind: "TURN_COMPLETED",
        status: terminalStates.has(status) ? status : "UNKNOWN",
      });
    }
  };
  for (const [stream, direction] of [
    [input, "INPUT"],
    [output, "OUTPUT"],
  ]) {
    const decoder = new StringDecoder("utf8");
    let buffered = "",
      dropping = false,
      ended = false;
    const consume = (text) => {
      for (const part of text.split(/(?<=\n)/)) {
        if (!dropping && buffered.length + part.length <= maximumLine)
          buffered += part;
        else {
          buffered = "";
          dropping = true;
        }
        if (part.endsWith("\n")) {
          if (dropping) discardedLines++;
          else if (buffered.trim()) accept(buffered, direction);
          buffered = "";
          dropping = false;
        }
      }
    };
    stream.on("data", (chunk) =>
      consume(typeof chunk === "string" ? chunk : decoder.write(chunk)),
    );
    const end = () => {
      if (ended) return;
      ended = true;
      consume(decoder.end());
      if (dropping) discardedLines++;
      else if (buffered.trim()) accept(buffered, direction);
      buffered = "";
    };
    stream.once("end", end);
    stream.once("close", end);
  }
  write({ kind: "CORRELATION_OPENED" });
  return {
    authFailure(failure) {
      if (!closed)
        write({
          kind: "AUTH_FAILURE",
          classification: failure.classification,
          commandExitCode: failure.commandExitCode,
        });
    },
    close() {
      if (closed) return;
      write({ kind: "CORRELATION_CLOSED", droppedEvents, discardedLines });
      closed = true;
      pending.clear();
    },
  };
}
