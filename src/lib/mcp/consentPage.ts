// src/lib/mcp/consentPage.ts
//
// 🔌 CONNECTEUR CLAUDE — la page « Autoriser Claude ? » (HTML autonome, sans React : elle s'ouvre dans le navigateur de
// l'appli Claude, souvent sur téléphone, sans session PushQuest). Le formulaire repart vers /api/mcp/oauth/decide avec la
// demande d'origine telle quelle : le serveur la revérifie entièrement, rien de ce qui est affiché n'est cru sur parole.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export function consentPage(o: { appName: string; redirectHost: string; query: string; error?: string }): string {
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
  label { display:block; font-weight:600; margin-bottom:6px; }
  input[type=password] { width:100%; font-size:1rem; padding:12px; border:1px solid var(--line); border-radius:10px; background:var(--bg); color:var(--ink); }
  input:focus-visible, button:focus-visible { outline:3px solid var(--accent); outline-offset:2px; }
  .row { display:flex; gap:10px; margin-top:16px; }
  button { flex:1; font-size:1rem; font-weight:600; padding:12px; border-radius:10px; border:1px solid var(--line); background:transparent; color:var(--ink); cursor:pointer; }
  button.go { background:var(--accent); color:var(--accent-ink); border-color:var(--accent); }
  .err { color:var(--err); font-weight:600; margin:0 0 12px; }
  .host { font-family: ui-monospace, Consolas, monospace; font-size:.85rem; color:var(--muted); word-break:break-all; }
</style></head>
<body><main>
  <h1>Autoriser « ${esc(o.appName)} » ?</h1>
  <p class="sub">L'application veut accéder à PushQuest en tant que <strong>créateur</strong>. Elle pourra :</p>
  <ul>
    <li>voir les joueurs et leurs dernières connexions ;</li>
    <li>lire ta boîte de vœux et les questions du conseiller ;</li>
    <li><strong>offrir de l'énergie</strong> aux joueurs.</li>
  </ul>
  ${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}
  <form method="post" action="/api/mcp/oauth/decide">
    <input type="hidden" name="q" value="${esc(o.query)}">
    <label for="pw">Mot de passe du connecteur</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" autofocus>
    <div class="row">
      <button type="submit" name="decision" value="deny">Refuser</button>
      <button type="submit" name="decision" value="allow" class="go">Autoriser</button>
    </div>
  </form>
  <p class="host">Retour vers : ${esc(o.redirectHost)}</p>
</main></body></html>`
}

export function errorPage(message: string): string {
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connecteur PushQuest</title>
<style>body{margin:0;padding:24px 16px;font:16px/1.5 system-ui,sans-serif;background:#f6f4ee;color:#241f17}@media (prefers-color-scheme:dark){body{background:#17140f;color:#f1ebdf}}</style></head>
<body><main><h1 style="font-size:1.2rem">Connexion impossible</h1><p>${esc(message)}</p></main></body></html>`
}
