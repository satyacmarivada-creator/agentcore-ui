# Parks & Recreation Chat UI

A small React + Vite chat page for the [Parks & Recreation reservations agent](https://github.com/satyacmarivada-creator/agentcore)
built on Amazon Bedrock AgentCore. Residents type questions in plain language; under each answer, **Trace** shows every
model call and tool call the agent made.

![Demo: finding a pavilion, checking availability, and booking it](docs/demo.gif)

*A full booking against a local model. Waits for the model are fast-forwarded and marked on screen.
A full-length MP4 is in the [agent repository](https://github.com/satyacmarivada-creator/agentcore#demo).*

## Features

- Chat with the agent in the browser. Enter sends, Shift+Enter adds a new line.
- Clickable example questions on the start screen.
- Per-reply **trace**: every model call and tool call, with tool arguments, results and total time.
- **Conversation sidebar**: past conversations, newest first. Click one to reopen it with its traces, or **×** to
  delete it. **New chat** starts a new conversation and keeps the old one. The conversation you were in reopens
  after a page reload.
- **Remembered about you**: the name and email the agent saved with your permission, and your usual booking.
  **Forget me** erases them (bookings are kept).
- **+ button**: **Add photo** to report a maintenance problem (broken bench, overflowing bin, graffiti). The photo
  is made smaller in the browser (at most 1024 px), previewed in the chat box and can be removed before sending.
  Sent photos show in the conversation, also after reopening it. **Add video** is listed as coming later.
- **Microphone button**: speak instead of typing, up to 60 seconds. The agent turns the speech into text on the
  same machine (local Whisper); the words appear in the input box to check and send. The recording is not kept.
  The browser asks for microphone permission the first time.
- Your history belongs to a random resident id kept in this browser (`localStorage`); there is no sign-in yet.
- **Agent online / offline** indicator, from the agent's `/ping` health check.
- Light and dark themes, following the system setting.
- Startup and render errors are shown on the page instead of a blank screen.

![Conversation sidebar with remembered details](docs/history-and-memory.png)

Videos of the sidebar and memory in use:
[short-term memory (conversation history)](https://github.com/satyacmarivada-creator/agentcore/blob/main/docs/memory-short-term.mp4) and
[long-term memory](https://github.com/satyacmarivada-creator/agentcore/blob/main/docs/memory-long-term.mp4)
(see the [agent README](https://github.com/satyacmarivada-creator/agentcore#memory-demos) for how they were recorded).
![A photo ready to send and spoken words in the input box](docs/photo-and-voice.png)

Photo reports and voice input:
[video](https://github.com/satyacmarivada-creator/agentcore/blob/main/docs/photo-reports-voice.mp4).
All demo videos are on [one page](https://satyacmarivada-creator.github.io/agentcore/).

Earlier screenshots, from before the sidebar was added (the demo GIF is from then too):

| Start screen | Booking confirmed, trace expanded |
|---|---|
| ![Start screen with example questions](docs/start-screen.png) | ![Booking confirmed with trace](docs/booking-confirmed.png) |

## Run

1. Start the agent (in the `agentcore` repo):
   ```bash
   source .venv/bin/activate && python agent.py     # listens on :8080
   ```
2. Start the UI:
   ```bash
   npm install      # first time only
   npm run dev      # http://localhost:5173
   ```

The header shows whether the agent is reachable. It checks `/ping` every 10 seconds.

## How it talks to the agent

The browser calls `/api/invocations` and `/api/ping` on the Vite dev server. Vite forwards them to the agent
(see `vite.config.ts`), so the agent needs no CORS setup.

To point at a different agent address:
```bash
AGENT_URL=http://localhost:9000 npm run dev
```

Every request carries the browser's `resident_id`. The UI uses these requests to `POST /invocations`
(full contract in the [agent repository](https://github.com/satyacmarivada-creator/agentcore/blob/main/specs/001-conversation-history/contracts/invocations.md)):

| Request | Response |
|---|---|
| `{"prompt", "conversation_id"}` (no id starts a new conversation) | `{"conversation_id", "title", "result", "trace"}` |
| the same with `"photo": {"media_type", "data"}` (base64 JPEG) | the same; the trace starts with the photo description |
| `{"action": "transcribe", "audio": {"media_type", "data"}}` | `{"text"}` |
| `{"action": "list"}` | `{"conversations": [{"id", "title", "updated_at"}]}` |
| `{"action": "open", "conversation_id"}` | `{"conversation_id", "title", "messages": [{"role", "text", "trace", "photo"?}]}` |
| `{"action": "delete", "conversation_id"}` | `{"deleted": true}` |
| `{"action": "memory"}` | `{"profile", "habits"}` |
| `{"action": "forget"}` | `{"forgotten": true}` |

## Record the demo

`scripts/record-demo.mjs` drives the UI with Playwright, captions each step, fast-forwards the model's thinking
time, and writes PNG frames plus an ffmpeg concat list. Run the agent and the UI first, then:

```bash
PW_PATH=$(npm root -g)/playwright/package.json OUT=/tmp/frames URL=http://localhost:5173 \
  node scripts/record-demo.mjs
cd /tmp/frames
ffmpeg -f concat -safe 0 -i frames.txt -vf "fps=25,format=yuv420p" -c:v libx264 -crf 22 -movflags +faststart demo.mp4
ffmpeg -f concat -safe 0 -i frames.txt \
  -vf "fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" demo.gif
```

It needs Playwright installed globally (`npm i -g playwright && npx playwright install chromium`) and ffmpeg.
Run it against a fresh database (the script books Pavilion A), and change the date in its prompts
("Saturday, December 19") to an upcoming date first.

### Record the memory demos

`scripts/record-memory-demos.mjs` records the two memory videos in the same way. It retries a step in other
words when the small model does not finish it, and captions each retry in the video. Use a fresh database. For
the short-term demo, `RESTART_CMD` must restart the agent:

```bash
PW_PATH=$(npm root -g)/playwright/package.json OUT=/tmp/frames-st URL=http://localhost:5173 \
  SCENARIO=short-term RESTART_CMD=./restart-agent.sh node scripts/record-memory-demos.mjs
PW_PATH=$(npm root -g)/playwright/package.json OUT=/tmp/frames-lt URL=http://localhost:5173 \
  SCENARIO=long-term node scripts/record-memory-demos.mjs
```

Then encode each frames folder with the same ffmpeg commands as above.

### Record the photo and voice demo

`scripts/record-photo-voice-demo.mjs` uses Chromium's fake microphone, which plays a WAV file. Make one with a
spoken sentence followed by about 20 seconds of silence (the fake device repeats the file), and use any photo of
a problem at a park facility:

```bash
PW_PATH=$(npm root -g)/playwright/package.json OUT=/tmp/frames-pv URL=http://localhost:5173 \
  PHOTO=broken-bench.jpg SPEECH_WAV=bench-speech.wav node scripts/record-photo-voice-demo.mjs
```

## Files
- `docs/`: demo GIF and screenshots (`history-and-memory.png` shows the sidebar, `photo-and-voice.png` the + menu and microphone in use)
- `scripts/record-demo.mjs`: records the demo
- `scripts/record-memory-demos.mjs`: records the short-term and long-term memory demos
- `scripts/record-photo-voice-demo.mjs`: records the photo report and voice demo
- `src/App.tsx`: the chat page, conversation sidebar, remembered details, + menu, photo preview and microphone
- `src/index.css`: styles, light and dark
- `vite.config.ts`: the `/api` forwarding to the agent
