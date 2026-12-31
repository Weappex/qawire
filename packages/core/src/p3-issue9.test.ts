import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AspNetAnalyzer } from './ingestion/code-analyzers/aspnet.js';
import { discoverWebSocketHubsFromSource } from './ingestion/protocol-discovery.js';
import { AssertionComposerAgent } from './agents/assertion-composer-agent.js';
import { RefineAgent } from './agents/refine-agent.js';
import { FrontendGuideBuilder } from './reporting/frontend-guide-builder.js';
import { StackCodeGenerator } from './reporting/stack-code-generator.js';

describe('Issue #9 P3 Polish & Analyzer Enhancements', () => {
  it('AspNetAnalyzer expands nested DTOs, Dictionary<K,V>, and generic wrappers', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-aspnet-p3-'));
    try {
      fs.writeFileSync(
        path.join(dir, 'Dtos.cs'),
        `
        public class AddressDto {
          public string City { get; set; }
          public string ZipCode { get; set; }
        }
        public class MatrixCellDto {
          public int Score { get; set; }
          public string Label { get; set; }
        }
        public class CreateStudentRequest {
          public string FullName { get; set; }
          public AddressDto Address { get; set; }
          public List<AddressDto> PreviousAddresses { get; set; }
          public Dictionary<string, MatrixCellDto> Cells { get; set; }
          public NodeDto SelfRef { get; set; }
        }
        public class NodeDto {
          public string Name { get; set; }
          public NodeDto Next { get; set; }
        }
        public class PagedResult<T> {
          public List<T> Items { get; set; }
          public int TotalCount { get; set; }
        }
        public class StudentDto {
          public Guid Id { get; set; }
          public string FullName { get; set; }
        }
        [Route("api/v1/students")]
        public class StudentsController : ControllerBase {
          [HttpPost]
          [ProducesResponseType<PagedResult<StudentDto>>(200)]
          public ActionResult<PagedResult<StudentDto>> Create([FromBody] CreateStudentRequest req) { return Ok(); }
        }
        `
      );

      const analyzer = new AspNetAnalyzer();
      const blueprint = await analyzer.analyze(dir, 'http://localhost:5000');
      expect(blueprint.endpoints.length).toBe(1);
      const ep = blueprint.endpoints[0];
      const fieldNames = ep.fields.map((f) => f.name);
      expect(fieldNames).toContain('fullName');
      expect(fieldNames).toContain('address.city');
      expect(fieldNames).toContain('address.zipCode');
      expect(fieldNames).toContain('previousAddresses[].city');
      expect(fieldNames).toContain('cells');
      const cellsField = ep.fields.find((f) => f.name === 'cells')!;
      expect(cellsField.type).toBe('object');

      // Response schema should unwrap PagedResult<StudentDto>
      const respProps = (ep.responseSchema as any)?.properties;
      expect(respProps).toBeDefined();
      expect(respProps.totalCount).toBeDefined();
      expect(respProps.items?.type).toBe('array');
      expect(respProps.items?.items?.properties?.fullName).toBeDefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts clientMethods from strongly-typed SignalR Hub<TClient>', () => {
    const src = `
      public interface ICacheSyncClient {
        Task EntityChanged(string entityType, Guid entityId);
        Task BulkInvalidated(string scope);
      }
      public class CacheSyncHub : Hub<ICacheSyncClient> {
      }
      app.MapHub<CacheSyncHub>("/hubs/cache-sync");
    `;
    const hubs = discoverWebSocketHubsFromSource(src, 'Hubs/CacheSyncHub.cs');
    expect(hubs.length).toBe(1);
    expect(hubs[0].name).toBe('CacheSyncHub');
    expect(hubs[0].route).toBe('/hubs/cache-sync');
    expect(hubs[0].clientInterface).toBe('ICacheSyncClient');
    expect(hubs[0].clientMethods?.map((m) => m.name)).toEqual([
      'EntityChanged',
      'BulkInvalidated',
    ]);
  });

  it('upgrades AssertionComposerAgent offline heuristic for single HTTP status and array hints', async () => {
    const fakeOfflineLlm = {
      generateStructured: async (opts: any) => opts.heuristicFallback(),
    };
    const agent = new AssertionComposerAgent(fakeOfflineLlm as any);
    const res = await agent.composeAssertionsFromPrompt({
      prompt: 'Verify HTTP 200 and data is a non-empty array with id and name',
      method: 'GET',
      path: '/api/v1/items',
      responseFields: [],
      requestFields: [],
    });

    expect(res.statusInput).toBe('200');
    expect(res.fieldTypes.some((f) => f.path === '$.data' && f.expectedType === 'array' && f.nonEmpty)).toBe(true);
    expect(res.fieldTypes.some((f) => f.path === '$.data[0].id')).toBe(true);
    expect(res.fieldTypes.some((f) => f.path === '$.data[0].name')).toBe(true);
    expect(res.expressions.some((e) => e.expression === 'len($.data) > 0')).toBe(true);
  });

  it('localizes Clinic detail/action screen Arabic titles and interpolates Flutter path params', () => {
    const guide = new FrontendGuideBuilder().build({
      project: {
        id: 'prj_clinic',
        name: 'School',
        baseUrl: 'http://localhost:5073',
        sourceType: 'openapi',
        domain: 'education',
      } as any,
      endpoints: [
        {
          id: 'ep_detail',
          projectId: 'prj_clinic',
          method: 'GET',
          path: '/api/v1/clinic/students/{studentId}/health-summary',
          tags: ['Clinic'],
          summary: 'Health summary',
          authRequired: true,
          scenarioCount: 1,
        } as any,
      ],
      fieldsByEndpoint: new Map(),
      validationsByEndpoint: new Map(),
      flows: [],
      scenarios: [],
      results: [],
      options: { targetStack: 'flutter', language: 'ar' },
    });

    const detailScreen = guide.screens.find((s) => s.screenType === 'detail')!;
    expect(detailScreen.titleAr).toBe('تفاصيل العيادة');
    expect(detailScreen.descriptionAr).toContain('العيادة');

    const snippet = StackCodeGenerator.generateScreenSnippet(
      detailScreen,
      [],
      'flutter',
      'http://localhost:5073'
    );
    expect(snippet.code).toContain('String studentId');
    expect(snippet.code).toContain('/clinic/students/$studentId/health-summary');
    expect(snippet.code).not.toContain('{studentId}');
  });

  it('RefineAgent separates scenariosRefined from schemasLearned and heals empty-array [0] assertions', () => {
    const refiner = new RefineAgent();
    const scEmptyRoot: any = {
      id: 'sc_empty_root',
      projectId: 'prj_1',
      endpointId: 'ep_1',
      name: '[Happy Path] GET /api/v1/items',
      category: 'happy',
      request: { method: 'GET', path: '/api/v1/items' },
      expected: {
        statusCode: 200,
        fieldTypes: [
          { path: '$[0].id', expectedType: 'string' },
          { path: '$[0].name', expectedType: 'string' },
        ],
      },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      enabled: true,
    };
    const scEmptyItems: any = {
      id: 'sc_empty_items',
      projectId: 'prj_1',
      endpointId: 'ep_2',
      name: '[Happy Path] GET /api/v1/users',
      category: 'happy',
      request: { method: 'GET', path: '/api/v1/users' },
      expected: {
        statusCode: 200,
        fieldTypes: [{ path: '$.items[0].id', expectedType: 'string' }],
      },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      enabled: true,
    };
    const scPassed: any = {
      id: 'sc_passed_learn',
      projectId: 'prj_1',
      endpointId: 'ep_3',
      name: '[Happy Path] GET /api/v1/profile',
      category: 'happy',
      request: { method: 'GET', path: '/api/v1/profile' },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      enabled: true,
    };

    const { updatedScenarios, result } = refiner.refine(
      'run_1',
      [
        {
          scenarioId: 'sc_empty_root',
          status: 'failed',
          requestData: { method: 'GET', path: '/api/v1/items' },
          responseData: { statusCode: 200, body: [] },
          assertionsData: [
            { type: 'field_type', passed: false, message: "Field '$[0].id' was missing" },
          ],
        },
        {
          scenarioId: 'sc_empty_items',
          status: 'failed',
          requestData: { method: 'GET', path: '/api/v1/users' },
          responseData: { statusCode: 200, body: { items: [], totalCount: 0 } },
          assertionsData: [
            { type: 'field_type', passed: false, message: "Field '$.items[0].id' was missing" },
          ],
        },
      ],
      [scEmptyRoot, scEmptyItems, scPassed],
      [],
      [
        {
          scenarioId: 'sc_passed_learn',
          status: 'passed',
          responseData: { statusCode: 200, body: { id: 'u_1', role: 'Admin' } },
        },
      ]
    );

    expect(result.scenariosRefined).toBe(2);
    expect(result.schemasLearned).toBe(1);
    expect(updatedScenarios).toHaveLength(3);

    const healedRoot = updatedScenarios.find((s) => s.id === 'sc_empty_root')!;
    expect(healedRoot.expected.fieldTypes).toEqual([{ path: '$', expectedType: 'array' }]);

    const healedItems = updatedScenarios.find((s) => s.id === 'sc_empty_items')!;
    expect(healedItems.expected.fieldTypes).toEqual([{ path: '$.items', expectedType: 'array' }]);

    const learned = updatedScenarios.find((s) => s.id === 'sc_passed_learn')!;
    expect(learned.expected.fieldTypes?.some((f) => f.path === '$.id')).toBe(true);
  });
});
