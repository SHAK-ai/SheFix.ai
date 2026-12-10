import type { FixGuide, FixStep, SheFixPalSession } from '../types';
import DailyIframe, { type DailyCall } from '@daily-co/daily-js';

declare function acquireVsCodeApi(): {
  postMessage: (message: unknown) => void;
  getState: () => unknown;
  setState: (state: unknown) => void;
};

const vscode = acquireVsCodeApi();
const contentEl = document.getElementById('content');
const noticeEl = document.getElementById('shell-notice');
const statusEl = document.getElementById('fx-status');
const btnAnalyzeLast = document.getElementById('btn-analyze-last');
const btnNoticeAnalyze = document.getElementById('btn-notice-analyze');
const palEl = document.getElementById('pal');
let dailyCall: DailyCall | undefined;
let callClosing = false;
let micEnabled = false;
let cameraEnabled = false;

async function destroyDailyCall(): Promise<void> {
  const call = dailyCall;
  dailyCall = undefined;
  if (!call || call.isDestroyed()) return;
  callClosing = true;
  try { await call.leave(); } catch { /* already left */ }
  try { await call.destroy(); } catch { /* already destroyed */ }
}

function renderPalPlaceholder(message: string): void {
  if (!palEl) return;
  palEl.replaceChildren(
    createEl('div', 'fx-pal-empty', 'SHAK Pal'),
    createEl('p', 'fx-meta', message)
  );
}

function showCallNotice(message: string): void {
  const callContainer = palEl?.querySelector<HTMLElement>('.fx-daily-call');
  if (!callContainer || callContainer.querySelector('.fx-pal-call-notice')) return;
  callContainer.appendChild(createEl('div', 'fx-pal-call-notice', message));
}

async function joinWithRetry(call: DailyCall, url: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await call.join({ url });
      return;
    } catch (err) {
      lastError = err;
      if (attempt < 3) {
        setStatus(`Connecting (${attempt + 1}/3)`, 'analyzing');
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Daily call could not join.');
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function setStatus(label: string, state: 'ready' | 'analyzing' | 'solution'): void {
  if (statusEl) {
    statusEl.textContent = label;
    statusEl.className = `fx-status fx-status-${state}`;
  }
}

function createCommandBox(command: string, risky = false): HTMLElement {
  const box = createEl('div', 'fx-cmd-box');
  const code = createEl('code', 'fx-cmd-code', command);
  const copyBtn = createEl('button', undefined, 'Copy');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'copy', text: command });
    copyBtn.textContent = 'Copied';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
  });
  const runBtn = createEl('button', risky ? 'fx-run-risky' : undefined, risky ? 'Run carefully' : 'Run');
  runBtn.type = 'button';
  runBtn.addEventListener('click', () => vscode.postMessage({ type: 'runCommand', text: command }));
  box.append(code, copyBtn, runBtn);
  return box;
}

function renderSummary(guide: FixGuide): HTMLElement {
  const card = createEl('section', 'fx-summary-card');
  const eyebrow = createEl('div', 'fx-eyebrow', 'What went wrong');
  const title = createEl('h2', 'fx-summary-title', guide.summary);
  const meta = createEl(
    'div',
    'fx-meta',
    `${guide.command || 'Terminal command'}  ·  exit ${guide.exitCodeKnown === false ? 'unknown' : guide.exitCode}`
  );
  card.append(eyebrow, title, meta);
  return card;
}

function renderSteps(steps: FixStep[]): HTMLElement {
  const section = createEl('section', 'fx-steps-section');
  section.appendChild(createEl('div', 'fx-eyebrow', 'Try this simple fix'));
  const list = createEl('ol', 'fx-steps');
  steps.slice(0, 3).forEach((step, index) => {
    const item = createEl('li', step.risky ? 'fx-step fx-step-risky' : 'fx-step');
    const marker = createEl('span', 'fx-step-marker', String(index + 1));
    const body = createEl('div', 'fx-step-body');
    body.appendChild(createEl('h3', undefined, step.title));
    body.appendChild(createEl('p', undefined, step.explanation));
    if (step.risky && step.riskWarning) {
      body.appendChild(createEl('p', 'fx-risk-note', step.riskWarning));
    }
    if (step.command) body.appendChild(createCommandBox(step.command, Boolean(step.risky)));
    item.append(marker, body);
    list.appendChild(item);
  });
  section.appendChild(list);
  return section;
}

function renderGuide(guide: FixGuide): void {
  if (!contentEl) return;
  contentEl.replaceChildren(renderSummary(guide), renderSteps(guide.steps));
  setStatus('Pal is ready', 'solution');
}

function renderLoading(command: string): void {
  if (!contentEl) return;
  void destroyDailyCall();
  renderPalPlaceholder('Waiting for the live SHAK Pal.');
  contentEl.replaceChildren();
  const loading = createEl('section', 'fx-loading');
  loading.append(
    createEl('div', 'fx-eyebrow', 'SheFix.ai is looking'),
    createEl('p', undefined, `Checking ${command || 'your terminal command'}…`)
  );
  contentEl.appendChild(loading);
  setStatus('Analyzing', 'analyzing');
}

async function renderPal(session: SheFixPalSession): Promise<void> {
  if (!palEl) return;
  await destroyDailyCall();
  callClosing = false;
  palEl.replaceChildren();
  const callContainer = createEl('div', 'fx-daily-call');
  const call = DailyIframe.createFrame(callContainer, {
    iframeStyle: { width: '100%', height: '100%', border: '0' },
    showLeaveButton: false,
    showLocalVideo: true,
    showParticipantsBar: true,
    showFullscreenButton: true,
    userName: 'SheFix user',
    startAudioOff: true,
    startVideoOff: true,
  });
  dailyCall = call;
  call.on('joining-meeting', () => setStatus('Connecting', 'analyzing'));
  call.on('joined-meeting', () => setStatus('Pal live', 'solution'));
  call.on('camera-error', () => {
    setStatus('Permission needed', 'ready');
    showCallNotice('Allow microphone and camera in the call controls so you can speak with SHAK Pal.');
  });
  call.on('network-connection', () => {
    setStatus('Reconnecting', 'analyzing');
    showCallNotice('Connection interrupted. Daily is trying to reconnect the Pal.');
  });
  call.on('error', () => {
    setStatus('Call unavailable', 'ready');
    showCallNotice('The live call stopped. Run the terminal command again to retry.');
  });
  call.on('left-meeting', () => {
    if (dailyCall === call && !callClosing) {
      dailyCall = undefined;
      vscode.postMessage({ type: 'palLeft', text: session.conversationId });
    }
  });

  const stop = createEl('button', 'fx-stop-pal', 'Let me fix it');
  const controls = createEl('div', 'fx-media-controls');
  const mic = createEl('button', 'fx-media-toggle', 'Turn mic on');
  const camera = createEl('button', 'fx-media-toggle', 'Turn camera on');
  mic.type = camera.type = 'button';
  mic.addEventListener('click', async () => {
    const requested = !micEnabled;
    try { await call.setLocalAudio(requested); micEnabled = requested; mic.textContent = micEnabled ? 'Mute mic' : 'Turn mic on'; }
    catch { micEnabled = false; mic.textContent = 'Mic blocked'; showCallNotice('Microphone permission was denied. Allow it in VS Code or Windows, then try again.'); }
  });
  camera.addEventListener('click', async () => {
    const requested = !cameraEnabled;
    try { await call.setLocalVideo(requested); cameraEnabled = requested; camera.textContent = cameraEnabled ? 'Turn camera off' : 'Turn camera on'; }
    catch { cameraEnabled = false; camera.textContent = 'Camera blocked'; showCallNotice('Camera permission was denied. Allow it in VS Code or Windows, then try again.'); }
  });
  controls.append(mic, camera);
  stop.type = 'button';
  stop.addEventListener('click', () => {
    callClosing = true;
    void destroyDailyCall();
    vscode.postMessage({ type: 'stopPal', text: session.conversationId });
    stop.textContent = 'Pal paused';
  });
  stop.style.position = 'static';
  controls.append(stop);
  palEl.append(callContainer, controls);
  try {
    await joinWithRetry(call, session.conversationUrl);
  } catch {
    await destroyDailyCall();
    renderPalPlaceholder('The live Pal call could not start. Check microphone permission and try the terminal command again.');
  }
}

function renderPalUnavailable(message: string): void {
  void destroyDailyCall();
  renderPalPlaceholder(message);
}

btnAnalyzeLast?.addEventListener('click', () => vscode.postMessage({ type: 'analyzeLast' }));
btnNoticeAnalyze?.addEventListener('click', () => vscode.postMessage({ type: 'analyzeLast' }));
document.querySelectorAll<HTMLAnchorElement>('[data-url]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const url = link.dataset.url;
    if (url) vscode.postMessage({ type: 'openUrl', url });
  });
});

window.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as {
    type: string;
    guide?: FixGuide;
    session?: SheFixPalSession;
    available?: boolean;
    command?: string;
    message?: string;
  };
  if (msg.type === 'shellIntegrationStatus') {
    noticeEl?.classList.toggle('fx-hidden', Boolean(msg.available));
  } else if (msg.type === 'loading') {
    renderLoading(msg.command ?? '');
  } else if (msg.type === 'showGuide' && msg.guide) {
    renderGuide(msg.guide);
  } else if (msg.type === 'showPal' && msg.session) {
    void renderPal(msg.session);
  } else if (msg.type === 'palUnavailable') {
    renderPalUnavailable(msg.message ?? 'SHAK Pal is unavailable.');
  } else if (msg.type === 'clearPal') {
    void destroyDailyCall();
    renderPalPlaceholder('Waiting for the live SHAK Pal.');
  }
});

setStatus('Ready', 'ready');
vscode.postMessage({ type: 'ready' });
