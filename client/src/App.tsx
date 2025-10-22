import { useState, useEffect, useRef, useCallback } from "react";
// @ts-expect-error - External library without type definitions
import { WavRecorder, WavStreamPlayer } from "./lib/wavtools/index.js";
import { instructions } from "./conversation_config.js";
import "./App.css";

const wsRef = { current: null as WebSocket | null };
const wavRecorderRef = { current: null as WavRecorder | null };
const wavStreamPlayerRef = { current: null as WavStreamPlayer | null };

// Wave visualization component
function WaveVisualization({ isPlaying }: { isPlaying: boolean }) {
  const [bars, setBars] = useState<number[]>(Array(20).fill(20));

  useEffect(() => {
    if (!isPlaying) {
      // Reset to minimal height when not playing
      setBars(Array(20).fill(20));
      return;
    }

    // Animate bars when AI is speaking
    const interval = setInterval(() => {
      setBars(prev => prev.map(() =>
        Math.random() * 80 + 20 // Random height between 20-100
      ));
    }, 80); // Faster updates for smoother animation

    return () => clearInterval(interval);
  }, [isPlaying]);

  return (
    <div className="wave-container">
      {bars.map((height, i) => (
        <div
          key={i}
          className="wave-bar"
          style={{ height: `${height}px` }}
        />
      ))}
    </div>
  );
}

export function App() {
  const params = new URLSearchParams(window.location.search);
  const RELAY_SERVER_URL = params.get("wss");
  const [connectionStatus, setConnectionStatus] = useState<
    "disconnected" | "connecting" | "connected"
  >("disconnected");
  const [isAISpeaking, setIsAISpeaking] = useState(false);

  if (!wavRecorderRef.current) {
    wavRecorderRef.current = new WavRecorder({ sampleRate: 16000 }); // Gemini uses 16kHz input
  }
  if (!wavStreamPlayerRef.current) {
    wavStreamPlayerRef.current = new WavStreamPlayer({ sampleRate: 24000 }); // Gemini uses 24kHz output
  }

  const isConnectedRef = useRef(false);
  const audioMonitorIntervalRef = useRef<number | null>(null);

  const connectConversation = useCallback(async () => {
    if (isConnectedRef.current) return;
    isConnectedRef.current = true;
    setConnectionStatus("connecting");

    const wavRecorder = wavRecorderRef.current;
    const wavStreamPlayer = wavStreamPlayerRef.current;
    if (!wavRecorder || !wavStreamPlayer || !RELAY_SERVER_URL) return;

    try {
      // Connect to microphone
      await wavRecorder.begin();

      // Connect to audio output
      await wavStreamPlayer.connect();

      // Start monitoring audio playback for wave visualization
      audioMonitorIntervalRef.current = window.setInterval(() => {
        try {
          const frequencies = wavStreamPlayer.getFrequencies('voice');
          // Check if there's actual audio playing (not just silence)
          const audioLevel = frequencies.values.reduce((sum, val) => sum + val, 0) / frequencies.values.length;
          setIsAISpeaking(audioLevel > 0.01); // Threshold for detecting audio
        } catch (e) {
          // Ignore errors when not playing
        }
      }, 50); // Check every 50ms for smooth animation

      // Connect to relay server WebSocket
      const ws = new WebSocket(RELAY_SERVER_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("Connected to relay server");
        setConnectionStatus("connected");

        // Send setup message for Gemini with instructions
        ws.send(JSON.stringify({
          setup: {
            model: "gemini-2.5-flash-native-audio-preview-09-2025",
            generation_config: {
              response_modalities: ["AUDIO"],
              speech_config: {
                voice_config: {
                  prebuilt_voice_config: {
                    voice_name: "Aoede"
                  }
                }
              }
            },
            system_instruction: {
              parts: [{ text: instructions }]
            }
          }
        }));

        // Start recording audio
        wavRecorder.record((data: { mono: ArrayBuffer; raw: ArrayBuffer }) => {
          if (ws.readyState === WebSocket.OPEN) {
            // Check if we have audio data
            if (!data.mono || data.mono.byteLength === 0) {
              console.log("Received empty audio chunk, skipping");
              return;
            }

            // The mono buffer is Int16Array in an ArrayBuffer
            const int16Array = new Int16Array(data.mono);
            console.log(`Captured audio: ${int16Array.length} samples`);

            // Convert to base64 for Gemini
            const uint8Array = new Uint8Array(data.mono);
            const base64Audio = btoa(String.fromCharCode.apply(null, Array.from(uint8Array)));

            console.log(`Sending ${base64Audio.length} bytes of base64 audio`);

            ws.send(JSON.stringify({
              realtime_input: {
                media_chunks: [{
                  mime_type: "audio/pcm;rate=16000",
                  data: base64Audio
                }]
              }
            }));
          }
        }, 8192);
      };

      ws.onmessage = async (event) => {
        try {
          // Check if event.data exists
          if (!event.data) {
            console.log("Received empty message");
            return;
          }

          console.log("Raw message received, type:", typeof event.data, "value:", event.data);

          // Handle both text and binary messages
          let message;
          if (event.data instanceof Blob) {
            const text = await event.data.text();
            if (!text || text.trim() === '') {
              console.log("Empty blob message");
              return;
            }
            message = JSON.parse(text);
          } else if (typeof event.data === 'string') {
            if (event.data.trim() === '') {
              console.log("Empty string message");
              return;
            }
            message = JSON.parse(event.data);
          } else {
            console.log("Unknown message type:", typeof event.data, event.data);
            return;
          }

          console.log("Parsed message:", message);

          // Handle audio output from Gemini
          if (message.serverContent?.modelTurn?.parts) {
            console.log("Processing audio from serverContent");

            for (const part of message.serverContent.modelTurn.parts) {
              if (part.inlineData?.mimeType?.includes("audio") && part.inlineData?.data) {
                // Decode base64 audio and play it
                const audioData = atob(part.inlineData.data);
                const audioArray = new Uint8Array(audioData.length);
                for (let i = 0; i < audioData.length; i++) {
                  audioArray[i] = audioData.charCodeAt(i);
                }
                const pcm16 = new Int16Array(audioArray.buffer);
                wavStreamPlayer.add16BitPCM(pcm16, message.serverContent.modelTurn.id || "audio");
                // Wave animation is now handled by the audio monitor interval
              }
            }
          }

          // Handle setup acknowledgment
          if (message.setupComplete) {
            console.log("Setup complete:", message);
          }

          // Handle other message types
          if (message.toolCall) {
            console.log("Tool call:", message.toolCall);
          }

        } catch (error) {
          console.error("Error processing message:", error, "Raw data:", event.data);
        }
      };

      ws.onerror = (error) => {
        console.error("WebSocket error:", error);
        setConnectionStatus("disconnected");
      };

      ws.onclose = () => {
        console.log("WebSocket connection closed");
        setConnectionStatus("disconnected");
        isConnectedRef.current = false;
      };

    } catch (error) {
      console.error("Connection error:", error);
      setConnectionStatus("disconnected");
      isConnectedRef.current = false;
    }
  }, [RELAY_SERVER_URL]);

  const errorMessage = !RELAY_SERVER_URL
    ? 'Missing required "wss" parameter in URL'
    : (() => {
        try {
          new URL(RELAY_SERVER_URL);
          return null;
        } catch {
          return 'Invalid URL format for "wss" parameter';
        }
      })();

  /**
   * Initialize connection on mount
   */
  useEffect(() => {
    // Only run the effect if there's no error
    if (!errorMessage) {
      connectConversation();

      return () => {
        // Cleanup on unmount
        const ws = wsRef.current;
        if (ws) {
          ws.close();
        }
        const wavRecorder = wavRecorderRef.current;
        if (wavRecorder && wavRecorder.recording) {
          wavRecorder.pause();
        }
        if (audioMonitorIntervalRef.current) {
          clearInterval(audioMonitorIntervalRef.current);
        }
      };
    }
  }, [errorMessage, connectConversation]);

  return (
    <div className="app-container">
      <div className="status-indicator">
        <div
          className={`status-dot ${
            errorMessage ? "disconnected" : connectionStatus
          }`}
        />
        <div className="status-text">
          <div className="status-label">
            {errorMessage
              ? "Error:"
              : connectionStatus === "connecting"
              ? "Connecting to:"
              : connectionStatus === "connected"
              ? "Connected to:"
              : "Failed to connect to:"}
          </div>
          <div className="status-url">{errorMessage || RELAY_SERVER_URL}</div>
        </div>
      </div>
      <WaveVisualization isPlaying={isAISpeaking} />
    </div>
  );
}

export default App;
