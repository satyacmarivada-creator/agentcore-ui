import { useEffect, useRef, useState } from 'react'

type Message =
  | { role: 'user'; text: string }
  | { role: 'agent'; text: string; trace: string[]; ms: number }
  | { role: 'error'; text: string }

type Health = 'checking' | 'up' | 'down'

const EXAMPLES = [
  'What picnic pavilions do you have?',
  'Is Tennis Court 1 free tomorrow morning?',
  'Book Pavilion B next Saturday from 11 AM to 2 PM',
  'Show my reservations for jordan@example.com',
]

async function invoke(payload: object): Promise<{ result: string; trace?: string[] }> {
  const res = await fetch('/api/invocations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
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
      const { result, trace = [] } = await invoke({ prompt })
      setMessages((m) => [...m, { role: 'agent', text: result.trim(), trace, ms: performance.now() - start }])
    } catch (e) {
      setMessages((m) => [...m, { role: 'error', text: String((e as Error).message) }])
    } finally {
      setBusy(false)
    }
  }

  async function newChat() {
    setBusy(true)
    try {
      await invoke({ reset: true }) // the agent forgets the conversation and any unconfirmed quotes
      setMessages([])
    } catch (e) {
      setMessages((m) => [...m, { role: 'error', text: String((e as Error).message) }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header>
        <h1>
          Parks &amp; Recreation <span className="subtitle">Reservations assistant</span>
        </h1>
        <div className="header-right">
          <span className={`status ${health}`}>
            {health === 'up' ? 'Agent online' : health === 'down' ? 'Agent offline: start python agent.py' : 'Checking…'}
          </span>
          <button className="new-chat" onClick={newChat} disabled={busy || health !== 'up'}>New chat</button>
        </div>
      </header>

      <main>
        {messages.length === 0 && (
          <div className="empty">
            <p>Find a pavilion, field, court or room, check availability, and book or cancel a reservation.</p>
            <div className="examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="example" onClick={() => setInput(ex)}>{ex}</button>
              ))}
            </div>
            <p className="hint">Open the trace under each answer to see which tools the agent used.</p>
          </div>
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
