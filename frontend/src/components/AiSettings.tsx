import { useEffect, useState } from "react";
import { auth, type AiKeyRow, type AiSettings } from "../api/auth";
import { fullDate } from "./format";
import { ConfirmDialog } from "./ConfirmDialog";

// The AI connector (MCP): an AI assistant or a local model works with GNEZDO through it. Settings ->
// Administration decides whose rights an AI has (users' own keys: the AI is that user; keys for apps:
// made by an admin, each look only or look and prepare); Settings -> Personal: one's own keys.

const when = (s: string | null) => (s ? fullDate(s) : "never");
const address = (path: string) => `${window.location.origin}${path}`;

/** A key just made: shown once, to copy. */
function MadeKey({ made }: { made: { name: string; key: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="apikey-made" role="status">
      <p>The key for <b>{made.name}</b>. Copy it now: GNEZDO does not keep it and cannot show it again.</p>
      <div className="apikey-row">
        <input className="field apikey-key" readOnly value={made.key} onFocus={(e) => e.target.select()} aria-label={`AI key for ${made.name}`} />
        <button type="button" className="btn btn-save" onClick={() => void navigator.clipboard.writeText(made.key).then(() => setCopied(true), () => setCopied(false))}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

/** How an AI app connects (the address, the key in a header). */
function ConnectHelp({ path }: { path: string }) {
  return (
    <div className="rule-help apikey-help">
      <p>In the AI app, add an MCP server (connector) of the kind <b>Streamable HTTP</b> at <code>{address(path)}</code>, with the key in the header
        <code> Authorization: Bearer gzai_…</code>. An app that takes only an address: <code>{address(path)}?key=gzai_…</code> (the key is then part
        of the address: keep it to HTTPS).</p>
      <p>An AI in the cloud reaches GNEZDO only if this server can be reached from the internet over HTTPS; a model on this network needs only
        the address. More in docs/AI-CONNECTOR.md in GNEZDO&apos;s repository.</p>
    </div>
  );
}

function KeyTable({ rows, admin, onRemove }: { rows: AiKeyRow[] | null; admin: boolean; onRemove: (k: AiKeyRow) => void }) {
  return (
    <div className="admin-table">
      <table className="users-table">
        <thead><tr><th>Name</th>{admin && <th>Acts as</th>}<th>May</th><th>Key starts with</th><th>Made</th><th>Last used</th><th /></tr></thead>
        <tbody>
          {(rows ?? []).map((k) => (
            <tr key={k.id}>
              <td className="users-name">{k.name}</td>
              {admin && <td>{k.app ? <i>app key</i> : k.owner || <i>no sign-in</i>}</td>}
              <td>{k.prepare ? "look and prepare" : "look"}</td>
              <td><code>{k.prefix}…</code></td>
              <td className="users-when">{when(k.createdAt)}{k.createdBy && <small> · {k.createdBy}</small>}</td>
              <td className="users-when">{when(k.lastUsedAt)}</td>
              <td><button type="button" className="btn btn-plain users-del" onClick={() => onRemove(k)} title={`Remove: ${k.name} can no longer connect`}>Remove</button></td>
            </tr>
          ))}
          {rows !== null && rows.length === 0 && <tr><td colSpan={admin ? 7 : 6}>No keys yet.</td></tr>}
          {rows === null && <tr><td colSpan={admin ? 7 : 6}>Loading…</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Settings -> Administration -> AI connector. */
export function AiAdminSection() {
  const [st, setSt] = useState<AiSettings | null>(null);
  const [rows, setRows] = useState<AiKeyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [prepare, setPrepare] = useState(false);
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [removing, setRemoving] = useState<AiKeyRow | null>(null);
  const load = () => Promise.all([auth.aiSettings().then(setSt), auth.aiKeys().then(setRows)]).catch((e) => setError((e as Error).message));
  useEffect(() => { void load(); }, []);
  const save = (patch: Partial<AiSettings>) => {
    if (!st) return;
    setError(null);
    void auth.saveAiSettings({ userKeys: patch.userKeys ?? st.userKeys, appKeys: patch.appKeys ?? st.appKeys }).then(setSt).catch((e) => setError((e as Error).message));
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const r = await auth.addAiKey(name.trim(), true, prepare);
      setMade({ name: r.info.name, key: r.key });
      setName("");
      await load();
    } catch (er) { setError((er as Error).message); }
  };
  return (
    <section className="rule">
      <h3>AI connector</h3>
      <p className="rule-help">An AI assistant or a model on your own server can work with GNEZDO (MCP). It can <b>look</b> at parts, projects, jobs, nests,
        stock and remnants, and <b>prepare</b> jobs: make a job, add parts and stock, start a Fast or Thorough nest (saved into the job as a new solution).
        Processing, post processing and NC programs stay with people. A job open on someone&apos;s screen is never changed. Off until you switch it on.</p>
      {st && (<>
        <label className="chk"><input type="checkbox" checked={st.userKeys} onChange={(e) => save({ userKeys: e.target.checked })} />
          {" "}<b>Users make their own AI key</b> (Settings → Personal): the AI works with that user&apos;s rights, and what it changes is saved under their name</label>
        <label className="chk"><input type="checkbox" checked={st.appKeys} onChange={(e) => save({ appKeys: e.target.checked })} />
          {" "}<b>Admins make keys for apps</b> (below): each key looks only, or looks and prepares; what it changes is saved as “AI: its name”</label>
      </>)}
      {made && <MadeKey made={made} />}
      <KeyTable rows={rows} admin onRemove={setRemoving} />
      {error && <p className="log-msg is-bad" role="alert">{error}</p>}
      {st?.appKeys && (
        <form className="users-add" onSubmit={(e) => void add(e)}>
          <h4>Make a key for an app</h4>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="The AI app or model, e.g. Model on the server" maxLength={100} aria-label="Name of the AI app" />
          <label className="chk"><input type="checkbox" checked={prepare} onChange={(e) => setPrepare(e.target.checked)} /> May also prepare jobs</label>
          <button type="submit" className="btn btn-save" disabled={!name.trim()}>Make key</button>
        </form>
      )}
      {st && <ConnectHelp path={st.path} />}
      {removing && (
        <ConfirmDialog title={`Remove the AI key ${removing.name}?`} confirmLabel="Remove"
          onCancel={() => setRemoving(null)} onConfirm={() => { const k = removing; setRemoving(null); setError(null); void auth.removeAiKey(k.id).then(load).catch((e) => setError((e as Error).message)); }}>
          The AI that uses it can no longer connect to GNEZDO.
        </ConfirmDialog>
      )}
    </section>
  );
}

/** Settings -> Personal -> AI connector: one's own keys (the server build, when an admin allows them). */
export function AiPersonalSection() {
  const [st, setSt] = useState<AiSettings | null | "none">(null);
  const [rows, setRows] = useState<AiKeyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [removing, setRemoving] = useState<AiKeyRow | null>(null);
  const load = () => auth.aiSettings().then((s) => { setSt(s); return auth.aiKeys().then((r) => setRows(r.filter((k) => !k.app))); }).catch(() => setSt("none"));
  useEffect(() => { void load(); }, []);
  // the desktop build and the demo have no AI connector
  if (st === null || st === "none") return null;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const r = await auth.addAiKey(name.trim());
      setMade({ name: r.info.name, key: r.key });
      setName("");
      await load();
    } catch (er) { setError((er as Error).message); }
  };
  return (
    <section className="rule ai-sec">
      <h3>AI connector</h3>
      {!st.userKeys ? (
        <p className="rule-help">An AI assistant can work with GNEZDO with your rights, once an admin lets users make their own AI key
          (Settings → Administration → AI connector).</p>
      ) : (<>
        <p className="rule-help">An AI assistant (in the cloud, or a model on your network) works with GNEZDO as you: it looks at parts, jobs and
          nests, and prepares jobs (makes them, adds parts and stock, starts a nest); what it changes is saved under your name. Make a key for each AI
          app or PC, and remove it when it is no longer used.</p>
        {made && <MadeKey made={made} />}
        <KeyTable rows={rows} admin={false} onRemove={setRemoving} />
        {error && <p className="log-msg is-bad" role="alert">{error}</p>}
        <form className="users-add" onSubmit={(e) => void add(e)}>
          <h4>Make a key</h4>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="The AI app or PC, e.g. Assistant on my laptop" maxLength={100} aria-label="Name of the AI app" />
          <button type="submit" className="btn btn-save" disabled={!name.trim()}>Make key</button>
        </form>
        <ConnectHelp path={st.path} />
      </>)}
      {removing && (
        <ConfirmDialog title={`Remove the AI key ${removing.name}?`} confirmLabel="Remove"
          onCancel={() => setRemoving(null)} onConfirm={() => { const k = removing; setRemoving(null); setError(null); void auth.removeAiKey(k.id).then(load).catch((e) => setError((e as Error).message)); }}>
          The AI that uses it can no longer connect to GNEZDO as you.
        </ConfirmDialog>
      )}
    </section>
  );
}
