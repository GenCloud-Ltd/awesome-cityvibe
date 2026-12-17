// Type definitions for awesome-cityvibe (hand-written; the package is plain CommonJS).
// Item v1 and manifest v1: STANDARD.md and schema/*.v1.json.

export type Kind = 'incident' | 'event' | 'signal';
export type Severity = 'low' | 'medium' | 'high';
/** [longitude, latitude] */
export type Position = [number, number];

export interface ItemV1 {
  /** Stable within the source. */
  id: string;
  /** Changes when the record changes. */
  version?: string;
  kind: Kind;
  /** A CityVibe category key of that kind (GET /catalog). */
  category: string;
  /** At most 120 characters. */
  title: string;
  /** At most 2000 characters. */
  text?: string;
  /** BCP 47, e.g. bg. */
  lang?: string;
  geometry?: { type: 'Point'; coordinates: Position } | { type: 'MultiPoint'; coordinates: Position[] };
  /** When there is no geometry: the core geocodes it. */
  address?: string;
  /** ISO 8601 date-time with an offset. */
  startAt?: string;
  endAt?: string;
  /** The record on the publisher's site. */
  url?: string;
  severity?: Severity;
  /** Who is responsible, e.g. "ОПУ Смолян". */
  authority?: string;
}

/** Text per language; `en` is required. */
export type Localized = { en: string } & Record<string, string>;

export interface Licence {
  /** SPDX id or a short name. */
  name: string;
  url: string;
  attribution: string;
  /** May the CityVibe public API and MCP pass the records on. */
  publicApi: boolean;
}

export interface Manifest {
  id: string;
  version: string;
  name: Localized;
  description: Localized;
  /** ISO 3166-1 alpha-2 in lower case, optionally narrowed: bg, bg-sofia. */
  region: string;
  /** GitHub handle. */
  maintainer: string;
  official: boolean;
  /** Defaults to active. */
  status?: 'active' | 'unmaintained' | 'deprecated';
  /** IANA zone of the publisher; runSource uses it before ctx.timeZone. */
  timeZone?: string;
  homepage?: string;
  licence: Licence;
  /** The only hosts the source may read. */
  hosts: string[];
  /** everyMinutes ≥ 5. */
  schedule: { everyMinutes: number };
  produces: { kind: Kind; categories: string[] };
  /** Built-in adapter name; exactly one of adapter / plugin. */
  adapter?: string;
  /** Code plugin file (phase 2, sandbox runner only). */
  plugin?: string;
  config?: Record<string, unknown>;
  /** Only in catalog.json: the source folder, e.g. sources/bg/api-bg-roadworks. */
  path?: string;
}

export interface CatalogEntry extends Manifest {
  path: string;
}

export interface Catalog {
  /** The package version the catalog was built for. */
  version: string;
  generatedAt: string;
  sources: CatalogEntry[];
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface FetchResponse {
  status: number;
  /** Lower-case header names. */
  headers: Record<string, string>;
  /** Body decoded as UTF-8 unless a byte order mark says otherwise (SDK.decodeText). */
  text: string;
  /** Final URL after redirects (createHttpFetch sets it). */
  url?: string;
}

export type CtxFetch = (url: string, opts?: FetchOptions) => Promise<FetchResponse>;

/** Provided by the caller of runSource. */
export interface SourceContext {
  /** The only way a source reads the network; the caller enforces the host allowlist. */
  fetch: CtxFetch;
  now: Date;
  /** IANA zone; manifest.timeZone wins over it. */
  timeZone: string;
  log?(message: string): void;
}

/** What an adapter receives (ctx is wrapped: hosts enforced, timeZone resolved, log always set). */
export interface AdapterContext {
  fetch: CtxFetch;
  now: Date;
  timeZone: string;
  log(message: string): void;
}

export interface Adapter {
  name: string;
  description: string;
  /** Empty when the config is fine. */
  validateConfig(config: Record<string, unknown>, manifest?: Manifest): string[];
  /** URL templates the config reads (tools check them against hosts). */
  urls(config: Record<string, unknown>): string[];
  run(args: { manifest: Manifest; config: Record<string, unknown>; ctx: AdapterContext }): Promise<ItemV1[]>;
}

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

export interface CodeSource {
  apiVersion: 1;
  run(ctx: AdapterContext, config: Record<string, unknown>): Promise<ItemV1[]>;
}

export interface HttpFetchOptions {
  hosts: string[];
  /** Default CityVibe-sources/1 (+https://cityvibe.now/sources). */
  userAgent?: string;
  /** Default 20 000. */
  timeoutMs?: number;
  /** Default 5 MiB. */
  maxBytes?: number;
  /** Default 5; every hop is checked against hosts. */
  maxRedirects?: number;
  fetchImpl?: typeof globalThis.fetch;
}

export interface FixtureResponse {
  file?: string;
  text?: string;
  status?: number;
  headers?: Record<string, string>;
}

export interface Testing {
  loadManifest(dir: string): Manifest;
  listSources(root: string): string[];
  relPath(root: string, dir: string): string;
  hasFixtures(dir: string): boolean;
  loadFixtures(dir: string): { now: Date; timeZone?: string; responses: Record<string, FixtureResponse> };
  fakeFetch(responses: Record<string, FixtureResponse>): CtxFetch & { calls: string[] };
  runOnFixtures(
    dir: string,
    opts?: { configOverrides?: Record<string, unknown>; log?(m: string): void },
  ): Promise<{ items: ItemV1[]; logs: string[]; calls: string[] }>;
  readExpected(dir: string): ItemV1[] | undefined;
  writeExpected(dir: string, items: ItemV1[]): void;
  expectedPath(dir: string): string;
}

export interface Sdk {
  defineAdapter(adapter: Partial<Adapter> & Pick<Adapter, 'name' | 'run'>): Adapter;
  defineSource(source: { run: CodeSource['run'] } & Record<string, unknown>): CodeSource;
  validateItem(item: unknown): ValidationResult;
  validateManifest(manifest: unknown): ValidationResult;
  toArray<T>(value: T | T[] | null | undefined): T[];
  /** Collapses whitespace and trims. */
  cleanText(value: unknown): string;
  /** At most `max` characters, "…" when cut. */
  truncate(value: string, max: number): string;
  charLength(value: string): number;
  decodeText(bytes: Uint8Array | ArrayBuffer): string;
  stripBom(text: string): string;
  /** ISO 8601 with offsets Z, +02:00, +0200, +02; without an offset read in timeZone (UTC). */
  parseDateTime(value: unknown, timeZone?: string): Date | null;
  toIso(value: unknown, timeZone?: string): string | undefined;
  /** Tokens yyyy MM dd HH mm ss. */
  formatInZone(date: Date, timeZone: string, pattern: string, dayOffset?: number): string;
  /** Fills {yyyyMMdd}-style placeholders. */
  expandDateTemplate(template: string, date: Date, timeZone: string, dayOffset?: number): string;
  USER_AGENT: string;
  hostOf(url: string): string | null;
  hostAllowed(url: string, hosts: string[]): boolean;
  guardFetch(fetch: CtxFetch, hosts: string[]): CtxFetch;
  /** A real ctx.fetch: hosts only (also on redirects), time and size limits, decoded body. */
  createHttpFetch(options: HttpFetchOptions): CtxFetch;
  HostNotAllowedError: new (url: string, hosts: string[]) => Error;
  LIMITS: Readonly<{
    titleMax: number;
    textMax: number;
    addressMax: number;
    authorityMax: number;
    multiPointMax: number;
    scheduleMinMinutes: number;
    fetchTimeoutMs: number;
    fetchMaxBytes: number;
  }>;
  /** Test harness (reads files). */
  readonly testing: Testing;
}

export declare const catalog: Catalog;

/**
 * Runs a source with its built-in adapter. Throws for code plugins
 * ("code plugins run in the sandbox runner (phase 2)"), an invalid manifest or config,
 * an unknown adapter, a host outside manifest.hosts, or a feed that cannot be read.
 * configOverrides are merged shallowly over manifest.config.
 */
export declare function runSource(
  manifest: Manifest,
  ctx: SourceContext,
  configOverrides?: Record<string, unknown>,
): Promise<ItemV1[]>;

export declare function validateItem(item: unknown): ValidationResult;
export declare function validateManifest(manifest: unknown): ValidationResult;

export declare const adapters: Readonly<Record<string, Adapter>>;
export declare const SDK: Sdk;
