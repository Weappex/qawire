import { AuthConfig, extractJsonPath } from '@qawire/shared';
import { HttpClient } from './http-client.js';
import { ExecutionStateMachine, joinBaseUrlAndPath } from './state-machine.js';

export interface ResolvedAuth {
  headers: Record<string, string>;
  queryParams: Record<string, string>;
}

/**
 * Handles all Qawire authentication strategies:
 * none, bearer, api_key (header/query), basic, oauth2, and login_endpoint.
 */
export class AuthHandler {
  private httpClient: HttpClient;
  private acquiredTokens = new Map<string, string>();

  constructor(httpClient?: HttpClient) {
    this.httpClient = httpClient || new HttpClient();
  }

  /**
   * Resolve authentication headers & query parameters for a request.
   */
  async resolveAuth(
    authConfig: AuthConfig | null | undefined,
    stateMachine: ExecutionStateMachine,
    baseUrl: string,
    extraHeaders?: Record<string, string>
  ): Promise<ResolvedAuth> {
    const result: ResolvedAuth = { headers: {}, queryParams: {} };
    if (!authConfig || authConfig.type === 'none') {
      return result;
    }

    switch (authConfig.type) {
      case 'bearer': {
        const rawToken = authConfig.token
          ? stateMachine.interpolate(authConfig.token)
          : stateMachine.getVariable('AUTH_TOKEN');
        if (rawToken) {
          const cleanTok = rawToken.startsWith('Bearer ') ? rawToken.slice(7) : rawToken;
          if (authConfig.token) {
            stateMachine.lockAuthToken(cleanTok);
          }
          result.headers['Authorization'] = `Bearer ${cleanTok}`;
        }
        break;
      }

      case 'api_key': {
        const keyVal = authConfig.apiKey ? stateMachine.interpolate(authConfig.apiKey) : '';
        const keyName = authConfig.apiKeyHeader || 'X-API-Key';
        if (keyVal) {
          if (authConfig.apiKeyLocation === 'query') {
            result.queryParams[keyName] = keyVal;
          } else {
            result.headers[keyName] = keyVal;
          }
        }
        break;
      }

      case 'basic': {
        const user = authConfig.username ? stateMachine.interpolate(authConfig.username) : '';
        const pass = authConfig.password ? stateMachine.interpolate(authConfig.password) : '';
        const encoded = Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');
        result.headers['Authorization'] = `Basic ${encoded}`;
        break;
      }

      case 'oauth2': {
        if (!authConfig.oauth2?.tokenUrl) break;
        const cacheKey = `oauth2:${authConfig.oauth2.tokenUrl}:${authConfig.oauth2.clientId}:${authConfig.oauth2.username || ''}`;
        let token = this.acquiredTokens.get(cacheKey) || stateMachine.getVariable('AUTH_TOKEN');

        if (!token) {
          token = await this.fetchOAuth2Token(authConfig.oauth2);
          if (token) {
            this.acquiredTokens.set(cacheKey, token);
            stateMachine.setVariable('AUTH_TOKEN', token);
          }
        }

        if (token) {
          result.headers['Authorization'] = `Bearer ${token}`;
        }
        break;
      }

      case 'login_endpoint': {
        if (!authConfig.loginEndpoint) break;
        const cfg = authConfig.loginEndpoint;
        const interpolatedPath = stateMachine.interpolate(cfg.path || '/auth/login');
        const resolvedLoginBody = stateMachine.interpolateObject(cfg.body);
        const cacheKey = `login:${baseUrl}:${interpolatedPath}:${JSON.stringify(resolvedLoginBody || {})}`;
        let token = this.acquiredTokens.get(cacheKey);

        if (!token) {
          const loginUrl = /^https?:\/\//i.test(interpolatedPath)
            ? interpolatedPath
            : joinBaseUrlAndPath(baseUrl, interpolatedPath);

          const res = await this.httpClient.request({
            url: loginUrl,
            method: cfg.method || 'POST',
            headers: {
              ...(extraHeaders ? stateMachine.interpolateObject(extraHeaders, { preserveTypes: false }) : {}),
              ...(cfg.headers ? stateMachine.interpolateObject(cfg.headers, { preserveTypes: false }) : {}),
              'Content-Type': 'application/json',
            },
            body: resolvedLoginBody,
          });

          if (res.statusCode >= 200 && res.statusCode < 300 && res.body !== undefined && res.body !== null) {
            let parsedBody: any = res.body;
            if (typeof parsedBody === 'string') {
              try {
                parsedBody = JSON.parse(parsedBody);
              } catch {
                // Keep raw string fallback
              }
            }

            let extracted = cfg.tokenPath && typeof parsedBody === 'object' && parsedBody !== null
              ? extractJsonPath(parsedBody, cfg.tokenPath)
              : undefined;

            if (!extracted && typeof parsedBody === 'object' && parsedBody !== null) {
              extracted =
                parsedBody.token ??
                parsedBody.accessToken ??
                parsedBody.access_token ??
                parsedBody.jwt ??
                parsedBody.id_token ??
                parsedBody.data?.token ??
                parsedBody.data?.accessToken ??
                parsedBody.data?.access_token ??
                parsedBody.result?.token ??
                parsedBody.result?.accessToken ??
                parsedBody.result?.access_token;
            } else if (!extracted && typeof parsedBody === 'string') {
              const trimmed = parsedBody.trim();
              if (trimmed.length > 10 && !trimmed.startsWith('<')) {
                extracted = trimmed;
              }
            }

            if (extracted) {
              token = String(extracted);
              this.acquiredTokens.set(cacheKey, token);
              stateMachine.lockAuthToken(token);
              if (typeof parsedBody === 'object' && parsedBody !== null) {
                const refreshTok =
                  parsedBody.refreshToken ||
                  parsedBody.refresh_token ||
                  parsedBody.data?.refreshToken ||
                  parsedBody.result?.refreshToken;
                if (refreshTok) {
                  stateMachine.setVariable('REFRESH_TOKEN', String(refreshTok));
                }
              }
            }
          }

          if (!token) {
            token = stateMachine.getVariable('AUTH_TOKEN');
          }
        }

        if (token) {
          const headerName = cfg.tokenHeader || 'Authorization';
          const prefix = cfg.tokenPrefix ?? 'Bearer ';
          result.headers[headerName] = `${prefix}${token}`;
        }
        break;
      }
    }

    return result;
  }

  private async fetchOAuth2Token(
    oauth2: NonNullable<AuthConfig['oauth2']>
  ): Promise<string | undefined> {
    const form = new URLSearchParams();
    form.set('grant_type', oauth2.grantType || 'client_credentials');
    form.set('client_id', oauth2.clientId);
    form.set('client_secret', oauth2.clientSecret);
    if (oauth2.scope) form.set('scope', oauth2.scope);
    if (oauth2.grantType === 'password') {
      if (oauth2.username) form.set('username', oauth2.username);
      if (oauth2.password) form.set('password', oauth2.password);
    }

    const res = await this.httpClient.request({
      url: oauth2.tokenUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    if (res.statusCode >= 200 && res.statusCode < 300 && res.body && typeof res.body === 'object') {
      const token = res.body.access_token || res.body.token;
      return token ? String(token) : undefined;
    }

    return undefined;
  }
}

