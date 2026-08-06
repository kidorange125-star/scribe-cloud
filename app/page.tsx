import Link from "next/link";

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
        <Link className="btn" href="#download">
          Get the desktop app
        </Link>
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
          Scribe is a Tauri app for Windows. There is no published installer yet — build
          it from the repo:
        </p>
        <pre>{`git clone <your-repo> scribe
cd scribe
npm install
npm run tauri build`}</pre>
        <p className="body">
          It works completely offline and with no account. Sync, the assistant and this
          web view are all opt-in extras.
        </p>
      </section>

      <section className="block">
        <h2>Run this yourself</h2>
        <p className="body">
          Access anywhere is just this Next.js app talking to the same API. Clone{" "}
          <code>scribe-cloud</code>, point it at your own Postgres and S3-compatible
          bucket, and leave <code>WEB_ACCESS_REQUIRES_PLUS</code> unset — no tier check,
          no subscription, your data on your own infrastructure.
        </p>
        <pre>{`npm install
node scripts/migrate.mjs
npm run dev        # http://localhost:3000/app`}</pre>
        <p className="body">
          Point the desktop app at it by changing the server field under Settings →
          Account. The paid part is the hosting, never the software.
        </p>
      </section>
    </main>
  );
}
