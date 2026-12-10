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
deploy/   VPS setup: PM2, Nginx, Let's Encrypt
docker-compose.yml   PostgreSQL (+ Ollama and speech with the "ai" profile)
```

Optional parts, each off until configured in `server/.env`:

| Part | Setting | Without it |
|---|---|---|
| Claude Haiku as backup teacher | `ANTHROPIC_API_KEY` | Only the local model |
| Server speech (faster-whisper + Kokoro) | `SPEECH_URL` | The phone's own speech recognition and voice |
| Reminders (Firebase Cloud Messaging) | `FIREBASE_SERVICE_ACCOUNT` + the app's Firebase values | No reminders |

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

### 5. Optional: Claude, server speech, reminders

- **Claude Haiku:** to get a key, sign in at the Claude Console (`ant auth login`) or create an API key there, then put it in `ANTHROPIC_API_KEY` in `server/.env`. With a key, Claude answers when Ollama is down, and the parent can choose it as the teacher in the parent area. It is paid per use. The key stays on the server.
- **Server speech:** `docker compose --profile ai up -d speaches`, download the models once:

  ```bash
  curl -X POST http://127.0.0.1:8000/v1/models/Systran/faster-whisper-small
  curl -X POST http://127.0.0.1:8000/v1/models/speaches-ai/Kokoro-82M-v1.0-ONNX
  ```

  then set `SPEECH_URL=http://127.0.0.1:8000`. The app records, the server transcribes, and the recording is deleted right away; nothing is stored.
- **Reminders:** create a Firebase project, add an iOS app (bundle id `com.elitetech.elearningApp`) and an Android app, and upload your APNs key (`.p8`) under *Cloud Messaging*.
  - Server: *Project settings → Service accounts → Generate new private key*. Keep the file outside the repository (or name it `service-account.json`, which git ignores) and set `FIREBASE_SERVICE_ACCOUNT` to its path.
  - App: add to `app/env.json`: `FIREBASE_PROJECT_ID`, `FIREBASE_SENDER_ID`, `FIREBASE_IOS_API_KEY`, `FIREBASE_IOS_APP_ID`, `FIREBASE_ANDROID_API_KEY`, `FIREBASE_ANDROID_APP_ID` (from the Firebase console's app settings).
  - Xcode: under *Signing & Capabilities* add **Push Notifications** (background mode *Remote notifications* is already declared).
  - Kids' reminders and the weekly report go to the parent's phone, which is registered when the parent area is opened. Adults set their own reminders with a long press on their card.

#### Windows note: "dubious ownership" from Flutter

If `flutter` fails with *detected dubious ownership in repository at 'C:/src/flutter'*, allow it for the current PowerShell window only (no global git change):

```powershell
$env:GIT_CONFIG_COUNT='1'; $env:GIT_CONFIG_KEY_0='safe.directory'; $env:GIT_CONFIG_VALUE_0='C:/src/flutter'
```

---

## Deploy to a VPS

Ubuntu 24.04 with 16 GB RAM for `qwen2.5:7b` (8 GB is enough for `qwen2.5:3b`; set `OLLAMA_MODEL`). Point a domain at the VPS, then on the VPS:

```bash
git clone https://github.com/saad20115/elearning.git && cd elearning
bash deploy/setup-vps.sh api.example.com you@example.com
```

The script installs Node 24, Docker, Nginx, Certbot and PM2, and opens only SSH and HTTP(S) in the firewall. It also:

- creates `server/.env` with a random `FAMILY_TOKEN` and database password;
- starts PostgreSQL, Ollama and speech in Docker on `127.0.0.1`, and downloads the models;
- runs the API under PM2 behind Nginx with a Let's Encrypt certificate.

Put the same `FAMILY_TOKEN` and `"SERVER_URL": "https://api.example.com"` in the app's `env.json`. Add the optional keys to `server/.env`, then `pm2 reload elearning`. To update later: `bash deploy/update.sh`.

---

## How it works

- **Conversation:** each learner message goes to the model with a track-specific system prompt and a JSON schema (`server/src/prompt.ts`). The reply is validated (`server/src/turn.ts`): kid replies with links are rejected, and picture games may only use pictures the app has.
- **Arabic bridge:** the learner can answer in Arabic; the teacher gives the English and asks them to say it.
- **Memory:** corrected sentences are saved and reviewed with Leitner boxes (1, 3, 7, 14, 30 days, `server/src/srs.ts`). Due sentences are woven into the next conversations, and there is a quick listen-and-repeat round at the end. New sentences pause when more than 40 are due.
- **Pronunciation:** speech is recognised on the phone; the server compares it word by word (`server/src/pronunciation.ts`) and shows which words were missed.
- **Kid games inside the talk:** pick the picture, repeat after me, say what you see, talk with a friend. The parent switches each one on or off. There is no losing: after a second miss Polly gives the answer and the talk goes on.
- **Beginner → free talk:** after 100 saved sentences and 5 right answers in a row without help, the beginner moves up to free talk (level A2). Beginners see the Arabic translation under every reply and get the first hint by themselves after 8 seconds of silence.
- **Reminders** (`server/src/reminders.ts`): daily at the chosen time, streak protection at 10:30 pm, "we miss you" after 2 days away, weekly report on Friday morning. Each is sent at most once, never in quiet hours (default 23:00–07:00).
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
| `POST /devices` | Push-notification token (`profileId` null = a parent's phone) |
| `PUT /profiles/:id/reminders` | Reminder settings (a kid's need the PIN) |
| `GET /parent/settings` · `PUT /parent/settings` | Parent: teacher model `local` / `claude` |
| `POST /speech/transcribe?lang=en\|ar` | Body: the recording (`audio/*`) → `{text}` |
| `POST /speech/speak` | `{text}` → MP3 |

## Design

Screens and illustrations are in the project's Figma file; the illustrations used by the app are exported to `app/assets/illustrations/`.
