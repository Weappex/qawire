export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type ContentType =
  | 'application/json'
  | 'application/x-www-form-urlencoded'
  | 'multipart/form-data'
  | 'text/plain'
  | 'none';

export interface HTTPRequest {
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  body?: any;
  timeout?: number;
}

export interface HTTPResponse {
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: any;
  rawBody: string;
  bodySize: number;
  duration: number; // in ms
  receivedAt: string;
}

