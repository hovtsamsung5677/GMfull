UPDATE "AnalyticsEvent" SET "type" = 'ROUTE_CALCULATED'
WHERE "type" = 'ROUTE_BUILT' AND "clientEventId" IS NULL AND "sessionId" IS NULL
  AND payload ? 'recordedAt' AND jsonb_typeof(payload->'edgeIds') = 'array';
