export interface CurlBuildInput {
  method?: string;
  baseUrl?: string;
  path?: string;
  url?: string;
  headers?: Record<string, string>;
  query?: Record<string, any>;
  body?: any;
}

function shellEscape(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

/**
 * Format an HTTP request / Qawire scenario as a ready-to-paste cURL command.
 */
export function buildCurlCommand(input: CurlBuildInput): string {
  const method = (input.method || 'GET').toUpperCase();
  let fullUrl = input.url || '';
  if (!fullUrl) {
    const base = (input.baseUrl || '').replace(/\/+$/, '');
    const p = input.path || '/';
    fullUrl = `${base}${p.startsWith('/') ? '' : '/'}${p}`;
  }

  if (input.query && typeof input.query === 'object' && Object.keys(input.query).length > 0) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(input.query)) {
      if (v !== undefined && v !== null) params.set(k, String(v));
    }
    const qs = params.toString();
    if (qs) fullUrl += (fullUrl.includes('?') ? '&' : '?') + qs;
  }

  const parts: string[] = [`curl -X ${method} ${shellEscape(fullUrl)}`];
  const headers = input.headers || {};
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      parts.push(`-H ${shellEscape(`${k}: ${String(v)}`)}`);
    }
  }

  if (input.body !== undefined && input.body !== null) {
    const rawBody =
      typeof input.body === 'string' ? input.body : JSON.stringify(input.body, null, 2);
    if (rawBody.trim() && rawBody.trim() !== '{}') {
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        parts.push(`-H 'Content-Type: application/json'`);
      }
      parts.push(`-d ${shellEscape(rawBody)}`);
    }
  }

  return parts.join(' \\\n  ');
}

export interface ParsedCurlRequest {
  method: string;
  url: string;
  headers: { key: string; value: string; active: boolean }[];
  body: string;
}

/**
 * Parse a copied bash cURL command into method, URL, headers, and body for Manual Console import.
 */
export function parseCurlCommand(rawInput: string): ParsedCurlRequest | null {
  const cleaned = rawInput.replace(/\\\r?\n/g, ' ').trim();
  if (!cleaned.toLowerCase().startsWith('curl')) return null;

  // Tokenize respecting single/double quotes
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (quote) {
      if (ch === quote && cleaned[i - 1] !== '\\') {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);

  let method = 'GET';
  let methodExplicit = false;
  let url = '';
  const headers: { key: string; value: string; active: boolean }[] = [];
  let body = '';

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === '-X' || tok === '--request') {
      method = (tokens[++i] || 'GET').toUpperCase();
      methodExplicit = true;
    } else if (tok === '-H' || tok === '--header') {
      const hdr = tokens[++i] || '';
      const sep = hdr.indexOf(':');
      if (sep > 0) {
        headers.push({
          key: hdr.slice(0, sep).trim(),
          value: hdr.slice(sep + 1).trim(),
          active: true,
        });
      }
    } else if (tok === '-d' || tok === '--data' || tok === '--data-raw' || tok === '--data-binary') {
      body = tokens[++i] || '';
      if (!methodExplicit) method = 'POST';
    } else if (tok === '--url') {
      url = tokens[++i] || '';
    } else if (!tok.startsWith('-') && !url) {
      url = tok;
    }
  }

  if (!url) return null;

  return {
    method,
    url,
    headers:
      headers.length > 0
        ? headers
        : [{ key: 'Content-Type', value: 'application/json', active: true }],
    body: body || '{\n  \n}',
  };
}
