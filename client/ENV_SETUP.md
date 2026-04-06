Setup Gemini API key

1) Create a file named `.env.local` in this `client` folder (same folder as `package.json`).
2) Add your key:

```
GEMINI_API_KEY=YOUR_KEY_HERE
```

3) Restart the Next.js dev server.

Notes:
- The key is only read on the server (via `/api/gemini`) and is never exposed to the browser.
- Do not commit `.env.local`. Next.js ignores it by default.

