import { WebSocketServer } from "ws";
import { GoogleGenAI, Modality } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error(
    `Environment variable "GEMINI_API_KEY" is required.\n` +
      `Please set it in your .env file.`
  );
  process.exit(1);
}

const PORT = 3000;
const wss = new WebSocketServer({ port: PORT });

wss.on("connection", async (clientWs, req) => {
  if (!req.url) {
    console.log("No URL provided, closing connection.");
    clientWs.close();
    return;
  }

  const url = new URL(req.url, `https://${req.headers.host}`);
  const pathname = url.pathname;

  if (pathname !== "/") {
    console.log(`Invalid pathname: "${pathname}"`);
    clientWs.close();
    return;
  }

  console.log(`Connecting to Gemini Live API...`);

  const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
  const model = "gemini-2.5-flash-native-audio-preview-09-2025";

  let geminiSession = null;
  let sessionReady = false;
  let geminiWs = null; // Store the raw WebSocket
  const messageQueue = [];
  let chunkCount = 0;

  try {
    // Connect to Gemini Live API
    console.log("Attempting connection with model:", model);
    geminiSession = await ai.live.connect({
      model: model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: {
          parts: [{
            text: "You are a helpful AI assistant. Listen carefully to the complete user request before responding. " +
                  "Respond naturally with clear, helpful audio responses."
          }]
        },
      },
      callbacks: {
        onopen: async () => {
          console.log("Connected to Gemini Live API successfully!");
          sessionReady = true;

          // Try to get the raw WebSocket from the session
          if (geminiSession && geminiSession.conn) {
            geminiWs = geminiSession.conn;
            console.log("✓ Got raw WebSocket connection");
          } else {
            console.warn("⚠️  Could not access raw WebSocket");
          }

          // Process queued messages
          console.log(`Processing ${messageQueue.length} queued messages`);
          while (messageQueue.length) {
            const msg = messageQueue.shift();
            handleClientMessage(msg);
          }
        },
        onmessage: (message) => {
          // Relay Gemini messages to client
          try {
            const msgKeys = Object.keys(message || {});

            // Log specific message types
            if (message.setupComplete) {
              console.log("✅ Setup completed - ready for audio input");
              console.log("=".repeat(50));
            }

            if (message.serverContent) {
              console.log("\n🎤 === GEMINI RESPONSE ===");
              if (message.serverContent.modelTurn) {
                const parts = message.serverContent.modelTurn.parts || [];
                console.log(`📦 Response has ${parts.length} part(s)`);

                for (let i = 0; i < parts.length; i++) {
                  const part = parts[i];
                  if (part.text) {
                    console.log(`📝 Text part ${i + 1}:`, part.text.substring(0, 100));
                  }
                  if (part.inlineData) {
                    const audioSize = part.inlineData.data?.length || 0;
                    console.log(`🔊 Audio part ${i + 1}: ${audioSize} bytes, type: ${part.inlineData.mimeType}`);
                  }
                }
              }
              console.log("=".repeat(50) + "\n");
            }

            if (message.toolCall) {
              console.log("🔧 Tool call received");
            }

            if (message.toolCallCancellation) {
              console.log("❌ Tool call cancellation");
            }

            // The message parameter IS the actual message data, not an event with a .data property
            let data;
            if (typeof message === "string") {
              data = message;
            } else if (message instanceof Buffer) {
              data = message.toString('utf-8');
            } else if (typeof message === "object" && message !== null) {
              data = JSON.stringify(message);
            } else {
              console.error("Unexpected message type from Gemini:", typeof message);
              return;
            }

            if (!data || data === 'undefined' || data === 'null') {
              console.log("Empty or null message from Gemini - skipping");
              return;
            }

            console.log(`Relaying to Client...`);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(data);
            }
          } catch (e) {
            console.error("Error relaying message to client:", e.message, e.stack);
          }
        },
        onerror: (error) => {
          console.error("\n!!! Gemini API error !!!");
          console.error("Error type:", error.constructor.name);
          console.error("Error message:", error.message);
          console.error("Error stack:", error.stack);
          console.error("Full error:", JSON.stringify(error, null, 2));
          if (clientWs.readyState === clientWs.OPEN) {
            clientWs.close();
          }
        },
        onclose: (event) => {
          console.log("\n!!! Gemini connection closed !!!");
          console.log("Close event:", {
            code: event?.code,
            reason: event?.reason,
            wasClean: event?.wasClean
          });
          if (clientWs.readyState === clientWs.OPEN) {
            clientWs.close();
          }
        },
      },
    });

    // Session is now created, log its structure
    console.log("\nSession created successfully!");
    console.log("Session keys:", Object.keys(geminiSession));
    console.log("Available methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(geminiSession)).filter(m => typeof geminiSession[m] === 'function'));
    console.log("\n✓ Ready to receive audio from client\n");

    // Handle messages from client browser
    const handleClientMessage = async (data) => {
      try {
        const message = JSON.parse(data);
        const messageType = message.setup ? 'setup' :
                           message.realtime_input ? 'realtime_input' :
                           message.client_content ? 'client_content' :
                           message.type || 'unknown';
        console.log(`Received "${messageType}" from client`);

        // Check session structure
        if (!geminiSession) {
          console.error("Gemini session is null");
          return;
        }

        // Handle setup messages (initial configuration)
        if (message.setup) {
          console.log("Setup message received, session already configured");
          // Setup is already done via connect config, ignore this
          return;
        }

        // Handle realtime input (audio streaming)
        if (message.realtime_input) {
          const audioChunks = message.realtime_input.media_chunks?.length || 0;
          const firstChunk = message.realtime_input.media_chunks?.[0];
          const firstChunkSize = firstChunk?.data?.length || 0;
          const mimeType = firstChunk?.mime_type || 'unknown';

          // Log every 10th chunk to avoid spam
          chunkCount++;

          if (chunkCount % 10 === 1) {
            console.log(`📤 Audio chunk #${chunkCount}: ${firstChunkSize} bytes, type: ${mimeType}`);
          }

          try {
            // The SDK expects a specific format - convert base64 to buffer
            const audioData = firstChunk.data;
            const audioBuffer = Buffer.from(audioData, 'base64');

            // Log audio statistics on first few chunks
            if (chunkCount <= 3) {
              // Check if audio contains actual data (not just silence)
              const samples = new Int16Array(audioBuffer.buffer, audioBuffer.byteOffset, audioBuffer.byteLength / 2);
              let maxAmplitude = 0;
              let sumAmplitude = 0;

              for (let i = 0; i < samples.length; i++) {
                const amplitude = Math.abs(samples[i]);
                maxAmplitude = Math.max(maxAmplitude, amplitude);
                sumAmplitude += amplitude;
              }

              const avgAmplitude = sumAmplitude / samples.length;
              console.log(`🎵 Audio stats - Max: ${maxAmplitude}, Avg: ${avgAmplitude.toFixed(2)}, Samples: ${samples.length}`);

              if (maxAmplitude < 100) {
                console.warn(`⚠️  WARNING: Audio seems too quiet (max amplitude: ${maxAmplitude}). Check microphone!`);
              }
            }

            // Google's createBlob returns: {data: base64String, mimeType: string}
            // The client already sends base64, so use it directly
            if (chunkCount % 10 === 1) {
              console.log(`📡 Sending chunk #${chunkCount}: ${firstChunkSize} bytes (base64)`);
            }

            try {
              // Use the Blob format from @google/genai
              const blob = {
                data: firstChunk.data, // Already base64 from client
                mimeType: "audio/pcm;rate=16000"
              };

              await geminiSession.sendRealtimeInput({media: blob});

              if (chunkCount === 1 || chunkCount % 20 === 1) {
                console.log(`✅ Chunk #${chunkCount} sent successfully`);
              }
            } catch (sendError) {
              console.error("❌ Send error:", sendError.message, sendError.stack);
            }
          } catch (error) {
            console.error("❌ Error sending realtime input:", error.message, error.stack);
            console.error("Error details:", error);
          }
          return;
        }

        // Handle client content (text messages, etc)
        if (message.client_content) {
          console.log("Sending client content to Gemini via sendClientContent()");
          try {
            await geminiSession.sendClientContent(message.client_content);
            console.log("Client content sent successfully");
          } catch (error) {
            console.error("Error sending client content:", error.message);
          }
          return;
        }

        console.log("Unhandled message type:", messageType);
      } catch (e) {
        console.error("Error parsing/handling client message:", e.message, e.stack);
      }
    };

    clientWs.on("message", (data) => {
      if (!geminiSession) {
        // Queue messages until Gemini connection is ready
        console.log("Queueing message - session not ready");
        messageQueue.push(data);
      } else {
        handleClientMessage(data);
      }
    });

    clientWs.on("close", () => {
      console.log("Client disconnected");
      if (geminiSession && geminiSession.close) {
        geminiSession.close();
      }
    });

  } catch (e) {
    console.error(`\n!!! Error connecting to Gemini !!!`);
    console.error("Error type:", e.constructor.name);
    console.error("Error message:", e.message);
    console.error("Error stack:", e.stack);
    console.error("Full error:", e);
    if (clientWs.readyState === clientWs.OPEN) {
      clientWs.close();
    }
  }
});

console.log(`WebSocket server listening on port ${PORT}`);
