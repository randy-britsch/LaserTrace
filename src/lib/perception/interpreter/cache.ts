import { createHash } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';
import type { InterpretationResult } from './types';

/**
 * Canonicalize a FeatureRecord for hashing — JSON.stringify with sorted keys.
 * Stable across runtimes; sufficient given FeatureRecord contains only plain
 * data (numbers, strings, arrays of plain objects, no functions or symbols).
 */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const parts = keys.map((k) => JSON.stringify(k) + ':' + canonicalize((value as Record<string, unknown>)[k]));
  return '{' + parts.join(',') + '}';
}

function sha256(s: string | Buffer): string {
  return createHash('sha256').update(s).digest('hex');
}

/**
 * Cache key = sha256(canonicalize(record) | proposedCategory | sha256(image)).
 * Image hash matters: the same FeatureRecord can be produced from different
 * images at fixed thresholds — we don't want a cache collision.
 */
export function computeCacheKey(
  record: FeatureRecord,
  proposedCategory: Category,
  imagePng: Buffer,
): string {
  const recordHash = sha256(canonicalize(record));
  const imageHash = sha256(imagePng);
  return sha256(`${recordHash}|${proposedCategory}|${imageHash}`);
}

export interface VerdictCacheOptions {
  max: number;
  ttlMs: number;
}

export interface VerdictCache {
  get(key: string): InterpretationResult | undefined;
  set(key: string, verdict: InterpretationResult): void;
}

export function makeVerdictCache(opts: VerdictCacheOptions): VerdictCache {
  const lru = new LRUCache<string, InterpretationResult>({ max: opts.max, ttl: opts.ttlMs });
  return {
    get: (k) => lru.get(k),
    set: (k, v) => { lru.set(k, v); },
  };
}
