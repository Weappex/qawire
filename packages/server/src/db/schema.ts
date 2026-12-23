import { sqliteTable, text, integer, real, index, unique } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// ── Projects Table ──
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  baseUrl: text('base_url').notNull(),
  sourceType: text('source_type').notNull().default('url'),
  sourceValue: text('source_value'),
  authConfig: text('auth_config', { mode: 'json' }),
  domain: text('domain'),
  status: text('status').notNull().default('created'),
  lastScanAt: text('last_scan_at'),
  lastTestAt: text('last_test_at'),
  endpointCount: integer('endpoint_count').notNull().default(0),
  scenarioCount: integer('scenario_count').notNull().default(0),
  lastHealthScore: integer('last_health_score'),
  config: text('config', { mode: 'json' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

// ── Endpoints Table ──
export const endpoints = sqliteTable('endpoints', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  path: text('path').notNull(),
  method: text('method').notNull(),
  operationId: text('operation_id'),
  summary: text('summary'),
  description: text('description'),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  deprecated: integer('deprecated', { mode: 'boolean' }).notNull().default(false),
  authRequired: integer('auth_required', { mode: 'boolean' }).notNull().default(false),
  authType: text('auth_type'),
  contentType: text('content_type').default('application/json'),
  successStatus: integer('success_status').notNull().default(200),
  responseSchema: text('response_schema', { mode: 'json' }),
  discoveredBy: text('discovered_by').notNull(),
  confidence: real('confidence').notNull().default(1.0),
  dependsOn: text('depends_on', { mode: 'json' }).$type<string[]>(),
  fieldCount: integer('field_count').notNull().default(0),
  validationCount: integer('validation_count').notNull().default(0),
  scenarioCount: integer('scenario_count').notNull().default(0),
  lastTestStatus: text('last_test_status'),
  discoveredAt: text('discovered_at').notNull().default(sql`(datetime('now'))`),
  lastProbedAt: text('last_probed_at'),
  lastTestedAt: text('last_tested_at'),
}, (table) => [
  index('idx_endpoints_project').on(table.projectId),
  unique('uq_endpoint_path_method').on(table.projectId, table.path, table.method),
]);

// ── Fields Table ──
export const fields = sqliteTable('fields', {
  id: text('id').primaryKey(),
  endpointId: text('endpoint_id').notNull().references(() => endpoints.id, { onDelete: 'cascade' }),
  location: text('location').notNull(),
  name: text('name').notNull(),
  path: text('path').notNull(),
  parentPath: text('parent_path'),
  depth: integer('depth').notNull().default(0),
  type: text('type').notNull().default('string'),
  format: text('format'),
  required: integer('required', { mode: 'boolean' }).notNull().default(false),
  nullable: integer('nullable', { mode: 'boolean' }).notNull().default(false),
  minLength: integer('min_length'),
  maxLength: integer('max_length'),
  pattern: text('pattern'),
  minimum: real('minimum'),
  maximum: real('maximum'),
  exclusiveMin: integer('exclusive_min', { mode: 'boolean' }).notNull().default(false),
  exclusiveMax: integer('exclusive_max', { mode: 'boolean' }).notNull().default(false),
  multipleOf: real('multiple_of'),
  minItems: integer('min_items'),
  maxItems: integer('max_items'),
  uniqueItems: integer('unique_items', { mode: 'boolean' }).notNull().default(false),
  enumValues: text('enum_values', { mode: 'json' }).$type<string[]>(),
  isUnique: integer('is_unique', { mode: 'boolean' }).notNull().default(false),
  isForeignKey: integer('is_foreign_key', { mode: 'boolean' }).notNull().default(false),
  foreignKeyRef: text('foreign_key_ref'),
  description: text('description'),
  example: text('example', { mode: 'json' }),
  defaultValue: text('default_value', { mode: 'json' }),
  discoveredBy: text('discovered_by').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_fields_endpoint').on(table.endpointId),
]);

// ── Validation Rules Table ──
export const validationRules = sqliteTable('validation_rules', {
  id: text('id').primaryKey(),
  fieldId: text('field_id').notNull().references(() => fields.id, { onDelete: 'cascade' }),
  endpointId: text('endpoint_id').notNull().references(() => endpoints.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  params: text('params', { mode: 'json' }),
  errorHttpStatus: integer('error_http_status'),
  errorMessage: text('error_message'),
  errorCode: text('error_code'),
  errorPath: text('error_path'),
  discoveredBy: text('discovered_by').notNull(),
  verified: integer('verified', { mode: 'boolean' }).notNull().default(false),
  verifiedAt: text('verified_at'),
  description: text('description'),
  severity: text('severity').notNull().default('medium'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_validations_field').on(table.fieldId),
  index('idx_validations_endpoint').on(table.endpointId),
]);

// ── Business Flows Table ──
export const businessFlows = sqliteTable('business_flows', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  domain: text('domain'),
  priority: integer('priority').notNull().default(0),
  status: text('status').notNull().default('discovered'),
  lastRunAt: text('last_run_at'),
  lastRunPassed: integer('last_run_passed', { mode: 'boolean' }),
  discoveredBy: text('discovered_by').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_flows_project').on(table.projectId),
]);

// ── Flow Steps Table ──
export const flowSteps = sqliteTable('flow_steps', {
  id: text('id').primaryKey(),
  flowId: text('flow_id').notNull().references(() => businessFlows.id, { onDelete: 'cascade' }),
  endpointId: text('endpoint_id').notNull().references(() => endpoints.id, { onDelete: 'cascade' }),
  stepOrder: integer('step_order').notNull(),
  action: text('action').notNull(),
  persona: text('persona'),
  pathOverride: text('path_override'),
  inputMapping: text('input_mapping', { mode: 'json' }),
  outputCapture: text('output_capture', { mode: 'json' }),
  bodyOverrides: text('body_overrides', { mode: 'json' }),
  queryOverrides: text('query_overrides', { mode: 'json' }),
  headerOverrides: text('header_overrides', { mode: 'json' }),
  skipIf: text('skip_if'),
  failIf: text('fail_if'),
  expectedStatus: integer('expected_status').notNull().default(200),
  expectedConfig: text('expected_config', { mode: 'json' }),
}, (table) => [
  index('idx_steps_flow').on(table.flowId),
]);

// ── Test Scenarios Table ──
export const testScenarios = sqliteTable('test_scenarios', {
  id: text('id').primaryKey(),
  endpointId: text('endpoint_id').notNull().references(() => endpoints.id, { onDelete: 'cascade' }),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  flowId: text('flow_id').references(() => businessFlows.id, { onDelete: 'set null' }),
  flowStepId: text('flow_step_id').references(() => flowSteps.id, { onDelete: 'set null' }),
  category: text('category').notNull(),
  subcategory: text('subcategory'),
  priority: text('priority').notNull().default('medium'),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  request: text('request', { mode: 'json' }).notNull(),
  expected: text('expected', { mode: 'json' }).notNull(),
  dependsOn: text('depends_on', { mode: 'json' }).$type<string[]>(),
  requiresState: text('requires_state', { mode: 'json' }),
  producesState: text('produces_state', { mode: 'json' }),
  generatedBy: text('generated_by').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  lastStatus: text('last_status'),
  lastRunAt: text('last_run_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_scenarios_endpoint').on(table.endpointId),
  index('idx_scenarios_project').on(table.projectId),
  index('idx_scenarios_category').on(table.category),
]);

// ── Test Runs Table ──
export const testRuns = sqliteTable('test_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  scope: text('scope').notNull().default('full'),
  scopeTargetId: text('scope_target_id'),
  status: text('status').notNull().default('pending'),
  startedAt: text('started_at').notNull().default(sql`(datetime('now'))`),
  completedAt: text('completed_at'),
  duration: integer('duration'),
  config: text('config', { mode: 'json' }).notNull(),
  totalScenarios: integer('total_scenarios').notNull().default(0),
  executed: integer('executed').notNull().default(0),
  passed: integer('passed').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  skipped: integer('skipped').notNull().default(0),
  warnings: integer('warnings').notNull().default(0),
  errors: integer('errors').notNull().default(0),
  passRate: real('pass_rate'),
  healthScore: integer('health_score'),
  bugsFound: integer('bugs_found').notNull().default(0),
  securityIssues: integer('security_issues').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_runs_project').on(table.projectId),
  index('idx_runs_status').on(table.status),
]);

// ── Test Results Table ──
export const testResults = sqliteTable('test_results', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => testRuns.id, { onDelete: 'cascade' }),
  scenarioId: text('scenario_id').notNull().references(() => testScenarios.id, { onDelete: 'cascade' }),
  endpointId: text('endpoint_id').notNull(),
  status: text('status').notNull(),
  requestData: text('request_data', { mode: 'json' }).notNull(),
  responseData: text('response_data', { mode: 'json' }),
  duration: integer('duration').notNull(),
  assertionsData: text('assertions_data', { mode: 'json' }),
  assertionsPassed: integer('assertions_passed').notNull().default(0),
  assertionsFailed: integer('assertions_failed').notNull().default(0),
  errorData: text('error_data', { mode: 'json' }),
  retryCount: integer('retry_count').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_results_run').on(table.runId),
  index('idx_results_scenario').on(table.scenarioId),
  index('idx_results_status').on(table.status),
]);

// ── Reports Table ──
export const reports = sqliteTable('reports', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => testRuns.id, { onDelete: 'cascade' }),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  healthScore: integer('health_score').notNull(),
  grade: text('grade').notNull(),
  summary: text('summary').notNull(),
  stats: text('stats', { mode: 'json' }).notNull(),
  coverage: text('coverage', { mode: 'json' }).notNull(),
  findings: text('findings', { mode: 'json' }).notNull(),
  recommendations: text('recommendations', { mode: 'json' }).$type<string[]>().notNull(),
  previousRunId: text('previous_run_id'),
  regressions: text('regressions', { mode: 'json' }),
  improvements: text('improvements', { mode: 'json' }),
  format: text('format').notNull().default('html'),
  filePath: text('file_path'),
  generatedAt: text('generated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_reports_run').on(table.runId),
  index('idx_reports_project').on(table.projectId),
]);

// ── Manual Requests Table ──
export const manualRequests = sqliteTable('manual_requests', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name'),
  method: text('method').notNull(),
  url: text('url').notNull(),
  headers: text('headers', { mode: 'json' }),
  query: text('query', { mode: 'json' }),
  body: text('body'),
  contentType: text('content_type'),
  authConfig: text('auth_config', { mode: 'json' }),
  responseData: text('response_data', { mode: 'json' }),
  saved: integer('saved', { mode: 'boolean' }).notNull().default(false),
  sentAt: text('sent_at').notNull().default(sql`(datetime('now'))`),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_manual_project').on(table.projectId),
]);

// ── Blueprint Snapshots Table (Spec Drift Detection) ──
export const blueprintSnapshots = sqliteTable('blueprint_snapshots', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  versionLabel: text('version_label'),
  sourceType: text('source_type').notNull(),
  endpointsCount: integer('endpoints_count').notNull().default(0),
  blueprintData: text('blueprint_data', { mode: 'json' }).notNull(),
  driftSummary: text('drift_summary', { mode: 'json' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_snapshots_project').on(table.projectId),
]);

// ── Frontend Implementation Guides Table ──
export const frontendGuides = sqliteTable('frontend_guides', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  runId: text('run_id').references(() => testRuns.id, { onDelete: 'set null' }),
  targetStack: text('target_stack').notNull().default('agnostic'),
  generationMode: text('generation_mode').notNull().default('deterministic'),
  language: text('language').notNull().default('bilingual'),
  screenCount: integer('screen_count').notNull().default(0),
  readyEndpoints: integer('ready_endpoints').notNull().default(0),
  blockedEndpoints: integer('blocked_endpoints').notNull().default(0),
  guideData: text('guide_data', { mode: 'json' }).notNull(),
  aiPrompt: text('ai_prompt'),
  generatedAt: text('generated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_fguides_project').on(table.projectId, table.generatedAt),
  index('idx_fguides_run_stack').on(table.runId, table.targetStack),
]);

// ── Protocol Tests Table (WebSocket & gRPC) ──
export const protocolTests = sqliteTable('protocol_tests', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  protocol: text('protocol').notNull(), // 'websocket' | 'grpc'
  name: text('name').notNull(),
  description: text('description'),
  targetUrl: text('target_url').notNull(),
  specJson: text('spec_json', { mode: 'json' }).notNull(),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  lastStatus: text('last_status'),
  lastRunAt: text('last_run_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_protocol_tests_project').on(table.projectId, table.protocol),
]);

// ── Protocol Execution Runs Table ──
export const protocolRuns = sqliteTable('protocol_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  protocolTestId: text('protocol_test_id').references(() => protocolTests.id, { onDelete: 'cascade' }),
  protocol: text('protocol').notNull(),
  status: text('status').notNull(), // 'passed' | 'failed' | 'error'
  durationMs: integer('duration_ms').notNull().default(0),
  summaryJson: text('summary_json', { mode: 'json' }).notNull(),
  eventsJson: text('events_json', { mode: 'json' }).notNull(),
  assertionsPassed: integer('assertions_passed').notNull().default(0),
  assertionsFailed: integer('assertions_failed').notNull().default(0),
  errorMessage: text('error_message'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_protocol_runs_project_time').on(table.projectId, table.createdAt),
  index('idx_protocol_runs_test').on(table.protocolTestId),
]);

// ── Load Test Profiles Table ──
export const loadProfiles = sqliteTable('load_profiles', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  targetProtocol: text('target_protocol').notNull().default('http'),
  configJson: text('config_json', { mode: 'json' }).notNull(),
  thresholdsJson: text('thresholds_json', { mode: 'json' }),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('idx_load_profiles_project').on(table.projectId),
]);

// ── Load Test Runs Table ──
export const loadRuns = sqliteTable('load_runs', {
  id: text('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  profileId: text('profile_id').references(() => loadProfiles.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('running'), // 'running' | 'completed' | 'failed' | 'cancelled'
  targetProtocol: text('target_protocol').notNull().default('http'),
  configSnapshotJson: text('config_snapshot_json', { mode: 'json' }).notNull(),
  summaryJson: text('summary_json', { mode: 'json' }),
  timeseriesJson: text('timeseries_json', { mode: 'json' }),
  passedThresholds: integer('passed_thresholds', { mode: 'boolean' }),
  startedAt: text('started_at').notNull().default(sql`(datetime('now'))`),
  completedAt: text('completed_at'),
  durationMs: integer('duration_ms'),
}, (table) => [
  index('idx_load_runs_project_time').on(table.projectId, table.startedAt),
  index('idx_load_runs_status').on(table.status),
]);

// ── Settings Table (key-value) ──
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});

