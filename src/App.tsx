import { useEffect, useRef, useState } from 'react'

type Message =
  | { role: 'user'; text: string }
  | { role: 'agent'; text: string; trace: string[]; ms: number }
  | { role: 'error'; text: string }

type Health = 'checking' | 'up' | 'down'

async function invoke(prompt: string): Promise<{ result: string; trace?: string[] }> {
  const res = await fetch('/api/invocations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [health, setHealth] = useState<Health>('checking')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const check = () =>
      fetch('/api/ping')
        .then((r) => setHealth(r.ok ? 'up' : 'down'))
        .catch(() => setHealth('down'))
    check()
    const id = setInterval(check, 10000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollIntoView,
    // and React would treat a returned value as the effect's cleanup function.
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  async function send() {
    const prompt = input.trim()
    if (!prompt || busy) return
    setInput('')
    setMessages((m) => [...m, { role: 'user', text: prompt }])
    setBusy(true)
    const start = performance.now()
    try {
      const { result, trace = [] } = await invoke(prompt)
      setMessages((m) => [...m, { role: 'agent', text: result.trim(), trace, ms: performance.now() - start }])
    } catch (e) {
      setMessages((m) => [...m, { role: 'error', text: String((e as Error).message) }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header>
        <h1>AgentCore Chat</h1>
        <span className={`status ${health}`}>
          {health === 'up' ? 'Agent online' : health === 'down' ? 'Agent offline: start python agent.py' : 'Checking…'}
        </span>
      </header>

      <main>
        {messages.length === 0 && (
          <p className="empty">Ask something. Try "What is 21.5 + 20.5?" and open the trace to see the tool call.</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            <div className="bubble">{m.text}</div>
            {m.role === 'agent' && (
              <details className="trace">
                <summary>
                  Trace: {m.trace.filter((s) => s.startsWith('TOOL call')).length} tool call(s),{' '}
                  {(m.ms / 1000).toFixed(1)}s
                </summary>
                <ol>
                  {m.trace.map((s, j) => (
                    <li key={j} className={s.startsWith('TOOL') ? 'tool' : ''}>{s}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        ))}
        {busy && <div className="msg agent"><div className="bubble thinking">Thinking…</div></div>}
        <div ref={endRef} />
      </main>

      <footer>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
          placeholder="Type a prompt. Enter to send, Shift+Enter for a new line."
          rows={2}
          disabled={busy}
        />
        <button onClick={send} disabled={busy || !input.trim()}>Send</button>
      </footer>
    </div>
  )
}
