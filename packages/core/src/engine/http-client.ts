import http from 'node:http';
import https from 'node:https';

export interface HttpRequestOptions {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: any;
  timeoutMs?: number;
}

export interface HttpResponseResult {
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: any;
  durationMs: number;
  bodySizeBytes: number;
  isError: boolean;
  errorMessage?: string;
}

export class HttpClient {
  /**
   * Execute an HTTP request with precise duration measurement and safe body parsing.
   */
  async request(options: HttpRequestOptions): Promise<HttpResponseResult> {
    const start = performance.now();
    const timeout = options.timeoutMs || 15000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    const headers: Record<string, string> = {
      'User-Agent': 'Qawire-Autonomous-Test-Runner/1.0',
      ...(options.headers || {}),
    };

    let serializedBody: string | undefined = undefined;
    if (options.body !== undefined && options.body !== null) {
      if (typeof options.body === 'object') {
        serializedBody = JSON.stringify(options.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      } else {
        serializedBody = String(options.body);
      }
    }

    const isGetOrHead = ['GET', 'HEAD'].includes(options.method.toUpperCase());
    let targetUrl = options.url;

    // For GET/HEAD requests, never send body to fetch (which throws TypeError).
    // Instead, safely append any object properties as query parameters.
    if (isGetOrHead && options.body && typeof options.body === 'object') {
      try {
        const dummyBase = 'http://localhost';
        const isFullUrl = targetUrl.startsWith('http://') || targetUrl.startsWith('https://');
        const parsedUrl = new URL(targetUrl, dummyBase);
        for (const [k, v] of Object.entries(options.body)) {
          if (v !== undefined && v !== null && !parsedUrl.searchParams.has(k)) {
            parsedUrl.searchParams.append(k, String(v));
          }
        }
        targetUrl = isFullUrl
          ? parsedUrl.toString()
          : `${parsedUrl.pathname}${parsedUrl.search}`;
      } catch {
        // Ignore fallback
      }
    }

    try {
      const res = await fetch(targetUrl, {
        method: options.method.toUpperCase(),
        headers,
        body: isGetOrHead ? undefined : serializedBody,
        signal: controller.signal,
      });
      const rawText = await res.text();

      // Fallback for GET endpoints (e.g. ASP.NET Ardalis/MediatR [HttpGet] with [FromBody])
      // that return 415 Unsupported Media Type or 400 when fetch omits the JSON request body.
      if (
        options.method.toUpperCase() === 'GET' &&
        (res.status === 415 ||
          (res.status === 400 && rawText.includes('non-empty request body is required')))
      ) {
        clearTimeout(timer);
        return await this.requestWithNodeHttp(
          options.url,
          'GET',
          {
            ...headers,
            'Content-Type': 'application/json',
          },
          serializedBody || '{}',
          timeout,
          start
        );
      }

      clearTimeout(timer);

      const durationMs = Math.round(performance.now() - start);
      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      const bodySizeBytes = Buffer.byteLength(rawText, 'utf8');

      let parsedBody: any = rawText;
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        // Leave as string
      }

      return {
        statusCode: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
        body: parsedBody,
        durationMs,
        bodySizeBytes,
        isError: res.status >= 500,
      };
    } catch (err: any) {
      clearTimeout(timer);
      const durationMs = Math.round(performance.now() - start);
      const causeCode = err?.cause?.code || err?.code;
      const causeMsg = err?.cause?.message;
      const detail = [
        err?.message || 'Unknown network error',
        causeCode ? `(${causeCode})` : '',
        causeMsg && causeMsg !== err?.message ? `: ${causeMsg}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return {
        statusCode: 0,
        statusText: 'Client Error / Timeout',
        headers: {},
        body: null,
        durationMs,
        bodySizeBytes: 0,
        isError: true,
        errorMessage: detail,
      };
    }
  }

  /**
   * Low-level Node http/https request supporting JSON body payloads on GET requests
   * for servers that bind [FromBody] on GET routes.
   */
  private requestWithNodeHttp(
    urlStr: string,
    method: string,
    headers: Record<string, string>,
    bodyStr: string,
    timeoutMs: number,
    startTime: number
  ): Promise<HttpResponseResult> {
    return new Promise((resolve) => {
      try {
        const parsedUrl = new URL(urlStr);
        const isHttps = parsedUrl.protocol === 'https:';
        const transport = isHttps ? https : http;
        const bodyBuf = Buffer.from(bodyStr, 'utf8');

        const reqHeaders: Record<string, string | number> = {
          ...headers,
          'Content-Length': bodyBuf.length,
        };

        const req = transport.request(
          parsedUrl,
          {
            method,
            headers: reqHeaders,
            timeout: timeoutMs,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
            res.on('end', () => {
              const durationMs = Math.round(performance.now() - startTime);
              const rawText = Buffer.concat(chunks).toString('utf8');
              const bodySizeBytes = Buffer.byteLength(rawText, 'utf8');
              let parsedBody: any = rawText;
              try {
                parsedBody = JSON.parse(rawText);
              } catch {
                // keep string
              }
              const responseHeaders: Record<string, string> = {};
              for (const [k, v] of Object.entries(res.headers)) {
                if (v !== undefined) {
                  responseHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
                }
              }
              const statusCode = res.statusCode || 200;
              resolve({
                statusCode,
                statusText: res.statusMessage || 'OK',
                headers: responseHeaders,
                body: parsedBody,
                durationMs,
                bodySizeBytes,
                isError: statusCode >= 500,
              });
            });
          }
        );

        req.on('timeout', () => {
          req.destroy(new Error('Request timed out'));
        });

        req.on('error', (err) => {
          const durationMs = Math.round(performance.now() - startTime);
          resolve({
            statusCode: 0,
            statusText: 'Client Error / Timeout',
            headers: {},
            body: null,
            durationMs,
            bodySizeBytes: 0,
            isError: true,
            errorMessage: err.message || 'Unknown network error',
          });
        });

        req.write(bodyBuf);
        req.end();
      } catch (err: any) {
        const durationMs = Math.round(performance.now() - startTime);
        resolve({
          statusCode: 0,
          statusText: 'Client Error / Timeout',
          headers: {},
          body: null,
          durationMs,
          bodySizeBytes: 0,
          isError: true,
          errorMessage: err.message || 'Unknown network error',
        });
      }
    });
  }
}

