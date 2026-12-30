import { extractJsonPath } from '@qawire/shared';

export interface ExpressionContext {
  responseBody: any;
  requestBody?: any;
  stateVariables?: Record<string, any>;
  tolerance?: number;
}

export interface ExpressionEvalResult {
  passed: boolean;
  value: any;
  error?: string;
  resolvedRefs?: Record<string, any>;
}

type TokenType =
  | 'number'
  | 'string'
  | 'boolean'
  | 'null'
  | 'ref'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'eof';

interface Token {
  type: TokenType;
  value: any;
}

function resolvePath(root: any, rawPath: string): any {
  if (root === null || root === undefined) return undefined;
  let path = rawPath.trim();
  if (path === '$') return root;

  // Support trailing .length on arrays/strings cleanly
  const wantsLength = path.endsWith('.length');
  if (wantsLength) {
    path = path.slice(0, -'.length'.length);
  }

  let val: any;
  if (path === '$' || path === '') {
    val = root;
  } else {
    const normalized = path.startsWith('$') ? path : `$.${path}`;
    val = extractJsonPath(root, normalized);
  }

  if (wantsLength) {
    if (Array.isArray(val) || typeof val === 'string') return val.length;
    if (val && typeof val === 'object') return Object.keys(val).length;
    return undefined;
  }
  return val;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // {{state:KEY}} or {{request:path}}
    if (expr.startsWith('{{', i)) {
      const end = expr.indexOf('}}', i + 2);
      if (end === -1) throw new Error('Unclosed {{...}} variable reference');
      const inner = expr.slice(i + 2, end).trim();
      tokens.push({ type: 'ref', value: `{{${inner}}}` });
      i = end + 2;
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = '';
      i++;
      while (i < expr.length && expr[i] !== quote) {
        if (expr[i] === '\\' && i + 1 < expr.length) {
          i++;
        }
        str += expr[i++];
      }
      if (i >= expr.length) throw new Error('Unterminated string literal');
      i++; // closing quote
      tokens.push({ type: 'string', value: str });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] || ''))) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) throw new Error(`Invalid number '${numStr}'`);
      tokens.push({ type: 'number', value: parsed });
      continue;
    }

    // JSONPath or $req reference (e.g. $.data.total, $.items[0].price, $req.amount)
    if (ch === '$') {
      let ref = '$';
      i++;
      while (i < expr.length && /[A-Za-z0-9_.\[\]*-]/.test(expr[i])) {
        ref += expr[i++];
      }
      tokens.push({ type: 'ref', value: ref });
      continue;
    }

    // Multi-char operators
    const three = expr.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'op', value: three === '===' ? '==' : '!=' });
      i += 3;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-char operators & punctuation
    if ('+-*/%><!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }

    // Identifiers & keyword operators
    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      if (ident === 'true') tokens.push({ type: 'boolean', value: true });
      else if (ident === 'false') tokens.push({ type: 'boolean', value: false });
      else if (ident === 'null') tokens.push({ type: 'null', value: null });
      else if (['contains', 'startsWith', 'endsWith'].includes(ident)) {
        tokens.push({ type: 'op', value: ident });
      } else {
        tokens.push({ type: 'ident', value: ident });
      }
      continue;
    }

    throw new Error(`Unexpected token '${ch}' at position ${i}`);
  }

  tokens.push({ type: 'eof', value: null });
  return tokens;
}

class Parser {
  private pos = 0;
  public resolvedRefs: Record<string, any> = {};

  constructor(
    private tokens: Token[],
    private ctx: ExpressionContext
  ) {}

  private peek(): Token {
    return this.tokens[this.pos] || { type: 'eof', value: null };
  }

  private consume(): Token {
    return this.tokens[this.pos++] || { type: 'eof', value: null };
  }

  parse(): any {
    const val = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected trailing token '${this.peek().value}'`);
    }
    return val;
  }

  private parseOr(): any {
    let left = this.parseAnd();
    while (this.peek().type === 'op' && this.peek().value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = left ? left : right;
    }
    return left;
  }

  private parseAnd(): any {
    let left = this.parseComparison();
    while (this.peek().type === 'op' && this.peek().value === '&&') {
      this.consume();
      const right = this.parseComparison();
      left = left ? right : left;
    }
    return left;
  }

  private parseComparison(): any {
    let left = this.parseAdditive();
    const tol = this.ctx.tolerance ?? 0.0001;

    while (
      this.peek().type === 'op' &&
      ['==', '!=', '>', '>=', '<', '<=', 'contains', 'startsWith', 'endsWith'].includes(
        this.peek().value
      )
    ) {
      const op = this.consume().value;
      const right = this.parseAdditive();

      switch (op) {
        case '==':
          if ((left === null || left === undefined) && (right === null || right === undefined)) {
            left = true;
          } else if (left === null || left === undefined || right === null || right === undefined) {
            left = false;
          } else if (typeof left === 'number' && typeof right === 'number') {
            left = Math.abs(left - right) <= tol;
          } else {
            left = left === right || String(left) === String(right);
          }
          break;
        case '!=':
          if ((left === null || left === undefined) && (right === null || right === undefined)) {
            left = false;
          } else if (left === null || left === undefined || right === null || right === undefined) {
            left = true;
          } else if (typeof left === 'number' && typeof right === 'number') {
            left = Math.abs(left - right) > tol;
          } else {
            left = left !== right && String(left) !== String(right);
          }
          break;
        case '>':
        case '>=':
        case '<':
        case '<=': {
          const toFiniteNumber = (v: any): number | null => {
            if (v === null || v === undefined || typeof v === 'boolean' || v === '') return null;
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
          };
          const ln = toFiniteNumber(left);
          const rn = toFiniteNumber(right);
          if (ln === null || rn === null) {
            left = false;
          } else if (op === '>') {
            left = ln > rn;
          } else if (op === '>=') {
            left = ln >= rn;
          } else if (op === '<') {
            left = ln < rn;
          } else {
            left = ln <= rn;
          }
          break;
        }
        case 'contains':
          left = Array.isArray(left)
            ? left.includes(right)
            : String(left ?? '').includes(String(right ?? ''));
          break;
        case 'startsWith':
          left = String(left ?? '').startsWith(String(right ?? ''));
          break;
        case 'endsWith':
          left = String(left ?? '').endsWith(String(right ?? ''));
          break;
      }
    }
    return left;
  }

  private parseAdditive(): any {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      if (op === '+') {
        left =
          typeof left === 'string' || typeof right === 'string'
            ? String(left ?? '') + String(right ?? '')
            : Number(left) + Number(right);
      } else {
        left = Number(left) - Number(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): any {
    let left = this.parseUnary();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseUnary();
      if (op === '*') left = Number(left) * Number(right);
      else if (op === '/') {
        if (Number(right) === 0) throw new Error('Division by zero in assertion expression');
        left = Number(left) / Number(right);
      } else {
        left = Number(left) % Number(right);
      }
    }
    return left;
  }

  private parseUnary(): any {
    if (this.peek().type === 'op' && this.peek().value === '-') {
      this.consume();
      return -Number(this.parseUnary());
    }
    if (this.peek().type === 'op' && this.peek().value === '!') {
      this.consume();
      return !Boolean(this.parseUnary());
    }
    return this.parsePrimary();
  }

  private parsePrimary(): any {
    const tok = this.peek();

    if (tok.type === 'number' || tok.type === 'string' || tok.type === 'boolean' || tok.type === 'null') {
      this.consume();
      return tok.value;
    }

    if (tok.type === 'ref') {
      this.consume();
      return this.resolveRef(tok.value);
    }

    if (tok.type === 'ident') {
      const name = this.consume().value as string;
      if (this.peek().type === 'lparen') {
        this.consume(); // '('
        const args: any[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseOr());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseOr());
          }
        }
        if (this.peek().type !== 'rparen') throw new Error(`Expected ')' after ${name}(...)`);
        this.consume();
        return this.callHelper(name, args);
      }
      // Treat bare identifier as top-level response field lookup
      return resolvePath(this.ctx.responseBody, `$.${name}`);
    }

    if (tok.type === 'lparen') {
      this.consume();
      const val = this.parseOr();
      if (this.peek().type !== 'rparen') throw new Error("Expected closing ')'");
      this.consume();
      return val;
    }

    throw new Error(`Unexpected token '${tok.value}' (${tok.type})`);
  }

  private resolveRef(ref: string): any {
    let resolved: any;
    if (ref.startsWith('{{') && ref.endsWith('}}')) {
      const inner = ref.slice(2, -2).trim();
      if (inner.startsWith('state:')) {
        const key = inner.slice('state:'.length).trim();
        resolved = this.ctx.stateVariables?.[key];
      } else if (inner.startsWith('request:')) {
        const reqPath = inner.slice('request:'.length).trim();
        resolved = resolvePath(this.ctx.requestBody, reqPath);
      } else {
        resolved = this.ctx.stateVariables?.[inner];
      }
    } else if (ref.startsWith('$req.')) {
      resolved = resolvePath(this.ctx.requestBody, `$.${ref.slice('$req.'.length)}`);
    } else if (ref === '$req') {
      resolved = this.ctx.requestBody;
    } else {
      resolved = resolvePath(this.ctx.responseBody, ref);
    }
    this.resolvedRefs[ref] = resolved;
    return resolved;
  }

  private callHelper(name: string, args: any[]): any {
    switch (name) {
      case 'abs':
        return Math.abs(Number(args[0]));
      case 'round': {
        const digits = typeof args[1] === 'number' ? args[1] : 0;
        const factor = Math.pow(10, digits);
        return Math.round(Number(args[0]) * factor) / factor;
      }
      case 'floor':
        return Math.floor(Number(args[0]));
      case 'ceil':
        return Math.ceil(Number(args[0]));
      case 'min':
        return Math.min(...args.map(Number));
      case 'max':
        return Math.max(...args.map(Number));
      case 'len': {
        const target = args[0];
        if (target === null || target === undefined) return NaN;
        if (Array.isArray(target)) return target.length;
        if (typeof target === 'string') {
          // Empty or plain-text raw HTTP bodies (e.g., 401 "" or "Unauthorized") are not valid JSON collections
          if (target === this.ctx.responseBody) return NaN;
          return target.length;
        }
        if (typeof target === 'object') return Object.keys(target).length;
        return NaN;
      }
      case 'sum': {
        const list = args[0];
        const prop = args[1];
        if (!Array.isArray(list)) return 0;
        return list.reduce((acc, item) => {
          const v = prop ? resolvePath(item, String(prop)) : item;
          return acc + (Number(v) || 0);
        }, 0);
      }
      case 'coalesce':
        return args.find((a) => a !== undefined && a !== null) ?? null;
      case 'exists':
        return args[0] !== undefined && args[0] !== null;
      case 'lower':
        return String(args[0] ?? '').toLowerCase();
      case 'upper':
        return String(args[0] ?? '').toUpperCase();
      default:
        throw new Error(`Unsupported function '${name}'`);
    }
  }
}

/**
 * Zero-eval safe math, comparison, and business formula evaluator for Qawire assertions.
 * Example expressions:
 *  - "$.data.total == $.data.subtotal + $.data.tax - $.data.discount"
 *  - "$.data.balance == {{state:PREV_BALANCE}} - $req.amount"
 *  - "sum($.data.items, 'price') == $.data.subtotal && len($.data.items) >= 1"
 */
export class SafeExpressionEvaluator {
  static evaluate(expression: string, ctx: ExpressionContext): ExpressionEvalResult {
    try {
      const tokens = tokenize(expression);
      const parser = new Parser(tokens, ctx);
      const value = parser.parse();
      return {
        passed: Boolean(value),
        value,
        resolvedRefs: parser.resolvedRefs,
      };
    } catch (err: any) {
      return {
        passed: false,
        value: null,
        error: err?.message || 'Failed to evaluate expression',
      };
    }
  }
}
