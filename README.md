# تكلم — English conversation practice for the family

An English-conversation app for Arabic speakers. **Everything is free conversation**: an AI teacher talks with the learner, gently corrects mistakes, and asks them to repeat the right sentence. Kids' games (pick the picture, say what you see) happen as turns *inside* the conversation.

Three tracks:

| Track | Who | How it talks |
|---|---|---|
| `kid` | Children, under parental control (PIN, daily minutes, allowed hours, topics) | Polly the parrot, sentences of 6 words or fewer, picture games |
| `beginner` | Adults starting out | Short sentences, full Arabic help |
| `free` | Everyone else | Free talk about the day and work, with recasts |

```
app/      Flutter app (iPhone + Android)
server/   Node.js 24 + Fastify API, PostgreSQL, Ollama
docker-compose.yml   PostgreSQL (+ Ollama with the "ai" profile)
```

> **This repository is public.** Never commit secrets: `.env`, tokens, passwords, Apple/Firebase files, keystores. They are already in `.gitignore`; only `server/.env.example` is committed.

---

## Setup on a new machine

### 1. Requirements

- Git, [Node.js 24+](https://nodejs.org), [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Flutter](https://docs.flutter.dev/get-started/install) (stable). On the Mac also Xcode + CocoaPods for iPhone builds; Android Studio for Android.
- [Ollama](https://ollama.com) (or run it with Docker, see below)

```bash
git clone https://github.com/saad20115/elearning.git
cd elearning
```

### 2. Database and model

```bash
docker compose up -d db                      # PostgreSQL on 127.0.0.1:5432
# The model: either a local Ollama install...
ollama pull qwen2.5:7b
# ...or Ollama in Docker:
docker compose --profile ai up -d ollama
docker compose exec ollama ollama pull qwen2.5:7b
```

Both services listen on `127.0.0.1` only, so they are not reachable from the network.

### 3. Server

```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env` and set `FAMILY_TOKEN` to a long random value (the app sends it with every request):

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

Then:

```bash
npm start          # migrates the database, then listens on :8080
npm run dev        # same, restarting on file changes
```

Use `STORE=memory` in `.env` to try the server without PostgreSQL (data is lost on restart).

Checks:

```bash
npm test                       # all tests (in-memory store, fake model)
npm run typecheck
# Also run the store tests against a real PostgreSQL:
TEST_DATABASE_URL=postgres://elearning:dev-only-password@127.0.0.1:5432/elearning_test npm test
```

`TEST_DATABASE_URL` must point to a throwaway database: the test drops its schema.

### 4. App

The server address and family token are passed at build time, never committed. Create `app/env.json` (git-ignored):

```json
{ "SERVER_URL": "http://192.168.1.20:8080", "FAMILY_TOKEN": "same value as in server/.env" }
```

Use the computer's local IP so the phone can reach it. Then:

```bash
cd app
flutter pub get
flutter run --dart-define-from-file=env.json
flutter analyze && flutter test
```

- **iPhone:** open `app/ios/Runner.xcworkspace` in Xcode once, choose your team under *Signing & Capabilities*, then `flutter run` on the device. Microphone and speech recognition permissions are already declared.
- **Android:** debug builds may use plain `http` to the home server; release builds need `https`.

On first launch the app asks the parent to choose a 4-digit PIN and add the first learner.

#### Windows note: "dubious ownership" from Flutter

If `flutter` fails with *detected dubious ownership in repository at 'C:/src/flutter'*, allow it for the current PowerShell window only (no global git change):

```powershell
$env:GIT_CONFIG_COUNT='1'; $env:GIT_CONFIG_KEY_0='safe.directory'; $env:GIT_CONFIG_VALUE_0='C:/src/flutter'
```

---

## How it works

- **Conversation:** each learner message goes to the model with a track-specific system prompt and a JSON schema (`server/src/prompt.ts`). The reply is validated (`server/src/turn.ts`): kid replies with links are rejected, and picture games may only use pictures the app has.
- **Arabic bridge:** the learner can answer in Arabic; the teacher gives the English and asks them to say it.
- **Memory:** corrected sentences are saved and reviewed with Leitner boxes (1, 3, 7, 14, 30 days, `server/src/srs.ts`). Due sentences are woven into the next conversations, and there is a quick listen-and-repeat round at the end. New sentences pause when more than 40 are due.
- **Pronunciation:** speech is recognised on the phone; the server compares it word by word (`server/src/pronunciation.ts`) and shows which words were missed.
- **Parental control:** the parent PIN is stored as an scrypt hash and locks for 5 minutes after 5 wrong tries. Kids' daily minutes and allowed hours use the family time zone (`TIMEZONE`, default `Asia/Riyadh`).

## API (all routes need `Authorization: Bearer <FAMILY_TOKEN>`; parent routes also need `x-parent-pin`)

| Route | |
|---|---|
| `GET /health` | No token needed |
| `GET /meta` | Topics, levels, whether a PIN is set |
| `POST /parent/pin` · `POST /parent/verify` | Set / change / check the PIN |
| `GET /profiles` · `POST /profiles` · `PATCH /profiles/:id` | Learners (create and edit are parent-only) |
| `GET /profiles/:id/status` | Minutes left, blocked reason, streak |
| `GET /profiles/:id/dashboard` | Parent: weekly report |
| `POST /profiles/:id/import` | Parent: queue sentences (released 5 a day) |
| `POST /profiles/:id/sessions` | Start a conversation (first teacher turn) |
| `POST /sessions/:id/turns` | `{text, lang: "en"\|"ar", hintLevel}` |
| `POST /sessions/:id/attempts` | `{expected, spoken, sentenceId?}`: pronunciation check |
| `GET /sessions/:id/review-round` · `POST /sessions/:id/end` | End-of-session review and summary |
| `POST /devices` | Push-notification token |

## Design

Screens and illustrations are in the project's Figma file; the illustrations used by the app are exported to `app/assets/illustrations/`.
