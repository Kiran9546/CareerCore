import axios from "axios";
import { analyzeSkillGap } from "./skillGap.js";

/**
 * Calls to the Flask ML service. Every function resolves (never throws).
 *
 * On Render's free plan the service sleeps after 15 idle minutes, and waking
 * it took 43 s when measured (it answers in about 0.2 s once awake). Nothing
 * on a student's dashboard may wait for that:
 *
 *   skill gap (the readiness score)  a fixed formula. The ML service is used
 *       while it is known to be awake; otherwise the API works out the same
 *       result itself at once (skillGap.js) and wakes the service meanwhile.
 *   career prediction                needs the trained model, so it waits.
 *       Students reach it after the dashboard, which has started the wake-up.
 */

/**
 * The ML service's address, read when used (not at import, which runs before
 * dotenv loads server/.env). Tolerates the forms people paste into a hosting
 * dashboard: no scheme ("careercore-ml.onrender.com") and trailing slashes.
 */
export const mlBaseUrl = (env = process.env) => {
  const raw = String(env.ML_SERVICE_URL || "").trim() || "http://localhost:5000";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, "");
};

/**
 * How long a career prediction waits. 50 s covers a wake-up and stays under
 * the website's own 60 s request limit; set ML_TIMEOUT_MS to change it.
 */
const timeoutMs = () => {
  const n = parseInt(process.env.ML_TIMEOUT_MS, 10);
  return Number.isFinite(n) && n >= 1000 ? n : 50000;
};

/** The most a skill-gap request waits for a service believed to be awake. */
const SKILL_GAP_TIMEOUT_MS = 2500;
/** An answer this recent means still awake (Render sleeps after 15 idle minutes). */
const AWAKE_FOR_MS = 10 * 60 * 1000;
/** At most one wake-up attempt in this time, however many requests ask. */
const WAKE_GAP_MS = 30 * 1000;

let lastAnswerAt = 0;
let lastWakeAt = 0;
let waking = null;

const post = async (path, body, timeout) => {
  const { data } = await axios.post(`${mlBaseUrl()}${path}`, body, {
    timeout,
    headers: { "Content-Type": "application/json" },
  });
  lastAnswerAt = Date.now();
  return data;
};

/** Ask /health, allowing time for a sleeping service to wake. */
export const pingMlService = async () => {
  try {
    const { data } = await axios.get(`${mlBaseUrl()}/health`, { timeout: 90000 });
    lastAnswerAt = Date.now();
    return { ok: true, modelLoaded: Boolean(data?.modelLoaded) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
};

/** Wake the service in the background; requests share one attempt. */
const wakeMlService = () => {
  if (waking || Date.now() - lastWakeAt < WAKE_GAP_MS) return;
  lastWakeAt = Date.now();
  waking = pingMlService()
    .then((r) => {
      if (r.ok) console.log(`[ml] service reachable at ${mlBaseUrl()} (model ${r.modelLoaded ? "loaded" : "loading"})`);
      else {
        console.warn(
          `[ml] service NOT reachable at ${mlBaseUrl()}: ${r.error}. Check ML_SERVICE_URL. ` +
            "Readiness scores still work; career suggestions need the service.",
        );
      }
    })
    .finally(() => {
      waking = null;
    });
};

/**
 * Skill gap for one student: the same result whichever side works it out.
 * `local: true` skips the network, for pages that analyse many students at
 * once. `available: false` only if the API's own calculation fails too.
 */
export const getSkillGap = async (studentSkills, requiredSkills, topN = 10, { local = false } = {}) => {
  if (!local) {
    if (Date.now() - lastAnswerAt < AWAKE_FOR_MS) {
      try {
        const data = await post("/ml/skill-gap", { studentSkills, requiredSkills, topN }, SKILL_GAP_TIMEOUT_MS);
        return { available: true, ...data };
      } catch (err) {
        lastAnswerAt = 0; // asleep or failing: later requests do not wait for it
        console.error(`ML skill-gap failed, using the API's own calculation: ${err.message}`);
      }
    }
    wakeMlService();
  }

  try {
    return { available: true, ...analyzeSkillGap(studentSkills, requiredSkills, topN) };
  } catch (err) {
    console.error(`Skill-gap calculation failed: ${err.message}`);
    return {
      available: false,
      skillScore: 0,
      similarity: 0,
      matchPercent: 0,
      gaps: [],
      matched: [],
      error: err.message,
    };
  }
};

export const predictCareer = async (profile) => {
  try {
    return { available: true, ...(await post("/ml/predict-career", profile, timeoutMs())) };
  } catch (err) {
    console.error(`ML predict-career failed: ${err.message}`);
    return { available: false, predictions: [], error: err.message };
  }
};

/**
 * When the API starts: wake the ML service and log whether it can be
 * reached. Does nothing in tests.
 *
 * ML_KEEPALIVE=on also pings it every 10 minutes while the API is awake.
 * That is off by default: free Render services share 750 instance hours a
 * month, and when they run out Render suspends all of them. Two services
 * kept awake all day (an uptime monitor on the API is enough) use that up in
 * about 16 days.
 */
let keepAlive = null;
export const startMlKeepAlive = () => {
  if (keepAlive || process.env.NODE_ENV === "test") return;
  wakeMlService();
  if (process.env.ML_KEEPALIVE !== "on") return;
  keepAlive = setInterval(() => pingMlService(), 10 * 60 * 1000);
  keepAlive.unref();
};
export const stopMlKeepAlive = () => {
  if (keepAlive) clearInterval(keepAlive);
  keepAlive = null;
};

/** Tests: forget what has been learned about the service. */
export const resetMlState = () => {
  lastAnswerAt = 0;
  lastWakeAt = 0;
};
