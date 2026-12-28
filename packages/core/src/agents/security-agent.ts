import { BlueprintEndpoint, TestScenario, createId, isPublicBootstrapEndpoint } from '@qawire/shared';
import { interpolateEndpointPathWithState } from '../engine/state-machine.js';

export class SecurityAgent {
  /**
   * Generates OWASP API Top 10 security test scenarios for endpoints.
   */
  generateSecurityScenarios(projectId: string, endpoints: BlueprintEndpoint[]): TestScenario[] {
    const scenarios: TestScenario[] = [];

    for (const ep of endpoints) {
      const now = new Date().toISOString();
      const methodUpper = ep.method.toUpperCase();
      const isMutation = ['POST', 'PUT', 'PATCH'].includes(methodUpper);

      const bodyPayload: Record<string, any> = {};
      for (const f of ep.fields) {
        if (f.location === 'body') {
          const lf = f.name.toLowerCase();
          if (f.type === 'number' || f.type === 'integer') {
            bodyPayload[f.name] = 1;
          } else if (f.type === 'boolean') {
            bodyPayload[f.name] = true;
          } else if (f.type === 'array') {
            bodyPayload[f.name] = [];
          } else if (f.type === 'object') {
            bodyPayload[f.name] = {};
          } else if (f.format === 'uuid' || lf === 'id' || lf.endsWith('id')) {
            bodyPayload[f.name] = '11111111-1111-1111-1111-111111111111';
          } else {
            bodyPayload[f.name] = 'qawire_sec_probe';
          }
        }
      }
      const hasBody = isMutation && Object.keys(bodyPayload).length > 0;
      const isEffectivelyPublic = Boolean(ep.isPublic) || isPublicBootstrapEndpoint(ep.path, methodUpper);

      // 1. Broken Authentication Probe (only for genuinely protected endpoints)
      if (!isEffectivelyPublic) {
        scenarios.push({
          id: createId('sc'),
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: null,
          flowStepId: null,
          name: `[OWASP API2] Missing Auth: ${ep.method} ${ep.path}`,
          description: 'Send request without Authorization header to verify 401 Unauthorized',
          category: 'security',
          subcategory: 'broken_auth',
          priority: 'critical',
          tags: ['owasp', 'api2', 'auth'],
          request: {
            method: ep.method,
            path: ep.path,
            headers: isMutation ? { 'Content-Type': 'application/json' } : {},
            body: isMutation ? bodyPayload : undefined,
          },
          expected: {
            statusCode: 401,
            statusCodeRange: [401, 403],
          },
          dependsOn: [],
          requiresState: {},
          producesState: {},
          generatedBy: 'security_scan',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });

        scenarios.push({
          id: createId('sc'),
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: null,
          flowStepId: null,
          name: `[OWASP API2] Malformed Auth Token: ${ep.method} ${ep.path}`,
          description: 'Send forged/invalid Bearer token to verify rejection',
          category: 'security',
          subcategory: 'broken_auth',
          priority: 'high',
          tags: ['owasp', 'api2', 'auth'],
          request: {
            method: ep.method,
            path: ep.path,
            headers: {
              ...(isMutation ? { 'Content-Type': 'application/json' } : {}),
              Authorization: 'Bearer invalid_forged_token_qawire_security_probe_xyz',
            },
            body: isMutation ? bodyPayload : undefined,
          },
          expected: {
            statusCode: 401,
            statusCodeRange: [401, 403],
          },
          dependsOn: [],
          requiresState: {},
          producesState: {},
          generatedBy: 'security_scan',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      // 2. SQL Injection Probe (routes query params to request.query and body fields to request.body)
      // Safe parameterized APIs may return 200/204/400/404/422 cleanly; only 5xx or SQL/stack leaks fail.
      const queryStringFields = ep.fields.filter((f) => f.type === 'string' && f.location === 'query');
      const bodyStringFields = isMutation
        ? ep.fields.filter((f) => f.type === 'string' && f.location === 'body')
        : [];

      if (queryStringFields.length > 0 || bodyStringFields.length > 0) {
        const sqliQuery: Record<string, string> = {};
        for (const f of queryStringFields) {
          sqliQuery[f.name] = "' OR '1'='1' --";
        }
        const sqliBody: Record<string, any> = {};
        for (const f of bodyStringFields) {
          sqliBody[f.name] = "' OR '1'='1' --";
        }

        scenarios.push({
          id: createId('sc'),
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: null,
          flowStepId: null,
          name: `[OWASP API8] SQL Injection Probe: ${ep.method} ${ep.path}`,
          description: 'Inject SQLi payload and verify server handles input safely without 5xx crash or SQL/stack trace leak',
          category: 'security',
          subcategory: 'injection',
          priority: 'high',
          tags: ['owasp', 'api8', 'sqli'],
          request: {
            method: ep.method,
            path: ep.path,
            headers: bodyStringFields.length > 0 ? { 'Content-Type': 'application/json' } : {},
            query: queryStringFields.length > 0 ? sqliQuery : undefined,
            body: bodyStringFields.length > 0 ? sqliBody : undefined,
          },
          expected: {
            statusCode: 200,
            statusCodeRange: [200, 499],
            bodyNotContains: [
              'SQLSTATE',
              'PostgresException',
              'syntax error at or near',
              'ORA-',
              'sqlite3.OperationalError',
            ],
          },
          dependsOn: [],
          requiresState: {},
          producesState: {},
          generatedBy: 'security_scan',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      // 3. Mass Assignment Probe (for POST/PUT endpoints)
      if (ep.method === 'POST' || ep.method === 'PUT' || ep.method === 'PATCH') {
        scenarios.push({
          id: createId('sc'),
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: null,
          flowStepId: null,
          name: `[OWASP API3] Mass Assignment / Privilege Escalation Probe: ${ep.method} ${ep.path}`,
          description: 'Inject privileged attributes (isAdmin, role, permissions) to verify server ignores unauthorized fields',
          category: 'security',
          subcategory: 'mass_assignment',
          priority: 'medium',
          tags: ['owasp', 'api3', 'mass_assignment'],
          request: {
            method: ep.method,
            path: ep.path,
            headers: { 'Content-Type': 'application/json' },
            body: {
              ...(hasBody ? bodyPayload : {}),
              isAdmin: true,
              role: 'superadmin',
              permissions: ['all'],
            },
          },
          expected: {
            statusCode: 200,
            statusCodeRange: [200, 422],
          },
          dependsOn: [],
          requiresState: {},
          producesState: {},
          generatedBy: 'security_scan',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      // 4. OWASP API1: Two-Persona BOLA / IDOR Cross-User Authorization Probe
      const hasResourceParam = /\{[^}]*id[^}]*\}/i.test(ep.path);
      if (!isEffectivelyPublic && hasResourceParam) {
        const interpolated = interpolateEndpointPathWithState(ep.path, ep.method);
        scenarios.push({
          id: createId('sc'),
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: null,
          flowStepId: null,
          name: `[OWASP API1] BOLA / IDOR Cross-User Probe (userB): ${ep.method} ${ep.path}`,
          description:
            "Replay User A's created resource identifier using User B's credentials to detect horizontal Broken Object Level Authorization (200 OK leak)",
          category: 'security',
          subcategory: 'bola_idor',
          priority: 'critical',
          tags: ['owasp', 'api1', 'bola', 'idor'],
          persona: 'userB',
          request: {
            method: ep.method,
            path: interpolated.resolvedPath,
            persona: 'userB',
            headers: hasBody ? { 'Content-Type': 'application/json' } : {},
            body: hasBody ? bodyPayload : undefined,
          },
          expected: {
            statusCode: 403,
            statusCodeRange: [401, 404],
          },
          dependsOn: [],
          requiresState: interpolated.requiresState,
          producesState: {},
          generatedBy: 'security_scan',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    return scenarios;
  }
}
