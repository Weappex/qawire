export type ValidationType =
  | 'required'
  | 'type'
  | 'format'
  | 'minLength'
  | 'maxLength'
  | 'pattern'
  | 'min'
  | 'max'
  | 'enum'
  | 'unique'
  | 'foreignKey'
  | 'email'
  | 'url'
  | 'date'
  | 'boolean'
  | 'integer'
  | 'positive'
  | 'nonEmpty'
  | 'arrayMinItems'
  | 'arrayMaxItems'
  | 'fileType'
  | 'fileSize'
  | 'conditional'
  | 'custom';

export type ValidationDiscoveryMethod =
  | 'spec'
  | 'probe'
  | 'code_analysis'
  | 'ai_inference'
  | 'blueprint'
  | 'manual';

export type RuleSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface ValidationRule {
  id: string;
  fieldId: string;
  endpointId: string;
  type: ValidationType;
  params: Record<string, any>;
  errorHttpStatus: number | null;
  errorMessage: string | null;
  errorCode: string | null;
  errorPath: string | null;
  discoveredBy: ValidationDiscoveryMethod;
  verified: boolean;
  verifiedAt: string | null;
  description: string | null;
  severity: RuleSeverity;
  createdAt: string;
  updatedAt: string;
}

