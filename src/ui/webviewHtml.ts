import * as crypto from 'node:crypto';
import * as vscode from 'vscode';

export function createNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function buildWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = createNonce();
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'media', 'webview.js'));
  const logoUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'shefix-icon.svg'));
  const avatarUri = 'https://avatars.githubusercontent.com/u/236862630?s=160&v=4';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: https://avatars.githubusercontent.com; frame-src https://maker.tavus.io https://*.daily.co; connect-src ${webview.cspSource} https://*.tavus.io https://*.daily.co wss://*.tavus.io wss://*.daily.co; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <title>SheFix.ai</title>
  <style>
    :root {
      --fx-border: var(--vscode-panel-border, rgba(128, 128, 128, 0.24));
      --fx-muted: var(--vscode-descriptionForeground);
      --fx-accent: var(--vscode-textLink-foreground);
      --fx-danger: var(--vscode-errorForeground, #f14c4c);
      --fx-warn: var(--vscode-editorWarning-foreground, #cca700);
      --fx-ok: var(--vscode-testing-iconPassed, #73c991);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px 14px 20px;
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background, var(--vscode-editor-background));
      font-family: var(--vscode-font-family, sans-serif);
      font-size: var(--vscode-font-size, 13px);
      line-height: 1.45;
    }
    button { font: inherit; cursor: pointer; }
    .fx-header { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding-bottom: 13px; border-bottom: 1px solid var(--fx-border); }
    .fx-brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
    .fx-logo { width: 24px; height: 24px; color: var(--fx-accent); flex: 0 0 auto; }
    .fx-title { font-size: 15px; font-weight: 650; letter-spacing: .01em; }
    .fx-tagline { font-size: 10px; color: var(--fx-muted); }
    .fx-header-actions { display: flex; align-items: center; gap: 7px; }
    .fx-status { display: inline-flex; align-items: center; gap: 5px; color: var(--fx-muted); font-size: 10px; white-space: nowrap; }
    .fx-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--fx-ok); }
    .fx-status-analyzing::before { background: var(--fx-warn); box-shadow: 0 0 0 3px color-mix(in srgb, var(--fx-warn) 16%, transparent); }
    .fx-status-solution::before { background: var(--fx-accent); }
    .fx-header button, .fx-notice button { border: 1px solid var(--fx-border); border-radius: 4px; padding: 5px 8px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); font-size: 11px; }
    .fx-notice { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 12px 0; padding: 8px 9px; border: 1px solid var(--fx-warn); border-radius: 5px; color: var(--vscode-foreground); font-size: 11px; }
    .fx-hidden { display: none; }
    main { display: flex; flex-direction: column; gap: 12px; padding-top: 13px; }
    .fx-summary-card, .fx-steps-section, .fx-loading { border: 1px solid var(--fx-border); border-radius: 7px; padding: 13px; background: var(--vscode-editor-background); }
    .fx-eyebrow { color: var(--fx-muted); font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; }
    .fx-summary-title { margin: 5px 0 7px; font-size: 15px; line-height: 1.3; }
    .fx-meta { color: var(--fx-muted); font-family: var(--vscode-editor-font-family, monospace); font-size: 10.5px; overflow-wrap: anywhere; }
    #pal { position: relative; min-height: 180px; overflow: hidden; border: 1px solid var(--fx-border); border-radius: 7px; background: #0b0d10; }
    .fx-daily-call { position: relative; width: 100%; height: 300px; background: #0b0d10; }
    .fx-media-controls { display: flex; gap: 8px; justify-content: flex-end; padding: 8px; }
    .fx-media-toggle, .fx-stop-pal { border: 0; border-radius: 4px; padding: 7px 10px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-size: 11px; }
    .fx-pal-call-notice { position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 2; padding: 7px 9px; border: 1px solid var(--fx-warn); border-radius: 4px; background: color-mix(in srgb, var(--vscode-editor-background) 92%, transparent); color: var(--vscode-foreground); font-size: 10px; }
    .fx-stop-pal { position: absolute; right: 9px; bottom: 9px; border: 0; border-radius: 4px; padding: 7px 10px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-size: 11px; }
    .fx-pal-empty { padding: 22px 13px 2px; color: var(--fx-muted); font-weight: 650; }
    .fx-pal-empty + p { padding: 0 13px 13px; }
    .fx-steps { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 0; padding: 0; list-style: none; }
    .fx-step { display: flex; gap: 9px; padding: 2px 0; }
    .fx-step-risky { color: var(--vscode-foreground); }
    .fx-step-marker { display: flex; align-items: center; justify-content: center; width: 21px; height: 21px; flex: 0 0 auto; border-radius: 50%; background: var(--vscode-button-background); color: var(--vscode-button-foreground); font-size: 11px; font-weight: 700; }
    .fx-step-body { min-width: 0; flex: 1; }
    .fx-step h3 { margin: 0 0 3px; font-size: 12.5px; }
    .fx-step p { margin: 0 0 7px; font-size: 12px; }
    .fx-risk-note { color: var(--fx-danger); font-size: 11px !important; }
    .fx-cmd-box { display: flex; align-items: center; gap: 6px; margin-top: 6px; padding: 6px 7px; border: 1px solid var(--fx-border); border-radius: 4px; background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, .12)); }
    .fx-cmd-code { min-width: 0; flex: 1; overflow-wrap: anywhere; white-space: pre-wrap; font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; }
    .fx-cmd-box button { border: 1px solid var(--fx-border); border-radius: 3px; padding: 4px 6px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); font-size: 10px; white-space: nowrap; }
    .fx-cmd-box .fx-run-risky { border-color: var(--fx-danger); color: var(--fx-danger); }
    .fx-loading { color: var(--fx-muted); }
    .fx-loading p { margin: 5px 0 0; }
    .fx-author { display: flex; align-items: center; gap: 9px; margin-top: 22px; padding-top: 13px; border-top: 1px solid var(--fx-border); }
    .fx-author img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; }
    .fx-author-name { font-size: 11px; font-weight: 650; }
    .fx-author-copy { color: var(--fx-muted); font-size: 10px; }
    .fx-author-links { display: flex; gap: 8px; margin-top: 2px; font-size: 10px; }
    .fx-author-links a { color: var(--fx-accent); text-decoration: none; }
  </style>
</head>
<body>
  <header class="fx-header">
    <div class="fx-brand">
      <img class="fx-logo" src="${logoUri.toString()}" alt="SheFix.ai" />
      <div><div class="fx-title">SheFix.ai</div><div class="fx-tagline">by SHAK · terminal help without the drama</div></div>
    </div>
    <div class="fx-header-actions"><span id="fx-status" class="fx-status">Ready</span><button id="btn-analyze-last" type="button">Analyze last</button></div>
  </header>
  <div id="shell-notice" class="fx-notice fx-hidden"><span>Terminal shell integration is unavailable.</span><button id="btn-notice-analyze" type="button">Analyze last</button></div>
  <main id="content"><section class="fx-loading"><div class="fx-eyebrow">SheFix.ai is ready</div><p>Run a terminal command. If it breaks, SHAK’s Pal will explain what happened and what to do next.</p></section></main>
  <section id="pal" aria-label="SHAK Pal"><div class="fx-pal-empty">SHAK Pal</div><p class="fx-meta">Waiting for a terminal error.</p></section>
  <footer class="fx-author">
    <img src="${avatarUri}" alt="SHAK" />
    <div><div class="fx-author-name">Built by SHAK · Syed Hashir Ali Kazmi</div><div class="fx-author-copy">Python developer and aspiring AI engineer from Pakistan.</div><div class="fx-author-links"><a href="https://www.linkedin.com/in/shak-ai/" data-url="https://www.linkedin.com/in/shak-ai/">LinkedIn</a><a href="https://github.com/SHAK-ai" data-url="https://github.com/SHAK-ai">GitHub</a></div></div>
  </footer>
  <script nonce="${nonce}" src="${scriptUri.toString()}"></script>
</body>
</html>`;
}
