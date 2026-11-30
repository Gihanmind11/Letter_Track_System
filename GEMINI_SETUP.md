# Optional Gemini AI assistant

The LetterTrack AI assistant uses Google's Gemini API through the local office
server. It does not read or send LetterTrack letters, accounts, or reports to
Gemini. The key stays on the server and is never sent to the browser.

## Set up

1. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey).
   Google controls free-tier availability, quotas, and terms; a free tier is not
   an unlimited service.
2. Copy `gemini.sample.json` to `gemini.json` beside `office-server.mjs`.
3. Replace the sample value with your API key. Do not share or commit
   `gemini.json`; it is excluded by `.gitignore`.
4. Restart the LetterTrack office server and reload the app. Signed-in users
   will see **AI assistant** in the sidebar.

The server calls `gemini-3.5-flash-lite` and limits each account to 10 requests per
minute. Chat is general-purpose only: messages and up to the last 10 chat turns
are sent to Google for a response. Chat history remains in that browser tab's
memory and is cleared on sign-out. Google may use free-tier content to improve
its products. Do not enter confidential or personal information.

The assistant is available only with the local office server. The optional
Supabase/static deployment does not include this server-side Gemini endpoint.
