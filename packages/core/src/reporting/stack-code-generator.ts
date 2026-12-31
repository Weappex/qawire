import type {
  FrontendDataModel,
  FrontendDataModelField,
  FrontendGuide,
  FrontendScreen,
  FrontendStackSnippet,
  FrontendTargetStack,
} from '@qawire/shared';

function toPascalCase(raw: string): string {
  const cleaned = String(raw || 'Model')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return 'ResourceModel';
  const result = cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return /^[A-Za-z]/.test(result) ? result : `Model${result}`;
}

function toCamelCase(raw: string): string {
  const pascal = toPascalCase(raw);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toSnakeCase(raw: string): string {
  return String(raw || 'screen')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function toKebabCase(raw: string): string {
  return toSnakeCase(raw).replace(/_/g, '-');
}

function sanitizeIdentifier(raw: string): string {
  const clean = String(raw || 'field').replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[a-zA-Z_]/.test(clean) ? clean : `f_${clean}`;
}

function mapToTsType(type: string): string {
  switch (type) {
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return 'unknown[]';
    case 'object':
      return 'Record<string, unknown>';
    case 'null':
      return 'null';
    default:
      return 'string';
  }
}

function mapToZodType(type: string, name: string): string {
  const lower = name.toLowerCase();
  if (type === 'integer') return 'z.number().int()';
  if (type === 'number') return 'z.number()';
  if (type === 'boolean') return 'z.boolean()';
  if (type === 'array') return 'z.array(z.unknown())';
  if (type === 'object') return 'z.record(z.unknown())';
  if (lower.includes('email')) return 'z.string().email()';
  if (lower.endsWith('url') || lower.includes('avatar') || lower.includes('image')) return 'z.string().url()';
  return 'z.string()';
}

function mapToDartType(type: string): string {
  switch (type) {
    case 'integer':
      return 'int';
    case 'number':
      return 'double';
    case 'boolean':
      return 'bool';
    case 'array':
      return 'List<dynamic>';
    case 'object':
      return 'Map<String, dynamic>';
    default:
      return 'String';
  }
}

/**
 * Deterministic multi-stack code generator producing TypeScript interfaces, Zod schemas,
 * Dart models, and framework-specific UI/API integration snippets from verified guide contracts.
 */
export class StackCodeGenerator {
  static generateModelCode(
    modelName: string,
    fields: FrontendDataModelField[]
  ): { typescriptInterface: string; zodSchema: string; dartClass: string } {
    const className = toPascalCase(modelName);
    const safeFields = fields.length > 0 ? fields : [{ name: 'id', type: 'string', optional: false, nullable: false }];

    const tsLines = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      const tsType = mapToTsType(f.type);
      const nullSuffix = f.nullable ? ' | null' : '';
      return `  ${id}${f.optional ? '?' : ''}: ${tsType}${nullSuffix};`;
    });
    const typescriptInterface = `export interface ${className} {\n${tsLines.join('\n')}\n}`;

    const zodLines = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      let zExpr = mapToZodType(f.type, id);
      if (f.nullable) zExpr += '.nullable()';
      if (f.optional) zExpr += '.optional()';
      return `  ${id}: ${zExpr},`;
    });
    const zodSchema = `export const ${className}Schema = z.object({\n${zodLines.join('\n')}\n});`;

    const dartProps = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      const dt = mapToDartType(f.type);
      return `  final ${dt}${f.optional || f.nullable ? '?' : ''} ${id};`;
    });
    const dartCtor = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      return `    ${f.optional || f.nullable ? '' : 'required '}this.${id},`;
    });
    const dartFromJson = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      const dt = mapToDartType(f.type);
      const cast =
        dt === 'double'
          ? `(json['${f.name}'] as num?)?.toDouble()`
          : dt === 'int'
            ? `(json['${f.name}'] as num?)?.toInt()`
            : `json['${f.name}'] as ${dt}?`;
      const fallback =
        f.optional || f.nullable
          ? ''
          : dt === 'String'
            ? " ?? ''"
            : dt === 'int'
              ? ' ?? 0'
              : dt === 'double'
                ? ' ?? 0.0'
                : dt === 'bool'
                  ? ' ?? false'
                  : dt === 'List<dynamic>'
                    ? ' ?? const []'
                    : ' ?? const {}';
      return `      ${id}: ${cast}${fallback},`;
    });
    const dartToJson = safeFields.map((f) => {
      const id = sanitizeIdentifier(f.name);
      return `      '${f.name}': ${id},`;
    });

    const dartClass = [
      `class ${className} {`,
      ...dartProps,
      '',
      `  const ${className}({`,
      ...dartCtor,
      '  });',
      '',
      `  factory ${className}.fromJson(Map<String, dynamic> json) => ${className}(`,
      ...dartFromJson,
      '      );',
      '',
      '  Map<String, dynamic> toJson() => {',
      ...dartToJson,
      '      };',
      '}',
    ].join('\n');

    return { typescriptInterface, zodSchema, dartClass };
  }

  static generateScreenSnippet(
    screen: FrontendScreen,
    dataModels: FrontendDataModel[],
    stack: FrontendTargetStack,
    baseUrl: string
  ): FrontendStackSnippet {
    const cleanBase = (baseUrl || '').replace(/\/+$/, '');
    const slug = toKebabCase(screen.controller || screen.id);
    const pascal = toPascalCase(screen.title || screen.controller);
    const camel = toCamelCase(screen.title || screen.controller);
    const primaryLoad = screen.loadEndpoints[0];
    const primaryForm = screen.forms[0];
    const readyActions = screen.actions.filter((a) => a.readiness !== 'blocked');
    const blockedNotes = screen.blockers.map((b) => `// BLOCKED (${b.statusCode ?? 'ERR'}): ${b.method} ${b.path} — ${b.reason}`);
    const model = dataModels.find((m) => m.controller === screen.controller);

    if (stack === 'flutter') {
      const extractPathParams = (routePath: string): string[] => {
        const params: string[] = [];
        const re = /\{([^}]+)\}|:([a-zA-Z_][a-zA-Z0-9_]*)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(routePath)) !== null) {
          const p = (m[1] || m[2] || '').trim();
          if (p && !params.includes(p)) params.push(p);
        }
        return params;
      };
      const interpolateDartPath = (routePath: string): string =>
        routePath
          .replace(/\{([^}]+)\}/g, (_, p) => `$${String(p).trim()}`)
          .replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, (_, p) => `$${p}`);

      const snake = toSnakeCase(screen.title || screen.controller);
      const lines: string[] = [
        "import 'package:dio/dio.dart';",
        '',
        ...blockedNotes,
      ];
      if (model) {
        lines.push(model.dartClass, '');
      }
      lines.push(`class ${pascal}Repository {`);
      lines.push('  final Dio _dio;');
      lines.push(`  ${pascal}Repository(this._dio);`);
      if (primaryLoad && primaryLoad.readiness !== 'blocked') {
        const pathParams = extractPathParams(primaryLoad.path);
        const dartArgs = [
          ...pathParams.map((p) => `String ${sanitizeIdentifier(p)}`),
          '{Map<String, dynamic>? query}',
        ].join(', ');
        lines.push(
          '',
          `  Future<dynamic> fetch${pascal}(${dartArgs}) async {`,
          `    final res = await _dio.get('${cleanBase}${interpolateDartPath(primaryLoad.path)}', queryParameters: query);`,
          '    return res.data;',
          '  }'
        );
      }
      for (const act of readyActions.slice(0, 6)) {
        const fn = toCamelCase(act.label);
        const dioMethod = act.method.toLowerCase();
        const needsBody = ['post', 'put', 'patch'].includes(dioMethod);
        const pathParams = extractPathParams(act.path);
        const dartArgs = [
          ...pathParams.map((p) => `String ${sanitizeIdentifier(p)}`),
          ...(needsBody ? ['Map<String, dynamic> payload'] : []),
        ].join(', ');
        lines.push(
          '',
          `  // Button: ${act.label} (${act.allowedPersonas.join(', ') || 'authenticated'})`,
          `  Future<dynamic> ${fn}(${dartArgs}) async {`,
          `    final res = await _dio.${dioMethod}('${cleanBase}${interpolateDartPath(act.path)}'${needsBody ? ', data: payload' : ''});`,
          '    return res.data;',
          '  }'
        );
      }
      lines.push('}');
      return {
        stack: 'flutter',
        language: 'dart',
        filename: `lib/features/${snake}/${snake}_repository.dart`,
        code: lines.join('\n'),
      };
    }

    if (stack === 'vue') {
      const lines: string[] = [
        '<script setup lang="ts">',
        "import { ref, onMounted } from 'vue';",
        ...(model ? ["import { z } from 'zod';"] : []),
        '',
        ...blockedNotes,
      ];
      if (model) {
        lines.push(model.typescriptInterface, '', model.zodSchema, '');
      }
      lines.push(
        `const API_BASE = '${cleanBase}';`,
        'const loading = ref(false);',
        'const error = ref<string | null>(null);',
        'const data = ref<unknown>(null);'
      );
      if (primaryLoad && primaryLoad.readiness !== 'blocked') {
        lines.push(
          '',
          `async function load${pascal}() {`,
          '  loading.value = true;',
          '  error.value = null;',
          '  try {',
          `    const res = await fetch(\`\${API_BASE}${primaryLoad.path}\`, { headers: { Authorization: \`Bearer \${localStorage.getItem('token') ?? ''}\` } });`,
          '    if (!res.ok) throw new Error(`HTTP ${res.status}`);',
          '    data.value = await res.json();',
          '  } catch (err: any) {',
          "    error.value = err?.message ?? 'Failed to load';",
          '  } finally {',
          '    loading.value = false;',
          '  }',
          '}',
          `onMounted(load${pascal});`
        );
      }
      for (const act of readyActions.slice(0, 5)) {
        const fn = toCamelCase(act.label);
        const hasBody = ['POST', 'PUT', 'PATCH'].includes(act.method.toUpperCase());
        lines.push(
          '',
          `async function ${fn}(${hasBody ? 'payload: Record<string, unknown>' : ''}) {`,
          `  const res = await fetch(\`\${API_BASE}${act.path}\`, {`,
          `    method: '${act.method}',`,
          "    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },",
          ...(hasBody ? ['    body: JSON.stringify(payload),'] : []),
          '  });',
          '  if (!res.ok) throw new Error(`Action failed: HTTP ${res.status}`);',
          ...(act.postAction === 'refetch' && primaryLoad ? [`  await load${pascal}();`] : []),
          '  return res.json();',
          '}'
        );
      }
      lines.push('</script>');
      return {
        stack: 'vue',
        language: 'vue',
        filename: `src/views/${slug}/${pascal}View.vue`,
        code: lines.join('\n'),
      };
    }

    if (stack === 'nextjs') {
      const needsZod = Boolean(model || (primaryForm && primaryForm.fields.length > 0));
      const lines: string[] = [
        "'use client';",
        '',
        "import { useEffect, useState, useCallback } from 'react';",
        ...(needsZod ? ["import { z } from 'zod';"] : []),
        '',
        ...blockedNotes,
      ];
      if (model) {
        lines.push(model.typescriptInterface, '', model.zodSchema, '');
      }
      if (primaryForm && primaryForm.fields.length > 0) {
        const formSchemaFields = primaryForm.fields
          .slice(0, 12)
          .map((f) => {
            const id = sanitizeIdentifier(f.name);
            let zType = mapToZodType(f.inputType === 'number' ? 'number' : f.inputType === 'checkbox' ? 'boolean' : 'string', id);
            if (!f.required) zType += '.optional()';
            return `  ${id}: ${zType},`;
          })
          .join('\n');
        lines.push(`export const ${pascal}FormSchema = z.object({\n${formSchemaFields}\n});`, '');
      }
      lines.push(
        `const API_BASE = process.env.NEXT_PUBLIC_API_URL || '${cleanBase}';`,
        '',
        `export function use${pascal}(token?: string) {`,
        '  const [data, setData] = useState<unknown>(null);',
        '  const [loading, setLoading] = useState(false);',
        '  const [error, setError] = useState<string | null>(null);',
        ''
      );
      if (primaryLoad && primaryLoad.readiness !== 'blocked') {
        lines.push(
          '  const refetch = useCallback(async () => {',
          '    setLoading(true);',
          '    setError(null);',
          '    try {',
          `      const res = await fetch(\`\${API_BASE}${primaryLoad.path}\`, {`,
          "        headers: token ? { Authorization: `Bearer ${token}` } : {},",
          '      });',
          '      if (!res.ok) throw new Error(`HTTP ${res.status}`);',
          '      setData(await res.json());',
          '    } catch (e: any) {',
          "      setError(e?.message || 'Request failed');",
          '    } finally {',
          '      setLoading(false);',
          '    }',
          '  }, [token]);',
          '',
          '  useEffect(() => { void refetch(); }, [refetch]);'
        );
      } else {
        lines.push('  const refetch = useCallback(async () => {}, []);');
      }

      for (const act of readyActions.slice(0, 6)) {
        const fn = toCamelCase(act.label);
        const hasBody = ['POST', 'PUT', 'PATCH'].includes(act.method.toUpperCase());
        lines.push(
          '',
          `  const ${fn} = async (${hasBody ? 'payload: Record<string, unknown>' : ''}) => {`,
          `    const res = await fetch(\`\${API_BASE}${act.path}\`, {`,
          `      method: '${act.method}',`,
          "      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },",
          ...(hasBody ? ['      body: JSON.stringify(payload),'] : []),
          '    });',
          '    if (!res.ok) throw new Error(`HTTP ${res.status}`);',
          ...(act.postAction === 'refetch' ? ['    await refetch();'] : []),
          '    return res.json();',
          '  };'
        );
      }
      const actionNames = readyActions.slice(0, 6).map((a) => toCamelCase(a.label));
      lines.push(
        '',
        `  return { data, loading, error, refetch${actionNames.length ? `, ${actionNames.join(', ')}` : ''} };`,
        '}'
      );
      return {
        stack: 'nextjs',
        language: 'typescript',
        filename: `src/features/${slug}/use-${camel}.ts`,
        code: lines.join('\n'),
      };
    }

    // Default: framework-agnostic TypeScript contract + endpoint map
    const lines: string[] = [
      `// Framework-Agnostic Screen Contract: ${screen.title} (${screen.routePath})`,
      ...blockedNotes,
    ];
    if (model) {
      lines.push(model.typescriptInterface, '');
    }
    lines.push(`export const ${pascal}Endpoints = {`);
    if (primaryLoad) {
      lines.push(`  load: { method: '${primaryLoad.method}', path: '${primaryLoad.path}', readiness: '${primaryLoad.readiness}' },`);
    }
    for (const act of screen.actions) {
      const key = toCamelCase(act.label);
      lines.push(
        `  ${key}: { method: '${act.method}', path: '${act.path}', readiness: '${act.readiness}', confirm: ${act.requiresConfirm} },`
      );
    }
    lines.push('} as const;');

    return {
      stack: 'agnostic',
      language: 'typescript',
      filename: `contracts/${slug}.contract.ts`,
      code: lines.join('\n'),
    };
  }
}

/**
 * Build a grounded, zero-hallucination prompt that any frontend coding agent can use
 * to scaffold the UI directly from verified endpoints and models.
 */
export function buildAiCodingPrompt(guide: FrontendGuide): string {
  const lines: string[] = [
    `# Frontend Implementation Blueprint for ${guide.projectName}`,
    `Base URL: ${guide.baseUrl}`,
    `Target Stack: ${guide.targetStack} | Auth Type: ${guide.authArchitecture.type}`,
    `Verified Endpoints: ${guide.summary.verifiedEndpoints}/${guide.summary.totalEndpoints}` +
      `${guide.summary.authVerifiedEndpoints ? ` | Auth-Only Verified (401/403): ${guide.summary.authVerifiedEndpoints}` : ''}` +
      ` | Blocked (Do Not Wire): ${guide.summary.blockedEndpoints}`,
    '',
    '## Strict Grounding Rules',
    '- Use ONLY the verified endpoints, paths, JSONPaths, and validation rules listed below.',
    '- Do NOT wire endpoints marked as BLOCKED; render a disabled placeholder or TODO banner instead.',
    '- Handle HTTP 401 globally (refresh or redirect to login) and HTTP 403 by hiding role-restricted buttons.',
    '',
    '## Screens & Buttons Matrix',
  ];

  for (const s of guide.screens) {
    lines.push(`### ${s.title} (${s.routePath}) [${s.uxPattern} | ${s.readiness.toUpperCase()}]`);
    for (const le of s.loadEndpoints) {
      lines.push(`- Load: ${le.method} ${le.path} (${le.readiness})`);
    }
    for (const act of s.actions) {
      lines.push(
        `- Button "${act.label}" -> ${act.method} ${act.path} [intent=${act.intent}, confirm=${act.requiresConfirm}, post=${act.postAction}, status=${act.readiness}]`
      );
    }
    if (s.uxNotes && s.uxNotes.length > 0) {
      lines.push(`- UX Notes: ${s.uxNotes.join(' | ')}`);
    }
  }

  if (guide.blockedEndpoints.length > 0) {
    lines.push('', '## BLOCKED BACKEND ENDPOINTS (DO NOT WIRE YET)');
    for (const b of guide.blockedEndpoints) {
      lines.push(`- ${b.method} ${b.path} (${b.statusCode ?? 'ERR'}): ${b.reason}`);
    }
  }

  return lines.join('\n');
}

/**
 * Re-render all screen snippets and Section 6 (aiCodingPrompt) on an existing FrontendGuide
 * for a requested target stack without mutating any deterministic grounding or requiring a new LLM call.
 */
export function retargetGuideStack(guide: FrontendGuide, stack: FrontendTargetStack): FrontendGuide {
  if (!stack) return guide;
  const screens = guide.screens.map((screen) => ({
    ...screen,
    stackSnippet: StackCodeGenerator.generateScreenSnippet(screen, guide.dataModels, stack, guide.baseUrl),
  }));
  const updated: FrontendGuide = {
    ...guide,
    targetStack: stack,
    authArchitecture: {
      ...guide.authArchitecture,
      tokenStorageHint:
        stack === 'flutter'
          ? 'Store access/refresh tokens in flutter_secure_storage and attach via Dio Interceptor.'
          : 'Attach Bearer token via API client interceptor; clear state & redirect to /auth/login on HTTP 401.',
    },
    screens,
  };
  updated.aiCodingPrompt = buildAiCodingPrompt(updated);
  return updated;
}
