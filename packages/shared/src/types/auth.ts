import { HttpMethod } from './http.js';

export type AuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'oauth2' | 'login_endpoint';

export interface AuthConfig {
  type: AuthType;
  token?: string;
  apiKey?: string;
  apiKeyHeader?: string;
  apiKeyLocation?: 'header' | 'query';
  username?: string;
  password?: string;
  oauth2?: {
    tokenUrl: string;
    clientId: string;
    clientSecret: string;
    scope?: string;
    grantType: 'client_credentials' | 'password';
    username?: string;
    password?: string;
  };
  loginEndpoint?: {
    path: string;
    method: HttpMethod;
    body: Record<string, any>;
    tokenPath: string;
    tokenHeader?: string;
    tokenPrefix?: string;
    headers?: Record<string, string>;
  };
}

