// A tiny in-memory stand-in for the parts of the GitHub API that autoswitch uses.
// Tests never touch a real account.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const sha = (s) => createHash("sha1").update(s).digest("hex");
const repos = {};
const blobs = {};
const trees = {};
const commits = {};
let count = 0;

function makeCommit(files, message, parent, before) {
  const tree = sha(JSON.stringify(files));
  trees[tree] = files;
  const id = sha(`${tree}${message}${count++}`);
  const changed = Object.keys(files).filter((k) => files[k] !== before[k]);
  commits[id] = { tree, message, parent, changed, date: new Date().toISOString() };
  return id;
}

function move(repo, id) {
  repo.head = id;
  repo.files = trees[commits[id].tree];
  repo.commits.unshift(id);
}

const files = (id) => trees[commits[id].tree];

/** Commits reachable from `head` that the default branch doesn't have, newest first, and where they split off. */
function ahead(repo, head) {
  const list = [];
  let c = head;
  while (c && !repo.commits.includes(c) && !repo.merged?.includes(c)) {
    list.push(c);
    c = commits[c].parent;
  }
  return { list, base: c };
}

const add = (repo, files, message) => move(repo, makeCommit(files, message, repo.head, repo.files));

createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    const url = new URL(req.url, "http://localhost");
    const path = decodeURIComponent(url.pathname);
    const body = raw ? JSON.parse(raw) : {};
    const send = (data, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const missing = () => send({ message: "Not Found" }, 404);

    // Helpers for the tests themselves.
    if (path === "/_state") {
      const log = (r) => r.commits.map((c) => ({ message: commits[c].message, files: commits[c].changed }));
      return send(Object.fromEntries(Object.entries(repos).map(([name, r]) => [name, { files: r.files, log: log(r) }])));
    }
    if (path === "/_fault") {
      // { repo, faults: { refInterleave, ref500, blob500 } }: the next N updates of that kind misbehave.
      //  refInterleave: another writer's commit lands first, so this branch update is refused as not a fast forward
      //  interleavePath: which file that other writer changes
      //  ref500 / blob500: GitHub answers with a server error
      repos[body.repo].faults = { ...body.faults };
      return send({});
    }
    if (path === "/_edit") {
      const r = repos[body.repo];
      // `delete: true` removes the file instead of setting its content.
      const edit = (before) => {
        const next = { ...before, [body.path]: body.content };
        if (body.delete) delete next[body.path];
        return next;
      };
      if (!body.branch) add(r, edit(r.files), body.message);
      else {
        const from = r.branches[body.branch] ?? r.head;
        r.branches[body.branch] = makeCommit(edit(files(from)), body.message, from, files(from));
      }
      return send({});
    }

    if (path === "/user") return send({ login: "tester", avatar_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", name: "Tester" });
    if (path === "/user/repos" && req.method === "GET") {
      return send(Object.keys(repos).map((n) => ({ full_name: n, html_url: `https://github.com/${n}`, private: false, permissions: { push: true } })));
    }
    if (path === "/user/repos") {
      const name = `tester/${body.name}`;
      if (repos[name]) return send({ message: "name already exists" }, 422);
      repos[name] = { files: {}, commits: [], branches: {} };
      add(repos[name], { "README.md": "new" }, "Initial commit");
      return send({ full_name: name, html_url: `https://github.com/${name}`, private: false });
    }

    const m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    const repo = m && repos[m[1]];
    if (!repo) return missing();
    const rest = m[2] ?? "";
    const info = (c) => ({ sha: c, html_url: "", commit: { message: commits[c].message, author: { name: "tester", date: commits[c].date } } });
    let x;

    if (!rest) return send({ default_branch: "main" });
    if (rest.startsWith("/contents/")) {
      const file = rest.slice("/contents/".length);
      if (!(file in repo.files)) return missing();
      return send({ content: Buffer.from(repo.files[file]).toString("base64"), sha: sha(repo.files[file]), encoding: "base64" });
    }
    if (rest.startsWith("/git/ref/heads/")) {
      const branch = rest.slice("/git/ref/heads/".length);
      const head = branch === "main" ? repo.head : repo.branches[branch];
      return head ? send({ object: { sha: head } }) : missing();
    }
    if ((x = rest.match(/^\/compare\/main\.\.\.(\w+)$/))) {
      const { list, base } = ahead(repo, x[1]);
      const before = files(base);
      const after = files(x[1]);
      const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
      return send({
        ahead_by: list.length,
        html_url: "https://github.com/compare",
        commits: [...list].reverse().map(info),
        files: changed.map((filename) => {
          const added = after[filename].split("\n").filter(Boolean);
          return { filename, status: filename in before ? "modified" : "added", additions: added.length, deletions: 0, patch: added.map((l) => `+${l}`).join("\n") };
        }),
      });
    }
    if (rest === "/merges") {
      const { list, base } = ahead(repo, body.head);
      const next = { ...repo.files };
      for (const [k, v] of Object.entries(files(body.head))) if (v !== files(base)[k]) next[k] = v;
      add(repo, next, body.commit_message);
      // A real merge commit makes the branch's commits part of the default branch.
      repo.merged = [...(repo.merged ?? []), ...list];
      return send({}, 201);
    }
    const faults = (repo.faults ??= {});
    if (rest === "/git/blobs") {
      if (faults.blob500 > 0) {
        faults.blob500--;
        return send({ message: "Server Error" }, 500);
      }
      blobs[sha(body.content)] = body.content;
      return send({ sha: sha(body.content) });
    }
    if (rest === "/git/trees") {
      const files = { ...trees[body.base_tree] };
      for (const e of body.tree) files[e.path] = blobs[e.sha];
      trees[sha(JSON.stringify(files))] = files;
      return send({ sha: sha(JSON.stringify(files)) });
    }
    if (rest.startsWith("/git/trees/")) return send({ tree: Object.keys(repo.files).map((p) => ({ path: p, type: "blob" })), truncated: false });
    if (rest === "/git/commits") return send({ sha: makeCommit(trees[body.tree], body.message, body.parents[0], repo.files), html_url: "" });
    if ((x = rest.match(/^\/git\/commits\/(\w+)/))) return send({ tree: { sha: commits[x[1]].tree } });
    if (rest.startsWith("/git/refs/")) {
      if (faults.refInterleave > 0) {
        faults.refInterleave--;
        // The other writer touches `interleavePath` if given (to clash with a reviewed file), else a file of its own.
        const path = faults.interleavePath ?? `other-writer-${repo.commits.length}.md`;
        add(repo, { ...repo.files, [path]: "from another writer\n" }, "another writer");
        return send({ message: "Update is not a fast forward" }, 422);
      }
      if (faults.ref500 > 0) {
        faults.ref500--;
        return send({ message: "Server Error" }, 500);
      }
      if (commits[body.sha].parent !== repo.head) return send({ message: "Update is not a fast forward" }, 422);
      move(repo, body.sha);
      return send({});
    }
    if (rest === "/commits") {
      const since = url.searchParams.get("since");
      return send(repo.commits.filter((c) => !since || commits[c].date >= since).map(info));
    }
    if ((x = rest.match(/^\/commits\/(\w+)/))) return send({ files: commits[x[1]].changed.map((filename) => ({ filename })), parents: commits[x[1]].parent ? [{ sha: commits[x[1]].parent }] : [] });
    return missing();
  });
}).listen(Number(process.env.FAKE_GITHUB_PORT ?? 4599));
