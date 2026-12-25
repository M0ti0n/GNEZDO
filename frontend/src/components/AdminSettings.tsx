import { useEffect, useMemo, useState } from "react";
import { auth, moveText, type AdminJobRow, type ApiKeyRow, type BackupRow, type JobDeleteResult, type Me, type NcArchiveMonth, type NcArchiveRow, type UserRow } from "../api/auth";
import type { MachineList } from "../job/machine";
import { dayOnly, fullDate } from "./format";
import { ConfirmDialog } from "./ConfirmDialog";
import { AiAdminSection } from "./AiSettings";

const when = (s: string | null) => (s ? fullDate(s) : "never");

// Settings -> Administration (admins of the server build): who may sign in, and the keys other apps read
// GNEZDO's status with. A new installation has one user, Admin, without a password.
/** A backup's size: "under 0.1 MB" rather than "0 MB" (sizes come in tenths of a MB). */
const mb = (n: number) => (n >= 0.1 ? `${n} MB` : "under 0.1 MB");
/** The day a time falls on here (yyyy-mm-dd, local): a job saved at 00:05 on 14 Dec is the 14th, not the 13th (UTC). */
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function AdminSettings({ me, onMe, machines }: { me: Me; onMe: (m: Me) => void; machines?: MachineList }) {
  return (
    <div className="settings-main">
      <header className="settings-head">
        <h2>Administration</h2>
        <p>Who may sign in to GNEZDO on this server, which other apps may read its status, and whether an AI may work with it. Only admins see this section.</p>
      </header>
      <UsersSection me={me} onMe={onMe} />
      <ApiKeysSection />
      <AiAdminSection />
      <BackupSection />
      <JobCleanupSection machines={machines} />
      <NcArchiveSection machines={machines} />
      <NcArchiveDeleteSection machines={machines} />
      <GoneMachineJobsSection machines={machines} />
    </div>
  );
}

const day = (s: string | null) => (s ? dayOnly(s) : "");

// Maintenance: a database backup now, kept on the server and downloadable
function BackupSection() {
  const [list, setList] = useState<{ folder: string; files: BackupRow[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const load = () => auth.backups().then(setList).catch((e) => setMsg({ bad: true, text: (e as Error).message }));
  useEffect(() => { void load(); }, []);
  const now = async () => {
    setBusy(true); setMsg(null);
    try { const r = await auth.backupNow(); setMsg({ bad: false, text: `Backup made: ${r.name} (${mb(r.sizeMb)})` }); void load(); }
    catch (e) { setMsg({ bad: true, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="rule">
      <h3>Database backup</h3>
      <p className="rule-help">A copy of the whole database (parts, jobs, remnants, settings, users), kept on the server{list ? ` in ${list.folder}` : ""}. Download one to keep it somewhere else too.</p>
      <button type="button" className="btn btn-save" disabled={busy} onClick={() => void now()}>{busy ? "Backing up…" : "Back up now"}</button>
      {msg && <p className={`tech-msg${msg.bad ? " is-bad" : ""}`} role="status">{msg.text}</p>}
      {list && list.files.length > 0 && (
        <div className="admin-table">
          <table className="users-table">
            <thead><tr><th>Backup</th><th>Size</th><th>Made</th><th /></tr></thead>
            <tbody>{list.files.map((f) => (
              <tr key={f.name}><td>{f.name}</td><td>{mb(f.sizeMb)}</td><td>{when(f.at)}</td>
                <td><a className="btn btn-plain" href={`/api/admin/backups/${encodeURIComponent(f.name)}`} download={f.name}>Download</a></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Maintenance: delete jobs (test jobs, old ones; no backup each time); a job open on a computer is left
function JobCleanupSection({ machines }: { machines?: MachineList }) {
  const [rows, setRows] = useState<AdminJobRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notCut, setNotCut] = useState(false);
  const [before, setBefore] = useState("");
  const [machineF, setMachineF] = useState("");
  const [materialF, setMaterialF] = useState("");
  const [sort, setSort] = useState<{ by: "name" | "machine" | "material" | "saved" | "cut"; desc: boolean }>({ by: "name", desc: false });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<JobDeleteResult | null>(null);
  const load = () => auth.adminJobs().then((r) => { setRows(r); setPicked((p) => new Set([...p].filter((id) => r.some((j) => j.id === id)))); })
    .catch((e) => setError((e as Error).message));
  useEffect(() => { void load(); }, []);
  // a job saved without a machine is the default machine's
  const machineName = (id: string) => machines?.list.find((m) => m.id === (id || machines.defaultId))?.name
    ?? (machines?.deleted?.find((d) => d.id === id)?.name ?? "a machine") + " (deleted)";
  // the machines and materials the jobs have, for the filters
  const machineIds = useMemo((): string[] => [...new Set<string>((rows ?? []).map((j) => j.machine))].sort((a, b) => machineName(a).localeCompare(machineName(b))), [rows, machines]);
  const materialKeys = useMemo((): string[] => [...new Set<string>((rows ?? []).flatMap((j) => j.materials ?? []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [rows]);
  const shown = useMemo(() => {
    const list = (rows ?? []).filter((j) => (!notCut || !j.cutAt) && (!before || localDay(j.modifiedAt) < before)
      && (!machineF || j.machine === machineF) && (!materialF || (j.materials ?? []).includes(materialF)));
    const key = (j: AdminJobRow): string => sort.by === "machine" ? machineName(j.machine) : sort.by === "material" ? (j.materials ?? []).join(", ")
      : sort.by === "saved" ? j.modifiedAt : sort.by === "cut" ? (j.cutAt ?? "") : j.name;
    const by = (a: AdminJobRow, b: AdminJobRow) => key(a).localeCompare(key(b), undefined, { numeric: true }) || a.name.localeCompare(b.name, undefined, { numeric: true });
    return list.sort((a, b) => (sort.desc ? -by(a, b) : by(a, b)));
  }, [rows, notCut, before, machineF, materialF, sort, machines]);
  /** a column head that sorts by it (again: the other way round) */
  const head = (by: typeof sort.by, label: string) => (
    <th aria-sort={sort.by === by ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button type="button" className="maint-sort" onClick={() => setSort((s) => ({ by, desc: s.by === by ? !s.desc : by === "saved" || by === "cut" }))}>
        {label}{sort.by === by ? (sort.desc ? " ▼" : " ▲") : ""}</button>
    </th>
  );
  const chosen = shown.filter((j) => picked.has(j.id));
  const allOn = shown.length > 0 && chosen.length === shown.length;
  const toggle = (id: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  const run = async () => {
    setAsking(false); setBusy(true); setResult(null); setError(null);
    try { setResult(await auth.deleteJobs(chosen.map((j) => j.id))); setPicked(new Set()); void load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="rule">
      <h3>Delete jobs</h3>
      <p className="rule-help">Test jobs or old ones. No backup is made each time: a deleted job can only come back from a database backup (Back up now above first, or Settings → Data → Automatic backup). A job open on a computer
        is left. The remnants a deleted job had reserved are free again. NC programs and job files in the machines&apos; folders stay: delete those there
        if a job&apos;s number should be used again.</p>
      <div className="maint-filters">
        <label className="chk"><input type="checkbox" checked={notCut} onChange={(e) => setNotCut(e.target.checked)} /> Only jobs not cut</label>
        <label className="maint-date">Last saved before <input type="date" className="field" value={before} onChange={(e) => setBefore(e.target.value)} /></label>
        {before && <button type="button" className="btn btn-plain" onClick={() => setBefore("")}>Any date</button>}
        <label className="maint-date">Machine <select className="field" value={machineF} onChange={(e) => setMachineF(e.target.value)}>
          <option value="">All machines</option>
          {machineIds.map((id) => <option key={id || "default"} value={id}>{machineName(id)}</option>)}
        </select></label>
        <label className="maint-date">Material <select className="field" value={materialF} onChange={(e) => setMaterialF(e.target.value)}>
          <option value="">All materials</option>
          {materialKeys.map((m) => <option key={m} value={m}>{m}</option>)}
        </select></label>
      </div>
      {error && <p className="tech-msg is-bad" role="alert">{error}</p>}
      {result && (
        <p className="tech-msg" role="status">
          {result.deleted.length} {result.deleted.length === 1 ? "job" : "jobs"} deleted.
          {result.open.length > 0 && <> Left, open on a computer or being cut: {result.open.map((o) => `${o.name}${o.by ? ` (${o.by})` : ""}`).join(", ")}.</>}
        </p>
      )}
      {!rows ? <p className="rule-help">Loading…</p> : (
        <div className="admin-table maint-jobs">
          <table className="users-table">
            <thead><tr>
              <th><input type="checkbox" checked={allOn} disabled={!shown.length} aria-label="All jobs shown"
                onChange={(e) => setPicked((p) => { const n = new Set(p); for (const j of shown) { if (e.target.checked) n.add(j.id); else n.delete(j.id); } return n; })} /></th>
              {head("name", "Job")}{head("machine", "Machine")}{head("material", "Material")}<th>Sheets</th>{head("cut", "Cut")}{head("saved", "Last saved")}<th>Open</th>
            </tr></thead>
            <tbody>{shown.map((j) => (
              <tr key={j.id}>
                <td><input type="checkbox" checked={picked.has(j.id)} aria-label={`Delete ${j.name}`} onChange={(e) => toggle(j.id, e.target.checked)} /></td>
                <td>{j.name}</td><td>{machineName(j.machine)}</td><td>{(j.materials ?? []).join(", ")}</td><td>{j.sheetCount || ""}</td><td>{day(j.cutAt)}</td>
                <td>{when(j.modifiedAt)}{j.modifiedBy ? `, ${j.modifiedBy}` : ""}</td><td>{j.openBy ?? ""}</td>
              </tr>
            ))}</tbody>
          </table>
          {!shown.length && <p className="rule-help">No jobs{rows.length ? " match the filters" : ""}.</p>}
        </div>
      )}
      <button type="button" className="btn btn-danger-plain" disabled={busy || !chosen.length} onClick={() => setAsking(true)}>
        {busy ? "Deleting…" : `Delete ${chosen.length} ${chosen.length === 1 ? "job" : "jobs"}`}</button>
      {asking && (
        <ConfirmDialog title={`Delete ${chosen.length} ${chosen.length === 1 ? "job" : "jobs"}?`} confirmLabel="Delete"
          onCancel={() => setAsking(false)} onConfirm={() => void run()}>
          {chosen.slice(0, 12).map((j) => j.name).join(", ")}{chosen.length > 12 ? ` and ${chosen.length - 12} more` : ""}.
          {" "}They can only come back from a database backup (Back up now first, if the last one is old).
        </ConfirmDialog>
      )}
    </section>
  );
}

function UsersSection({ me, onMe }: { me: Me; onMe: (m: Me) => void }) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [admin, setAdmin] = useState(false);
  const [pwFor, setPwFor] = useState<number | null>(null);
  const [newPw, setNewPw] = useState("");
  const [renameFor, setRenameFor] = useState<number | null>(null);
  const [newName, setNewName] = useState("");
  const [removing, setRemoving] = useState<UserRow | null>(null);
  const load = () => auth.users().then(setRows).catch((e) => setError((e as Error).message));
  useEffect(() => { void load(); }, []);
  const run = async (f: () => Promise<unknown>) => {
    setError(null);
    try { await f(); await load(); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    void run(async () => { await auth.addUser(name.trim(), password, admin); setName(""); setPassword(""); setAdmin(false); });
  };
  const patch = (u: UserRow, p: Parameters<typeof auth.updateUser>[1]) => run(async () => {
    const r = await auth.updateUser(u.id, p);
    if (u.id === me.id) onMe({ id: r.id, name: r.name, isAdmin: r.isAdmin, hasPassword: r.hasPassword });
  });
  const open = (rows ?? []).filter((u) => u.isAdmin && !u.hasPassword);
  return (
    <section className="rule">
      <h3>Users</h3>
      {open.length > 0 && (
        <p className="admin-warn" role="status">
          {open.length === 1
            ? <><b>{open[0].name}</b> is an admin with no password: anyone who opens GNEZDO can sign in as {open[0].name} and change everything here.</>
            : <><b>{open.map((u) => u.name).join(", ")}</b> are admins with no password: anyone who opens GNEZDO can sign in as one of them and change everything here.</>}
          {" "}Set a password (Password → Set).
        </p>
      )}
      <div className="admin-table">
        <table className="users-table">
          <thead><tr><th>Name</th><th>Admin</th><th>Password</th><th>Last signed in</th><th /></tr></thead>
          <tbody>
            {(rows ?? []).map((u) => (
              <tr key={u.id}>
                <td>
                  {renameFor === u.id ? (
                    <form className="users-pw" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) void patch(u, { name: newName.trim() }).then((ok) => { if (ok) setRenameFor(null); }); }}>
                      <input className="field" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus maxLength={100} aria-label={`New name for ${u.name}`} />
                      <button type="submit" className="btn btn-save" disabled={!newName.trim() || newName.trim() === u.name}>Save</button>
                      <button type="button" className="btn btn-plain" onClick={() => setRenameFor(null)}>Cancel</button>
                    </form>
                  ) : (
                    <span className="users-pw">
                      <span className="users-name">{u.name}{u.id === me.id && <small> (you)</small>}</span>
                      <button type="button" className="btn btn-plain" onClick={() => { setRenameFor(u.id); setNewName(u.name); }} title={`Rename ${u.name}`}>Rename</button>
                    </span>
                  )}
                </td>
                <td><input type="checkbox" checked={u.isAdmin} onChange={(e) => void patch(u, { isAdmin: e.target.checked })} aria-label={`${u.name} is an admin`} /></td>
                <td>
                  {pwFor === u.id ? (
                    <form className="users-pw" onSubmit={(e) => { e.preventDefault(); if (newPw) void patch(u, { password: newPw }).then((ok) => { if (ok) { setPwFor(null); setNewPw(""); } }); }}>
                      <input className="field" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoFocus placeholder="New password" autoComplete="new-password" aria-label={`New password for ${u.name}`} />
                      <button type="submit" className="btn btn-save" disabled={!newPw}>Set</button>
                      <button type="button" className="btn btn-plain" onClick={() => { setPwFor(null); setNewPw(""); }}>Cancel</button>
                    </form>
                  ) : (
                    <span className="users-pw">
                      {u.hasPassword ? "Yes" : <span className={u.isAdmin ? "admin-nopw" : undefined}>No</span>}
                      <button type="button" className="btn btn-plain" onClick={() => { setPwFor(u.id); setNewPw(""); }}>{u.hasPassword ? "Change" : "Set"}</button>
                      {u.hasPassword && <button type="button" className="btn btn-plain" onClick={() => void patch(u, { clearPassword: true })}>Remove</button>}
                    </span>
                  )}
                </td>
                <td className="users-when">{when(u.lastSignInAt)}</td>
                <td><button type="button" className="btn btn-plain users-del" disabled={u.id === me.id}
                  title={u.id === me.id ? "You cannot remove yourself" : `Remove ${u.name}: signed out, can no longer sign in`}
                  onClick={() => setRemoving(u)}>Remove</button></td>
              </tr>
            ))}
            {rows === null && !error && <tr><td colSpan={5}>Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      {error && <p className="log-msg is-bad" role="alert">{error}</p>}
      <form className="users-add" onSubmit={add}>
        <h4>Add a user</h4>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" maxLength={100} aria-label="Name of the new user" />
        <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (optional)" autoComplete="new-password" aria-label="Password of the new user" />
        <label className="chk"><input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Admin</label>
        <button type="submit" className="btn btn-save" disabled={!name.trim()}>Add</button>
      </form>
      <p className="rule-help">Without a password anyone who knows the name can sign in as that user: give admins a password. A changed name,
        password or admin right signs that user out everywhere. Only an admin can change the machines, the shared settings and this section.</p>
      {removing && (
        <ConfirmDialog title={`Remove ${removing.name}?`} confirmLabel="Remove"
          onCancel={() => setRemoving(null)} onConfirm={() => { const u = removing; setRemoving(null); void run(() => auth.removeUser(u.id)); }}>
          {removing.name} is signed out and can no longer sign in. Jobs and parts saved by {removing.name} stay as they are.
        </ConfirmDialog>
      )}
    </section>
  );
}

// Keys for other apps (a BOM app, a workflow overview) to read which parts of an order are in GNEZDO, in
// jobs, nested and sent to a machine; one made for it may also mark sheets as cut. docs/STATUS-API.md.
function ApiKeysSection() {
  const [rows, setRows] = useState<ApiKeyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [markCut, setMarkCut] = useState(false);
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<ApiKeyRow | null>(null);
  const load = () => auth.apiKeys().then(setRows).catch((e) => setError((e as Error).message));
  useEffect(() => { void load(); }, []);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const r = await auth.addApiKey(name.trim(), markCut);
      setMade({ name: r.info.name, key: r.key });
      setCopied(false);
      setName("");
      setMarkCut(false);
      await load();
    } catch (er) { setError((er as Error).message); }
  };
  const copy = async () => {
    if (!made) return;
    try { await navigator.clipboard.writeText(made.key); setCopied(true); } catch { setCopied(false); }
  };
  const base = `${window.location.origin}/api/v1`;
  return (
    <section className="rule">
      <h3>Status API keys</h3>
      <p className="rule-help">Other apps read which parts of an order are in GNEZDO, nested and sent to a machine. A key only reads, unless it is made to mark sheets as cut too, for an app the operators use at the machines.</p>
      {made && (
        <div className="apikey-made" role="status">
          <p>The key for <b>{made.name}</b>. Copy it now: GNEZDO does not keep it and cannot show it again.</p>
          <div className="apikey-row">
            <input className="field apikey-key" readOnly value={made.key} onFocus={(e) => e.target.select()} aria-label={`API key for ${made.name}`} />
            <button type="button" className="btn btn-save" onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
      <div className="admin-table">
        <table className="users-table">
          <thead><tr><th>App</th><th>May</th><th>Key starts with</th><th>Made</th><th>Last used</th><th /></tr></thead>
          <tbody>
            {(rows ?? []).map((k) => (
              <tr key={k.id}>
                <td className="users-name">{k.name}</td>
                <td>{k.markCut ? "read, mark sheets as cut" : "read"}</td>
                <td><code>{k.prefix}…</code></td>
                <td className="users-when">{when(k.createdAt)}{k.createdBy && <small> · {k.createdBy}</small>}</td>
                <td className="users-when">{when(k.lastUsedAt)}</td>
                <td><button type="button" className="btn btn-plain users-del" onClick={() => setRemoving(k)} title={`Remove: ${k.name} can no longer read the status`}>Remove</button></td>
              </tr>
            ))}
            {rows !== null && rows.length === 0 && <tr><td colSpan={6}>No keys yet.</td></tr>}
            {rows === null && !error && <tr><td colSpan={6}>Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      {error && <p className="log-msg is-bad" role="alert">{error}</p>}
      <form className="users-add" onSubmit={(e) => void add(e)}>
        <h4>Make a key</h4>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="The app that uses it, e.g. BOM app" maxLength={100} aria-label="Name of the app" />
        <label className="chk"><input type="checkbox" checked={markCut} onChange={(e) => setMarkCut(e.target.checked)} /> May mark sheets as cut</label>
        <button type="submit" className="btn btn-save" disabled={!name.trim()}>Make key</button>
      </form>
      {removing && (
        <ConfirmDialog title={`Remove the key for ${removing.name}?`} confirmLabel="Remove"
          onCancel={() => setRemoving(null)} onConfirm={() => { const k = removing; setRemoving(null); setError(null); void auth.removeApiKey(k.id).then(load).catch((e) => setError((e as Error).message)); }}>
          {removing.name} can no longer read GNEZDO's status. Make a new key to let it again.
        </ConfirmDialog>
      )}
      <div className="rule-help apikey-help">
        <p>The app sends the key in the header <code>X-Api-Key</code>.</p>
        <p><code>GET {base}/projects/26-0412</code>: every part of the project, in jobs, nested and sent to a machine.</p>
        <p><code>POST {base}/projects/26-0412/check</code> with the order's drawings
          (<code>{'{"drawings":[{"drawing":"1234-56-78","position":"P2","needed":6}]}'}</code>): each one found, or missing (never imported).</p>
        <p><code>PUT {base}/sheets/state</code> (<code>{'{"file":"0021_1.CNC","state":"cutting","by":"Operator 1"}'}</code>), only with a key that may: the sheet is being cut (locked from then on), or <code>cut</code>, as Mark sheet as cut in Job search.</p>
        <p>Part names are read as drawing_position_pieces (1234-56-78_P2_3kos). More in docs/STATUS-API.md in GNEZDO's repository.</p>
      </div>
    </section>
  );
}

// Maintenance: the jobs of machines no longer in Settings -> Machines (deleted, or deleted and added again),
// moved to a machine
function GoneMachineJobsSection({ machines }: { machines?: MachineList }) {
  const [rows, setRows] = useState<AdminJobRow[] | null>(null);
  const [to, setTo] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const load = () => auth.adminJobs().then(setRows).catch((e) => setMsg({ bad: true, text: (e as Error).message }));
  useEffect(() => { void load(); }, []);
  const groups = useMemo(() => {
    const known = new Set((machines?.list ?? []).map((m) => m.id));
    const g = new Map<string, AdminJobRow[]>();
    for (const j of rows ?? []) if (j.machine && !known.has(j.machine)) g.set(j.machine, [...(g.get(j.machine) ?? []), j]);
    return [...g.entries()];
  }, [rows, machines]);
  if (!machines) return null;
  const nameOf = (id: string) => machines.deleted?.find((d) => d.id === id)?.name;
  const move = async (from: string) => {
    try {
      const r = await auth.moveJobs(from, to[from]);
      setMsg({ bad: r.clash.length + r.open.length > 0, text: `${nameOf(from) ?? from}: ${moveText(r)}` });
      void load();
    } catch (e) { setMsg({ bad: true, text: (e as Error).message }); }
  };
  return (
    <section className="rule">
      <h3>Jobs of deleted machines</h3>
      <p className="rule-help">Saved jobs whose machine is no longer in Settings → Machines. Move them to the machine they belong to now
        (a machine deleted and added again is a new machine). A job open on a computer, or one whose name that machine already has, is not moved.</p>
      {msg && <p className={`tech-msg${msg.bad ? " is-bad" : ""}`} role="status">{msg.text}</p>}
      {rows && !groups.length && <p className="rule-help">None.</p>}
      {groups.map(([id, jobs]) => (
        <div key={id} className="maint-gone">
          <b>{nameOf(id) ?? "A deleted machine"}</b> <span className="rule-help">({id}): {jobs.length} {jobs.length === 1 ? "job" : "jobs"}: {jobs.slice(0, 8).map((j) => j.name).join(", ")}{jobs.length > 8 ? " …" : ""}</span>
          <div className="maint-filters">
            <select className="field" value={to[id] ?? ""} aria-label="Move to machine" onChange={(e) => setTo({ ...to, [id]: e.target.value })}>
              <option value="">Move to…</option>
              {machines.list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <button type="button" className="btn btn-save" disabled={!to[id]} onClick={() => void move(id)}>Move</button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** The start of a local day as a time (yyyy-mm-dd: midnight here), and of the day after. */
const dayStart = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const dayAfter = (d: string) => { const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() + 1); return t.toISOString(); };

// Maintenance: old NC programs out of the machines' NC folders (the controller's list), into "archive/<year-month>"
// of the same folder. The jobs stay as they are; Jobs → ⋯ → Download NC still finds their programs there.
function NcArchiveSection({ machines }: { machines?: MachineList }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [machine, setMachine] = useState("");
  const [rows, setRows] = useState<NcArchiveRow[] | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const key = (r: NcArchiveRow) => `${r.jobId}|${r.machine}`;
  const range = from && to && from <= to;
  const load = () => {
    if (!range) { setRows(null); return; }
    void auth.ncArchiveList(dayStart(from), dayAfter(to), machine).then((r) => { setRows(r); setOff(new Set()); }, (e) => setMsg({ ok: false, text: (e as Error).message }));
  };
  useEffect(load, [from, to, machine]);   // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = (rows ?? []).filter((r) => !off.has(key(r)));
  const programs = chosen.reduce((n, r) => n + r.programs, 0);
  const run = async () => {
    setAsking(false); setBusy(true); setMsg(null);
    try {
      const r = await auth.ncArchive(dayStart(from), dayAfter(to), machine, [...new Set<number>(chosen.map((c) => c.jobId))]);
      setMsg({ ok: !r.failed, text: `${r.moved} ${r.moved === 1 ? "program" : "programs"} archived${r.failed ? `; ${r.failed} could not be moved (open on a computer?)` : ""}.` });
      load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="rule">
      <h3>Archive NC programs</h3>
      <p className="rule-help">Old NC programs out of the machines&apos; NC folders, so the controller&apos;s list stays short: they move to
        the <b>archive</b> folder in the same NC folder, one folder per month they were sent (archive/2026-06). The jobs stay as they are;
        Jobs → ⋯ → Download NC still gets their programs. Post processing a job again makes new programs as usual.</p>
      <div className="maint-filters">
        <label className="maint-date">Sent from <input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="maint-date">to <input type="date" className="field" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="maint-date">Machine <select className="field" value={machine} onChange={(e) => setMachine(e.target.value)}>
          <option value="">All machines</option>
          {(machines?.list ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
      </div>
      {from && to && from > to && <p className="tech-msg is-bad">The first day is after the last.</p>}
      {msg && <p className={`tech-msg${msg.ok ? "" : " is-bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {!range ? <p className="rule-help">Choose the days the programs were sent.</p> : !rows ? <p className="rule-help">Loading…</p> : (
        <div className="admin-table maint-jobs">
          <table className="users-table">
            <thead><tr>
              <th><input type="checkbox" checked={rows.length > 0 && !off.size} disabled={!rows.length} aria-label="All jobs"
                onChange={(e) => setOff(e.target.checked ? new Set() : new Set(rows.map(key)))} /></th>
              <th>Job</th><th>Machine</th><th>Sent</th><th>Programs</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={key(r)}>
                <td><input type="checkbox" checked={!off.has(key(r))} aria-label={`Archive ${r.job}`}
                  onChange={(e) => setOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(key(r)); else n.add(key(r)); return n; })} /></td>
                <td>{r.job}</td><td>{r.machineName || r.machine}</td><td>{fullDate(r.sentAt)}</td><td>{r.programs}</td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <p className="rule-help">No programs sent in that time are in an NC folder.</p>}
        </div>
      )}
      <button type="button" className="btn btn-plain" disabled={busy || !programs} onClick={() => setAsking(true)}>
        {busy ? "Archiving…" : `Archive ${programs} ${programs === 1 ? "program" : "programs"}`}</button>
      {asking && (
        <ConfirmDialog title={`Archive ${programs} NC ${programs === 1 ? "program" : "programs"}?`} confirmLabel="Archive"
          onCancel={() => setAsking(false)} onConfirm={() => void run()}>
          The programs of {chosen.length} {chosen.length === 1 ? "job" : "jobs"} move to the archive folder of their NC folder; the machine no
          longer lists them. Nothing is deleted.
        </ConfirmDialog>
      )}
    </section>
  );
}

// Maintenance: the archive months before a month deleted for good (the jobs stay; post processing makes new programs)
function NcArchiveDeleteSection({ machines }: { machines?: MachineList }) {
  const [before, setBefore] = useState("");
  const [machine, setMachine] = useState("");
  const [months, setMonths] = useState<NcArchiveMonth[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => {
    if (!before) { setMonths(null); return; }
    void auth.ncArchiveOld(before, machine).then(setMonths, (e) => setMsg({ ok: false, text: (e as Error).message }));
  };
  useEffect(load, [before, machine]);   // eslint-disable-line react-hooks/exhaustive-deps
  const files = (months ?? []).reduce((n, m) => n + m.files, 0);
  const size = Math.round((months ?? []).reduce((n, m) => n + m.sizeMb, 0) * 10) / 10;
  const run = async () => {
    setAsking(false); setBusy(true); setMsg(null);
    try {
      const r = await auth.ncArchiveDelete(before, machine);
      setMsg({ ok: !r.failed, text: `${r.files} archived ${r.files === 1 ? "program" : "programs"} deleted${r.failed ? `; ${r.failed} month folders could not be deleted` : ""}.` });
      load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const label = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }); };
  return (
    <section className="rule">
      <h3>Delete archived NC programs</h3>
      <p className="rule-help">Whole months of the archive, for good. The jobs stay; Download NC then has nothing for them, and post
        processing a job again makes new programs.</p>
      <div className="maint-filters">
        <label className="maint-date">Archived months before <input type="month" className="field" value={before} onChange={(e) => setBefore(e.target.value)} /></label>
        <label className="maint-date">Machine <select className="field" value={machine} onChange={(e) => setMachine(e.target.value)}>
          <option value="">All machines</option>
          {(machines?.list ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
      </div>
      {msg && <p className={`tech-msg${msg.ok ? "" : " is-bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {before && months && (months.length
        ? <p className="rule-help">{months.map((m) => `${m.machineName || m.machine} ${label(m.month)} (${m.files})`).join(" · ")}: {files} {files === 1 ? "program" : "programs"}, {mb(size)}.</p>
        : <p className="rule-help">No archived months before {label(before)}.</p>)}
      <button type="button" className="btn btn-danger-plain" disabled={busy || !files} onClick={() => setAsking(true)}>
        {busy ? "Deleting…" : `Delete ${files} archived ${files === 1 ? "program" : "programs"}`}</button>
      {asking && (
        <ConfirmDialog title={`Delete ${files} archived NC ${files === 1 ? "program" : "programs"}?`} confirmLabel="Delete"
          onCancel={() => setAsking(false)} onConfirm={() => void run()}>
          The archive months before {label(before)} are deleted for good. The jobs stay.
        </ConfirmDialog>
      )}
    </section>
  );
}
