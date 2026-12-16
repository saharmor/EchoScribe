<div align="center">

<h1>
  <img src="public/echoscribe-logo.svg" alt="EchoScribe logo" width="28" />
  EchoScribe
</h1>

Your audio transcription workspace - record or upload audio and get clean transcripts using OpenAI Whisper (cloud) or a local Whisper model running entirely on your machine.

**No accounts. No data leaves your machine when using local mode.**

### [Try it online → saharmor.me/EchoScribe](https://saharmor.me/EchoScribe/)

> The hosted version runs entirely in your browser. Just bring your OpenAI API key. Your key stays in localStorage and is sent directly to OpenAI, never to any third-party server. Local Whisper is only available when you run the project locally with the Python backend.

<p>
<a href="https://saharmor.me/EchoScribe/" target="_blank"><img src="https://img.shields.io/badge/Try%20Online-GitHub%20Pages-blue" alt="Try Online"></a>
<a href="https://www.linkedin.com/in/sahar-mor/" target="_blank"><img src="https://img.shields.io/badge/LinkedIn-Connect-blue" alt="LinkedIn"></a>
<a href="https://x.com/theaievangelist" target="_blank"><img src="https://img.shields.io/twitter/follow/theaievangelist" alt="X"></a>
<a href="http://aitidbits.ai/" target="_blank"><img src="https://img.shields.io/badge/AI%20Tidbits-Stay%20updated%20on%20AI-yellow" alt="Stay updated on AI"></a>
</p>

<br/>

<img width="900" src="public/preview.png" alt="EchoScribe preview" style="border-radius: 12px;" />

</div>

## Features

- **Dual transcription engines** -- switch between OpenAI Whisper (fast, cloud-based) and local Whisper (offline, private) with a single click.
- **Live recording** -- capture audio directly from your microphone with Safari/Chrome/Firefox support.
- **Large recordings** are split automatically for OpenAI and returned as a single transcript.
- **Timestamped segments** -- local Whisper returns per-segment timing you can browse in a timeline view.
- **Prompt guidance** -- pass context (names, topics) to improve transcription accuracy.
- **Copy & review** -- view full transcripts in a modal, copy to clipboard with one click.

## Large recordings

Drop the original recording and select **Transcribe**. The hosted app sends files up to 24 MB directly to OpenAI. For larger recordings, it repackages the encoded audio into playable parts in your browser, looking for pauses near the cuts when a decoder is available. It checks each part against the size limit, sends them in order with your prompt and joins the text. No external converter is involved.

If a request fails, **Retry** resumes at the failed part. Keep the tab open and the same file and prompt selected. Completed parts are kept in memory only.

When running the Python server, the existing 100 MiB input limit still applies. Its OpenAI mode converts oversized recordings to 64 kb/s mono MP3 parts with FFmpeg. Local Whisper continues to process the full recording offline.

## Prerequisites

- **Python 3.10+**
- **Node.js 18+**
- **ffmpeg** on your `PATH` (required by pydub for audio conversion)
  ```bash
  # macOS
  brew install ffmpeg

  # Ubuntu / Debian
  sudo apt install ffmpeg
  ```
- An **OpenAI API key** if you want to use the cloud Whisper model.

## Quick start

```bash
# 1. Clone the repo
git clone https://github.com/saharmor/EchoScribe.git
cd EchoScribe

# 2. Configure the backend
cp backend/.env.example backend/.env
#    Edit backend/.env and add your OPENAI_API_KEY

# 3. Start everything (installs deps on first run)
chmod +x start_echo_scribe.sh
./start_echo_scribe.sh
```

The script will:
- Create a Python virtual environment in `backend/venv` and install pip dependencies (first run only).
- Install frontend npm packages (first run only).
- Start the FastAPI backend on **http://localhost:9090**.
- Start the Vite dev server on **http://localhost:8282**.


Available scripts:

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start Vite dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript type checking |
| `npm test` | Test uploads and retries with generated audio and a mock API (Node 20+ and FFmpeg) |

