import json
import os
import re
import sqlite3
import sys

db_path = os.path.join(
    os.environ.get("T3_USERDATA_DIR") or os.path.expanduser("~/.t3/userdata"),
    "statev2.sqlite",
)

if not os.path.exists(db_path):
    print(json.dumps({"results": []}))
    raise SystemExit(0)

query = sys.argv[1].strip() if len(sys.argv) > 1 else ""
conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=0.5)
conn.execute("PRAGMA query_only = ON")


def make_snippet(text, needle):
    clean = re.sub(r"\s+", " ", text or "").strip()
    if not clean:
        return ""
    if not needle:
        return clean[:120]
    idx = clean.lower().find(needle.lower())
    if idx < 0:
        return clean[:120]
    start = max(0, idx - 36)
    end = min(len(clean), idx + len(needle) + 84)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(clean) else ""
    return f"{prefix}{clean[start:end]}{suffix}"


if not query:
    rows = conn.execute(
        """
        SELECT
          t.thread_id,
          t.title,
          t.updated_at,
          json_extract(t.payload_json, '$.branch'),
          json_extract(t.payload_json, '$.worktreePath'),
          p.title,
          p.workspace_root
        FROM orchestration_v2_projection_threads t
        LEFT JOIN projection_projects p ON p.project_id = t.project_id
        WHERE t.deleted_at IS NULL
          AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
        ORDER BY t.updated_at DESC
        LIMIT 20
        """
    ).fetchall()
    results = [
        {
            "id": r[0],
            "title": r[1] or "Untitled thread",
            "updatedAt": r[2] or "",
            "branch": r[3] or "",
            "folder": r[4] or r[6] or "",
            "project": r[5] or "",
            "snippet": "",
        }
        for r in rows
    ]
    print(json.dumps({"results": results}))
    raise SystemExit(0)

seen = {}

# 1) Match thread titles directly.
like_pat = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
for r in conn.execute(
    """
    SELECT
      t.thread_id,
      t.title,
      t.updated_at,
      json_extract(t.payload_json, '$.branch'),
      json_extract(t.payload_json, '$.worktreePath'),
      p.title,
      p.workspace_root
    FROM orchestration_v2_projection_threads t
    LEFT JOIN projection_projects p ON p.project_id = t.project_id
    WHERE t.deleted_at IS NULL
      AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
      AND t.title LIKE ? ESCAPE '\\'
    ORDER BY t.updated_at DESC
    LIMIT 15
    """,
    (like_pat,),
):
    seen[r[0]] = {
        "id": r[0],
        "title": r[1] or "Untitled thread",
        "updatedAt": r[2] or "",
        "branch": r[3] or "",
        "folder": r[4] or r[6] or "",
        "project": r[5] or "",
        "snippet": "Title match",
    }

# 2) Search message text (FTS5 trigram requires >= 3 chars).
if len(query) >= 3:
    fts_q = '"' + query.replace('"', '""') + '"'
    msg_rows = conn.execute(
        """
        SELECT
          t.thread_id,
          t.title,
          m.updated_at,
          json_extract(t.payload_json, '$.branch'),
          json_extract(t.payload_json, '$.worktreePath'),
          p.title,
          p.workspace_root,
          COALESCE(m.search_text, json_extract(m.payload_json, '$.text'), '')
        FROM orchestration_v2_message_search s
        JOIN orchestration_v2_projection_messages m ON m.rowid = s.rowid
        JOIN orchestration_v2_projection_threads t ON t.thread_id = m.thread_id
        LEFT JOIN projection_projects p ON p.project_id = t.project_id
        WHERE orchestration_v2_message_search MATCH ?
          AND t.deleted_at IS NULL
        ORDER BY m.updated_at DESC
        LIMIT 40
        """,
        (fts_q,),
    ).fetchall()
else:
    msg_rows = conn.execute(
        """
        SELECT
          t.thread_id,
          t.title,
          m.updated_at,
          json_extract(t.payload_json, '$.branch'),
          json_extract(t.payload_json, '$.worktreePath'),
          p.title,
          p.workspace_root,
          COALESCE(m.search_text, json_extract(m.payload_json, '$.text'), '')
        FROM orchestration_v2_projection_messages m
        JOIN orchestration_v2_projection_threads t ON t.thread_id = m.thread_id
        LEFT JOIN projection_projects p ON p.project_id = t.project_id
        WHERE t.deleted_at IS NULL
          AND COALESCE(m.search_text, '') LIKE ? ESCAPE '\\'
        ORDER BY m.updated_at DESC
        LIMIT 30
        """,
        (like_pat,),
    ).fetchall()

for r in msg_rows:
    tid = r[0]
    if tid in seen:
        continue
    seen[tid] = {
        "id": tid,
        "title": r[1] or "Untitled thread",
        "updatedAt": r[2] or "",
        "branch": r[3] or "",
        "folder": r[4] or r[6] or "",
        "project": r[5] or "",
        "snippet": make_snippet(r[7], query),
    }

results = list(seen.values())[:25]
print(json.dumps({"results": results}))
