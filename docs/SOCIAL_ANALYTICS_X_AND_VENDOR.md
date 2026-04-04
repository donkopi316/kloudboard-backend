# X (Twitter) API limits and vendor / ETL options

## X (Twitter) — product behavior in Kloudboard

- **403 / Free tier**: The X API often returns **403** when requesting `public_metrics` (followers, tweet counts). Kloudboard backs off repeated calls for one hour and stores a user-facing message on `social_connections.connection_error`.
- **Partial sync**: If `/users/me` works without `public_metrics`, we still sync profile and URL; stats rows may show zeros until the app tier allows metrics.
- **Budget decision**: Full parity with X’s native analytics requires a **paid X API tier** and appropriate product approval. There is no cheap third-party shortcut that bypasses X’s rules.

## Hybrid vendor / ETL evaluation (when APIs are not enough)

Use this checklist **after** first-party OAuth ingestion is maxed out:

| Criterion | Questions |
|-----------|-----------|
| **Coverage** | Does the connector support every remaining gap (e.g. TikTok creator payouts, X analytics)? |
| **Data source** | Most tools still use the **same official APIs** — you gain speed and maintenance, not secret metrics. |
| **Cost** | Per-seat, per-connector, and refresh frequency (Supermetrics, Funnel, Improvado, etc.). |
| **Destination** | Warehouse + scheduled job vs. direct sync into your DB; prefer a single `platform_metrics.source = 'aggregator'` for traceability. |

**Heuristic**: If the gap is **one** expensive platform (often X), paying **that platform’s API** may be cheaper than a broad ETL subscription. If the gap is **reporting across many brands**, an ETL + BI stack can win on **time to dashboard**, not on raw data completeness.
