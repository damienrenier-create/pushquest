// src/lib/mcp/player/consentPage.ts
//
// 🔌 CONNECTEUR DES JOUEURS — la page « Autoriser Claude ? » : pseudo + code PushQuest. HTML autonome (elle s'ouvre
// dans le navigateur de l'appli Claude, souvent sur téléphone). La demande d'origine repart telle quelle et le serveur
// la revérifie entièrement.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export function playerConsentPage(o: { appName: string; redirectHost: string; query: string; identifier?: string; error?: string; sessionNickname?: string }): string {
    return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connecteur PushQuest</title>
<style>
  :root { --bg:#f6f4ee; --card:#fffdf8; --ink:#241f17; --muted:#6b6254; --line:#e2dccd; --accent:#c9471f; --accent-ink:#fff; --err:#a3261b; }
  @media (prefers-color-scheme: dark) { :root { --bg:#17140f; --card:#211d16; --ink:#f1ebdf; --muted:#b3a993; --line:#3a3326; --accent:#e8643a; --accent-ink:#1a120c; --err:#ff8a7a; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; display:flex; justify-content:center; padding:24px 16px; }
  main { width:100%; max-width:420px; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:24px; }
  h1 { font-size:1.3rem; margin:0 0 4px; text-wrap:balance; }
  .sub { color:var(--muted); margin:0 0 16px; font-size:.95rem; }
  ul { margin:0 0 18px; padding-left:20px; } li { margin:2px 0; }
  label { display:block; font-weight:600; margin:12px 0 6px; }
  input { width:100%; font-size:1rem; padding:12px; border:1px solid var(--line); border-radius:10px; background:var(--bg); color:var(--ink); }
  input:focus-visible, button:focus-visible { outline:3px solid var(--accent); outline-offset:2px; }
  .row { display:flex; gap:10px; margin-top:18px; }
  button { flex:1; font-size:1rem; font-weight:600; padding:12px; border-radius:10px; border:1px solid var(--line); background:transparent; color:var(--ink); cursor:pointer; }
  button.go { background:var(--accent); color:var(--accent-ink); border-color:var(--accent); }
  .err { color:var(--err); font-weight:600; margin:0 0 4px; }
  .hint { color:var(--muted); font-size:.85rem; margin:6px 0 0; }
  .host { font-family: ui-monospace, Consolas, monospace; font-size:.85rem; color:var(--muted); word-break:break-all; margin-top:16px; }
</style></head>
<body><main>
  <h1>Autoriser « ${esc(o.appName)} » ?</h1>
  <p class="sub">L'application veut accéder à <strong>ton</strong> compte PushQuest. Elle pourra :</p>
  <ul>
    <li>voir ton quota du jour et tes séries des 4 derniers jours ;</li>
    <li><strong>encoder des séries</strong> pour toi (et annuler celles qu'elle vient d'encoder).</li>
  </ul>
  ${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}
  ${o.sessionNickname ? `<form method="post" action="/api/mcp/joueur/oauth/decide">
    <input type="hidden" name="q" value="${esc(o.query)}">
    <input type="hidden" name="via" value="session">
    <p>Tu es connecté à PushQuest en tant que <strong>${esc(o.sessionNickname)}</strong>.</p>
    <div class="row">
      <button type="submit" name="decision" value="deny">Refuser</button>
      <button type="submit" name="decision" value="allow" class="go">Autoriser</button>
    </div>
  </form>
  <p class="hint" style="margin-top:20px">Pas toi ? Connecte-toi plutôt avec ton pseudo et ton code :</p>` : ""}
  <form method="post" action="/api/mcp/joueur/oauth/decide">
    <input type="hidden" name="q" value="${esc(o.query)}">
    <label for="id">Pseudo ou e-mail</label>
    <input id="id" name="identifier" autocomplete="username" autocapitalize="none" value="${esc(o.identifier ?? "")}" ${o.identifier ? "" : "autofocus"}>
    <label for="code">Code PushQuest</label>
    <input id="code" name="code" type="password" autocomplete="current-password" ${o.identifier ? "autofocus" : ""}>
    <p class="hint">Le code choisi à l'inscription. Oublié ? Ouvre d'abord pushquest.vercel.app dans ce navigateur et connecte-toi au jeu, puis recommence : tu n'auras plus qu'à toucher « Autoriser ».</p>
    <div class="row">
      <button type="submit" name="decision" value="deny">Refuser</button>
      <button type="submit" name="decision" value="allow" class="go">Autoriser</button>
    </div>
  </form>
  <p class="host">Retour vers : ${esc(o.redirectHost)}</p>
</main></body></html>`
}
