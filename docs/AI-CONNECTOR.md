# GNEZDO AI connector (MCP)

An AI assistant, in the cloud or a model on your own server, can work with GNEZDO through the
**Model Context Protocol** (MCP). It can **look** at parts, projects, jobs, nests, stock and remnants,
and **prepare** jobs: make a job, add parts and stock, start a Fast or Thorough nest. Processing (cut
paths), post processing and NC programs are not offered: they stay with people. A job open in GNEZDO
on someone's screen is never changed.

Server build only (the desktop build has no users and no keys).

## Switching it on (an admin)

Settings → Administration → **AI connector**. Off until an admin switches it on. Two kinds of keys,
each switched on by itself:

| Kind | Made by | Works with the rights of | Saved as |
|---|---|---|---|
| **Users' own keys** | each user, Settings → Personal → AI connector | that user: looks and prepares | the user's name |
| **Keys for apps** | an admin, Settings → Administration → AI connector | the key: *look* only, or *look and prepare* | `AI: <key name>` |

A key is shown once when it is made; GNEZDO keeps only its SHA-256. Removing a key, or switching its
kind off, stops it at once. A user's key stops when the user is removed.

## Connecting an AI app

The server is an MCP server of the kind **Streamable HTTP** (JSON answers; no event stream):

```
https://<your GNEZDO server>/api/mcp
Authorization: Bearer gzai_…
```

`X-Api-Key: gzai_…` works too. An app that can only be given an address: `…/api/mcp?key=gzai_…`
(the key is then part of the address: use it over HTTPS only. GNEZDO's own log leaves it out; a proxy in front of GNEZDO may write addresses to its log).

- **A model on your network** (for example on the GNEZDO server's own graphics card): give its MCP
  client the address and the key.
- **An AI in the cloud** reaches GNEZDO only if the server can be reached from the internet over HTTPS
  (a reverse proxy or tunnel with a proper certificate). Think about what that exposes before you do it;
  a key that may only look is the safer start.

## The tools

| Tool | Does | Needs |
|---|---|---|
| `gnezdo_overview` | machines, materials and thicknesses of the parts, how many parts, projects and jobs | look |
| `search_parts` | parts by name / description, project, material, thickness | look |
| `get_part` | one part: size, area, holes, engraving, rotations, the jobs it is in | look |
| `search_projects` | projects (order numbers) with customer, parts and jobs | look |
| `project_status` | every part of a project: imported, in a job, nested, sent to a machine, cut (as the status API) | look |
| `search_jobs` | saved jobs by name, machine, status (draft, nested, cut) | look |
| `get_job` | a job's parts (qty, nested), stock, solutions (sheets, material use), sheets sent and cut, open now or not | look |
| `list_remnants` | remnants with size, pieces left and the jobs they are reserved in | look |
| `nest_status` | a nest started with `start_nest` | look |
| `create_job` | a new job with parts and optional stock; no name: the machine's next number (0001, 0002 …) | prepare |
| `add_parts_to_job` | parts added to a job (pieces added up); its solutions are marked out of date | prepare |
| `add_stock_to_job` | stock sheets added, with the machine's gaps for that material and thickness | prepare |
| `start_nest` | Fast or Thorough nest on the server; when done it is saved into the job as a new solution | prepare |

Nesting works as in the job tab: the job's stock (none: one unlimited sheet per material and thickness
of the parts, Settings → Stock size), the shared nesting rules, the machine's 0,0 corner. The new
solution is shown when the job had none shown; otherwise a person picks it in GNEZDO. If the job is
opened in GNEZDO while the nest runs, the result is not saved over it (`nest_status` says so).

## Protocol notes

- `initialize` (protocol versions 2025-06-18, 2025-03-26 and 2024-11-05), `ping`, `tools/list`,
  `tools/call`. Notifications are accepted (202). `GET` gives 405 (no event stream).
- A tool's answer is one text item holding JSON; a tool error (bad input, not allowed now) comes back
  with `isError: true` and a message the AI can read. A preparing tool asked for with a key that may only
  look is such an error ("This key may only look …"); only a name that is no tool at all is a JSON-RPC
  error (`-32602`).
- Arguments are checked: an argument the tool does not have (`"query"` for `"text"`), a number given as
  something else (`"thicknessMm": "five"`), `true` / `false` given as something else, a `limit` under 1,
  or a `status` that is not `cut`, `nested` or `draft` is a tool error naming what is wrong, never quietly
  left out (which would answer with everything). Numbers may come as text (`"2,5"`); a `limit` over 200 is 200.
- Limits: at most 100 000 pieces of a part in a job (`qty`, `qtyMax`, and the same part given twice added
  up), 10 000 stock sheets of a size, sheets up to 20 000 mm.
- Each call is checked on its own (no session).
