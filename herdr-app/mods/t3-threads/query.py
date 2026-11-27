import datetime
import json
import os
import sqlite3

db_path = os.path.join(
    os.environ.get("T3_USERDATA_DIR") or os.path.expanduser("~/.t3/userdata"),
    "statev2.sqlite",
)

empty = {
    "active": [],
    "working": [],
    "counts": {"pending": 0, "working": 0, "failed": 0, "done": 0, "idle": 0, "total": 0},
}
if not os.path.exists(db_path):
    print(json.dumps(empty))
    raise SystemExit(0)

conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=0.5)
conn.execute("PRAGMA query_only = ON")

sql = """
WITH latest_run AS (
  SELECT r.thread_id, r.status, r.provider, r.requested_at, r.completed_at,
         ROW_NUMBER() OVER (PARTITION BY r.thread_id ORDER BY r.ordinal DESC) AS rn
  FROM orchestration_v2_projection_runs r
),
pending_req AS (
  SELECT thread_id, COUNT(*) AS pending_count, MIN(kind) AS pending_kind
  FROM orchestration_v2_projection_runtime_requests
  WHERE status = 'pending'
  GROUP BY thread_id
),
active_sub AS (
  SELECT thread_id, COUNT(*) AS sub_count
  FROM orchestration_v2_projection_subagents
  WHERE status IN ('running', 'queued', 'starting', 'preparing')
  GROUP BY thread_id
)
SELECT
  t.thread_id,
  t.title,
  t.default_provider,
  t.updated_at,
  json_extract(t.payload_json, '$.branch'),
  json_extract(t.payload_json, '$.worktreePath'),
  json_extract(t.payload_json, '$.settledOverride'),
  json_extract(t.payload_json, '$.settledAt'),
  json_extract(t.payload_json, '$.unsettledAt'),
  json_extract(t.payload_json, '$.snoozedUntil'),
  json_extract(t.payload_json, '$.pinnedAt'),
  json_extract(t.payload_json, '$.lastVisitedAt'),
  p.title AS project_title,
  p.workspace_root,
  lr.status AS run_status,
  lr.provider AS run_provider,
  lr.requested_at AS run_requested_at,
  lr.completed_at AS run_completed_at,
  COALESCE(pr.pending_count, 0) AS pending_count,
  pr.pending_kind,
  COALESCE(sa.sub_count, 0) AS sub_count
FROM orchestration_v2_projection_threads t
LEFT JOIN projection_projects p ON p.project_id = t.project_id
LEFT JOIN latest_run lr ON lr.thread_id = t.thread_id AND lr.rn = 1
LEFT JOIN pending_req pr ON pr.thread_id = t.thread_id
LEFT JOIN active_sub sa ON sa.thread_id = t.thread_id
WHERE t.deleted_at IS NULL
  AND t.archived_at IS NULL
  AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
  AND COALESCE(json_extract(t.payload_json, '$.lineage.sideChat'), 0) <> 1
ORDER BY t.updated_at DESC
"""

now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")

active = []
working = []
counts = {"pending": 0, "working": 0, "failed": 0, "done": 0, "idle": 0, "total": 0}

for r in conn.execute(sql).fetchall():
    (
        thread_id,
        title,
        default_provider,
        updated_at,
        branch,
        worktree_path,
        settled_override,
        settled_at,
        unsettled_at,
        snoozed_until,
        pinned_at,
        last_visited_at,
        project_title,
        workspace_root,
        run_status,
        run_provider,
        run_requested_at,
        run_completed_at,
        pending_count,
        pending_kind,
        sub_count,
    ) = r

    is_pending = pending_count > 0
    is_working = run_status == "running" and not is_pending

    # Match T3 Code settle logic: keep if pinned, pending, working, or not settled.
    is_settled = False
    if not is_pending and not is_working and not pinned_at:
        if settled_override == "settled":
            is_settled = True
        elif settled_at:
            reopened = (unsettled_at and unsettled_at > settled_at) or (
                run_completed_at and run_completed_at > settled_at
            )
            if not reopened:
                is_settled = True

    if is_settled:
        continue

    if snoozed_until and snoozed_until > now_iso and not is_pending and not is_working:
        continue

    if is_pending:
        status = "pending"
    elif is_working:
        status = "working"
    elif run_status == "failed":
        status = "failed"
    elif run_completed_at and (not last_visited_at or run_completed_at > last_visited_at):
        status = "done"
    else:
        status = "idle"

    item = {
        "id": thread_id,
        "title": title or "Untitled thread",
        "provider": run_provider or default_provider or "",
        "updatedAt": (run_requested_at if is_working and run_requested_at else updated_at) or "",
        "branch": branch or "",
        "folder": worktree_path or workspace_root or "",
        "workspaceRoot": workspace_root or "",
        "project": project_title or "",
        "status": status,
        "runStatus": run_status or "",
        "pendingKind": pending_kind or "",
        "subagents": int(sub_count or 0),
        "pinned": bool(pinned_at),
    }

    counts[status] += 1
    if is_working:
        working.append(item)
    else:
        active.append(item)

counts["total"] = len(active) + len(working)
print(json.dumps({"active": active, "working": working, "counts": counts}))
