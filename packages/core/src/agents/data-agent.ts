import { BlueprintField } from '@qawire/shared';
import { nanoid } from 'nanoid';
import {
  EndpointEntityInfo,
  extractEntityFromEndpointPath,
  normalizeEntityKey,
} from '../engine/state-machine.js';

export interface GeneratedData {
  valid: Record<string, any>;
  queryValid: Record<string, any>;
  invalid: Array<{
    fieldName: string;
    location?: 'body' | 'query';
    value: any;
    scenarioType: string;
    description: string;
  }>;
}

export class DataAgent {
  private prefix = 'qawire_';

  /**
   * Generate valid and invalid field payloads for an endpoint.
   * Separates `body` fields into `valid` and `query` fields into `queryValid`
   * so query parameters are never injected into JSON request bodies.
   */
  generatePayloads(
    fields: BlueprintField[],
    domain: string = 'general',
    endpointContext?: { path?: string; method?: string }
  ): GeneratedData {
    const valid: Record<string, any> = {};
    const queryValid: Record<string, any> = {};
    const invalid: GeneratedData['invalid'] = [];
    const endpointInfo = endpointContext?.path
      ? extractEntityFromEndpointPath(endpointContext.path, endpointContext.method || 'POST')
      : undefined;

    for (const field of fields) {
      if (field.location !== 'body' && field.location !== 'query') continue;

      const fieldName = field.name;
      const lower = fieldName.toLowerCase();
      const val = this.generateValidValue(field, lower, endpointInfo);
      const target = field.location === 'query' ? queryValid : valid;
      if (fieldName.includes('.') && !fieldName.includes('[]')) {
        const parts = fieldName.split('.');
        let curr: Record<string, any> = target;
        for (let i = 0; i < parts.length - 1; i++) {
          const p = parts[i];
          if (!curr[p] || typeof curr[p] !== 'object' || Array.isArray(curr[p])) {
            curr[p] = {};
          }
          curr = curr[p];
        }
        curr[parts[parts.length - 1]] = val;
      } else {
        target[fieldName] = val;
      }

      const loc: 'body' | 'query' = field.location === 'query' ? 'query' : 'body';

      // Generate missing required field scenario
      if (field.isRequired) {
        invalid.push({
          fieldName,
          location: loc,
          value: undefined,
          scenarioType: 'validation_missing',
          description: `Missing required field: ${fieldName}`,
        });
      }

      // Generate type mismatch scenario
      if (field.type === 'integer' || field.type === 'number') {
        invalid.push({
          fieldName,
          location: loc,
          value: 'not_a_number_string',
          scenarioType: 'validation_type',
          description: `Invalid type (string passed to numeric field ${fieldName})`,
        });
      } else if (field.type === 'boolean') {
        invalid.push({
          fieldName,
          location: loc,
          value: 12345,
          scenarioType: 'validation_type',
          description: `Invalid type (number passed to boolean field ${fieldName})`,
        });
      }

      // Generate boundary violation scenario
      for (const rule of field.validations) {
        if (rule.type === 'min_length' && typeof rule.value === 'number') {
          invalid.push({
            fieldName,
            location: loc,
            value: 'a',
            scenarioType: 'validation_boundary',
            description: `Below minimum length (${rule.value} chars) for ${fieldName}`,
          });
        } else if (rule.type === 'max_length' && typeof rule.value === 'number') {
          invalid.push({
            fieldName,
            location: loc,
            value: 'x'.repeat(rule.value + 20),
            scenarioType: 'validation_boundary',
            description: `Exceeds maximum length (${rule.value} chars) for ${fieldName}`,
          });
        } else if (rule.type === 'min_value' && typeof rule.value === 'number') {
          invalid.push({
            fieldName,
            location: loc,
            value: rule.value - 1,
            scenarioType: 'validation_boundary',
            description: `Below minimum numeric value (${rule.value}) for ${fieldName}`,
          });
        } else if (rule.type === 'format' && rule.value === 'email') {
          invalid.push({
            fieldName,
            location: loc,
            value: 'invalid-email-format-without-at',
            scenarioType: 'validation_format',
            description: `Malformed email format for ${fieldName}`,
          });
        }
      }
    }

    return { valid, queryValid, invalid };
  }

  private generateValidValue(
    field: BlueprintField,
    lowerName: string,
    endpointInfo?: EndpointEntityInfo
  ): any {
    if (field.exampleValue !== undefined && field.exampleValue !== null) {
      return field.exampleValue;
    }

    if (field.defaultValue !== undefined && field.defaultValue !== null) {
      return field.defaultValue;
    }

    const idSuffix = nanoid(6);

    // Array of IDs (e.g. GetByIds* endpoints expecting { ids: ["uuid"] })
    if (lowerName === 'ids' || (field.type === 'array' && lowerName.endsWith('ids'))) {
      const targetEntity =
        lowerName === 'ids'
          ? endpointInfo?.entityKey
          : normalizeEntityKey(field.name);
      return [targetEntity ? `{{state:ENTITY_${targetEntity}_ID}}` : '{{state:LAST_ID}}'];
    }

    // Contextual date/time heuristics (only for string fields so integer fields like leadTimeDays stay numeric)
    if (
      (field.type === 'string' || !field.type) &&
      (field.format === 'date-time' ||
        field.format === 'date' ||
        lowerName.includes('date') ||
        lowerName.includes('dob') ||
        lowerName.includes('until') ||
        lowerName.includes('expir') ||
        lowerName.includes('time') ||
        /(createdat|updatedat|deletedat|expiresat|publishedat|acknowledgedat)$/.test(lowerName))
    ) {
      if (lowerName.includes('birth') || lowerName.includes('dob')) {
        // Generate valid birthdate (approx 12 years ago)
        return new Date(Date.now() - 12 * 365 * 86400000).toISOString();
      }
      if (lowerName.includes('end') || lowerName.includes('to') || lowerName.includes('until') || lowerName.includes('expir') || lowerName.includes('due')) {
        return new Date(Date.now() + 180 * 86400000).toISOString();
      }
      return new Date().toISOString();
    }

    if (
      field.type === 'boolean' &&
      (lowerName.includes('lookup') ||
        /(closed|deleted|expired|cancelled|canceled|locked|disabled|archived|published|rejected|chronic)/i.test(
          lowerName
        ))
    ) {
      return false;
    }
    if (
      (lowerName.includes('pageindex') || lowerName.includes('pagenumber')) &&
      (field.type === 'integer' || field.type === 'number')
    ) {
      return 1;
    }

    // Contextual enum/status/type heuristics
    if (lowerName.includes('acknowledgementstatus')) {
      if (field.type === 'integer' || field.type === 'number') {
        // Create/Update PO starts as Pending (1); AcknowledgeDiscretePO transitions to ChangesProposed (3)
        return endpointInfo?.operationKind === 'action' ? 3 : 1;
      }
    }
    if (lowerName.includes('sortno') || lowerName.includes('sortorder')) {
      if (field.type === 'integer' || field.type === 'number') {
        return Math.floor(100 + Math.random() * 90000);
      }
    }
    if (lowerName === 'status' && endpointInfo?.entityKey === 'DISCRETEPO') {
      if (field.type === 'integer' || field.type === 'number') {
        return 2; // ShippingRequired (allows AcknowledgeDiscretePO, ChangeStatusDiscretePO, and CreateAdvanceShipNotice)
      }
    }
    if (lowerName.includes('type') || lowerName.includes('status') || lowerName.includes('gender') || lowerName.includes('role')) {
      if (field.type === 'integer' || field.type === 'number') {
        return 1;
      }
    }

    // Contextual Document / Master Data heuristics
    if (lowerName === 'documentid' && (field.type === 'integer' || field.type === 'number')) {
      return 4; // DiscretePO Document ID
    }
    if (lowerName.includes('doccode') || lowerName.includes('documentcode')) {
      return 'DPO';
    }
    if (lowerName === 'datatype' || lowerName === 'data_type') {
      return 'Text';
    }
    if (lowerName === 'modelname' || lowerName === 'model') {
      return 'DiscretePO';
    }
    if (lowerName.includes('exchangeop')) {
      return 'Multiply';
    }

    // Contextual UUID & Entity Relationship Heuristics
    if (field.format === 'uuid' || (lowerName.endsWith('id') && field.type === 'string' && !lowerName.includes('national'))) {
      // 1. Primary key 'id' field
      if (lowerName === 'id') {
        if (!endpointInfo || endpointInfo.operationKind === 'create') {
          return '{{$uuid}}';
        }
        return endpointInfo.entityKey
          ? `{{state:ENTITY_${endpointInfo.entityKey}_ID}}`
          : '{{state:LAST_ID}}';
      }

      // 2. Child line / clarification 'parentId' field (e.g. CreateDiscretePOLine.parentId -> ENTITY_DISCRETEPO_ID)
      if (lowerName === 'parentid' || lowerName === 'parent_id') {
        if (endpointInfo?.parentEntityKey) {
          return `{{state:ENTITY_${endpointInfo.parentEntityKey}_ID}}`;
        }
        if (endpointInfo?.entityKey) {
          return `{{state:ENTITY_${endpointInfo.entityKey}_ID}}`;
        }
        return '{{state:LAST_ID}}';
      }

      // 3. Unique itemId on SupplierItemDictionary to prevent duplicate (itemId, supplierId)
      if (
        lowerName === 'itemid' &&
        endpointInfo?.entityKey === 'SUPPLIERITEMDICTIONARY'
      ) {
        return '{{$uuid}}';
      }

      // 4. Foreign key field (e.g. discretePOId -> ENTITY_DISCRETEPO_ID, dynamicFieldCategoryId -> ENTITY_DYNAMICFIELDCATEGORY_ID)
      const fkEntityKey = normalizeEntityKey(field.name);
      if (fkEntityKey && fkEntityKey !== 'ID') {
        return `{{state:ENTITY_${fkEntityKey}_ID}}`;
      }
      return '11111111-1111-1111-1111-111111111111';
    }

    // Contextual string heuristics
    if (lowerName.includes('email')) {
      return `user_${idSuffix}_{{$random}}@school.test`;
    }
    if (lowerName.includes('password')) {
      return `QawirePass123!`;
    }
    if (lowerName.includes('username') || lowerName.includes('login')) {
      return `user_${idSuffix}_{{$random}}`;
    }
    if (lowerName.includes('address')) {
      return 'Sana\'a, Yemen';
    }
    if (lowerName.includes('arabic') || lowerName.endsWith('ar')) {
      return 'بيانات اختبار كواير';
    }
    if (lowerName.includes('code') || lowerName.includes('identifier') || lowerName.includes('slug')) {
      return `qawire-${idSuffix}-{{$random}}`.toLowerCase();
    }
    if (lowerName.includes('name') || lowerName.includes('title')) {
      return `Qawire_${idSuffix}`;
    }
    if (lowerName.includes('phone')) {
      return '+967771234567';
    }
    if (lowerName.includes('url') || lowerName.includes('uri') || lowerName.includes('website')) {
      return 'https://example.com/qawire-test';
    }
    if (lowerName.includes('price') || lowerName.includes('amount') || lowerName.includes('cost')) {
      return 49.99;
    }
    if (lowerName.includes('quantity') || lowerName.includes('count') || lowerName.includes('qty')) {
      return 1;
    }
    if (lowerName === 'id' || lowerName.endsWith('id') || lowerName.endsWith('_id')) {
      return field.type === 'integer' || field.type === 'number' ? 1 : `${this.prefix}id_${idSuffix}`;
    }

    // Primitive fallbacks
    switch (field.type) {
      case 'integer':
      case 'number':
        return 10;
      case 'boolean':
        return true;
      case 'array':
        return [];
      case 'object':
        return {};
      case 'string':
      default: {
        const defaultStr = `${this.prefix}${idSuffix}`;
        const maxRule = field.validations?.find((r) => r.type === 'max_length' && typeof r.value === 'number');
        if (maxRule && typeof maxRule.value === 'number' && maxRule.value > 0 && defaultStr.length > maxRule.value) {
          return defaultStr.slice(0, maxRule.value);
        }
        return defaultStr;
      }
    }
  }
}

