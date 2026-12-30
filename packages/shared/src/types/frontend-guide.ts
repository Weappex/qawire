export type FrontendTargetStack = 'agnostic' | 'nextjs' | 'flutter' | 'vue';
export type FrontendGuideLanguage = 'en' | 'ar' | 'bilingual';
export type EndpointReadiness = 'verified' | 'auth_verified' | 'degraded' | 'blocked' | 'untested';
export type ScreenType =
  | 'auth'
  | 'list'
  | 'detail'
  | 'create_edit'
  | 'wizard'
  | 'settings'
  | 'dashboard';
export type UxLayoutPattern =
  | 'table'
  | 'cards'
  | 'master-detail'
  | 'form'
  | 'modal-form'
  | 'wizard'
  | 'auth-card'
  | 'kanban';

export type DisplayWidgetType =
  | 'text'
  | 'badge'
  | 'currency'
  | 'date'
  | 'boolean'
  | 'image'
  | 'count'
  | 'list'
  | 'json';

export type FormInputType =
  | 'text'
  | 'email'
  | 'password'
  | 'number'
  | 'textarea'
  | 'select'
  | 'checkbox'
  | 'date'
  | 'datetime'
  | 'file'
  | 'json'
  | 'multiselect';

export interface FrontendDataBinding {
  label: string;
  jsonPath: string;
  type: string;
  nullable?: boolean;
  sampleValue?: unknown;
  displayWidget: DisplayWidgetType;
  sourceEndpointId: string;
}

export interface FrontendFieldValidation {
  type: string;
  params?: Record<string, any>;
  errorHttpStatus?: number | null;
  errorMessage?: string | null;
  verified: boolean;
}

export interface FrontendFormField {
  name: string;
  path: string;
  location: 'body' | 'query' | 'path' | 'header';
  label: string;
  inputType: FormInputType;
  required: boolean;
  nullable?: boolean;
  enumValues?: string[] | null;
  lookupEndpoint?: {
    endpointId: string;
    method: string;
    path: string;
    valuePath?: string;
    labelPath?: string;
  };
  validations: FrontendFieldValidation[];
  placeholder?: string;
}

export interface FrontendActionButton {
  id: string;
  label: string;
  labelAr?: string;
  intent: 'primary' | 'secondary' | 'danger' | 'ghost';
  triggerType: 'modal' | 'inline' | 'navigate' | 'submit' | 'download';
  requiresConfirm: boolean;
  confirmMessage?: string;
  endpointId: string;
  method: string;
  path: string;
  allowedPersonas: string[];
  forbiddenPersonas: string[];
  formFields?: FrontendFormField[];
  postAction:
    | 'refetch'
    | 'navigate_detail'
    | 'navigate_list'
    | 'toast'
    | 'store_token'
    | 'clear_session';
  readiness: EndpointReadiness;
  blockerReason?: string;
}

export interface FrontendErrorCase {
  statusCode: number;
  scenarioName?: string;
  meaning: string;
  sampleBody?: unknown;
  uiHandling: string;
}

export interface FrontendScreenLoadEndpoint {
  endpointId: string;
  method: string;
  path: string;
  queryParams: FrontendFormField[];
  readiness: EndpointReadiness;
  p95Ms?: number;
  sampleResponse?: unknown;
}

export interface FrontendScreenSection {
  title: string;
  layout: 'table' | 'key-value' | 'stats' | 'card-grid' | 'list';
  bindings: FrontendDataBinding[];
}

export interface FrontendScreenForm {
  id: string;
  title: string;
  mode: 'create' | 'edit' | 'filter' | 'auth';
  endpointId: string;
  method: string;
  path: string;
  readiness: EndpointReadiness;
  fields: FrontendFormField[];
  submitLabel: string;
}

export interface FrontendScreenBlocker {
  endpointId: string;
  method: string;
  path: string;
  scenarioId?: string;
  statusCode?: number;
  reason: string;
}

export interface FrontendStackSnippet {
  stack: FrontendTargetStack;
  language: string;
  filename: string;
  code: string;
}

export interface FrontendScreenBuildStep {
  step: number;
  title: string;
  titleAr: string;
  detail: string;
  detailAr: string;
}

export interface FrontendScreen {
  id: string;
  controller: string;
  controllerPrecedence: number;
  title: string;
  titleAr?: string;
  routePath: string;
  screenType: ScreenType;
  uxPattern: UxLayoutPattern;
  description: string;
  descriptionAr?: string;
  readiness: EndpointReadiness;
  allowedPersonas: string[];
  loadEndpoints: FrontendScreenLoadEndpoint[];
  uiSections: FrontendScreenSection[];
  forms: FrontendScreenForm[];
  actions: FrontendActionButton[];
  states: {
    loading: string;
    empty: string;
    errors: FrontendErrorCase[];
  };
  performanceHints: string[];
  blockers: FrontendScreenBlocker[];
  buildSteps?: FrontendScreenBuildStep[];
  uxNotes?: string[];
  stackSnippet?: FrontendStackSnippet;
}

export interface FrontendUserFlowStep {
  order: number;
  screenId?: string;
  action: string;
  method: string;
  path: string;
  endpointId: string;
  persona?: string;
  inputMapping?: Record<string, any>;
  outputCapture?: Record<string, any>;
  passed?: boolean;
}

export interface FrontendUserFlow {
  id: string;
  name: string;
  description?: string;
  mermaidDiagram: string;
  steps: FrontendUserFlowStep[];
}

export interface FrontendDataModelField {
  name: string;
  type: string;
  optional: boolean;
  nullable: boolean;
}

export interface FrontendDataModel {
  name: string;
  controller: string;
  sourceEndpointId: string;
  fields: FrontendDataModelField[];
  typescriptInterface: string;
  zodSchema: string;
  dartClass: string;
}

export interface FrontendGuideNavigationGroup {
  controller: string;
  precedence: number;
  screens: {
    id: string;
    title: string;
    titleAr?: string;
    routePath: string;
    screenType: ScreenType;
    readiness: EndpointReadiness;
  }[];
}

export interface FrontendGuideBlockedEndpoint {
  endpointId: string;
  method: string;
  path: string;
  controller: string;
  scenarioId?: string;
  statusCode?: number;
  reason: string;
}

export interface FrontendGuide {
  id: string;
  schemaVersion: '1.0';
  projectId: string;
  runId: string | null;
  projectName: string;
  baseUrl: string;
  targetStack: FrontendTargetStack;
  generationMode: 'deterministic' | 'hybrid_ai';
  language: FrontendGuideLanguage;
  generatedAt: string;
  summary: {
    totalScreens: number;
    totalEndpoints: number;
    verifiedEndpoints: number;
    authVerifiedEndpoints?: number;
    degradedEndpoints: number;
    blockedEndpoints: number;
    untestedEndpoints: number;
    totalActions: number;
    totalForms: number;
    totalFlows: number;
    healthScore: number | null;
  };
  authArchitecture: {
    type: string;
    loginEndpoint?: { endpointId: string; method: string; path: string };
    registerEndpoint?: { endpointId: string; method: string; path: string };
    refreshEndpoint?: { endpointId: string; method: string; path: string };
    tokenStorageHint: string;
    personas: {
      name: string;
      description?: string;
      accessibleEndpoints: number;
      deniedEndpoints: number;
    }[];
  };
  globalErrorContract: FrontendErrorCase[];
  navigation: FrontendGuideNavigationGroup[];
  screens: FrontendScreen[];
  userFlows: FrontendUserFlow[];
  blockedEndpoints: FrontendGuideBlockedEndpoint[];
  dataModels: FrontendDataModel[];
  aiCodingPrompt: string;
}

export interface FrontendGuideSummary {
  id: string;
  projectId: string;
  runId: string | null;
  targetStack: FrontendTargetStack;
  generationMode: 'deterministic' | 'hybrid_ai';
  language: FrontendGuideLanguage;
  screenCount: number;
  readyEndpoints: number;
  blockedEndpoints: number;
  generatedAt: string;
}
