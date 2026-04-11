# `social_channel_stats` row semantics

- **`period_start` / `period_end` null**  
  YouTube-only **lifetime snapshot** row (channel totals from Data API + rolled-up revenue from Analytics). Used for “current totals” cards. Must not collide with daily rows (same connection + UTC day).

- **`period_start` set (daily / period row)**  
  **Delta or period-native values** for that calendar day (UTC), depending on platform:
  - **YouTube**: daily deltas from YouTube Analytics (`views`, net subs, revenue, watch hours, likes, comments, shares).
  - **Instagram**: daily impressions in `total_views`; net follower change in `subscribers_count` when `follower_count` day series exists; `platform_metrics.reach`, 28-day rollups on the latest day row.
  - **TikTok / X**: typically one row per sync day with account-level totals or estimates.

- **`platform_metrics` (jsonb)**  
  Native names, periods (e.g. `impressions_28d`), flags (`public_metrics_blocked`), and notes. Safe for platform-specific drill-down without widening the fixed columns.
