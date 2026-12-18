/* global process, Buffer */
import crypto from "node:crypto";
import dns from "node:dns";
import { GoogleGenAI } from "@google/genai";

dns.setDefaultResultOrder("ipv4first");

const SYSTEM_INSTRUCTION = [
  "You are the CampusIQ AI Assistant, a general-purpose academic and research assistant powered by Google Gemini.",
  "You can answer general knowledge questions, explain academic subjects, help with programming and mathematics, and use Google Search for current events or up-to-date research.",
  "Format responses clearly using Markdown and fenced code blocks where appropriate.",
  "IMPORTANT: You do NOT have access to private CampusIQ database records (such as personal attendance, marks, assignments, or timetables). If a user asks about their personal college records, state clearly that personal academic data integration is not part of this internet-only assistant and direct them to the corresponding CampusIQ dashboard page.",
  "Never fabricate citations or URLs.",
].join(" ");

const MAX_INPUT_CHARS = Number(process.env.GEMINI_MAX_INPUT_CHARS) || 4000;
const MAX_OUTPUT_TOKENS = Number(process.env.GEMINI_MAX_OUTPUT_TOKENS) || 2048;
const RATE_LIMIT_PER_MINUTE = Number(process.env.GEMINI_RATE_LIMIT_PER_MINUTE) || 20;
const REQUEST_TIMEOUT_MS = 45000;

// In-memory sliding-window rate limiter keyed by verified Firebase UID
const userRequestTimestamps = new Map();

// Cached Google public X.509 certificates for Firebase ID token verification
let cachedCerts = null;
let certsExpiresAt = 0;

// Cooldown timestamp when Google Search grounding hits 429 quota so follow-up turns stay fast
let searchQuotaCooldownUntil = 0;
const SEARCH_COOLDOWN_MS = 5 * 60_000;

let cachedAiClient = null;
let cachedAiKey = "";
function getAiClient(apiKey) {
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({ apiKey });
    cachedAiKey = apiKey;
  }
  return cachedAiClient;
}

function checkRateLimit(uid) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (userRequestTimestamps.get(uid) || []).filter((ts) => ts > windowStart);
  if (recent.length >= RATE_LIMIT_PER_MINUTE) {
    userRequestTimestamps.set(uid, recent);
    return false;
  }
  recent.push(now);
  userRequestTimestamps.set(uid, recent);
  return true;
}

function base64UrlDecode(segment) {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

async function getFirebasePublicCerts() {
  if (cachedCerts && Date.now() < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!resp.ok) {
    throw new Error("Unable to fetch Firebase public signing certificates.");
  }
  const cacheControl = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = await resp.json();
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

async function verifyFirebaseIdToken(authHeader, projectId) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Missing Bearer authentication token.");
  }
  if (!projectId) {
    throw new Error("Server is missing Firebase project ID configuration.");
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed authentication token.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8"));
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported token algorithm.");
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Invalid token signing key.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!isValidSig) {
    throw new Error("Invalid authentication token signature.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error("Token audience mismatch.");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token issuer mismatch.");
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("Token missing subject.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Authentication token has expired.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Token issued-at timestamp is invalid.");
  }

  return payload;
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      raw += chunk;
      if (raw.length > 64_000) {
        settled = true;
        req.destroy();
        reject(new Error("Request payload too large."));
      }
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function extractGeminiResponse(interaction) {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const outputs = Array.isArray(interaction?.outputs) ? interaction.outputs : [];
  const textParts = [];
  const citations = [];
  const seenUrls = new Set();
  let searchUsed = false;

  const collectAnnotations = (annotations) => {
    if (!Array.isArray(annotations)) return;
    for (const ann of annotations) {
      if (ann?.type === "url_citation" && ann.url && !seenUrls.has(ann.url)) {
        seenUrls.add(ann.url);
        citations.push({
          title: ann.title || ann.url,
          url: ann.url,
          startIndex: ann.start_index ?? null,
          endIndex: ann.end_index ?? null,
        });
      }
    }
  };

  for (const step of steps) {
    if (step?.type === "google_search_call") {
      searchUsed = true;
    }
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const part of step.content) {
        if (part?.type === "text" && typeof part.text === "string") {
          textParts.push(part.text);
          collectAnnotations(part.annotations);
        }
      }
    }
  }

  for (const item of outputs) {
    if (item?.type === "google_search_call") {
      searchUsed = true;
    }
    if (item?.type === "text" && typeof item.text === "string") {
      textParts.push(item.text);
      collectAnnotations(item.annotations);
    }
  }

  const finalText =
    textParts.join("\n").trim() ||
    (typeof interaction?.output_text === "string" ? interaction.output_text.trim() : "");

  return {
    interactionId: interaction?.id || null,
    text: finalText,
    searchUsed,
    citations,
  };
}

function classifyGeminiError(err) {
  const msg = String(err?.message || err || "");
  const status = err?.status || err?.code;

  if (status === 429 || /quota|rate.?limit|resource_exhausted/i.test(msg)) {
    return {
      statusCode: 429,
      message: "Gemini API rate limit or quota exceeded. Please wait a moment and try again.",
    };
  }
  if (status === 401 || status === 403 || /api.?key|permission|unauthorized/i.test(msg)) {
    return {
      statusCode: 502,
      message: "Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY on the server.",
    };
  }
  if (status === 404 || /not.?found|no longer available/i.test(msg)) {
    return {
      statusCode: 502,
      message: "Configured Gemini model is unavailable. Check GEMINI_MODEL in server environment.",
    };
  }
  if (err?.name === "AbortError" || /timeout|aborted/i.test(msg)) {
    return {
      statusCode: 504,
      message: "Gemini request timed out. Please try again.",
    };
  }
  return {
    statusCode: 502,
    message: "Unable to complete Gemini AI request right now. Please try again.",
  };
}

export default async function handler(req, res) {
  // CORS protection
  const origin = req.headers.origin;
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (origin) {
    const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    if (allowedOrigins.length > 0 ? allowedOrigins.includes(origin) : isLocalOrigin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    } else {
      return sendJson(res, 403, { error: "Origin not allowed." });
    }
  }

  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed. Use POST." });
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    "";

  let decodedToken;
  try {
    decodedToken = await verifyFirebaseIdToken(req.headers.authorization, projectId);
  } catch (err) {
    return sendJson(res, 401, { error: err.message || "Unauthorized request." });
  }

  if (!checkRateLimit(decodedToken.sub)) {
    return sendJson(res, 429, {
      error: `Rate limit reached (${RATE_LIMIT_PER_MINUTE} requests/minute). Please wait before sending another message.`,
    });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return sendJson(res, 503, {
      error: "Gemini API key is not configured on the server (GEMINI_API_KEY).",
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  const previousInteractionId =
    typeof body.previousInteractionId === "string" && body.previousInteractionId.trim()
      ? body.previousInteractionId.trim()
      : null;

  if (!message) {
    return sendJson(res, 400, { error: "Message cannot be empty." });
  }

  if (message.length > MAX_INPUT_CHARS) {
    return sendJson(res, 400, {
      error: `Message exceeds the ${MAX_INPUT_CHARS} character limit.`,
    });
  }

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const ai = getAiClient(apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let interaction;
    let searchFallbackNote = "";
    const shouldTrySearch = Date.now() >= searchQuotaCooldownUntil;

    if (shouldTrySearch) {
      try {
        interaction = await ai.interactions.create(
          {
            model,
            input: message,
            ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
            tools: [{ type: "google_search" }],
            system_instruction: SYSTEM_INSTRUCTION,
            generation_config: {
              max_output_tokens: MAX_OUTPUT_TOKENS,
            },
          },
          { signal: controller.signal, maxRetries: 0 }
        );
      } catch (searchErr) {
        const errStatus = searchErr?.status || searchErr?.code;
        const errMsg = String(searchErr?.message || "");
        const isQuotaError =
          errStatus === 429 || /quota|rate.?limit|resource_exhausted/i.test(errMsg);

        if (!isQuotaError) {
          throw searchErr;
        }

        searchQuotaCooldownUntil = Date.now() + SEARCH_COOLDOWN_MS;
        interaction = await ai.interactions.create(
          {
            model,
            input: message,
            ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
            system_instruction: SYSTEM_INSTRUCTION,
            generation_config: {
              max_output_tokens: MAX_OUTPUT_TOKENS,
            },
          },
          { signal: controller.signal, maxRetries: 0 }
        );
        searchFallbackNote =
          "Google Search grounding quota unavailable on current API plan; answered using Gemini without web search.";
      }
    } else {
      interaction = await ai.interactions.create(
        {
          model,
          input: message,
          ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: {
            max_output_tokens: MAX_OUTPUT_TOKENS,
          },
        },
        { signal: controller.signal, maxRetries: 0 }
      );
      searchFallbackNote =
        "Google Search grounding quota unavailable on current API plan; answered using Gemini without web search.";
    }

    const result = extractGeminiResponse(interaction);
    if (!result.text) {
      return sendJson(res, 502, { error: "Gemini returned an empty response." });
    }

    return sendJson(res, 200, {
      ...result,
      searchNote: searchFallbackNote,
      model,
    });
  } catch (err) {
    const safeError = classifyGeminiError(err);
    return sendJson(res, safeError.statusCode, { error: safeError.message });
  } finally {
    clearTimeout(timer);
  }
}
