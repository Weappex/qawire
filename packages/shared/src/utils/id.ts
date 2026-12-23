import { nanoid } from 'nanoid';

export type IdPrefix =
  | 'prj'
  | 'ep'
  | 'fld'
  | 'val'
  | 'flow'
  | 'step'
  | 'sc'
  | 'run'
  | 'res'
  | 'ast'
  | 'rpt'
  | 'req'
  | 'fguide'
  | 'ws'
  | 'grpc'
  | 'prun'
  | 'lprof'
  | 'lrun';

export function createId(prefix: IdPrefix): string {
  return `${prefix}_${nanoid(10)}`;
}

