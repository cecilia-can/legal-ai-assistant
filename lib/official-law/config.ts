const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RESULTS = 3;
const DEFAULT_MAX_QUERY_LENGTH = 120;
const DEFAULT_MAX_EXCERPT_LENGTH = 1_200;

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export type OfficialLawSearchConfig = {
  enabled: boolean;
  timeoutMs: number;
  maxResults: number;
  maxQueryLength: number;
  maxExcerptLength: number;
};

export function getOfficialLawSearchConfig(): OfficialLawSearchConfig {
  return {
    enabled: process.env.OFFICIAL_LAW_SEARCH_ENABLED === "true",
    timeoutMs: positiveInteger(process.env.OFFICIAL_LAW_SEARCH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxResults: Math.min(5, positiveInteger(process.env.OFFICIAL_LAW_SEARCH_MAX_RESULTS, DEFAULT_MAX_RESULTS)),
    maxQueryLength: Math.min(300, positiveInteger(process.env.OFFICIAL_LAW_SEARCH_MAX_QUERY_LENGTH, DEFAULT_MAX_QUERY_LENGTH)),
    maxExcerptLength: Math.min(4_000, positiveInteger(process.env.OFFICIAL_LAW_SEARCH_MAX_EXCERPT_LENGTH, DEFAULT_MAX_EXCERPT_LENGTH)),
  };
}
