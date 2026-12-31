import {
  getQuickJS,
  shouldInterruptAfterDeadline,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSWASMModule,
} from 'quickjs-emscripten';
import {
  createQawireSdk,
  createReadonlyQawireSdk,
  type QawireApiClient,
} from '@qawire/sdk';

export type SandboxMode = 'readonly' | 'readwrite';

export const SANDBOX_DEFAULTS = {
  memoryLimitBytes: 64 * 1024 * 1024, // 64 MiB heap cap
  maxStackBytes: 512 * 1024, // 512 KiB stack
  defaultTimeoutMs: 60_000, // 60s CPU/wall deadline
  maxTimeoutMs: 60_000,
  defaultMaxCalls: 200, // max 200 SDK API calls per script
  maxCallsCap: 200,
  maxOutputBytes: 64 * 1024, // 64 KiB stdout/return cap
  maxLogEntries: 200,
  maxLogBytes: 64 * 1024,
} as const;

export interface SandboxExecutionOptions {
  code: string;
  mode: SandboxMode;
  timeoutMs?: number;
  maxCalls?: number;
}

export interface SandboxExecutionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  logs: string[];
  stats: {
    durationMs: number;
    toolCalls: number;
    mode: SandboxMode;
    truncated: boolean;
  };
}

let cachedModulePromise: Promise<QuickJSWASMModule> | null = null;

function getQuickJSModule(): Promise<QuickJSWASMModule> {
  if (!cachedModulePromise) {
    cachedModulePromise = getQuickJS();
  }
  return cachedModulePromise;
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value, (_k, v) => {
      if (typeof v === 'bigint') return v.toString();
      if (typeof v === 'function') return '[Function]';
      return v;
    });
  } catch {
    return String(value);
  }
}

function marshalJsonToVm(vm: QuickJSContext, value: unknown): QuickJSHandle {
  if (value === undefined) return vm.undefined;
  if (value === null) return vm.null;
  const json = safeJsonStringify(value);
  if (json === undefined) return vm.undefined;
  const parseRes = vm.evalCode(`(${json})`);
  if (parseRes.error) {
    parseRes.error.dispose();
    return vm.newString(json);
  }
  return parseRes.value;
}

/**
 * Executes async JavaScript inside an isolated QuickJS-WASM sandbox.
 *
 * Security invariants:
 * - Zero ambient host globals (`fs`, `fetch`, `http`, `child_process`, `process`, `require`, `Buffer`).
 * - 64 MiB heap limit + 512 KiB stack size.
 * - CPU deadline interrupt handler (`shouldInterruptAfterDeadline`) + wall-clock timeout.
 * - Host SDK API call budget (`maxCalls`, default 200).
 * - 64 KiB stdout/return truncation cap.
 * - `mode: 'readonly'` mounts ONLY `createReadonlyQawireSdk(client)`.
 */
export async function executeInQuickJSSandbox(
  client: QawireApiClient,
  options: SandboxExecutionOptions
): Promise<SandboxExecutionResult> {
  const startedAt = Date.now();
  const mode = options.mode;
  const timeoutMs = Math.min(
    Math.max(50, options.timeoutMs ?? SANDBOX_DEFAULTS.defaultTimeoutMs),
    SANDBOX_DEFAULTS.maxTimeoutMs
  );
  const maxCalls = Math.min(
    Math.max(1, options.maxCalls ?? SANDBOX_DEFAULTS.defaultMaxCalls),
    SANDBOX_DEFAULTS.maxCallsCap
  );

  const deadline = Date.now() + timeoutMs;
  const logs: string[] = [];
  let logBytes = 0;
  let toolCalls = 0;
  let truncated = false;
  let disposed = false;

  const pushLog = (level: string, parts: unknown[]) => {
    if (logs.length >= SANDBOX_DEFAULTS.maxLogEntries || logBytes >= SANDBOX_DEFAULTS.maxLogBytes) {
      truncated = true;
      return;
    }
    const text = parts
      .map((p) => (typeof p === 'string' ? p : safeJsonStringify(p)))
      .join(' ');
    const line = level === 'log' ? text : `[${level}] ${text}`;
    const remaining = SANDBOX_DEFAULTS.maxLogBytes - logBytes;
    const clipped = line.length > remaining ? line.slice(0, remaining) + '…' : line;
    if (clipped.length < line.length) truncated = true;
    logs.push(clipped);
    logBytes += Buffer.byteLength(clipped, 'utf8');
  };

  const quickjs = await getQuickJSModule();
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(SANDBOX_DEFAULTS.memoryLimitBytes);
  runtime.setMaxStackSize(SANDBOX_DEFAULTS.maxStackBytes);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));

  const vm = runtime.newContext();
  const ownedHandles: QuickJSHandle[] = [];
  const ownedDeferreds: Array<{ dispose: () => void }> = [];
  const pendingPromises = new Set<Promise<void>>();
  let settleResolved = false;
  let settledOk = false;
  let settledValue: unknown = undefined;
  let settledError: string | undefined = undefined;

  const track = <T extends QuickJSHandle>(h: T): T => {
    ownedHandles.push(h);
    return h;
  };

  const drainJobs = () => {
    if (disposed) return;
    while (!disposed) {
      if (Date.now() > deadline) {
        if (!settleResolved) {
          settleResolved = true;
          settledOk = false;
          settledError = `Sandbox execution timed out after ${timeoutMs}ms.`;
        }
        return;
      }
      const pending = runtime.executePendingJobs();
      if (pending.error) {
        const errDump = vm.dump(pending.error);
        pending.error.dispose();
        if (!settleResolved) {
          settleResolved = true;
          settledOk = false;
          settledError =
            typeof errDump === 'object' && errDump !== null && 'message' in errDump
              ? String((errDump as any).message)
              : String(errDump);
        }
        return;
      }
      if (pending.value === 0) break;
    }
  };

  try {
    // 1. Mount bounded console bridge
    const consoleObj = track(vm.newObject());
    for (const level of ['log', 'warn', 'error', 'info'] as const) {
      const fn = track(
        vm.newFunction(level, (...argHandles) => {
          const dumped = argHandles.map((h) => vm.dump(h));
          pushLog(level, dumped);
        })
      );
      vm.setProp(consoleObj, level, fn);
    }
    vm.setProp(vm.global, 'console', consoleObj);

    // 2. Mount internal settlement callbacks
    const resolveCb = track(
      vm.newFunction('__qawire_resolve', (valHandle) => {
        if (!settleResolved) {
          settleResolved = true;
          settledOk = true;
          settledValue = valHandle ? vm.dump(valHandle) : undefined;
        }
      })
    );
    const rejectCb = track(
      vm.newFunction('__qawire_reject', (errHandle) => {
        if (!settleResolved) {
          settleResolved = true;
          settledOk = false;
          const dumped = errHandle ? vm.dump(errHandle) : 'Unknown sandbox error';
          settledError =
            typeof dumped === 'object' && dumped !== null && 'message' in dumped
              ? String((dumped as any).message)
              : String(dumped);
        }
      })
    );
    vm.setProp(vm.global, '__qawire_resolve', resolveCb);
    vm.setProp(vm.global, '__qawire_reject', rejectCb);

    // 3. Recursively mount capability-scoped `qawire` SDK tree
    const mountAsyncMethod = (
      parent: QuickJSHandle,
      propName: string,
      hostFn: (...args: any[]) => Promise<any>
    ) => {
      const fn = track(
        vm.newFunction(propName, (...argHandles: QuickJSHandle[]) => {
          const deferred = vm.newPromise();
          ownedDeferreds.push(deferred);

          let args: any[] = [];
          try {
            args = argHandles.map((h) => vm.dump(h));
          } catch (err: any) {
            const errH = vm.newError(String(err?.message || err));
            try {
              deferred.reject(errH);
            } finally {
              errH.dispose();
            }
            return deferred.handle;
          }

          if (toolCalls >= maxCalls) {
            const errH = vm.newError(
              `Sandbox API call budget exceeded (max ${maxCalls} calls per script).`
            );
            try {
              deferred.reject(errH);
            } finally {
              errH.dispose();
            }
            return deferred.handle;
          }

          toolCalls++;
          const hostTask = (async () => {
            try {
              const res = await hostFn(...args);
              if (disposed) return;
              const handle = marshalJsonToVm(vm, res);
              try {
                deferred.resolve(handle);
              } finally {
                handle.dispose();
              }
            } catch (err: any) {
              if (disposed) return;
              const msg = err instanceof Error ? err.message : String(err);
              const errH = vm.newError(msg);
              try {
                deferred.reject(errH);
              } finally {
                errH.dispose();
              }
            }
          })();

          pendingPromises.add(hostTask);
          hostTask.finally(() => pendingPromises.delete(hostTask));

          return deferred.handle;
        })
      );
      vm.setProp(parent, propName, fn);
    };

    const mountObjectTree = (target: QuickJSHandle, source: Record<string, any>) => {
      for (const [key, value] of Object.entries(source)) {
        if (typeof value === 'function') {
          mountAsyncMethod(target, key, value);
        } else if (value && typeof value === 'object') {
          const child = track(vm.newObject());
          mountObjectTree(child, value);
          vm.setProp(target, key, child);
        }
      }
    };

    const sdkTree =
      mode === 'readonly'
        ? createReadonlyQawireSdk(client)
        : createQawireSdk(client);
    const qawireGlobal = track(vm.newObject());
    mountObjectTree(qawireGlobal, sdkTree as Record<string, any>);
    vm.setProp(vm.global, 'qawire', qawireGlobal);

    // 4. Evaluate user async wrapper
    const wrapped = `(async () => {\n${options.code}\n})().then(__qawire_resolve, __qawire_reject);`;
    const evalRes = vm.evalCode(wrapped, 'qawire-code-mode.js');
    if (evalRes.error) {
      const errDump = vm.dump(evalRes.error);
      evalRes.error.dispose();
      settledOk = false;
      settleResolved = true;
      settledError =
        typeof errDump === 'object' && errDump !== null && 'message' in errDump
          ? String((errDump as any).message)
          : String(errDump);
    } else {
      evalRes.value.dispose();
    }

    // 5. Event loop pump awaiting host SDK promises until settled or timed out
    drainJobs();
    while (!settleResolved && !disposed) {
      if (Date.now() > deadline) {
        settleResolved = true;
        settledOk = false;
        settledError = `Sandbox execution timed out after ${timeoutMs}ms.`;
        break;
      }
      if (pendingPromises.size === 0) {
        drainJobs();
        if (!settleResolved && pendingPromises.size === 0) break;
      }
      const remainingMs = Math.max(10, deadline - Date.now());
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.race(Array.from(pendingPromises)),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, remainingMs);
        }),
      ]);
      if (timer) clearTimeout(timer);
      drainJobs();
    }

    // 6. Enforce 64 KiB output cap
    let finalResult = settledValue;
    if (settledOk && finalResult !== undefined) {
      const serialized = safeJsonStringify(finalResult);
      if (
        typeof serialized === 'string' &&
        Buffer.byteLength(serialized, 'utf8') > SANDBOX_DEFAULTS.maxOutputBytes
      ) {
        truncated = true;
        finalResult = {
          truncated: true,
          byteLength: Buffer.byteLength(serialized, 'utf8'),
          preview: serialized.slice(0, SANDBOX_DEFAULTS.maxOutputBytes),
        };
      }
    }

    return {
      ok: settledOk,
      ...(settledOk ? { result: finalResult } : { error: settledError || 'Sandbox execution failed.' }),
      logs,
      stats: {
        durationMs: Date.now() - startedAt,
        toolCalls,
        mode,
        truncated,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      logs,
      stats: {
        durationMs: Date.now() - startedAt,
        toolCalls,
        mode,
        truncated,
      },
    };
  } finally {
    disposed = true;
    for (let i = ownedDeferreds.length - 1; i >= 0; i--) {
      try {
        ownedDeferreds[i].dispose();
      } catch {
        // ignore double-dispose on abnormal termination
      }
    }
    for (let i = ownedHandles.length - 1; i >= 0; i--) {
      try {
        ownedHandles[i].dispose();
      } catch {
        // ignore
      }
    }
    try {
      vm.dispose();
    } catch {
      // ignore
    }
    try {
      runtime.dispose();
    } catch {
      // ignore
    }
  }
}
