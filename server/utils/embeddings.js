// Turns text into a "meaning fingerprint" (384 numbers) with a small multilingual model
// that runs inside Node: no API, no tokens, no GPU. Posts about the same thing get
// similar fingerprints even in different words or languages (Hindi included).
//
// Model: sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 (Apache-2.0), Node build
// Xenova/paraphrase-multilingual-MiniLM-L12-v2 (~130 MB). Picked over multilingual-e5-small/base
// after a test on Hindi, Hinglish and English sample posts (Dec 18 2026): it put the nearest
// post on the same subject 9 of 12 times (e5: 7 of 12) with a much clearer gap between topics.
// It downloads once from huggingface.co into MODEL_CACHE_DIR (a Docker volume) and is
// unloaded after 15 idle minutes to give the memory (~400 MB) back.
const path = require("path");

const MODEL_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const EMBEDDING_MODEL = "para-minilm-v1"; // saved on posts; change it to make the job redo all posts
const DIMENSIONS = 384;
const IDLE_UNLOAD_MS = 15 * 60 * 1000;
const MAX_CHARS = 1000; // the model reads ~128 tokens; the start of a post carries its subject

let extractorPromise = null;
let idleTimer = null;
let disabledReason = null;

const loadExtractor = async () => {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = process.env.MODEL_CACHE_DIR || path.join(__dirname, "..", ".model-cache");
  env.allowRemoteModels = true;
  console.log(`[Embeddings] Loading ${MODEL_ID} (first time downloads it)...`);
  const extractor = await pipeline("feature-extraction", MODEL_ID, { dtype: "q8" });
  console.log("[Embeddings] Model ready.");
  return extractor;
};

const scheduleUnload = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const pending = extractorPromise;
    extractorPromise = null;
    try {
      const extractor = await pending;
      if (extractor && typeof extractor.dispose === "function") await extractor.dispose();
      console.log("[Embeddings] Unloaded after being idle.");
    } catch { /* it was never loaded */ }
  }, IDLE_UNLOAD_MS);
  if (idleTimer.unref) idleTimer.unref();
};

const isEnabled = () => process.env.SMART_FEED_ENABLED === "true" && !disabledReason;

// Returns 384 numbers (length 1, so a dot product is the similarity), or null if the text
// is empty or the model is not available. Never throws.
const embed = async (text) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
  if (!clean || !isEnabled()) return null;
  try {
    if (!extractorPromise) extractorPromise = loadExtractor();
    const extractor = await extractorPromise;
    scheduleUnload();
    const output = await extractor(clean, { pooling: "mean", normalize: true });
    const vector = Array.from(output.data, (v) => Math.round(v * 1e6) / 1e6);
    return vector.length === DIMENSIONS ? vector : null;
  } catch (err) {
    extractorPromise = null;
    console.error("[Embeddings] Failed:", err.message);
    return null;
  }
};

module.exports = { embed, EMBEDDING_MODEL, DIMENSIONS, isEnabled };
