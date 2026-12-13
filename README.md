# AgentCore Chat UI

A small React + Vite chat page for the local [agentcore](https://github.com/satyacmarivada-creator/agentcore) agent.
Type a prompt, get the agent's answer, and expand **Trace** to see each model call and tool call.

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
- `src/App.tsx`: the chat page
- `src/index.css`: styles, light and dark
- `vite.config.ts`: the `/api` forwarding to the agent
