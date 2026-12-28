import { HttpMethod } from './http.js';
import { AuthType } from './auth.js';
import { FieldLocation, FieldType, FieldFormat } from './field.js';

export type ParamLocation = FieldLocation;

export interface BlueprintValidationRule {
  type: string;
  rule?: string;
  value?: any;
  regex?: string;
  format?: string;
  values?: string[];
  expectedError?: string;
  errorMessage?: string;
  errorCode?: string;
  errorHttpStatus?: number;
}

export interface BlueprintField {
  name: string;
  location: FieldLocation;
  type: FieldType;
  format?: FieldFormat;
  required?: boolean;
  isRequired?: boolean;
  validations: BlueprintValidationRule[];
  description?: string;
  example?: any;
  exampleValue?: any;
  defaultValue?: any;
}

export interface BlueprintEndpoint {
  id?: string;
  path: string;
  method: HttpMethod;
  summary: string;
  description?: string;
  tags: string[];
  authRequired?: boolean;
  isPublic?: boolean;
  contentType?: string;
  successStatusCode?: number;
  fields: BlueprintField[];
  responseSchema?: any;
  expectedResponses?: Array<{ statusCode: number; description: string }>;
}

export interface BlueprintFlow {
  name: string;
  description?: string;
  steps: {
    method: HttpMethod;
    path: string;
    action?: string;
  }[];
}

export interface QawireBlueprint {
  qawireVersion?: '1.0';
  version?: string;
  generatedBy?: string;
  generatedAt?: string;
  metadata?: {
    title: string;
    version: string;
    description?: string;
    baseUrl: string;
    source: string;
    extractedAt: string;
  };
  project?: {
    name: string;
    description?: string;
    framework?: string;
    language?: string;
    baseUrl: string;
  };
  auth?: {
    type: AuthType;
    loginEndpoint?: {
      path: string;
      method: HttpMethod;
      bodyFields: string[];
      tokenResponsePath: string;
      tokenHeader?: string;
      tokenPrefix?: string;
    };
    apiKeyHeader?: string;
    apiKeyValue?: string;
  };
  endpoints: BlueprintEndpoint[];
  businessFlows?: BlueprintFlow[];
  databaseSchema?: {
    tables: {
      name: string;
      columns: {
        name: string;
        type: string;
        nullable: boolean;
        unique: boolean;
        primaryKey: boolean;
        foreignKey?: { table: string; column: string };
        defaultValue?: any;
      }[];
    }[];
  };
}

export type ApiBlueprint = QawireBlueprint;
