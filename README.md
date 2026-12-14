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
- **New chat** clears the agent's conversation and any unconfirmed quotes.
- **Agent online / offline** indicator, from the agent's `/ping` health check.
- Light and dark themes, following the system setting.
- Startup and render errors are shown on the page instead of a blank screen.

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

The agent must return `{"result": "...", "trace": [...]}` from `POST /invocations`. `trace` is optional.
**New chat** sends `{"reset": true}`.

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

## Files
- `docs/`: demo GIF and screenshots
- `scripts/record-demo.mjs`: records the demo
- `src/App.tsx`: the chat page
- `src/index.css`: styles, light and dark
- `vite.config.ts`: the `/api` forwarding to the agent
