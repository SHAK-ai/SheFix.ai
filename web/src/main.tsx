import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Step = { title: string; explanation: string; command?: string; risky?: boolean };
type Result = { summary: string; answer: string; steps: Step[]; trace: string[] };
function App() {
  const [question, setQuestion] = useState('');
  const [command, setCommand] = useState('');
  const [output, setOutput] = useState('');
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const threadId = sessionStorage.getItem('shefix.thread') ?? crypto.randomUUID();
      sessionStorage.setItem('shefix.thread', threadId);
      const apiBase = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? window.location.origin : 'http://localhost:8000');
      const response = await fetch(`${apiBase}/api/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ thread_id: threadId, message: question || 'Explain this failed terminal command simply.', command, output, shell: 'PowerShell', os: navigator.platform }),
      });
      if (!response.ok) throw new Error((await response.json()).detail ?? `Request failed (${response.status})`);
      setResult(await response.json());
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not reach SheFix backend.'); }
    finally { setBusy(false); }
  }
  return <main><header><div className="brand">SheFix<span>.ai</span></div><small>by SHAK · terminal help without the drama</small></header>
    <section className="intro"><h1>Understand the error. Fix it one small step at a time.</h1><p>Paste a failed command and its output. SheFix explains it for beginners and shows which agent is working.</p></section>
    <form onSubmit={submit}><label>Your question<input value={question} onChange={e=>setQuestion(e.target.value)} placeholder="What does this error mean?" /></label><label>Failed terminal command<input value={command} onChange={e=>setCommand(e.target.value)} placeholder="e.g. npm run build" /></label><label>Terminal error output<textarea value={output} onChange={e=>setOutput(e.target.value)} rows={6} placeholder="Paste the error text (remove secrets first)" /></label><button disabled={busy || (!question && !command && !output)}>{busy?'Working…':'Explain this error'}</button></form>
    {error&&<p className="error">{error}</p>}{result&&<article><small>AGENT FLOW · {result.trace.join(' → ')}</small><h2>{result.summary}</h2><p>{result.answer}</p><ol>{result.steps.map((step,i)=><li key={i}><b>{step.title}</b><p>{step.explanation}</p>{step.command&&<pre>{step.command}</pre>}</li>)}</ol></article>}
    <footer>SHAK · SheFix.ai · Your terminal text is processed to answer this request. Remove credentials before pasting.</footer></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
