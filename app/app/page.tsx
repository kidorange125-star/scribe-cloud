"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface NoteRow {
  id: string;
  title: string;
  bytes: number;
  deleted: boolean;
  updatedAt: number;
}

interface Account {
  email: string;
  tier: "free" | "plus";
  storage: { usedBytes: number; limitBytes: number };
}

type Save = "idle" | "unsent" | "saving" | "saved" | "error";

const KEY = "scribe.token";

export default function AccessAnywhere() {
  const [token, setToken] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [requiresPlus, setRequiresPlus] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);

  const [rows, setRows] = useState<NoteRow[] | null>(null);
  const [open, setOpen] = useState<NoteRow | null>(null);
  const [text, setText] = useState("");
  const [base, setBase] = useState(0);
  const [save, setSave] = useState<Save>("idle");
  const [conflict, setConflict] = useState<{ text: string; updatedAt: number } | null>(null);
  const [error, setError] = useState("");

  const timer = useRef<number | null>(null);

  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await fetch(path, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...((init.headers as Record<string, string>) ?? {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      return { res, data } as { res: Response; data: Record<string, unknown> };
    },
    [token]
  );

  useEffect(() => {
    setToken(localStorage.getItem(KEY));
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => setRequiresPlus(Boolean(c.requiresPlus)))
      .catch(() => {})
      .finally(() => setBooted(true));
  }, []);

  const loadList = useCallback(async () => {
    const { res, data } = await api("/api/notes");
    if (!res.ok) {
      setError(String(data.error ?? "Could not load your notes."));
      setRows([]);
      return;
    }
    setRows((data.notes as NoteRow[]).filter((n) => !n.deleted));
  }, [api]);

  useEffect(() => {
    if (!token) return;
    (async () => {
      const { res, data } = await api("/api/account");
      if (!res.ok) {
        localStorage.removeItem(KEY);
        setToken(null);
        return;
      }
      setAccount(data as unknown as Account);
      await loadList();
    })();
  }, [token, api, loadList]);

  /** Debounced autosave. The version we last saw is sent as baseUpdatedAt, so a
   *  change made elsewhere comes back as a conflict instead of being overwritten. */
  const queueSave = useCallback(
    (next: string) => {
      setText(next);
      setSave("unsent");
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(async () => {
        if (!open) return;
        setSave("saving");
        const { res, data } = await api(`/api/notes/${open.id}`, {
          method: "PUT",
          body: JSON.stringify({ title: open.title, text: next, baseUpdatedAt: base }),
        });
        if (res.status === 409) {
          const server = data.server as { text: string; updatedAt: number };
          setConflict(server);
          setSave("error");
          return;
        }
        if (!res.ok) {
          setError(String(data.error ?? `Save failed (${res.status}).`));
          setSave("error");
          return;
        }
        setBase(Number(data.updatedAt));
        setSave("saved");
      }, 1200);
    },
    [api, open, base]
  );

  async function openNote(row: NoteRow) {
    setError("");
    setConflict(null);
    const { res, data } = await api(`/api/notes/${row.id}`);
    if (!res.ok) {
      setError(String(data.error ?? "Could not open that note."));
      return;
    }
    setOpen(row);
    setText(String(data.text ?? ""));
    setBase(Number(data.updatedAt));
    setSave("idle");
  }

  async function newNote() {
    const id = crypto.randomUUID();
    const { res, data } = await api(`/api/notes/${id}`, {
      method: "PUT",
      body: JSON.stringify({ title: "untitled", text: "", baseUpdatedAt: 0 }),
    });
    if (!res.ok) {
      setError(String(data.error ?? "Could not create a note."));
      return;
    }
    const row: NoteRow = {
      id,
      title: "untitled",
      bytes: 0,
      deleted: false,
      updatedAt: Number(data.updatedAt),
    };
    setOpen(row);
    setText("");
    setBase(Number(data.updatedAt));
    setSave("saved");
  }

  /* ------------------------------------------------------------------ views */

  if (!booted) return <main className="auth"><p className="msg">Loading...</p></main>;

  if (!token) {
    return <SignIn onToken={(t) => { localStorage.setItem(KEY, t); setToken(t); }} />;
  }

  if (requiresPlus && account && account.tier !== "plus") {
    return (
      <main className="auth">
        <div className="mark">Scribe</div>
        <h1 style={{ fontSize: 22 }}>Access anywhere is part of Plus</h1>
        <p className="msg">
          Signed in as {account.email}. Your notes are safe and syncing — this web view
          is the part that needs Plus on this server.
        </p>
        <p className="msg">
          Have a code? Redeem it here — or in the desktop app under Settings → Account.
        </p>
        <Redeem
          api={api}
          onDone={async () => {
            const { data } = await api("/api/account");
            setAccount(data as unknown as Account);
            await loadList();
          }}
        />
        <p className="msg">
          You can also run this same web app yourself, where there is no tier check at
          all: it is in the <code>scribe-cloud</code> repo, and{" "}
          <code>WEB_ACCESS_REQUIRES_PLUS</code> is simply left unset.
        </p>
        <div className="row">
          <a className="btn" href="/">Back</a>
          <button
            className="btn"
            onClick={() => {
              localStorage.removeItem(KEY);
              setToken(null);
            }}
          >
            Sign out
          </button>
        </div>
      </main>
    );
  }

  if (open) {
    return (
      <div className="app">
        <div className="bar">
          <button className="tap" onClick={() => { setOpen(null); setConflict(null); void loadList(); }}>
            Back
          </button>
          <input
            className="title-input"
            value={open.title}
            aria-label="Note title"
            onChange={(e) => setOpen({ ...open, title: e.target.value })}
            onBlur={async () => {
              const { res, data } = await api(`/api/notes/${open.id}`, {
                method: "PUT",
                body: JSON.stringify({ title: open.title, text, baseUpdatedAt: base }),
              });
              if (res.ok) setBase(Number(data.updatedAt));
            }}
          />
        </div>

        <textarea
          className="editor"
          value={text}
          spellCheck={false}
          onChange={(e) => queueSave(e.target.value)}
          placeholder="Start typing"
        />

        {conflict && (
          <div className="conflict">
            This note changed somewhere else while you were editing. Nothing has been
            overwritten — choose which version to keep.
            <div className="row">
              <button
                className="tap"
                onClick={async () => {
                  if (!open) return;
                  const { res, data } = await api(`/api/notes/${open.id}`, {
                    method: "PUT",
                    body: JSON.stringify({
                      title: open.title,
                      text,
                      baseUpdatedAt: conflict.updatedAt,
                    }),
                  });
                  if (res.ok) {
                    setBase(Number(data.updatedAt));
                    setConflict(null);
                    setSave("saved");
                  }
                }}
              >
                Keep mine
              </button>
              <button
                className="tap"
                onClick={() => {
                  setText(conflict.text);
                  setBase(conflict.updatedAt);
                  setConflict(null);
                  setSave("saved");
                }}
              >
                Use the other one
              </button>
            </div>
          </div>
        )}

        <div className="status" data-state={save}>
          {save === "saved" && "saved"}
          {save === "saving" && "saving..."}
          {save === "unsent" && "unsaved"}
          {save === "error" && (error || "not saved")}
          {save === "idle" && `${text.length} characters`}
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="bar">
        <span className="title">{account ? account.email : "Your notes"}</span>
        <button className="tap" onClick={() => void newNote()}>New</button>
        <button
          className="tap"
          onClick={() => {
            localStorage.removeItem(KEY);
            setToken(null);
            setRows(null);
          }}
        >
          Sign out
        </button>
      </div>

      <div className="list">
        {rows === null && <p className="msg" style={{ padding: 16 }}>Loading...</p>}
        {rows?.length === 0 && (
          <p className="msg" style={{ padding: 16 }}>
            {error || "No synced notes yet. Turn sync on in the desktop app, or tap New."}
          </p>
        )}
        {rows?.map((r) => (
          <button key={r.id} className="note-row" onClick={() => void openNote(r)}>
            <div className="note-title">{r.title}</div>
            <div className="note-meta">
              {r.bytes} B · {new Date(r.updatedAt).toLocaleString()}
            </div>
          </button>
        ))}
      </div>

      {account && (
        <div className="status">
          {account.tier} · {Math.round(account.storage.usedBytes / 1024)} KB of{" "}
          {Math.round(account.storage.limitBytes / 1024 / 1024)} MB
        </div>
      )}
    </div>
  );
}

function Redeem({
  api,
  onDone,
}: {
  api: (p: string, i?: RequestInit) => Promise<{ res: Response; data: Record<string, unknown> }>;
  onDone: () => void;
}) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div style={{ marginTop: 16 }}>
      <div className="field">
        <label htmlFor="c">Redemption code</label>
        <input id="c" value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      <button
        className="btn primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg("");
          const { res, data } = await api("/api/codes/redeem", {
            method: "POST",
            body: JSON.stringify({ code }),
          });
          setBusy(false);
          if (!res.ok) {
            setMsg(String(data.error ?? "That code didn't work."));
            return;
          }
          setMsg(String(data.message ?? "Plus is on."));
          onDone();
        }}
      >
        Redeem
      </button>
      {msg && <p className="msg">{msg}</p>}
    </div>
  );
}

function SignIn({ onToken }: { onToken: (t: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function go(mode: "login" | "signup") {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg(data.error ?? "That didn't work.");
        return;
      }
      onToken(data.token);
    } catch {
      setMsg("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="mark">Scribe</div>
      <h1 style={{ fontSize: 24 }}>Your notes, anywhere</h1>
      <p className="msg" style={{ marginBottom: 26 }}>
        The same account as the desktop app.
      </p>

      <div className="field">
        <label htmlFor="e">Email</label>
        <input
          id="e"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="p">Password</label>
        <input
          id="p"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void go("login");
          }}
        />
      </div>

      <div className="row" style={{ marginTop: 18 }}>
        <button className="btn primary" disabled={busy} onClick={() => void go("login")}>
          Sign in
        </button>
        <button className="btn" disabled={busy} onClick={() => void go("signup")}>
          Create account
        </button>
      </div>

      {msg && <p className="msg bad">{msg}</p>}
      <p className="msg">
        <a href="/">Back to the front page</a>
      </p>
    </main>
  );
}
