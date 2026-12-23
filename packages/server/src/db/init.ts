import { sqliteClient } from './index.js';

export async function initializeDatabase(): Promise<void> {
  await sqliteClient.execute('PRAGMA foreign_keys = ON;');
  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      base_url TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'url',
      source_value TEXT,
      auth_config TEXT,
      domain TEXT,
      status TEXT NOT NULL DEFAULT 'created',
      last_scan_at TEXT,
      last_test_at TEXT,
      endpoint_count INTEGER NOT NULL DEFAULT 0,
      scenario_count INTEGER NOT NULL DEFAULT 0,
      last_health_score INTEGER,
      config TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE TABLE IF NOT EXISTS endpoints (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      operation_id TEXT,
      summary TEXT,
      description TEXT,
      tags TEXT,
      deprecated INTEGER NOT NULL DEFAULT 0,
      auth_required INTEGER NOT NULL DEFAULT 0,
      auth_type TEXT,
      content_type TEXT DEFAULT 'application/json',
      success_status INTEGER NOT NULL DEFAULT 200,
      response_schema TEXT,
      discovered_by TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 1.0,
      depends_on TEXT,
      field_count INTEGER NOT NULL DEFAULT 0,
      validation_count INTEGER NOT NULL DEFAULT 0,
      scenario_count INTEGER NOT NULL DEFAULT 0,
      last_test_status TEXT,
      discovered_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_probed_at TEXT,
      last_tested_at TEXT,
      UNIQUE(project_id, path, method)
    )`,

    `CREATE INDEX IF NOT EXISTS idx_endpoints_project ON endpoints(project_id)`,

    `CREATE TABLE IF NOT EXISTS fields (
      id TEXT PRIMARY KEY,
      endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      location TEXT NOT NULL,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      parent_path TEXT,
      depth INTEGER NOT NULL DEFAULT 0,
      type TEXT NOT NULL DEFAULT 'string',
      format TEXT,
      required INTEGER NOT NULL DEFAULT 0,
      nullable INTEGER NOT NULL DEFAULT 0,
      min_length INTEGER,
      max_length INTEGER,
      pattern TEXT,
      minimum REAL,
      maximum REAL,
      exclusive_min INTEGER NOT NULL DEFAULT 0,
      exclusive_max INTEGER NOT NULL DEFAULT 0,
      multiple_of REAL,
      min_items INTEGER,
      max_items INTEGER,
      unique_items INTEGER NOT NULL DEFAULT 0,
      enum_values TEXT,
      is_unique INTEGER NOT NULL DEFAULT 0,
      is_foreign_key INTEGER NOT NULL DEFAULT 0,
      foreign_key_ref TEXT,
      description TEXT,
      example TEXT,
      default_value TEXT,
      discovered_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_fields_endpoint ON fields(endpoint_id)`,

    `CREATE TABLE IF NOT EXISTS validation_rules (
      id TEXT PRIMARY KEY,
      field_id TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
      endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      params TEXT,
      error_http_status INTEGER,
      error_message TEXT,
      error_code TEXT,
      error_path TEXT,
      discovered_by TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      description TEXT,
      severity TEXT NOT NULL DEFAULT 'medium',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_validations_field ON validation_rules(field_id)`,
    `CREATE INDEX IF NOT EXISTS idx_validations_endpoint ON validation_rules(endpoint_id)`,

    `CREATE TABLE IF NOT EXISTS business_flows (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      domain TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'discovered',
      last_run_at TEXT,
      last_run_passed INTEGER,
      discovered_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_flows_project ON business_flows(project_id)`,

    `CREATE TABLE IF NOT EXISTS flow_steps (
      id TEXT PRIMARY KEY,
      flow_id TEXT NOT NULL REFERENCES business_flows(id) ON DELETE CASCADE,
      endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      step_order INTEGER NOT NULL,
      action TEXT NOT NULL,
      persona TEXT,
      path_override TEXT,
      input_mapping TEXT,
      output_capture TEXT,
      body_overrides TEXT,
      query_overrides TEXT,
      header_overrides TEXT,
      skip_if TEXT,
      fail_if TEXT,
      expected_status INTEGER NOT NULL DEFAULT 200,
      expected_config TEXT
    )`,

    `CREATE INDEX IF NOT EXISTS idx_steps_flow ON flow_steps(flow_id)`,

    `CREATE TABLE IF NOT EXISTS test_scenarios (
      id TEXT PRIMARY KEY,
      endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      flow_id TEXT REFERENCES business_flows(id) ON DELETE SET NULL,
      flow_step_id TEXT REFERENCES flow_steps(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      priority TEXT NOT NULL DEFAULT 'medium',
      tags TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      request TEXT NOT NULL,
      expected TEXT NOT NULL,
      depends_on TEXT,
      requires_state TEXT,
      produces_state TEXT,
      generated_by TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_status TEXT,
      last_run_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_scenarios_endpoint ON test_scenarios(endpoint_id)`,
    `CREATE INDEX IF NOT EXISTS idx_scenarios_project ON test_scenarios(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_scenarios_category ON test_scenarios(category)`,

    `CREATE TABLE IF NOT EXISTS test_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      scope TEXT NOT NULL DEFAULT 'full',
      scope_target_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      duration INTEGER,
      config TEXT NOT NULL,
      total_scenarios INTEGER NOT NULL DEFAULT 0,
      executed INTEGER NOT NULL DEFAULT 0,
      passed INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      skipped INTEGER NOT NULL DEFAULT 0,
      warnings INTEGER NOT NULL DEFAULT 0,
      errors INTEGER NOT NULL DEFAULT 0,
      pass_rate REAL,
      health_score INTEGER,
      bugs_found INTEGER NOT NULL DEFAULT 0,
      security_issues INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_runs_project ON test_runs(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_runs_status ON test_runs(status)`,

    `CREATE TABLE IF NOT EXISTS test_results (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
      scenario_id TEXT NOT NULL REFERENCES test_scenarios(id) ON DELETE CASCADE,
      endpoint_id TEXT NOT NULL,
      status TEXT NOT NULL,
      request_data TEXT NOT NULL,
      response_data TEXT,
      duration INTEGER NOT NULL,
      assertions_data TEXT,
      assertions_passed INTEGER NOT NULL DEFAULT 0,
      assertions_failed INTEGER NOT NULL DEFAULT 0,
      error_data TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_results_run ON test_results(run_id)`,
    `CREATE INDEX IF NOT EXISTS idx_results_scenario ON test_results(scenario_id)`,
    `CREATE INDEX IF NOT EXISTS idx_results_status ON test_results(status)`,

    `CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      health_score INTEGER NOT NULL,
      grade TEXT NOT NULL,
      summary TEXT NOT NULL,
      stats TEXT NOT NULL,
      coverage TEXT NOT NULL,
      findings TEXT NOT NULL,
      recommendations TEXT NOT NULL,
      previous_run_id TEXT,
      regressions TEXT,
      improvements TEXT,
      format TEXT NOT NULL DEFAULT 'html',
      file_path TEXT,
      generated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_reports_run ON reports(run_id)`,
    `CREATE INDEX IF NOT EXISTS idx_reports_project ON reports(project_id)`,

    `CREATE TABLE IF NOT EXISTS manual_requests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      headers TEXT,
      query TEXT,
      body TEXT,
      content_type TEXT,
      auth_config TEXT,
      response_data TEXT,
      saved INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_manual_project ON manual_requests(project_id)`,

    `CREATE TABLE IF NOT EXISTS blueprint_snapshots (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      version_label TEXT,
      source_type TEXT NOT NULL,
      endpoints_count INTEGER NOT NULL DEFAULT 0,
      blueprint_data TEXT NOT NULL,
      drift_summary TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_snapshots_project ON blueprint_snapshots(project_id)`,

    `CREATE TABLE IF NOT EXISTS frontend_guides (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      run_id TEXT REFERENCES test_runs(id) ON DELETE SET NULL,
      target_stack TEXT NOT NULL DEFAULT 'agnostic',
      generation_mode TEXT NOT NULL DEFAULT 'deterministic',
      language TEXT NOT NULL DEFAULT 'bilingual',
      screen_count INTEGER NOT NULL DEFAULT 0,
      ready_endpoints INTEGER NOT NULL DEFAULT 0,
      blocked_endpoints INTEGER NOT NULL DEFAULT 0,
      guide_data TEXT NOT NULL,
      ai_prompt TEXT,
      generated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_fguides_project ON frontend_guides(project_id, generated_at)`,
    `CREATE INDEX IF NOT EXISTS idx_fguides_run_stack ON frontend_guides(run_id, target_stack)`,

    `CREATE TABLE IF NOT EXISTS protocol_tests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      protocol TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      target_url TEXT NOT NULL,
      spec_json TEXT NOT NULL,
      tags TEXT,
      last_status TEXT,
      last_run_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_protocol_tests_project ON protocol_tests(project_id, protocol)`,

    `CREATE TABLE IF NOT EXISTS protocol_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      protocol_test_id TEXT REFERENCES protocol_tests(id) ON DELETE CASCADE,
      protocol TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      summary_json TEXT NOT NULL,
      events_json TEXT NOT NULL,
      assertions_passed INTEGER NOT NULL DEFAULT 0,
      assertions_failed INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_protocol_runs_project_time ON protocol_runs(project_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_protocol_runs_test ON protocol_runs(protocol_test_id)`,

    `CREATE TABLE IF NOT EXISTS load_profiles (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      target_protocol TEXT NOT NULL DEFAULT 'http',
      config_json TEXT NOT NULL,
      thresholds_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE INDEX IF NOT EXISTS idx_load_profiles_project ON load_profiles(project_id)`,

    `CREATE TABLE IF NOT EXISTS load_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      profile_id TEXT REFERENCES load_profiles(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'running',
      target_protocol TEXT NOT NULL DEFAULT 'http',
      config_snapshot_json TEXT NOT NULL,
      summary_json TEXT,
      timeseries_json TEXT,
      passed_thresholds INTEGER,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      duration_ms INTEGER
    )`,

    `CREATE INDEX IF NOT EXISTS idx_load_runs_project_time ON load_runs(project_id, started_at)`,
    `CREATE INDEX IF NOT EXISTS idx_load_runs_status ON load_runs(status)`,

    `CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,

    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  ];

  for (const sql of ddlStatements) {
    await sqliteClient.execute(sql);
  }

  // Versioned idempotent migrations tracked in schema_migrations
  const versionedMigrations: Array<{ id: string; description: string; sql: string }> = [
    {
      id: '001_flow_steps_persona',
      description: 'Add persona column to flow_steps',
      sql: 'ALTER TABLE flow_steps ADD COLUMN persona TEXT',
    },
    {
      id: '002_flow_steps_path_override',
      description: 'Add path_override column to flow_steps',
      sql: 'ALTER TABLE flow_steps ADD COLUMN path_override TEXT',
    },
    {
      id: '003_flow_steps_expected_config',
      description: 'Add expected_config column to flow_steps',
      sql: 'ALTER TABLE flow_steps ADD COLUMN expected_config TEXT',
    },
  ];

  const appliedRes = await sqliteClient.execute('SELECT id FROM schema_migrations');
  const appliedIds = new Set(appliedRes.rows.map((r: any) => String(r.id)));

  for (const migration of versionedMigrations) {
    if (appliedIds.has(migration.id)) continue;
    try {
      await sqliteClient.execute(migration.sql);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!/duplicate column name/i.test(msg)) {
        throw err;
      }
    }
    await sqliteClient.execute({
      sql: 'INSERT OR IGNORE INTO schema_migrations (id, description) VALUES (?, ?)',
      args: [migration.id, migration.description],
    });
  }
}
