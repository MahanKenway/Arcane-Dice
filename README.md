<div align="center">

# 🎲 Arcane Dice
<img width="1867" height="914" alt="Image" src="https://github.com/user-attachments/assets/40d8b3b0-9fa8-4b06-b0d7-5b26126da586" />

### *Roll for initiative. The dungeon master is watching.*

<br/>

![3D Physics](https://img.shields.io/badge/physics-REAL_3D-ff6b35?style=for-the-badge&labelColor=1a1a2e)
![AI DM](https://img.shields.io/badge/AI-Dungeon_Master-9b5de5?style=for-the-badge&logo=google-gemini&logoColor=white&labelColor=1a1a2e)
![React 19](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=white&labelColor=20232a)
![Three.js](https://img.shields.io/badge/Three.js-3D_Engine-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=for-the-badge&logo=typescript&logoColor=white&labelColor=1e1e2e)

<br/>

**A Baldur's Gate 3-inspired physics dice roller with real 3D collisions, cinematic themes, and an AI dungeon master that narrates your fate.**

<br/>

*Nat 20? The Weave itself applauds.*
*Nat 1? Even goblins expected better.*

<br/>

---

</div>

<br/>

## ⚔️ What is this?

Arcane Dice is not just another dice roller. It's a **full sensory experience** for tabletop RPG players.

Watch real polyhedral dice tumble across a physics-simulated table with Ammo.js. Hear them clatter. See them settle. Then read what the AI dungeon master has to say about your roll — because every d20 tells a story.

Built for D&D players, Pathfinder groups, solo adventurers, and anyone who misses the sound of dice hitting a wooden table at 2am.

<br/>

## ✨ Core Features

| Feature | Description |
|---------|-------------|
| 🎲 **Real Physics** | Ammo.js-powered 3D dice that tumble, collide, and settle realistically |
| 🧙 **AI Narrations** | Gemini-powered dungeon master reacts to every roll with wit and drama |
| 🎨 **Custom Themes** | Prismatic, Wooden, Gemstone, Rust, Blue-Green Metal, and more |
| 🖼️ **Dynamic Backgrounds** | Cyberpunk taverns, fantasy dungeons, cozy libraries, underdark caves |
| 🎵 **Sound Effects** | Satisfying dice-on-table clack sounds for every roll |
| 📊 **Roll History** | Track your session stats — are you blessed or cursed tonight? |
| 🎯 **All Dice Types** | d4, d6, d8, d10, d12, d20, d100 — the full polyhedral set |
| ⚡ **Advantage/Disadvantage** | Roll with advantage or disadvantage, D&D 5e style |
| 🏆 **Critical Detection** | Special celebrations for nat 20s, special shame for nat 1s |
| 🎙️ **Multiplayer Voice** | Private audio-only rooms for up to 10 players, powered by Cloudflare Realtime SFU |


<br/>

## 🧙 The AI Dungeon Master

Every roll triggers a unique narration from the AI. It's not random flavor text — it's contextual, dramatic, and occasionally hilarious:

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  🎲 You rolled: 20                                          │
│                                                             │
│  "Reality hesitates for a heartbeat.                        │
│   Even the Dungeon Master raises an eyebrow.                │
│   The Weave itself applauds."                               │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  🎲 You rolled: 1                                           │
│                                                             │
│  "The fates have abandoned you.                             │
│   Your ancestors collectively sighed.                       │
│   Even your dice seem embarrassed."                         │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

<br/>

## 🎨 Available Themes & Materials

```
DICE MATERIALS          BACKGROUNDS              TINTS
─────────────────       ──────────────────       ─────────────
• Prismatic             • Cyberpunk Tavern       • Arcane Purple
• Wooden Oak            • Fantasy Castle         • Blood Red
• Gemstone Marble       • Underdark Caves        • Forest Green
• Dice of Rolling       • Cozy Library           • Ocean Blue
• Rust & Iron           • Starlit Sky            • Golden Dawn
• Blue-Green Metal      • Dragon's Lair          • Shadow Black
```

<br/>

## 🚀 Quick Start

```bash
git clone https://github.com/MahanKenway/Arcane-Dice.git
cd Arcane-Dice
npm install
```

Create a `.env` file (see `.env.example`):
```env
GEMINI_API_KEY=your_key_here
```

Run the dev server:
```bash
npm run dev
```

<br/>

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | React 19 + TypeScript |
| 3D Engine | @3d-dice/dice-box (Three.js + Ammo.js) |
| AI | Google Gemini API |
| Styling | Tailwind CSS 4 |
| Animations | Framer Motion |
| Backend | Express.js (API proxy) |
| Build | Vite |
| Database | Firebase Firestore |
| Deploy | GitHub Pages |

<br/>

## 🎙️ Arcane Voice (Cloudflare Worker setup)

The optional voice feature adds private, audio-only rooms with a 10-person limit. The frontend runs on Vercel; a separate Cloudflare Worker coordinates room membership and WebRTC signaling, while Cloudflare Realtime SFU forwards the audio.

See [workers/voice/README.md](workers/voice/README.md) for SFU application setup, Worker secrets, allowed production origins, local development, and the `VITE_VOICE_API_URL` Vercel environment variable. The SFU App Secret must remain in Worker secrets and must never be exposed through a `VITE_*` variable.

This first version is a standalone Voice Room. The Canvas-to-Voice automatic room binding, moderation, device selection, per-user volume, and stricter account-level abuse controls are follow-up work.

<br/>

## 🥚 Easter Eggs

This repo contains dice roller implementations in **21 esoteric programming languages** — from COBOL to Zig, APL to Forth. Check the `/easter-eggs` directory if you dare.

```
ARCANE_DICE.cob    → COBOL (because enterprise dungeons exist)
arcane_dice.apl    → APL (roll dice in one incomprehensible symbol)
arcane_dice.zig    → Zig (for when you need zero-cost abstractions in your dungeon)
arcane_dice.fth    → Forth (stack-based dice, naturally)
arcane_dice.HC     → HolyC (TempleOS approved)
```

<br/>

## 📜 License

MIT — May the RNG gods be ever in your favor.

---

<div align="center">

**Forged with ⚔️ by [Mahan Tavakoli](https://github.com/MahanKenway)**

*Roll well, adventurer. The dungeon waits for no one.*

<br/>

[![Star this repo](https://img.shields.io/github/stars/MahanKenway/Arcane-Dice?style=social)](https://github.com/MahanKenway/Arcane-Dice/stargazers)

</div>
