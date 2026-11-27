// GitHub Issues adapter behind branch-issue's API contract: reads and explicit writes go through `gh`.
import { branchPRs, checkout, ghApi, ghCli, graph, graphPages, validNumber } from "./reads.js";

const GH_STATES = [
  { id: "OPEN", name: "Open", type: "started" },
  { id: "CLOSED", name: "Closed", type: "completed" },
];

const LIST_FIELDS = `
  id number title url state updatedAt
  milestone { title }
  labels(first: 10) { nodes { name } }
  assignees(first: 5) { nodes { login name } }
  author { login }
`;

const DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    assignableUsers(first: 50) { nodes { login name } }
    issue(number: $number) {
      id number title body url state stateReason updatedAt
      milestone { title }
      labels(first: 20) { nodes { name } }
      assignees(first: 10) { nodes { login name } }
      author { login }
      comments(first: 100) {
        nodes { id body url createdAt author { login } }
      }
      timelineItems(first: 30, itemTypes: [CONNECTED_EVENT, CROSS_REFERENCED_EVENT]) {
        nodes {
          __typename
          ... on ConnectedEvent {
            subject { __typename ... on PullRequest { number title state merged url } }
          }
          ... on CrossReferencedEvent {
            source { __typename ... on PullRequest { number title state merged url } }
          }
        }
      }
    }
  }
}`;

const SEARCH_QUERY = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 30, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        ${LIST_FIELDS}
      }
    }
  }
}`;

const REF_CACHE = new Map();

function parseRef(raw, defaultRepo) {
  const s = String(raw ?? "").trim();
  const cross = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9][0-9]*)$/.exec(s);
  if (cross) return { repository: cross[1], number: Number(cross[2]) };
  const num = /^#?([1-9][0-9]*)$/.exec(s);
  if (num && defaultRepo) return { repository: defaultRepo, number: Number(num[1]) };
  return null;
}

function refOf(request, defaultRepo) {
  if (request.issue && REF_CACHE.has(request.issue)) return REF_CACHE.get(request.issue);
  return parseRef(request.identifier, defaultRepo);
}

function personOf(node) {
  if (!node?.login) return null;
  return { id: node.login, displayName: node.name || node.login, name: node.login };
}

function linkedAttachments(timeline) {
  const seen = new Map();
  for (const item of timeline ?? []) {
    const pr = item?.subject?.__typename === "PullRequest"
      ? item.subject
      : item?.source?.__typename === "PullRequest"
        ? item.source
        : null;
    if (!pr?.url || !validNumber(pr.number) || seen.has(pr.url)) continue;
    const status = pr.merged ? "merged" : String(pr.state ?? "").toLowerCase();
    seen.set(pr.url, {
      id: pr.url,
      title: `#${pr.number} ${pr.title}`,
      url: pr.url,
      metadata: { status },
    });
  }
  return [...seen.values()];
}

function toIssue(node, repository, members = []) {
  if (!node || !validNumber(node.number)) return null;
  const assignees = (node.assignees?.nodes ?? []).map(personOf).filter(Boolean);
  const state = node.state === "CLOSED" ? GH_STATES[1] : GH_STATES[0];
  const issue = {
    id: String(node.id || `${repository}#${node.number}`),
    identifier: `#${node.number}`,
    number: node.number,
    repository,
    title: node.title ?? "",
    description: node.body ?? "",
    url: node.url || `https://github.com/${repository}/issues/${node.number}`,
    updatedAt: node.updatedAt,
    branchName: "",
    state,
    priority: 0,
    priorityLabel: "",
    assignee: assignees[0] ?? null,
    assignees,
    labels: (node.labels?.nodes ?? []).map((l) => ({ name: l.name })),
    project: node.milestone?.title ? { name: node.milestone.title } : null,
    team: { key: repository, name: repository, states: GH_STATES, members },
    attachments: linkedAttachments(node.timelineItems?.nodes),
    comments: (node.comments?.nodes ?? []).map((c) => ({
      id: String(c.id),
      body: c.body ?? "",
      url: c.url ?? "",
      createdAt: c.createdAt,
      user: personOf(c.author),
    })),
  };
  REF_CACHE.set(issue.id, { repository, number: issue.number, assignees: assignees.map((a) => a.name) });
  return issue;
}

async function fetchDetail(repository, number) {
  const [owner, name] = repository.split("/");
  const res = await ghApi([
    "graphql",
    "-f", `query=${DETAIL_QUERY}`,
    "-f", `owner=${owner}`,
    "-f", `name=${name}`,
    "-F", `number=${number}`,
  ]);
  const repoNode = res?.data?.repository;
  if (!repoNode?.issue) throw new Error(`Issue #${number} was not found in ${repository}.`);
  const members = (repoNode.assignableUsers?.nodes ?? []).map(personOf).filter(Boolean);
  return toIssue(repoNode.issue, repository, members);
}

const CLOSING_NUMBERS = `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 50, after: $endCursor) {
        nodes { number repository { nameWithOwner } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

export async function githubApi(request, sp) {
  if (request.action === "viewer") {
    const user = await ghApi(["user"]);
    return { viewer: personOf(user) ?? { id: "", displayName: "", name: "" }, teams: [] };
  }

  const ctx = await checkout(sp);
  const repository = ctx.repository;

  if (request.action === "list") {
    const parts = [`repo:${repository}`, "is:issue", "sort:updated-desc"];
    if (request.scope === "mine") parts.push("involves:@me");
    else if (request.scope === "assigned") parts.push("assignee:@me");
    if (request.state === "open" || request.state === "active") parts.push("is:open");
    else if (request.state === "closed" || request.state === "done") parts.push("is:closed");
    const rawSearch = (request.search ?? "").trim().replace(/^#([1-9][0-9]*)$/, "$1");
    if (rawSearch) parts.push(rawSearch);
    const args = ["graphql", "-f", `query=${SEARCH_QUERY}`, "-f", `q=${parts.join(" ")}`];
    if (request.cursor) args.push("-f", `after=${request.cursor}`);
    const res = await ghApi(args);
    const search = res?.data?.search;
    const items = (search?.nodes ?? []).map((n) => toIssue(n, repository)).filter(Boolean);
    return { items, cursor: search?.pageInfo?.hasNextPage ? search.pageInfo.endCursor : "" };
  }

  if (request.action === "resolve") {
    const refs = new Map();
    for (const id of request.identifiers ?? []) {
      const parsed = parseRef(id, repository);
      if (parsed) refs.set(`${parsed.repository.toLowerCase()}#${parsed.number}`, parsed);
    }
    if (request.includeBranchPRs) {
      try {
        const prs = await branchPRs(ctx);
        const closing = await Promise.all(
          prs.map(async ({ base, number }) => {
            const pages = await graph(base, CLOSING_NUMBERS, ["-F", `number=${number}`]);
            return graphPages(pages, (r) => r?.pullRequest?.closingIssuesReferences);
          }),
        );
        for (const node of closing.flat()) {
          const r = node?.repository?.nameWithOwner;
          if (r && validNumber(node.number)) refs.set(`${r.toLowerCase()}#${node.number}`, { repository: r, number: node.number });
        }
      } catch {
        // Explicit branch/config refs still resolve even if PR closing lookup fails.
      }
    }
    const fetched = await Promise.all(
      [...refs.values()].map(({ repository: r, number }) => fetchDetail(r, number).catch(() => null)),
    );
    return { items: fetched.filter(Boolean) };
  }

  if (request.action === "detail") {
    const parsed = refOf(request, repository);
    if (!parsed) throw new Error("Enter a GitHub issue number such as #123.");
    return fetchDetail(parsed.repository, parsed.number);
  }

  if (request.action === "update") {
    const parsed = refOf(request, repository);
    if (!parsed) throw new Error("Missing issue reference.");
    const repoFlag = ["--repo", parsed.repository];
    if (request.stateId === "CLOSED") await ghCli(["issue", "close", String(parsed.number), ...repoFlag]);
    else if (request.stateId === "OPEN") await ghCli(["issue", "reopen", String(parsed.number), ...repoFlag]);
    if (request.unassign || request.assignee) {
      const previous = parsed.assignees ?? [];
      const args = ["issue", "edit", String(parsed.number), ...repoFlag];
      for (const login of previous) {
        if (request.unassign || login !== request.assignee) args.push("--remove-assignee", login);
      }
      if (request.assignee && !previous.includes(request.assignee)) args.push("--add-assignee", request.assignee);
      if (args.length > 5) await ghCli(args);
    }
    const updated = await fetchDetail(parsed.repository, parsed.number);
    return { issueUpdate: { issue: updated } };
  }

  if (request.action === "comment") {
    const parsed = refOf(request, repository);
    if (!parsed) throw new Error("Missing issue reference.");
    await ghCli(["issue", "comment", String(parsed.number), "--repo", parsed.repository, "--body", request.body ?? ""]);
    return { ok: true };
  }

  throw new Error(`Unsupported GitHub issue action: ${request.action}`);
}
