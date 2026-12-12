# KHAAI! — Last Vehicle Standing

A fast-paced 3D arcade vehicular battle royale where you ram, drift, boost, and knock rival vehicles off a floating canyon arena into the void (**"Khaai"**).

**Play Live:** [https://ayushcs.github.io/Khaai/](https://ayushcs.github.io/Khaai/)

---

## Screenshots

### Lobby & Vehicle Selection
![KHAAI Lobby](docs/images/lobby.png)

### 3D Arena Gameplay
![KHAAI Gameplay](docs/images/gameplay.png)

---

## How to Play

1. **Choose a Vehicle** in the lobby — each class has distinct speed, mass, drift feel, and knockback power.
2. **Pick a Mode**:
   - **Solo vs Bots**: Jump straight into an offline arena against AI bots.
   - **Multiplayer**: Create or join a room with a room code (powered by Colyseus, with optional Firebase lobby directory).
3. **Knock Rivals Off the Edge**:
   - Battle on a **60 × 60** floating platform suspended above a canyon void.
   - Use **Nitro** and **Power-Ups** to slam opponents past the hazard border — anyone falling below `y = -22` is eliminated.
   - **Last vehicle standing** wins the round!

---

## Controls

| Action | Keys |
| :--- | :--- |
| **Drive / Reverse** | `W` `S` or `↑` `↓` |
| **Steer** | `A` `D` or `←` `→` |
| **Drift** | `Shift` |
| **Nitro Boost** | `Space` |
| **Horn** | `E` |
| **Jump** | `F` or `J` |
| **Reset / Respawn** | `R` |
| **Mute / Unmute Audio** | `M` |

*Mobile / touch devices also get on-screen touch controls automatically.*

---

## Vehicle Classes

| Vehicle | Tagline | Strengths | Trade-offs |
| :--- | :--- | :--- | :--- |
| **Zippy Hatch** | *Nimble pocket rocket with razor-sharp turns* | Fast acceleration, sharpest steering, easy edge recovery | Light collision mass, gets pushed farther by trucks |
| **Crusher XL** | *Massive tires, heavy frame, brute-force brawler* | ~4 tiles knockback, high knockback resistance, dominates pile-ups | Slow off the line, wider turning radius |
| **Apex Viper** | *Blistering top speed & wild drift angles* | Highest top speed, strongest nitro boost, long arcade drifts | Low stability in slides, lighter defense |
| **Desi Hauler** | *Horn OK Please — unstoppable highway bulldozer* | Maximum ~4+ tile push, tanky knockback defense, iconic truck horn | Slowest acceleration & turning |

---

## Power-Ups

Collect glowing power-ups spawning around the arena to turn the tide of battle:

| Power-Up | Effect | Duration |
| :--- | :--- | :--- |
| ⚡ **Nitro Refill** | Instantly refills your nitro tank | Instant |
| 🛡️ **Bubble Shield** | Protects you from incoming knockback | 7s |
| 💥 **Giant Bumper** | Enlarges your bumper for massive ramming hits | 8s |
| 🪨 **Heavyweight** | Boosts your mass & knockback resistance | 8s |
| 🧊 **Slippery Tyres** | Wild, low-grip sliding chaos | 6s |
| 🌀 **Shockwave Blast** | Emits a radial shockwave that blasts nearby rivals away | Instant |

---

## Features

- **3D Floating Canyon Arena**: Built with **Three.js** — stylized gradient sky dome, distant canyon spires, orbiting instanced clouds, impact sparks, and a sky air blimp flying overhead with a swaying creator banner.
- **60 Hz Arcade Physics**: Powered by **Rapier3D** (`@dimforge/rapier3d-compat`) with custom lateral grip, drift, air control, and collision knockback.
- **Dynamic Audio**: Engine idle/running loops, drift & brake SFX, car/truck horns, nitro jet, collision thuds, and announcer cues via **Howler.js**.
- **Real-Time Multiplayer**: Authoritative **Colyseus** game server (`server/`) with room codes and optional **Firebase** Auth + Firestore live lobby directory.

---

## Local Development

### Prerequisites
- Node.js 20+
- npm

### Setup & Run
```bash
# Install dependencies across all workspaces (shared, client, server)
npm install

# Start the 3D client dev server (http://localhost:5173)
npm run dev

# (Optional) Start the Colyseus multiplayer server (port 2567)
npm run dev:server
```

### Production Build
```bash
# Build shared, client, and server
npm run build
```
