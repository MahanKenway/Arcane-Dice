import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel, GenerateVideosOperation } from "@google/genai";
import dotenv from "dotenv";
import { createA2ARouter } from "./src/a2a/serverRouter";
import {
  attachTableSocketIo,
  attachTableWebSocketServer,
  createTableApiRouter,
} from "./src/table/tableServer";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "50mb" })); // for image uploads

// Enable CORS for sandboxed iframe and cross-origin A2A Agent requests
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, x-goog-api-key, X-A2A-Extensions, A2A-Version, X-Agent-Token"
  );
  if (req.method === "OPTIONS") {
    res.sendStatus(200);
    return;
  }
  next();
});

// Mount Arcane Table Asset & WebRTC TURN APIs (includes raw image handler)
app.use(createTableApiRouter());

// Mount A2A (Agent2Agent) Discovery, JSON-RPC Server, Tabletop SSE Bus & Equol Client Proxy
app.use(createA2ARouter());

// 1. Lazy Gemini Client (avoids startup failure if GEMINI_API_KEY is unset)
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// --- API ENDPOINTS ---

async function generateChatWithFallback(
  ai: GoogleGenAI,
  prompt: string,
  options: { tools?: any[]; useHighThinking?: boolean } = {}
): Promise<string> {
  const candidates: Array<{ model: string; config?: Record<string, unknown> }> = [
    {
      model: "gemini-4-hydrogen",
      config: {
        ...(options.tools ? { tools: options.tools } : {}),
        ...(options.useHighThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } } : {}),
      },
    },
    {
      model: "gemini-3.5-flash-lite",
      config: options.tools ? { tools: options.tools } : undefined,
    },
    {
      model: "gemini-3.5-flash-lite",
      config: undefined,
    },
  ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 350 * i));
    }
    const { model, config } = candidates[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: config as any,
      });
      if (response.text && response.text.trim()) {
        return response.text;
      }
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || err || "");
      const retryable =
        /\b(400|404|408|429|500|502|503|504)\b|unavailable|high demand|quota|timeout|fetch/i.test(
          msg
        );
      if (!retryable) throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI chat service unavailable");
}

// AI Explanation & Rule Assistant (Search Grounding & Standard inference)
app.post("/api/chat", async (req, res) => {
  try {
    const ai = getAiClient();
    const { prompt, useGrounding } = req.body;
    const tools = useGrounding ? [{ googleSearch: {} }] : undefined;

    const text = await generateChatWithFallback(ai, prompt, { tools });
    res.json({ text });
  } catch (error: any) {
    console.error("Chat error:", error);
    res.status(500).json({ error: error.message });
  }
});

// AI High Thinking for Complex Queries (e.g. converting actions to rolls)
app.post("/api/chat/think", async (req, res) => {
  try {
    const ai = getAiClient();
    const { prompt } = req.body;
    const text = await generateChatWithFallback(ai, prompt, { useHighThinking: true });
    res.json({ text });
  } catch (error: any) {
    console.error("Think error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Image Generation
app.post("/api/generate-image", async (req, res) => {
  try {
    const ai = getAiClient();
    const { prompt, size } = req.body; // size: 1K, 2K, 4K
    const response = await ai.models.generateContent({
      model: "gemini-3-pro-image",
      contents: prompt,
      config: {
        imageConfig: {
          aspectRatio: "1:1",
          imageSize: size || "1K",
        },
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        const base64EncodeString = part.inlineData.data;
        const imageUrl = `data:image/png;base64,${base64EncodeString}`;
        return res.json({ imageUrl });
      }
    }
    res.status(500).json({ error: "Failed to generate image" });
  } catch (error: any) {
    console.error("Image gen error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Music Generation
app.post("/api/generate-music", async (req, res) => {
  try {
    const ai = getAiClient();
    const { prompt, fullLength } = req.body;
    const model = fullLength ? "lyria-3-pro-preview" : "lyria-3-clip-preview";

    const responseStream = await ai.models.generateContentStream({
      model,
      contents: prompt,
    });

    let audioBase64 = "";
    let mimeType = "audio/wav";

    for await (const chunk of responseStream) {
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (!parts) continue;
      for (const part of parts) {
        if (part.inlineData?.data) {
          if (!audioBase64 && part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          audioBase64 += part.inlineData.data;
        }
      }
    }

    if (!audioBase64) {
      return res.status(500).json({ error: "No audio generated" });
    }

    res.json({ audioBase64, mimeType });
  } catch (error: any) {
    console.error("Music gen error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Video Generation (Start)
app.post("/api/generate-video", async (req, res) => {
  try {
    const ai = getAiClient();
    const { prompt, imageBytes } = req.body;
    
    const payload: any = {
      model: "veo-3.1-fast-generate-preview",
      prompt,
      config: {
        numberOfVideos: 1,
        resolution: "720p",
        aspectRatio: "16:9",
      },
    };
    
    if (imageBytes) {
      payload.image = {
        imageBytes,
        mimeType: "image/png"
      };
    }

    const operation = await ai.models.generateVideos(payload);
    res.json({ operationName: operation.name });
  } catch (error: any) {
    console.error("Video gen error:", error);
    res.status(500).json({ error: error.message });
  }
});

// Video Status (Poll)
app.post("/api/video-status", async (req, res) => {
  try {
    const ai = getAiClient();
    const { operationName } = req.body;
    const op = new GenerateVideosOperation();
    op.name = operationName;
    const updated = await ai.operations.getVideosOperation({ operation: op });
    res.json({ done: updated.done });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Video Download
app.post("/api/video-download", async (req, res) => {
  try {
    const ai = getAiClient();
    const { operationName } = req.body;
    const op = new GenerateVideosOperation();
    op.name = operationName;
    const updated = await ai.operations.getVideosOperation({ operation: op });
    
    const uri = updated.response?.generatedVideos?.[0]?.video?.uri;
    if (!uri) {
      return res.status(404).json({ error: "Video URI not found yet." });
    }

    const videoRes = await fetch(uri, {
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY || "" },
    });
    
    res.setHeader("Content-Type", "video/mp4");
    if (videoRes.body) {
      // Need to convert web ReadableStream to Node stream or handle chunks
      const reader = videoRes.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      res.end();
    } else {
      res.status(500).json({ error: "No video body" });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});


async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      plugins: [
        {
          name: "disable-hmr-client-connect",
          enforce: "post",
          transform(code, id) {
            if (id.includes("vite/dist/client/client.mjs")) {
              return {
                code: code.replace(
                  "let wsTransport = createWebSocketModuleRunnerTransport({",
                  "let wsTransport = { async connect() {}, async disconnect() {}, async send() {} }; if (false) createWebSocketModuleRunnerTransport({"
                ),
                map: null,
              };
            }
          },
        },
      ],
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = http.createServer(app);
  attachTableWebSocketServer(httpServer);
  attachTableSocketIo(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
