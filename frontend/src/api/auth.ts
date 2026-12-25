// Sign-in (server build): who is signed in, users (admin: Settings -> Administration), one's own password.
// The demo and the desktop build have no sign-in: the state says not required.
import { demoMode } from "./api";
import { diagHeaders } from "../job/diag";

export interface Me { id: number; name: string; isAdmin: boolean; hasPassword: boolean }
export interface UserRow extends Me { createdAt: string; lastSignInAt: string | null }
/** A key of the status API (another app reads GNEZDO's status with it); the key itself is shown once. */
/** markCut: the app may also mark sheets as cut (nothing else can be changed with a key) */
export interface ApiKeyRow { id: number; name: string; prefix: string; markCut?: boolean; createdAt: string; createdBy: string; lastUsedAt: string | null }
/** The AI connector (MCP): who may make keys (Settings → Administration). */
export interface AiSettings { userKeys: boolean; appKeys: boolean; path: string }
/** An AI key: a user's own (the AI is that user) or an app's (made by an admin, look only or look and prepare). */
export interface AiKeyRow { id: string; name: string; prefix: string; owner: string; app: boolean; prepare: boolean; createdAt: string; createdBy: string; lastUsedAt: string | null }
/** Settings -> Administration -> Maintenance: a saved job as the list shows it. */
export interface AdminJobRow { id: string; name: string; machine: string; status: string; sheetCount: number; createdAt: string; modifiedAt: string;
  modifiedBy: string; cutAt: string | null; openBy: string | null;
  /** its parts' materials and thicknesses ("S235 4 mm") */
  materials?: string[] }
export interface BackupRow { name: string; sizeMb: number; at: string }
export interface JobMoveResult { moved: string[]; clash: string[]; open: { name: string; by: string }[] }
/** What a move said, in a line. */
export const moveText = (r: JobMoveResult) => `${r.moved.length} ${r.moved.length === 1 ? "job" : "jobs"} moved`
  + (r.clash.length ? `; not moved, that machine has a job of the same name: ${r.clash.join(", ")} (rename or delete one first)` : "")
  + (r.open.length ? `; not moved, open on a computer: ${r.open.map((o) => o.name).join(", ")}` : "");
export interface JobDeleteResult { deleted: string[]; open: { name: string; by: string }[]; notFound: number }
export interface AuthState {
  required: boolean; user: Me | null;
  /** The user a new database starts with (Admin, no password) is still there: the sign-in page says so. */
  defaultAdmin?: boolean;
  /** The server has no database yet: "Set up the database" comes first. */
  dbSetup?: boolean;
}

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, credentials: "same-origin",
    headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...diagHeaders() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    let m = "";
    try { const j = await res.json(); m = j.message ?? Object.values(j.errors ?? {}).flat().join(" "); } catch { /* not JSON */ }
    throw new Error(m || (res.status === 403 ? "Only an admin can do that." : `${res.status} ${res.statusText}`));
  }
  return (await res.json()) as T;
}

export const auth = {
  state: async (): Promise<AuthState> => {
    if (demoMode) return { required: false, user: null };
    try {
      const h = (await (await fetch("/api/health", { headers: { Accept: "application/json" } })).json()) as { setup?: boolean };
      if (h.setup) return { required: true, user: null, dbSetup: true };
    } catch { /* answered below */ }
    try { return await call<AuthState>("/api/auth/state"); }
    catch { return { required: false, user: null }; }   // an older server without sign-in
  },
  signIn: (name: string, password: string) => call<Me>("/api/auth/signin", "POST", { name, password: password || null }),
  signOut: () => call<void>("/api/auth/signout", "POST"),
  changePassword: (current: string, password: string) => call<Me>("/api/auth/password", "POST", { current: current || null, password: password || null }),
  users: () => call<UserRow[]>("/api/users"),
  addUser: (name: string, password: string, isAdmin: boolean) => call<UserRow>("/api/users", "POST", { name, password: password || null, isAdmin }),
  updateUser: (id: number, patch: { name?: string; password?: string; clearPassword?: boolean; isAdmin?: boolean }) => call<UserRow>(`/api/users/${id}`, "PUT", patch),
  removeUser: (id: number) => call<void>(`/api/users/${id}`, "DELETE"),
  apiKeys: () => call<ApiKeyRow[]>("/api/apikeys"),
  aiSettings: () => call<AiSettings>("/api/ai/settings"),
  saveAiSettings: (s: { userKeys: boolean; appKeys: boolean }) => call<AiSettings>("/api/ai/settings", "PUT", s),
  aiKeys: () => call<AiKeyRow[]>("/api/ai/keys"),
  addAiKey: (name: string, app = false, prepare = true) => call<{ key: string; info: AiKeyRow }>("/api/ai/keys", "POST", { name, app, prepare }),
  removeAiKey: (id: string) => call<void>(`/api/ai/keys/${encodeURIComponent(id)}`, "DELETE"),
  adminJobs: () => call<AdminJobRow[]>("/api/admin/jobs"),
  backups: () => call<{ folder: string; files: BackupRow[] }>("/api/admin/backups"),
  backupNow: () => call<{ name: string; sizeMb: number }>("/api/admin/backups", "POST", {}),
  deleteJobs: (ids: string[]) => call<JobDeleteResult>("/api/admin/jobs/delete", "POST", { ids }),
  /** Maintenance → Archive NC programs: the jobs whose programs (sent from .. to) are still in an NC folder */
  ncArchiveList: (from: string, to: string, machine: string) =>
    call<NcArchiveRow[]>(`/api/admin/nc-archive?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&machine=${encodeURIComponent(machine)}`),
  ncArchive: (from: string, to: string, machine: string, jobs: number[]) =>
    call<{ moved: number; failed: number }>("/api/admin/nc-archive", "POST", { from, to, machine: machine || null, jobs }),
  /** Maintenance → Delete archived NC programs: the archive months before a month (yyyy-MM) */
  ncArchiveOld: (before: string, machine: string) =>
    call<NcArchiveMonth[]>(`/api/admin/nc-archive/old?before=${encodeURIComponent(before)}&machine=${encodeURIComponent(machine)}`),
  ncArchiveDelete: (before: string, machine: string) =>
    call<{ files: number; failed: number }>("/api/admin/nc-archive/delete", "POST", { before, machine: machine || null }),
  /** saved jobs per machine id ("": the default machine) */
  machineJobs: () => call<{ machine: string; count: number }[]>("/api/admin/machine-jobs"),
  /** a machine's jobs to another (not one open on a computer, nor a name the other has already) */
  moveJobs: (from: string, to: string) => call<JobMoveResult>("/api/admin/jobs/move", "POST", { from, to }),
  addApiKey: (name: string, markCut = false) => call<{ key: string; info: ApiKeyRow }>("/api/apikeys", "POST", { name, markCut }),
  removeApiKey: (id: number) => call<void>(`/api/apikeys/${id}`, "DELETE"),
};

/** A call came back "sign in first" (the sign-in ended): the app shows the sign-in page. */
export const SIGN_IN_NEEDED = "gnezdo:signin-needed";
export const signInNeeded = () => window.dispatchEvent(new Event(SIGN_IN_NEEDED));

/** A job whose NC programs (sent in the time asked) are still in its machine's NC folder. */
export interface NcArchiveRow { jobId: number; job: string; machine: string; machineName: string; sentAt: string; programs: number }
/** A month of a machine's NC archive (archive/yyyy-MM). */
export interface NcArchiveMonth { machine: string; machineName: string; month: string; files: number; sizeMb: number }
