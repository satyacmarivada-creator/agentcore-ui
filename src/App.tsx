import { useCallback, useEffect, useRef, useState } from 'react'

type Message =
  | { role: 'user'; text: string; photo?: string }
  | { role: 'agent'; text: string; trace: string[]; ms?: number }
  | { role: 'error'; text: string }

type Health = 'checking' | 'up' | 'down'
type Photo = { url: string; media_type: string; data: string }
type Conversation = { id: string; title: string; updated_at: string }
type Remembered = {
  profile: { name: string; email: string } | null
  habits: { bookings: number; usual_facility: string; usual_time: string; usual_party_size: number } | null
}

const EXAMPLES = [
  'What picnic pavilions do you have?',
  'Is Tennis Court 1 free tomorrow morning?',
  'Book Pavilion B next Saturday from 11 AM to 2 PM',
  'What do you remember about me?',
]

// A random id kept in this browser identifies the resident (spec 001, FR-012). No sign-in yet.
function residentId(): string {
  let id = localStorage.getItem('parks.resident')
  if (!id) {
    id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    localStorage.setItem('parks.resident', id)
  }
  return id
}
const RESIDENT = residentId()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function invoke(payload: object): Promise<any> {
  const res = await fetch('/api/invocations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resident_id: RESIDENT, ...payload }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body
}

const MAX_PHOTO_SIDE = 1024   // photos are made smaller before sending (spec 003): faster to describe on a laptop
const MAX_RECORDING_S = 60

// Shrink a chosen photo to at most MAX_PHOTO_SIDE pixels and re-encode it as JPEG.
async function shrinkPhoto(file: File): Promise<Photo> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo (JPEG, PNG or WebP).')
  if (file.size > 20 * 1024 * 1024) throw new Error('That photo is too large (over 20 MB).')
  const source = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = source
    await img.decode()
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', 0.85)
    return { url, media_type: 'image/jpeg', data: url.split(',')[1] }
  } catch {
    throw new Error('That photo could not be opened.')
  } finally {
    URL.revokeObjectURL(source)
  }
}

// Line icons drawn inline, so they look the same in every browser (no emoji font needed).
function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
const ICONS = {
  photo: 'M3 7h3l2-3h8l2 3h3v13H3z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  video: 'M3 6h12v12H3z M15 10l6-4v12l-6-4',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3',
  stop: 'M7 7h10v10H7z',
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function when(iso: string): string {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [conversationId, setConversationId] = useState<string | null>(localStorage.getItem('parks.conversation'))
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [remembered, setRemembered] = useState<Remembered>({ profile: null, habits: null })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [health, setHealth] = useState<Health>('checking')
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [recording, setRecording] = useState<number | null>(null)  // seconds recorded, or null
  const [transcribing, setTranscribing] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const online = health === 'up'

  const showError = (e: unknown) => setMessages((m) => [...m, { role: 'error', text: String((e as Error).message) }])

  const refresh = useCallback(async () => {
    const [list, memory] = await Promise.all([invoke({ action: 'list' }), invoke({ action: 'memory' })])
    setConversations(list.conversations)
    setRemembered(memory)
  }, [])

  const open = useCallback(async (id: string) => {
    const found = await invoke({ action: 'open', conversation_id: id })
    setConversationId(found.conversation_id)
    setMessages(
      found.messages.map((m: { role: string; text: string; trace: string[]; photo?: string }) =>
        m.role === 'user'
          ? { role: 'user', text: m.text, photo: m.photo }
          : { role: 'agent', text: m.text, trace: m.trace },
      ),
    )
  }, [])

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
    if (conversationId) localStorage.setItem('parks.conversation', conversationId)
    else localStorage.removeItem('parks.conversation')
  }, [conversationId])

  // When the agent comes online: load the sidebar, and reopen the conversation from before a reload.
  useEffect(() => {
    if (!online) return
    refresh().catch(() => {})
    const saved = localStorage.getItem('parks.conversation')
    if (saved) open(saved).catch(() => setConversationId(null))
  }, [online, refresh, open])

  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollIntoView,
    // and React would treat a returned value as the effect's cleanup function.
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  useEffect(() => {
    if (!menuOpen) return
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menuOpen])

  async function choosePhoto(file: File | undefined) {
    if (!file) return
    try {
      setPhoto(await shrinkPhoto(file))
    } catch (e) {
      showError(e)
    }
  }

  async function toggleMic() {
    if (recorderRef.current) {
      recorderRef.current.stop()
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      showError(new Error('Microphone not available. Allow microphone access for this site in the browser, or type instead.'))
      return
    }
    const recorder = new MediaRecorder(stream)
    const chunks: Blob[] = []
    const started = Date.now()
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000)
      setRecording(seconds)
      if (seconds >= MAX_RECORDING_S) recorder.stop()
    }, 250)
    recorder.ondataavailable = (e) => chunks.push(e.data)
    recorder.onstop = async () => {
      clearInterval(timer)
      stream.getTracks().forEach((t) => t.stop())
      recorderRef.current = null
      setRecording(null)
      setTranscribing(true)
      try {
        // The recording is sent once to be turned into text and is not kept anywhere (spec 003, FR-007).
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        const r = await invoke({ action: 'transcribe', audio: { media_type: blob.type, data: await blobToBase64(blob) } })
        if (r.text) setInput((current) => (current.trim() ? `${current.trim()} ${r.text}` : r.text))
        else showError(new Error("Nothing was heard. Try again, closer to the microphone."))
      } catch (e) {
        showError(e)
      } finally {
        setTranscribing(false)
        setTimeout(() => textRef.current?.focus(), 0)  // ready to check the words and press Enter
      }
    }
    recorderRef.current = recorder
    setRecording(0)
    recorder.start()
  }

  async function send() {
    const prompt = input.trim()
    if ((!prompt && !photo) || busy) return
    const sending = photo
    setInput('')
    setPhoto(null)
    setMessages((m) => [...m, { role: 'user', text: prompt, photo: sending?.url }])
    setBusy(true)
    const start = performance.now()
    try {
      const r = await invoke({
        prompt,
        conversation_id: conversationId,
        ...(sending && { photo: { media_type: sending.media_type, data: sending.data } }),
      })
      setConversationId(r.conversation_id)
      setMessages((m) => [...m, { role: 'agent', text: r.result.trim(), trace: r.trace ?? [], ms: performance.now() - start }])
      await refresh()
    } catch (e) {
      showError(e)
    } finally {
      setBusy(false)
    }
  }

  function newChat() {
    // The previous conversation stays in the sidebar; it is not erased.
    setConversationId(null)
    setMessages([])
  }

  async function remove(c: Conversation) {
    if (!confirm(`Delete "${c.title}"? Its messages will be erased. Bookings made in it are kept.`)) return
    try {
      await invoke({ action: 'delete', conversation_id: c.id })
      if (c.id === conversationId) newChat()
      await refresh()
    } catch (e) {
      showError(e)
    }
  }

  async function forgetMe() {
    if (!confirm('Erase your saved name, email and usual booking? Your bookings are kept.')) return
    try {
      await invoke({ action: 'forget' })
      await refresh()
    } catch (e) {
      showError(e)
    }
  }

  const { profile, habits } = remembered

  return (
    <div className="layout">
      <aside>
        <button className="new-chat" onClick={newChat} disabled={busy}>+ New chat</button>
        <h2>Conversations</h2>
        <ul className="conversations">
          {conversations.length === 0 && <li className="none">No conversations yet</li>}
          {conversations.map((c) => (
            <li key={c.id} className={c.id === conversationId ? 'active' : ''}>
              <button className="open" onClick={() => open(c.id).catch(showError)} disabled={busy} title={c.title}>
                <span className="title">{c.title}</span>
                <span className="when">{when(c.updated_at)}</span>
              </button>
              <button className="delete" onClick={() => remove(c)} disabled={busy} aria-label={`Delete ${c.title}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <p className="retention">Conversations are deleted after 30 days.</p>

        <section className="remembered">
          <h2>Remembered about you</h2>
          {!profile && !habits && (
            <p className="none">Nothing yet. After a booking, the assistant can offer to remember your name and email.</p>
          )}
          {profile && (
            <dl>
              <dt>Name</dt><dd>{profile.name}</dd>
              <dt>Email</dt><dd>{profile.email}</dd>
            </dl>
          )}
          {habits && (
            <p className="usual">
              Usual: {habits.usual_facility}, {habits.usual_time}, party of {habits.usual_party_size}
              <span className="from"> (from {habits.bookings} bookings)</span>
            </p>
          )}
          {(profile || habits) && <button className="forget" onClick={forgetMe} disabled={busy}>Forget me</button>}
        </section>
      </aside>

      <div className="app">
        <header>
          <h1>
            Parks &amp; Recreation <span className="subtitle">Reservations assistant</span>
          </h1>
          <span className={`status ${health}`}>
            {online ? 'Agent online' : health === 'down' ? 'Agent offline: start python agent.py' : 'Checking…'}
          </span>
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
              <div className="bubble">
                {m.role === 'user' && m.photo && <img className="sent-photo" src={m.photo} alt="Photo sent" />}
                {m.text}
              </div>
              {m.role === 'agent' && (
                <details className="trace">
                  <summary>
                    Trace: {m.trace.filter((s) => s.startsWith('TOOL call')).length} tool call(s)
                    {m.ms !== undefined && `, ${(m.ms / 1000).toFixed(1)}s`}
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
          {busy && (
            <div className="msg agent">
              <div className="bubble thinking">
                {messages.at(-1)?.role === 'user' && (messages.at(-1) as { photo?: string }).photo
                  ? 'Looking at the photo… (this can take a few minutes on a laptop)'
                  : 'Thinking…'}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </main>

        <footer>
          {photo && (
            <div className="attachment">
              <img src={photo.url} alt="Photo to send" />
              <button className="remove" onClick={() => setPhoto(null)} aria-label="Remove photo">×</button>
            </div>
          )}
          <div className="composer">
          <div className="plus-wrap" ref={menuRef}>
            <button
              className="icon plus"
              onClick={() => setMenuOpen((o) => !o)}
              disabled={busy || !online}
              aria-label="Add photos and more"
              aria-expanded={menuOpen}
            >
              +
            </button>
            {menuOpen && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => { setMenuOpen(false); fileRef.current?.click() }}>
                  <span className="menu-icon"><Icon d={ICONS.photo} /></span> Add photo <span className="menu-hint">Report a problem</span>
                </button>
                <button role="menuitem" disabled aria-disabled="true" title="Coming later">
                  <span className="menu-icon"><Icon d={ICONS.video} /></span> Add video <span className="menu-hint">Coming later</span>
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = '' }}
            />
          </div>
          <textarea
            ref={textRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            placeholder={
              recording !== null ? `Listening… ${recording}s (press the mic to stop)`
                : transcribing ? 'Turning your speech into text…'
                : photo ? 'Say what and where the problem is, e.g. "This bench at Pavilion B is broken".'
                : 'Type a prompt. Enter to send, Shift+Enter for a new line.'
            }
            rows={2}
            disabled={busy || !online || transcribing}
          />
          <button
            className={`icon mic ${recording !== null ? 'recording' : ''}`}
            onClick={toggleMic}
            disabled={busy || !online || transcribing}
            aria-label={recording !== null ? 'Stop recording' : 'Speak instead of typing'}
            title={recording !== null ? 'Stop recording' : 'Speak instead of typing'}
          >
            <Icon d={recording !== null ? ICONS.stop : ICONS.mic} />
          </button>
          <button onClick={send} disabled={busy || !online || (!input.trim() && !photo) || recording !== null}>Send</button>
          </div>
        </footer>
      </div>
    </div>
  )
}
