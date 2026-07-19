// core/types.ts
// Shared type definitions for the list engine (pipeline, filter, sort,
// pagination, URL sync). Ported from the work-repo snakeman-ux `src/lib/types.ts`.
// Consumed by core/pipeline.ts + core/url-sync.ts now; the full list engine
// lands in Phase 2 (SCOPE.md §7).

// ─── Filter Types ───────────────────────────────────────────────

export type FilterOperator =
  | "equal"
  | "not-equal"
  | "contain"
  | "not-contain"
  | "start"
  | "end"
  | "greater"
  | "less"
  | "greater-equal"
  | "less-equal"
  | "empty"
  | "not-empty";

export type FilterMatch = "and" | "or";

export interface FilterCondition {
  /** Unique ID for this condition */
  id: string;
  /** Field key(s) to filter on. Use "*" for all fields, comma-separated for multiple */
  fieldKey: string;
  /** Comparison operator */
  op: FilterOperator;
  /** Current filter value(s) */
  value: string | string[];
  /** How multiple values in value[] are combined */
  filterMatch: FilterMatch;
  /** How multiple field values on an item are evaluated */
  fieldMatch: FilterMatch;
  /** Whether the user has interacted with this filter */
  interacted: boolean;
}

export interface FilterGroup {
  /** Unique ID for this group */
  id: string;
  /** How conditions within the group are combined */
  conditionsMatch: FilterMatch;
  /** Conditions in this group */
  conditions: FilterCondition[];
}

export interface FilterState {
  /** How groups are combined */
  groupsMatch: FilterMatch;
  /** Filter groups */
  groups: FilterGroup[];
}

// ─── Sort Types ─────────────────────────────────────────────────

export type SortDirection = "asc" | "desc";

export interface SortState {
  /** Field to sort by */
  field: string;
  /** Sort direction */
  direction: SortDirection;
}

// ─── List Item Types ────────────────────────────────────────────

export interface ListItemField {
  /** The raw text value */
  value: string;
  /** The field type (for comparison) */
  type: "text" | "number" | "date";
}

export interface ListItem {
  /** Unique ID for this item */
  id: string;
  /** The DOM element */
  element: HTMLElement;
  /** Extracted field data keyed by field name */
  fields: Record<string, ListItemField>;
  /** The original row data (from server) */
  rawData?: Record<string, unknown>;
}

// ─── Data Source Types ──────────────────────────────────────────

export type DataSourceMode = "client" | "server";

export interface FetchPageParams {
  filters?: FilterState;
  sort?: SortState;
  offset: number;
  limit: number;
  where?: string;
}

export interface FetchPageResult {
  rows: Record<string, unknown>[];
  total: number;
  tableTotal?: number;
}

export interface DataSource {
  mode: DataSourceMode;
  /** Client mode: fetch all items for in-browser filter/sort/paginate */
  fetchAll(): Promise<FetchPageResult>;
  /** Server mode: fetch one page of pre-filtered results */
  fetchPage(params: FetchPageParams): Promise<FetchPageResult>;
}

// ─── Pipeline Types ─────────────────────────────────────────────

export type HookName =
  | "start"
  | "filter"
  | "sort"
  | "paginate"
  | "render";

export type HookCallback = (items: ListItem[]) => ListItem[] | Promise<ListItem[]>;

export interface Hook {
  name: HookName;
  callbacks: HookCallback[];
  result: ListItem[];
}

export interface TriggerOptions {
  /** Reset pagination to page 1 */
  resetCurrentPage?: boolean;
  /** Scroll to anchor after render */
  scrollToAnchor?: boolean;
}

// ─── Pagination Types ───────────────────────────────────────────

export type PaginationMode = "load-more" | "pages" | "infinite";

export interface PaginationState {
  currentPage: number;
  itemsPerPage: number;
  totalItems: number;
  totalPages: number;
}

// ─── URL Sync Types ─────────────────────────────────────────────

export type UrlStrategy = "hash" | "query";

export interface UrlSyncConfig {
  strategy: UrlStrategy;
  /** Accept both hash and query inbound, canonicalize to preferred */
  acceptBoth: boolean;
  /** Separator between category and values in URL */
  filterSeparator: string;
  /** Separator between multiple values */
  valueSeparator: string;
  /** Slug-encode filter values for SEO */
  encodeValues: boolean;
  /** Preserve case in URL values */
  preserveCase: boolean;
  /** Prefix for this list's URL params (supports multiple lists on one page) */
  prefix: string;
}

// ─── List Config Types ──────────────────────────────────────────

/** Where list rows come from (SCOPE.md Lane D). */
export type ListSource = "dom" | "edge" | "supabase-table" | "webflow" | "json";

export interface ListConfig {
  /** The list container element */
  element: HTMLElement;
  /** Resolved data source */
  source: ListSource;
  /** Data source mode */
  mode: DataSourceMode;
  /** Edge function endpoint name */
  endpoint?: string;
  /** Explicit URL for edge function / json source */
  url?: string;
  /** Supabase table name (for supabase client mode) */
  table?: string;
  /** Webflow CMS collection id (webflow source) */
  collection?: string;
  /** Edge function that proxies the Webflow API (adds the token server-side) */
  webflowProxy?: string;
  /** Webflow: fetch live items (default) or staged */
  webflowLive?: boolean;
  /** HTTP method for the edge source (GET default, POST supported) */
  method?: string;
  /** Column list for supabase-table select (default "*") */
  select?: string;
  /** Items per page */
  limit: number;
  /** Starting offset */
  offset: number;
  /** Default sort */
  order?: string;
  /** Default where clause */
  where?: string;
  /** URL sync configuration */
  urlSync: UrlSyncConfig;
  /** Pagination mode */
  paginationMode?: PaginationMode;
  /** Scroll to anchor on filter/sort */
  scrollOnFilter: boolean;
  /** Scroll offset in pixels */
  scrollOffset: number;
}
