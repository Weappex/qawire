import WebSocket from 'ws';
import {
  extractJsonPath,
  type WebSocketRunResult,
  type WebSocketTestSpec,
  type WsFrameEvent,
} from '@qawire/shared';
import {
  boundPayloadPreview,
  evaluateProtocolAssertions,
  interpolateProtocolValue,
} from './protocol-assertions.js';

const MAX_CAPTURED_FRAMES = 500;
const MAX_WS_PAYLOAD_BYTES = 1024 * 1024; // 1MB guard
const SIGNALR_RS = '\u001e';

interface QueuedMessage {
  data: WebSocket.RawData;
  byteSize: number;
  receivedAt: number;
}

function rawDataToByteSize(data: WebSocket.RawData): number {
  if (Buffer.isBuffer(data)) return data.byteLength;
  if (Array.isArray(data)) return data.reduce((sum, b) => sum + b.byteLength, 0);
  if (data instanceof ArrayBuffer) return data.byteLength;
  return Buffer.byteLength(String(data));
}

function parseIncomingPayload(data: WebSocket.RawData): any {
  let text: string;
  if (Buffer.isBuffer(data)) {
    text = data.toString('utf8');
  } else if (Array.isArray(data)) {
    text = Buffer.concat(data).toString('utf8');
  } else if (data instanceof ArrayBuffer) {
    text = Buffer.from(data).toString('utf8');
  } else {
    text = String(data);
  }
  const trimmed = text.replace(/\u001e+$/g, '').trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return text;
    }
  }
  return text;
}

export class WebSocketRunner {
  /**
   * Execute a scripted WebSocket test session with strict frame bounds, async message queuing,
   * variable capture, assertion verification, and guaranteed socket teardown.
   */
  async execute(spec: WebSocketTestSpec, signal?: AbortSignal): Promise<WebSocketRunResult> {
    const startMs = Date.now();
    const variables: Record<string, any> = { ...(spec.variables || {}) };
    const capturedState: Record<string, any> = {};
    const events: WsFrameEvent[] = [];

    let framesSent = 0;
    let framesReceived = 0;
    let assertionsPassed = 0;
    let assertionsFailed = 0;
    let connected = false;
    let handshakeMs = 0;
    let closeCode: number | undefined;
    let closeReason: string | undefined;

    const pushEvent = (evt: Omit<WsFrameEvent, 'index' | 'timestamp' | 'elapsedMs'>) => {
      if (events.length >= MAX_CAPTURED_FRAMES) return;
      events.push({
        ...evt,
        index: events.length,
        timestamp: new Date().toISOString(),
        elapsedMs: Date.now() - startMs,
      });
    };

    // Build final WebSocket URL with interpolated query params
    let resolvedUrl = String(interpolateProtocolValue(spec.url, variables, capturedState));
    if (spec.query && Object.keys(spec.query).length > 0) {
      const urlObj = new URL(resolvedUrl);
      for (const [k, v] of Object.entries(spec.query)) {
        urlObj.searchParams.set(k, String(interpolateProtocolValue(v, variables, capturedState)));
      }
      resolvedUrl = urlObj.toString();
    }

    const resolvedHeaders = interpolateProtocolValue(spec.headers || {}, variables, capturedState) as Record<string, string>;
    const connectTimeoutMs = Math.min(spec.connectTimeoutMs ?? 10000, 60000);
    const totalTimeoutMs = Math.min(spec.totalTimeoutMs ?? 30000, 120000);
    const isSignalR = spec.framing === 'signalr';
    const expectedHttpStatusList = Array.isArray(spec.expectedHttpStatus)
      ? spec.expectedHttpStatus
      : spec.expectedHttpStatus !== undefined
        ? [spec.expectedHttpStatus]
        : null;

    // SignalR access_token helper: append access_token query param from spec.accessToken or Bearer header
    const authHeaderKey = Object.keys(resolvedHeaders).find((k) => k.toLowerCase() === 'authorization');
    const explicitToken = spec.accessToken
      ? String(interpolateProtocolValue(spec.accessToken, variables, capturedState)).trim()
      : '';
    const bearerFromHeader =
      authHeaderKey && /^Bearer\s+/i.test(resolvedHeaders[authHeaderKey] || '')
        ? resolvedHeaders[authHeaderKey].replace(/^Bearer\s+/i, '').trim()
        : '';
    const effectiveToken = explicitToken || (isSignalR ? bearerFromHeader : '');
    if (effectiveToken) {
      if (isSignalR && !authHeaderKey) {
        resolvedHeaders['Authorization'] = `Bearer ${effectiveToken}`;
      }
      try {
        const u = new URL(resolvedUrl);
        if (!u.searchParams.has('access_token')) {
          u.searchParams.set('access_token', effectiveToken);
          resolvedUrl = u.toString();
        }
      } catch {
        // Leave URL unchanged if malformed
      }
    }

    let ws: WebSocket | null = null;
    const getSocket = (): WebSocket | null => ws;
    const messageQueue: QueuedMessage[] = [];
    const waiters: Array<{
      resolve: (msg: QueuedMessage) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];
    let socketClosed = false;
    let socketError: Error | null = null;

    const flushWaitersWithError = (err: Error) => {
      while (waiters.length > 0) {
        const w = waiters.shift()!;
        clearTimeout(w.timer);
        w.reject(err);
      }
    };

    const nextMessage = (timeoutMs: number): Promise<QueuedMessage> => {
      if (messageQueue.length > 0) {
        return Promise.resolve(messageQueue.shift()!);
      }
      if (socketClosed) {
        return Promise.reject(new Error(`WebSocket closed before expected message (code=${closeCode ?? 'unknown'})`));
      }
      if (socketError) {
        return Promise.reject(socketError);
      }
      return new Promise<QueuedMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.resolve === resolve);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for WebSocket message`));
        }, timeoutMs);
        waiters.push({ resolve, reject, timer });
      });
    };

    let totalTimer: NodeJS.Timeout | undefined;
    const totalAbort = new AbortController();
    const onExternalAbort = () => totalAbort.abort(new Error('WebSocket execution aborted'));
    if (signal) {
      if (signal.aborted) totalAbort.abort(new Error('WebSocket execution aborted'));
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    let handshakeRejectedAsExpected = false;
    let httpStatusCode: number | undefined;

    try {
      totalTimer = setTimeout(() => {
        totalAbort.abort(new Error(`WebSocket test exceeded total timeout of ${totalTimeoutMs}ms`));
      }, totalTimeoutMs);

      // Optional SignalR HTTP negotiate handshake before WebSocket upgrade
      if (isSignalR && spec.signalrNegotiate) {
        const negUrlObj = new URL(resolvedUrl);
        negUrlObj.protocol = negUrlObj.protocol === 'wss:' ? 'https:' : 'http:';
        negUrlObj.pathname = `${negUrlObj.pathname.replace(/\/+$/, '')}/negotiate`;
        if (!negUrlObj.searchParams.has('negotiateVersion')) {
          negUrlObj.searchParams.set('negotiateVersion', '1');
        }
        const negAbort = new AbortController();
        const negTimer = setTimeout(() => negAbort.abort(), connectTimeoutMs);
        let negRes: Response;
        try {
          negRes = await fetch(negUrlObj.toString(), {
            method: 'POST',
            headers: resolvedHeaders,
            signal: negAbort.signal,
          });
        } finally {
          clearTimeout(negTimer);
        }
        httpStatusCode = negRes.status;

        if (!negRes.ok) {
          if (expectedHttpStatusList && expectedHttpStatusList.includes(negRes.status)) {
            assertionsPassed++;
            pushEvent({
              direction: 'system',
              stepIndex: -1,
              action: 'negotiate_rejected_as_expected',
              byteSize: 0,
              payloadPreview: { statusCode: negRes.status, expected: expectedHttpStatusList },
              passed: true,
            });
            return {
              status: 'passed',
              url: resolvedUrl,
              handshakeMs: Date.now() - startMs,
              durationMs: Date.now() - startMs,
              connected: false,
              httpStatusCode: negRes.status,
              framesSent: 0,
              framesReceived: 0,
              assertionsPassed,
              assertionsFailed: 0,
              capturedState,
              events,
            };
          }
          throw new Error(`SignalR negotiate failed with HTTP ${negRes.status}`);
        }

        const negJson: any = await negRes.json().catch(() => null);
        if (negJson?.url) {
          const redirectUrl = new URL(String(negJson.url));
          if (redirectUrl.protocol === 'https:') redirectUrl.protocol = 'wss:';
          else if (redirectUrl.protocol === 'http:') redirectUrl.protocol = 'ws:';
          resolvedUrl = redirectUrl.toString();
        }
        if (negJson?.accessToken) {
          const u = new URL(resolvedUrl);
          u.searchParams.set('access_token', String(negJson.accessToken));
          resolvedUrl = u.toString();
          resolvedHeaders['Authorization'] = `Bearer ${negJson.accessToken}`;
        }
        const connToken = negJson?.connectionToken || negJson?.connectionId;
        if (connToken) {
          const u = new URL(resolvedUrl);
          u.searchParams.set('id', String(connToken));
          resolvedUrl = u.toString();
          capturedState.SIGNALR_CONNECTION_ID = String(connToken);
        }
        pushEvent({
          direction: 'system',
          stepIndex: -1,
          action: 'negotiated',
          byteSize: 0,
          payloadPreview: { statusCode: negRes.status, connectionId: connToken || null },
          passed: true,
        });
      }

      await new Promise<void>((resolve, reject) => {
        if (totalAbort.signal.aborted) {
          return reject(totalAbort.signal.reason || new Error('Aborted'));
        }

        ws = new WebSocket(resolvedUrl, spec.subprotocols && spec.subprotocols.length > 0 ? spec.subprotocols : undefined, {
          headers: resolvedHeaders,
          handshakeTimeout: connectTimeoutMs,
          maxPayload: MAX_WS_PAYLOAD_BYTES,
          ...(spec.insecureSkipVerify ? { rejectUnauthorized: false } : {}),
        });

        const connectTimer = setTimeout(() => {
          reject(new Error(`WebSocket handshake timed out after ${connectTimeoutMs}ms`));
        }, connectTimeoutMs);

        const onAbortDuringConnect = () => {
          clearTimeout(connectTimer);
          reject(new Error('WebSocket connection aborted'));
        };
        totalAbort.signal.addEventListener('abort', onAbortDuringConnect, { once: true });

        ws.once('unexpected-response', (_req, res) => {
          clearTimeout(connectTimer);
          totalAbort.signal.removeEventListener('abort', onAbortDuringConnect);
          const status = res.statusCode ?? 0;
          httpStatusCode = status;
          res.resume();

          if (expectedHttpStatusList && expectedHttpStatusList.includes(status)) {
            handshakeRejectedAsExpected = true;
            handshakeMs = Date.now() - startMs;
            assertionsPassed++;
            pushEvent({
              direction: 'system',
              stepIndex: -1,
              action: 'handshake_rejected_as_expected',
              byteSize: 0,
              payloadPreview: { statusCode: status, expected: expectedHttpStatusList },
              passed: true,
            });
            resolve();
            return;
          }

          reject(
            new Error(
              expectedHttpStatusList
                ? `Expected HTTP handshake status [${expectedHttpStatusList.join(', ')}] but received HTTP ${status}`
                : `Unexpected server response: ${status}`
            )
          );
        });

        ws.once('open', () => {
          clearTimeout(connectTimer);
          totalAbort.signal.removeEventListener('abort', onAbortDuringConnect);
          connected = true;
          httpStatusCode = 101;
          handshakeMs = Date.now() - startMs;
          if (expectedHttpStatusList && !expectedHttpStatusList.includes(101)) {
            assertionsFailed++;
            pushEvent({
              direction: 'system',
              stepIndex: -1,
              action: 'unexpected_connect',
              byteSize: 0,
              payloadPreview: { statusCode: 101, expected: expectedHttpStatusList },
              passed: false,
              error: `Expected HTTP handshake status [${expectedHttpStatusList.join(', ')}] but WebSocket connected (101)`,
            });
            resolve();
            return;
          }
          pushEvent({
            direction: 'system',
            stepIndex: -1,
            action: 'connected',
            byteSize: 0,
            payloadPreview: { url: resolvedUrl, protocol: ws?.protocol || null },
            passed: true,
          });
          resolve();
        });

        const enqueueIncomingFrame = (frameData: WebSocket.RawData, byteSize: number) => {
          framesReceived++;
          const msg: QueuedMessage = {
            data: frameData,
            byteSize,
            receivedAt: Date.now(),
          };
          if (waiters.length > 0) {
            const waiter = waiters.shift()!;
            clearTimeout(waiter.timer);
            waiter.resolve(msg);
          } else if (messageQueue.length < MAX_CAPTURED_FRAMES) {
            messageQueue.push(msg);
          }
        };

        ws.on('message', (data) => {
          if (isSignalR) {
            const rawText = Buffer.isBuffer(data)
              ? data.toString('utf8')
              : Array.isArray(data)
                ? Buffer.concat(data).toString('utf8')
                : data instanceof ArrayBuffer
                  ? Buffer.from(data).toString('utf8')
                  : String(data);
            const parts = rawText.split(SIGNALR_RS).filter((p) => p.length > 0);
            if (parts.length > 0) {
              for (const part of parts) {
                const buf = Buffer.from(part, 'utf8');
                enqueueIncomingFrame(buf, buf.byteLength);
              }
              return;
            }
          }
          enqueueIncomingFrame(data, rawDataToByteSize(data));
        });

        ws.on('close', (code, reasonBuf) => {
          socketClosed = true;
          closeCode = code;
          closeReason = reasonBuf ? reasonBuf.toString('utf8') : undefined;
          flushWaitersWithError(new Error(`WebSocket closed (code=${code}, reason=${closeReason || 'none'})`));
        });

        ws.on('error', (err) => {
          clearTimeout(connectTimer);
          totalAbort.signal.removeEventListener('abort', onAbortDuringConnect);
          socketError = err;
          if (!connected) {
            reject(err);
          } else {
            flushWaitersWithError(err);
          }
        });
      });

      if (handshakeRejectedAsExpected) {
        return {
          status: 'passed',
          url: resolvedUrl,
          handshakeMs,
          durationMs: Date.now() - startMs,
          connected: false,
          httpStatusCode,
          framesSent: 0,
          framesReceived: 0,
          assertionsPassed,
          assertionsFailed: 0,
          capturedState,
          events,
        };
      }

      let lastSentPayload: any = undefined;

      for (let i = 0; i < (expectedHttpStatusList && !expectedHttpStatusList.includes(101) ? 0 : spec.steps.length); i++) {
        if (totalAbort.signal.aborted) {
          throw totalAbort.signal.reason || new Error('WebSocket execution aborted');
        }
        const step = spec.steps[i];
        const activeWs = getSocket();

        switch (step.action) {
          case 'send': {
            if (!activeWs || activeWs.readyState !== WebSocket.OPEN) {
              throw new Error(`Step ${i + 1} (send): WebSocket is not open`);
            }
            const interpolated = interpolateProtocolValue(step.payload, variables, capturedState);
            lastSentPayload = interpolated;
            let outgoing: string | Buffer;
            if (step.format === 'base64') {
              outgoing = Buffer.from(String(interpolated ?? ''), 'base64');
            } else if (step.format === 'text') {
              outgoing = typeof interpolated === 'string' ? interpolated : JSON.stringify(interpolated ?? '');
            } else {
              outgoing = typeof interpolated === 'string' ? interpolated : JSON.stringify(interpolated ?? {});
            }
            if (isSignalR && typeof outgoing === 'string' && !outgoing.endsWith(SIGNALR_RS)) {
              outgoing = `${outgoing}${SIGNALR_RS}`;
            }

            await new Promise<void>((resolve, reject) => {
              activeWs.send(outgoing, (err) => (err ? reject(err) : resolve()));
            });
            framesSent++;
            pushEvent({
              direction: 'out',
              stepIndex: i,
              action: step.name || 'send',
              byteSize: Buffer.isBuffer(outgoing) ? outgoing.byteLength : Buffer.byteLength(outgoing),
              payloadPreview: boundPayloadPreview(interpolated),
              passed: true,
            });
            break;
          }

          case 'expect': {
            const timeoutMs = Math.min(step.timeoutMs ?? 5000, 60000);
            const msg = await nextMessage(timeoutMs);
            const parsed = parseIncomingPayload(msg.data);

            // Capture JSONPath variables into session state
            if (step.capture) {
              for (const [varName, jsonPath] of Object.entries(step.capture)) {
                const captured = jsonPath === '$' ? parsed : extractJsonPath(parsed, jsonPath);
                if (captured !== undefined) {
                  capturedState[varName] = captured;
                  variables[varName] = captured;
                }
              }
            }

            const assertionResults = evaluateProtocolAssertions(
              step.assertions,
              parsed,
              { ...variables, ...capturedState },
              lastSentPayload
            );
            const stepPassed = assertionResults.every((r) => r.passed);
            assertionsPassed += assertionResults.filter((r) => r.passed).length;
            assertionsFailed += assertionResults.filter((r) => !r.passed).length;

            pushEvent({
              direction: 'in',
              stepIndex: i,
              action: step.name || 'expect',
              byteSize: msg.byteSize,
              payloadPreview: boundPayloadPreview(parsed),
              passed: stepPassed,
              assertions: assertionResults,
            });
            break;
          }

          case 'ping': {
            if (!activeWs || activeWs.readyState !== WebSocket.OPEN) {
              throw new Error(`Step ${i + 1} (ping): WebSocket is not open`);
            }
            const pingTimeout = Math.min(step.timeoutMs ?? 5000, 60000);
            const pingStart = Date.now();
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error(`Ping timed out after ${pingTimeout}ms`)), pingTimeout);
              activeWs.once('pong', () => {
                clearTimeout(timer);
                resolve();
              });
              activeWs.ping();
            });
            const rttMs = Date.now() - pingStart;
            assertionsPassed++;
            pushEvent({
              direction: 'system',
              stepIndex: i,
              action: step.name || 'ping',
              byteSize: 0,
              payloadPreview: { pongRttMs: rttMs },
              passed: true,
            });
            break;
          }

          case 'wait': {
            const waitMs = Math.min(step.waitMs ?? 250, 30000);
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, waitMs);
              totalAbort.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  reject(totalAbort.signal.reason || new Error('Aborted'));
                },
                { once: true }
              );
            });
            pushEvent({
              direction: 'system',
              stepIndex: i,
              action: step.name || 'wait',
              byteSize: 0,
              payloadPreview: { waitMs },
              passed: true,
            });
            break;
          }

          case 'disconnect': {
            if (activeWs && (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING)) {
              const code = step.expectedCloseCode ?? 1000;
              await new Promise<void>((resolve) => {
                const timer = setTimeout(() => {
                  activeWs.terminate();
                  resolve();
                }, 2000);
                activeWs.once('close', (actualCode, reason) => {
                  clearTimeout(timer);
                  closeCode = actualCode;
                  closeReason = reason ? reason.toString('utf8') : undefined;
                  resolve();
                });
                activeWs.close(code, 'Qawire test complete');
              });
              const codeOk = step.expectedCloseCode === undefined || closeCode === step.expectedCloseCode;
              if (codeOk) assertionsPassed++;
              else assertionsFailed++;
              pushEvent({
                direction: 'system',
                stepIndex: i,
                action: step.name || 'disconnect',
                byteSize: 0,
                payloadPreview: { closeCode, closeReason },
                passed: codeOk,
              });
            }
            break;
          }
        }
      }

      const status = assertionsFailed > 0 ? 'failed' : 'passed';
      return {
        status,
        url: resolvedUrl,
        handshakeMs,
        durationMs: Date.now() - startMs,
        connected,
        ...(httpStatusCode !== undefined ? { httpStatusCode } : {}),
        closeCode,
        closeReason,
        framesSent,
        framesReceived,
        assertionsPassed,
        assertionsFailed,
        capturedState,
        events,
      };
    } catch (err: any) {
      const errorMsg = err?.message || 'WebSocket execution error';
      pushEvent({
        direction: 'system',
        stepIndex: events.length,
        action: 'error',
        byteSize: 0,
        passed: false,
        error: errorMsg,
      });
      return {
        status: 'error',
        url: resolvedUrl,
        handshakeMs,
        durationMs: Date.now() - startMs,
        connected,
        ...(httpStatusCode !== undefined ? { httpStatusCode } : {}),
        closeCode,
        closeReason,
        framesSent,
        framesReceived,
        assertionsPassed,
        assertionsFailed,
        capturedState,
        events,
        error: errorMsg,
      };
    } finally {
      if (totalTimer) clearTimeout(totalTimer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
      flushWaitersWithError(new Error('WebSocket session finished'));
      if (ws) {
        try {
          if ((ws as WebSocket).readyState === WebSocket.OPEN || (ws as WebSocket).readyState === WebSocket.CONNECTING) {
            (ws as WebSocket).terminate();
          }
        } catch {
          // Ignore teardown errors
        }
      }
    }
  }
}
