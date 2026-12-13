# AgentCore Chat UI

A small React + Vite chat page for the local [agentcore](https://github.com/satyacmarivada-creator/agentcore) agent.
Type a prompt, get the agent's answer, and expand **Trace** to see each model call and tool call.

![Conversation with traces expanded](docs/03-conversation.png)

*Two questions to the agent running a local `qwen2.5:3b` model. The math question goes through the `add` tool
(tool steps highlighted). The general question is answered directly by the model, with no tool call.*

## Features

- Chat with the agent in the browser. Enter sends, Shift+Enter adds a new line.
- Per-reply **trace**: every model call and tool call, with tool arguments, results and total time.
- **Agent online / offline** indicator, from the agent's `/ping` health check.
- Light and dark themes, following the system setting.
- Startup and render errors are shown on the page instead of a blank screen.

<details>
<summary>Single tool call, trace expanded</summary>

![Tool call trace](docs/02-tool-call-trace.png)
</details>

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

## Files
- `docs/`: screenshots
- `src/App.tsx`: the chat page
- `src/index.css`: styles, light and dark
- `vite.config.ts`: the `/api` forwarding to the agent
