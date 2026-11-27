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
  SELECT r.thread_id, r.status, r.provider, r.provider_instance_id, r.requested_at, r.completed_at,
         ROW_NUMBER() OVER (PARTITION BY r.thread_id ORDER BY r.ordinal DESC) AS rn
  FROM orchestration_v2_projection_runs r
),
pending_req AS (
  SELECT target_id AS thread_id, COUNT(*) AS pending_count, MIN(kind) AS pending_kind
  FROM (
    SELECT r.thread_id AS target_id, r.kind
    FROM orchestration_v2_projection_runtime_requests r
    WHERE r.status = 'pending'
    UNION ALL
    SELECT s.thread_id AS target_id, r.kind
    FROM orchestration_v2_projection_runtime_requests r
    JOIN orchestration_v2_projection_subagents s ON s.child_thread_id = r.thread_id
    WHERE r.status = 'pending'
  )
  GROUP BY target_id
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
  t.provider_instance_id,
  t.runtime_mode,
  t.interaction_mode,
  t.updated_at,
  t.payload_json,
  p.title AS project_title,
  p.workspace_root,
  lr.status AS run_status,
  lr.provider AS run_provider,
  lr.provider_instance_id AS run_instance_id,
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
        thread_instance_id,
        runtime_mode,
        interaction_mode,
        updated_at,
        payload_raw,
        project_title,
        workspace_root,
        run_status,
        run_provider,
        run_instance_id,
        run_requested_at,
        run_completed_at,
        pending_count,
        pending_kind,
        sub_count,
    ) = r

    try:
        payload = json.loads(payload_raw) if payload_raw else {}
    except Exception:
        payload = {}

    branch = payload.get("branch") or ""
    worktree_path = payload.get("worktreePath") or ""
    settled_override = payload.get("settledOverride")
    settled_at = payload.get("settledAt")
    unsettled_at = payload.get("unsettledAt")
    snoozed_until = payload.get("snoozedUntil")
    pinned_at = payload.get("pinnedAt")
    last_visited_at = payload.get("lastVisitedAt")

    is_pending = pending_count > 0
    is_working = (
        run_status in ("running", "queued", "starting", "preparing", "waiting")
        or sub_count > 0
    ) and not is_pending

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

    pull_requests = payload.get("pullRequests") or []
    branch_pr = payload.get("branchPullRequest") or {}
    linked_pr = payload.get("linkedPullRequest") or {}

    primary_pr = None
    if isinstance(pull_requests, list) and pull_requests:
        target_num = branch_pr.get("number") if isinstance(branch_pr, dict) else None
        chosen = next((p for p in pull_requests if isinstance(p, dict) and p.get("number") == target_num), None) or pull_requests[0]
        if isinstance(chosen, dict) and chosen.get("number"):
            snap = chosen.get("snapshot") if isinstance(chosen.get("snapshot"), dict) else {}
            primary_pr = {
                "number": chosen.get("number"),
                "url": chosen.get("url") or "",
                "repository": chosen.get("repository") or "",
                "state": snap.get("state") or "open",
                "isDraft": bool(snap.get("isDraft")),
                "checksState": snap.get("checksState") or "",
                "reviewDecision": snap.get("reviewDecision") or "",
                "title": snap.get("title") or "",
                "additions": snap.get("additions"),
                "deletions": snap.get("deletions"),
                "changedFiles": snap.get("changedFiles"),
            }
    elif isinstance(branch_pr, dict) and branch_pr.get("number"):
        primary_pr = {
            "number": branch_pr.get("number"),
            "url": branch_pr.get("url") or "",
            "repository": branch_pr.get("repository") or "",
            "state": "open",
            "isDraft": False,
            "checksState": "",
            "reviewDecision": "",
            "title": "",
        }
    elif isinstance(linked_pr, dict) and linked_pr.get("number"):
        primary_pr = {
            "number": linked_pr.get("number"),
            "url": linked_pr.get("url") or "",
            "repository": linked_pr.get("repository") or "",
            "state": "open",
            "isDraft": False,
            "checksState": "",
            "reviewDecision": "",
            "title": "",
        }

    repository = (
        (branch_pr.get("repository") if isinstance(branch_pr, dict) else None)
        or (primary_pr.get("repository") if primary_pr else None)
        or ""
    )
    model_sel = payload.get("modelSelection") if isinstance(payload.get("modelSelection"), dict) else {}

    item = {
        "id": thread_id,
        "title": title or "Untitled thread",
        "provider": run_provider or run_instance_id or thread_instance_id or default_provider or "",
        "model": model_sel.get("model") or "",
        "runtimeMode": runtime_mode or "",
        "interactionMode": interaction_mode or "",
        "updatedAt": (run_requested_at if is_working and run_requested_at else updated_at) or "",
        "branch": branch,
        "isWorktree": bool(worktree_path),
        "folder": worktree_path or workspace_root or "",
        "workspaceRoot": workspace_root or "",
        "project": project_title or "",
        "repository": repository,
        "pr": primary_pr,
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
