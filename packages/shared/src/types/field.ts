export type FieldLocation = 'body' | 'query' | 'path' | 'header' | 'cookie' | 'response';

export type FieldType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'array'
  | 'object'
  | 'null'
  | 'file';

export type FieldFormat =
  | 'email'
  | 'uri'
  | 'url'
  | 'uuid'
  | 'date'
  | 'date-time'
  | 'time'
  | 'phone'
  | 'ipv4'
  | 'ipv6'
  | 'hostname'
  | 'password'
  | 'currency'
  | 'credit-card'
  | 'base64'
  | 'slug'
  | 'hex-color';

export type DiscoveryMethod =
  | 'openapi_spec'
  | 'postman_import'
  | 'graphql_introspect'
  | 'code_analysis'
  | 'url_crawl'
  | 'ai_inference'
  | 'heuristic'
  | 'blueprint_import'
  | 'manual';

export interface Field {
  id: string;
  endpointId: string;
  location: FieldLocation;
  name: string;
  path: string;
  parentPath: string | null;
  depth: number;
  type: FieldType;
  format: FieldFormat | null;
  required: boolean;
  nullable: boolean;
  minLength: number | null;
  maxLength: number | null;
  pattern: string | null;
  minimum: number | null;
  maximum: number | null;
  exclusiveMin: boolean;
  exclusiveMax: boolean;
  multipleOf: number | null;
  minItems: number | null;
  maxItems: number | null;
  uniqueItems: boolean;
  enumValues: string[] | null;
  isUnique: boolean;
  isForeignKey: boolean;
  foreignKeyRef: string | null;
  description: string | null;
  example: any;
  defaultValue: any;
  discoveredBy: DiscoveryMethod;
  createdAt: string;
  updatedAt: string;
}

