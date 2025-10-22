# Recall.ai Real-Time Voice Agent

### [Watch the Demo Here!](https://www.loom.com/share/2a02fac2643441c1990da861e829892c)

This demo application uses Recall.ai's [Output Media](https://docs.recall.ai/docs/stream-media) feature and Google's [Gemini Live API](https://ai.google.dev/gemini-api/docs/live) to add an interactive voice agent to meetings.

## Prerequisites

1. [Node.js](https://nodejs.org/en/) (v16 or higher)
2. [Ngrok](https://ngrok.com/docs/getting-started/)
3. [Recall.ai API Key](https://www.recall.ai/)
4. [Google Gemini API Key](https://aistudio.google.com/app/apikey) (free tier available)

## Installation

### Clone the Repository

```bash
git clone ...
```

### Install Dependencies

#### Client

```bash
cd client
npm install
```

#### Server

```bash
cd ../node-server
npm install
```

## Configuration

### Gemini API Key

1. Get your free Gemini API key from [Google AI Studio](https://aistudio.google.com/app/apikey)
2. In the `node-server` directory, create or edit the `.env` file:

```bash
cd node-server
echo "GEMINI_API_KEY=your_gemini_api_key_here" > .env
```

Replace `your_gemini_api_key_here` with your actual Gemini API key.

## Quickstart

1. Start your backend server and expose it using ngrok:

```bash
cd node-server
npm run dev
```

Then in a separate terminal:

```bash
ngrok http 3000
```

Note the ngrok URL (e.g., `https://abc123.ngrok.io`) - you'll need this for the next step.

2. Create a bot by sending the following curl request, replacing YOUR_RECALL_TOKEN and YOUR_NGROK_URL with your values:

```bash
curl --request POST \
  --url https://us-east-1.recall.ai/api/v1/bot/ \
  --header 'Authorization: YOUR_RECALL_TOKEN' \
  --header 'accept: application/json' \
  --header 'content-type: application/json' \
  --data '{
    "meeting_url": "YOUR_MEETING_URL",
    "bot_name": "Recall.ai Notetaker",
    "output_media": {
      "camera": {
        "kind": "webpage",
        "config": {
          "url": "https://recallai-demo.netlify.app?wss=wss://YOUR_NGROK_URL"
        }
      }
    },
    "variant": {
      "zoom": "web_4_core",
      "google_meet": "web_4_core",
      "microsoft_teams": "web_4_core"
    }
  }'
```

The bot will join your meeting URL and stream the demo webpage's content directly to your meeting.

If you'd like to customize the webpage shown by the bot, or change the interaction with the Gemini agent, follow the complete setup instructions below.

## Customizing the Webpage

### Local Development Setup

Navigate to the client directory and start the development server:

```bash
cd client
npm run dev
```

The client will be available at `http://localhost:5173`.

### Modifying the Agent

You can modify the initial prompt of the agent by editing the `conversation_config.ts` file.

### Building for Production

Build the client application:

```bash
npm run build
```

The built files will be in the `dist` directory, ready to be deployed to your hosting service.

Once the frontend is deployed on a hosting service, update your bot configuration to use your custom webpage URL:

```json
{
  "output_media": {
    "kind": "webpage",
    "config": {
      "url": "https://your-custom-url.com?wss=wss://your-server.com"
    }
  }
}
```

Using this, you will be able to interact with a customized voice agent.

## Key Differences from OpenAI Version

This version uses **Google Gemini Live API** instead of OpenAI Realtime API:

- **Model**: `gemini-2.5-flash-native-audio-preview-09-2025`
- **Audio Format**: 16kHz input (vs 24kHz for OpenAI), 24kHz output
- **SDK**: `@google/genai` instead of `@openai/realtime-api-beta`
- **Free Tier**: Gemini offers a free tier with generous limits
- **API Key**: Obtain from [Google AI Studio](https://aistudio.google.com/app/apikey)

## Acknowledgements

This project incorporates code from [OpenAI's real-time API demo](https://github.com/openai/openai-realtime-console), which is under the MIT License. The audio handling utilities (`wavtools`) are adapted from the OpenAI demo.

## FAQ

### The webpage shows that my bot is connected, why isn't it replying to me in the meeting?
If the webpage is showing a successful connection but the bot isn't speaking, check the following:
1. Ensure your `GEMINI_API_KEY` is correctly set in the `.env` file
2. Verify your Gemini API key has access to the Live API models
3. Check the node-server logs for any error messages
4. Make sure the ngrok tunnel is still active

### What audio formats does Gemini support?
Gemini Live API requires:
- **Input**: 16kHz, 16-bit PCM, mono
- **Output**: 24kHz, 16-bit PCM

### Can I use a different Gemini model?
The Live API currently supports specific models like `gemini-2.5-flash-native-audio-preview-09-2025`. Check the [Gemini Live API documentation](https://ai.google.dev/gemini-api/docs/live) for the latest available models.
