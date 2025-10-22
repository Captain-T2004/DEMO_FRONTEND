# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a Recall.ai real-time voice agent demo that integrates:
- **Recall.ai Output Media**: Streams custom webpages to meeting participants
- **Google Gemini Live API**: Provides interactive voice agent capabilities in meetings

The system uses a relay server architecture where the client connects to a relay server via WebSocket, which then relays messages to/from the Gemini Live API.

## Architecture

### Three-Tier Structure

1. **Client (React/TypeScript/Vite)**: Browser-based UI that connects to meetings via Recall.ai bot
   - Uses native WebSocket for communication with relay server
   - Handles audio I/O with custom `wavtools` library
   - Connects to relay server via WebSocket URL parameter (`?wss=`)
   - Sends/receives Gemini Live API protocol messages

2. **Node Server (relay)**: WebSocket server that relays between client and Gemini
   - Uses `@google/genai` SDK to connect to Gemini Live API
   - Acts as authentication proxy (keeps API key server-side)
   - Queues messages until Gemini connection is established
   - Bidirectional relay: Client ↔ Node Server ↔ Gemini Live API

3. **Recall.ai Bot**: Joins meetings and displays the client webpage as camera output
   - Bot configuration includes `output_media.camera.kind: "webpage"`
   - Webpage URL includes WebSocket server parameter

### Key Flow

1. Recall.ai bot joins meeting with client webpage URL (`?wss=wss://your-server`)
2. Client extracts WebSocket URL from query params and connects to relay server
3. Relay server authenticates with Gemini using `GEMINI_API_KEY`
4. Bidirectional relay established: Browser ↔ Relay ↔ Gemini Live API
5. Audio flows through WebRTC in browser → relay → Gemini for voice processing

### Audio Format Requirements

**Important**: Gemini and OpenAI use different audio formats:
- **Input audio**: 16kHz, 16-bit PCM, mono (Gemini requirement)
- **Output audio**: 24kHz, 16-bit PCM (Gemini output format)
- Audio is base64-encoded when transmitted over WebSocket

## Development Commands

### Client
```bash
cd client
npm install          # Install dependencies
npm run dev          # Start dev server (http://localhost:5173)
npm run build        # Build for production (outputs to dist/)
npm run lint         # Run ESLint
npm run preview      # Preview production build
```

### Node Server
```bash
cd node-server
npm install          # Install dependencies
npm run dev          # Start server with nodemon (port 3000)
```

### Required Environment Variables

**node-server/.env**:
```
GEMINI_API_KEY=your_gemini_api_key_here
```

**Getting a Gemini API Key**:
1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Create a new API key (free tier available)
3. Add it to your `.env` file

Note: Ensure your Gemini API key has access to the Live API models.

## Testing Locally

1. Start node server: `cd node-server && npm run dev`
2. Expose server with ngrok: `ngrok http 3000`
3. Either:
   - Use pre-hosted client at https://recallai-demo.netlify.app
   - Run local client: `cd client && npm run dev`
4. Create Recall.ai bot via API with `output_media.camera.config.url` pointing to client with `?wss=wss://YOUR_NGROK_URL`

## Key Files

- **client/src/conversation_config.ts**: Gemini agent instructions/personality
- **client/src/App.tsx**: Main React component handling WebSocket connection and audio streaming
- **node-server/index.js**: WebSocket relay server using `@google/genai`
- **client/src/lib/wavtools/**: Audio recording/playback utilities

## Important Notes

- **Model used**: `gemini-2.5-flash-native-audio-preview-09-2025`
- **Audio formats**: 16kHz input, 24kHz output (different from OpenAI's 24kHz for both)
- Gemini Live API uses Voice Activity Detection (VAD) by default
- WebSocket URL is required via query parameter: must include `?wss=` in bot configuration
- Client sends setup message with system instructions on connection
- Audio is base64-encoded in the WebSocket protocol
- The Python server implementation was removed from this repository (see git history)

## Gemini Live API Protocol

The client and server use Gemini's Live API protocol:

**Setup message** (sent on connection):
```json
{
  "setup": {
    "model": "gemini-2.5-flash-native-audio-preview-09-2025",
    "generation_config": {
      "response_modalities": ["AUDIO"]
    },
    "system_instruction": {
      "parts": [{ "text": "..." }]
    }
  }
}
```

**Audio input** (continuous stream):
```json
{
  "realtime_input": {
    "media_chunks": [{
      "mime_type": "audio/pcm;rate=16000",
      "data": "<base64 encoded PCM>"
    }]
  }
}
```

**Audio output** (from Gemini):
```json
{
  "serverContent": {
    "modelTurn": {
      "parts": [{
        "inlineData": {
          "mimeType": "audio/pcm",
          "data": "<base64 encoded PCM>"
        }
      }]
    }
  }
}
```

## Modifying Agent Behavior

Edit `client/src/conversation_config.ts` to change:
- System instructions
- Personality traits
- Response style
- Conversation guidelines

After changes, rebuild and redeploy client, or use in local development.
