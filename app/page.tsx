import Link from "next/link";

const REPO = "https://github.com/kidorange125-star/scribe";
const CLOUD_REPO = "https://github.com/kidorange125-star/scribe-cloud";

export default function Landing() {
  const requiresPlus = process.env.WEB_ACCESS_REQUIRES_PLUS === "true";

  return (
    <main className="wrap">
      <div className="mark">Scribe</div>
      <h1>A notepad that never loses your text.</h1>
      <p className="lede">
        Every keystroke goes to a journal on disk before anything calls it saved. No
        onboarding, no account required, and nothing switched on that you didn&apos;t
        switch on yourself.
      </p>

      <div className="row">
        <Link className="btn primary" href="/app">
          Open your notes
        </Link>
        <a className="btn" href={REPO} target="_blank" rel="noreferrer">
          Get the desktop app
        </a>
      </div>

      <section className="block">
        <h2>Access anywhere</h2>
        <p className="body">
          Your synced notes, readable and editable from a phone. Sign in and pick up
          where the desktop app left off — same notes, same conflict rules. If a note
          changed in two places you are shown both and asked; nothing is merged behind
          your back.
        </p>
        <p className="body">
          {requiresPlus
            ? "On this server, Access anywhere is part of Plus. It is not a different program though — the whole thing is in the repo, and the section below shows how to run it yourself for nothing."
            : "This server has no tier check, so any account here can use it. That is the self-hosted default."}
        </p>
      </section>

      <section className="block" id="download">
        <h2>The desktop app</h2>
        <p className="body">
          Windows, built with Tauri. There is no signed installer yet, so you build it
          yourself — it needs{" "}
          <a href="https://rustup.rs" target="_blank" rel="noreferrer">
            Rust
          </a>{" "}
          and Node:
        </p>
        <pre>{`git clone ${REPO}.git
cd scribe
npm install
npm run tauri build`}</pre>
        <p className="body">
          The binary lands in <code>src-tauri/target/release/scribe.exe</code>. It works
          completely offline and with no account — sync, the assistant and this web view
          are all opt-in extras.
        </p>
        <div className="row" style={{ marginTop: 18 }}>
          <a className="btn" href={REPO} target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </div>
      </section>

      <section className="block">
        <h2>Run this yourself</h2>
        <p className="body">
          Access anywhere is just this Next.js app talking to the same API. Point it at
          your own Postgres and S3-compatible bucket, leave{" "}
          <code>WEB_ACCESS_REQUIRES_PLUS</code> unset, and there is no tier check at all
          — no subscription, your data on your own infrastructure.
        </p>
        <pre>{`git clone ${CLOUD_REPO}.git
cd scribe-cloud
npm install
cp .env.example .env.local     # fill it in
node scripts/migrate.mjs
npm run dev                    # http://localhost:3000/app`}</pre>
        <p className="body">
          Then point the desktop app at it: Settings → Account → Server. Or skip the
          server entirely and sync straight to a bucket you own, under Settings → Your
          own storage. The paid part is the hosting, never the software.
        </p>
        <div className="row" style={{ marginTop: 18 }}>
          <a className="btn" href={CLOUD_REPO} target="_blank" rel="noreferrer">
            Backend source on GitHub
          </a>
        </div>
      </section>
    </main>
  );
}
