# Google AI Studio setup

Google AI Studio Build Mode supports importing a GitHub project and supplies a Node/npm full-stack runtime. Import this branch through Build Mode's **Import from GitHub** flow.

1. Copy `.env.example` to an untracked `.env` only when running outside AI Studio.
2. In AI Studio, store `GEMINI_API_KEY` only in server-side Secrets if Gemini is desired.
3. Run `npm install`, `npm run dev`, `npm run build`, and `npm start`.
4. Local Ollama/LM Studio URLs are optional and normally unavailable from cloud hosting.

No key is committed. The app launches with AI unconfigured and reports availability explicitly.
