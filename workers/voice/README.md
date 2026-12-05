# Arcane Dice Voice Worker

Audio-only voice rooms for Arcane Dice. Each room is a named Durable Object, with a hard limit of 10 participants. Cloudflare Realtime SFU forwards audio; this Worker owns room membership and WebRTC signaling. The browser never receives the SFU App Secret.

## 1. Create a Realtime SFU application

In the Cloudflare dashboard, open **Realtime → Serverless SFU** and create an application. Copy its App ID and App Secret. The App Secret is a backend credential: never put it in a \`VITE_*\` variable, frontend code, or a committed file.

## 2. Install and configure the Worker

From the repository root:

\`\`\`bash
npm install --prefix workers/voice
\`\`\`

Add the two secrets to the Worker:

\`\`\`bash
npx wrangler secret put REALTIME_SFU_APP_ID --config workers/voice/wrangler.jsonc
npx wrangler secret put REALTIME_SFU_BEARER_TOKEN --config workers/voice/wrangler.jsonc
\`\`\`

Set \`APP_ORIGINS\` in \`workers/voice/wrangler.jsonc\` to the exact production origin(s) for Arcane Dice. Include the scheme, such as \`https://playchive.ir\`, and separate multiple origins with commas. The committed values are development-only localhost origins.

Deploy:

\`\`\`bash
npm --prefix workers/voice run deploy
\`\`\`

Wrangler prints a Worker URL such as \`https://arcane-dice-voice.<your-subdomain>.workers.dev\`.

## 3. Connect the Vercel frontend

In Vercel → Project → Settings → Environment Variables, add:

- \`VITE_VOICE_API_URL\` = the deployed Worker URL, without a trailing slash.

Redeploy the Vercel project after adding the variable. The frontend calls the Worker directly; audio packets flow over WebRTC to Cloudflare Realtime SFU, not through Vercel Functions.

For local development, create an ignored \`.env.local\` file in the repository root:

\`\`\`env
VITE_VOICE_API_URL=http://localhost:8787
\`\`\`

Copy \`workers/voice/.dev.vars.example\` to \`workers/voice/.dev.vars\` and fill the App ID and App Secret. Then run the Worker and frontend in separate terminals:

\`\`\`bash
npm --prefix workers/voice run dev
npm run dev
\`\`\`

Microphone access requires HTTPS in deployed environments; localhost is permitted for local development.

## 4. Invite model and security

- Create a room to receive a private invite URL.
- The invite URL is a bearer invitation. Anyone who receives it can join; share it privately.
- After joining, the browser receives a separate random membership capability. The Worker stores only its SHA-256 hash and requires it for room operations.
- The SFU App Secret is only read by Worker code.
- The Worker restricts browser Origin values to \`APP_ORIGINS\`, accepts at most 10 participants, and removes inactive members after their heartbeat expires.
- Each participant publishes audio only. Video tracks are never requested or published.

Before opening this to a large public audience, add per-IP/per-account room-creation rate limits, abuse reporting, and user-account authorization. Origin validation is not a substitute for authorization. This first iteration uses private invitation links rather than the site's account system.

## 5. Current first-iteration scope

Included: create/join by invitation, 10-person cap, one microphone track per participant, remote audio playback, participant list, mute/unmute, heartbeat, leave, and stale participant cleanup.

Not included yet: room moderation, kick/ban, account-based invitations, audio device selector, per-user volume controls, recording, screen sharing, video, and advanced reconnection UX. Test with two separate browsers and headphones before sharing the feature widely.
