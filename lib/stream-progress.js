const MAX_PENDING_BYTES = 64 * 1024;
const MAX_PENDING_CHUNKS = 1024;

function hasText(value) {
  return typeof value === 'string' && /\S/u.test(value);
}

export function isMeaningfulChunk(chunk) {
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') return hasText(chunk.text);
  // Parsers only open a tool block after an upstream tool-call item exists.
  if (chunk.type === 'block-start') return chunk.blockType === 'tool-call';
  if (chunk.type === 'tool-call-delta') return hasText(chunk.name) || hasText(chunk.argumentsDelta);
  if (chunk.type === 'block-end') {
    return chunk.block?.type === 'tool-call' || hasText(chunk.block?.text);
  }
  return false;
}

export function createOutputGate({ bufferResponse = false } = {}) {
  let pending = [];
  let pendingBytes = 0;
  let committed = false;
  return {
    get committed() { return committed; },
    accept(chunk) {
      if (committed && !bufferResponse) return [chunk];
      if (isMeaningfulChunk(chunk)) {
        committed = true;
        if (!bufferResponse) {
          const ready = [...pending, chunk];
          pending = [];
          return ready;
        }
      }
      pendingBytes += Buffer.byteLength(JSON.stringify(chunk));
      const maxBytes = bufferResponse && committed ? 32 * 1024 * 1024 : MAX_PENDING_BYTES;
      const maxChunks = bufferResponse && committed ? 262144 : MAX_PENDING_CHUNKS;
      if (pending.length >= maxChunks || pendingBytes > maxBytes) {
        throw new Error(committed ? 'upstream response exceeds safe buffer limit' : 'upstream returned excessive data without meaningful output');
      }
      pending.push(chunk);
      return [];
    },
    release() {
      const ready = pending;
      pending = [];
      pendingBytes = 0;
      return ready;
    },
  };
}

export function createStreamWatchdog(controller, { firstTimeoutMs, idleTimeoutMs, totalTimeoutMs }) {
  let waitingForOutput = true;
  let idleTimer;
  const abort = (message) => {
    if (!controller.signal.aborted) controller.abort(Object.assign(new Error(message), { timeoutSource: message.includes('first output') ? 'first_output_timeout' : message.includes('idle timeout') ? 'idle_timeout' : 'total_timeout' }));
  };
  const firstTimer = setTimeout(
    () => abort(`upstream first output timeout after ${firstTimeoutMs}ms (no meaningful output)`),
    firstTimeoutMs,
  );
  const totalTimer = setTimeout(
    () => abort(`upstream stream total timeout after ${totalTimeoutMs}ms`),
    totalTimeoutMs,
  );
  return {
    progress() {
      if (waitingForOutput) {
        waitingForOutput = false;
        clearTimeout(firstTimer);
      }
      clearTimeout(idleTimer);
      idleTimer = setTimeout(
        () => abort(`upstream stream idle timeout after ${idleTimeoutMs}ms (no meaningful progress)`),
        idleTimeoutMs,
      );
    },
    dispose() {
      clearTimeout(firstTimer);
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
    },
  };
}
