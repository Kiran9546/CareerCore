import "./env.js";
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { mlBaseUrl, getSkillGap, predictCareer, pingMlService, resetMlState } from "../services/mlClient.js";
import { analyzeSkillGap, skillNames } from "../services/skillGap.js";

/**
 * The API's client for the Flask ML service, against a fake service on
 * localhost. Skill gaps must never wait for a sleeping service and must be
 * the same whoever works them out; career prediction needs the service and
 * says so when it cannot answer.
 */

let behave = () => ({ status: 200, body: {} });
const seen = [];
const fake = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    seen.push(req.url);
    const r = behave(req, raw ? JSON.parse(raw) : null);
    if (r.hang) return; // never answers, like a service that is still asleep
    res.writeHead(r.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(r.body));
  });
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
const savedUrl = process.env.ML_SERVICE_URL;
process.env.ML_SERVICE_URL = `http://127.0.0.1:${fake.address().port}/`;

const realConsole = { error: console.error, warn: console.warn };
beforeEach(() => {
  resetMlState();
  seen.length = 0;
  console.error = console.warn = () => {};
});
after(async () => {
  Object.assign(console, realConsole);
  process.env.ML_SERVICE_URL = savedUrl;
  delete process.env.ML_TIMEOUT_MS;
  fake.closeAllConnections();
  await new Promise((r) => fake.close(r));
});

const SKILLS = [{ name: "Python", proficiency: 4 }];
const REQUIRED = [{ name: "Python", weight: 0.9 }, { name: "Docker", weight: 0.7 }];

test("ML_SERVICE_URL is accepted as people paste it into a dashboard", () => {
  assert.equal(mlBaseUrl({ ML_SERVICE_URL: "careercore-ml.onrender.com" }), "https://careercore-ml.onrender.com");
  assert.equal(mlBaseUrl({ ML_SERVICE_URL: " https://careercore-ml.onrender.com/ " }), "https://careercore-ml.onrender.com");
  assert.equal(mlBaseUrl({ ML_SERVICE_URL: "http://ml-service:5000" }), "http://ml-service:5000");
  assert.equal(mlBaseUrl({}), "http://localhost:5000");
});

test("the API's calculation gives exactly what the Python service gives", () => {
  const index = JSON.parse(fs.readFileSync(new URL("../../ml-service/artifacts/skill_index.json", import.meta.url), "utf-8"));
  assert.deepEqual(skillNames(), index.skill_names, "same skills, same order: retrain the model after changing seed/skills.json");

  const cases = JSON.parse(fs.readFileSync(new URL("./fixtures/skillGapParity.json", import.meta.url), "utf-8"));
  assert.ok(cases.length >= 30);
  for (const c of cases) assert.deepEqual(analyzeSkillGap(c.student, c.required, c.topN), c.expected);
});

test("a sleeping service: the skill gap comes back at once, and one wake-up starts in the background", async () => {
  behave = () => ({ hang: true });
  const started = Date.now();
  const results = await Promise.all(Array.from({ length: 10 }, () => getSkillGap(SKILLS, REQUIRED)));
  assert.ok(Date.now() - started < 1000, "nobody waits for the service to wake");
  for (const r of results) assert.deepEqual(r, { available: true, ...analyzeSkillGap(SKILLS, REQUIRED) });

  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(seen, ["/health"], "ten requests share one wake-up");
  fake.closeAllConnections();
});

test("an awake service is used; if it stops answering, one request waits briefly and the rest do not", async () => {
  behave = (req, body) =>
    req.url === "/health"
      ? { status: 200, body: { modelLoaded: true } }
      : { status: 200, body: { skillScore: 83.8, gaps: [], echo: body } };
  assert.deepEqual(await pingMlService(), { ok: true, modelLoaded: true });
  const used = await getSkillGap(SKILLS, REQUIRED, 5);
  assert.equal(used.skillScore, 83.8, "answered by the service");
  assert.deepEqual(used.echo, { studentSkills: SKILLS, requiredSkills: REQUIRED, topN: 5 });

  // Pages that analyse many students skip the network altogether.
  seen.length = 0;
  assert.equal((await getSkillGap(SKILLS, REQUIRED, 5, { local: true })).available, true);
  assert.deepEqual(seen, []);

  behave = () => ({ hang: true });
  let started = Date.now();
  assert.equal((await getSkillGap(SKILLS, REQUIRED)).available, true);
  assert.ok(Date.now() - started < 4000, "gives up after 2.5 s");
  started = Date.now();
  for (let i = 0; i < 5; i++) assert.equal((await getSkillGap(SKILLS, REQUIRED)).available, true);
  assert.ok(Date.now() - started < 500, "later requests do not wait");
  fake.closeAllConnections();
});

test("an error from the service falls back to the same calculation", async () => {
  behave = (req) => (req.url === "/health" ? { status: 200, body: {} } : { status: 500, body: {} });
  await pingMlService();
  assert.deepEqual(await getSkillGap(SKILLS, REQUIRED), { available: true, ...analyzeSkillGap(SKILLS, REQUIRED) });
});

test("career prediction uses the service, and is never made up when it cannot answer", async () => {
  behave = () => ({ status: 200, body: { topPrediction: "ML Engineer", predictions: [{ careerPath: "ML Engineer", confidence: 0.5 }] } });
  assert.equal((await predictCareer({ cgpa: 8 })).topPrediction, "ML Engineer");

  behave = () => ({ status: 503, body: { error: "The career model is still loading" } });
  const loading = await predictCareer({ cgpa: 8 });
  assert.equal(loading.available, false);
  assert.deepEqual(loading.predictions, []);

  process.env.ML_TIMEOUT_MS = "1000";
  behave = () => ({ hang: true });
  const started = Date.now();
  assert.equal((await predictCareer({ cgpa: 8 })).available, false);
  assert.ok(Date.now() - started < 4000, "gives up at ML_TIMEOUT_MS");
});
