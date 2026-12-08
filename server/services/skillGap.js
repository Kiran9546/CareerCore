import fs from "fs";

/**
 * CareerCore — skill-gap analysis inside the API
 * ==============================================
 *
 * The same calculation as analyze_gap() in ml-service/models/skill_gap.py
 * (cosine similarity, then gaps ranked by importance × deficit). It is a
 * fixed formula with no trained model in it, so the API can work it out
 * itself while the ML service is asleep or unreachable, and students get
 * the same real score without waiting (services/mlClient.js decides which).
 *
 * KEEP THE TWO IN STEP. A change to one formula must be made in both;
 * test/ml.client.test.js checks this file against results produced by the
 * Python code (test/fixtures/skillGapParity.json).
 */

/**
 * Skill names in the order the ML service uses. Its skill_index.json is built
 * from this same file; a skill that is not in it is ignored by both.
 */
let names = null;
export const skillNames = () => {
  names ??= JSON.parse(fs.readFileSync(new URL("../seed/skills.json", import.meta.url), "utf-8")).map((s) => s.name);
  return names;
};

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const toVector = (items, all, valueOf) => {
  const value = new Map(items.map((s) => [s.name, clamp01(valueOf(s))]));
  return all.map((name) => value.get(name) ?? 0);
};

/** numpy's rounding: scale, round half to even, scale back. */
const round = (x, digits) => {
  const f = 10 ** digits;
  const scaled = x * f;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const whole = diff > 0.5 || (diff === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  return whole / f;
};

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

export const analyzeSkillGap = (studentSkills, requiredSkills, topN = 10, all = skillNames()) => {
  const student = toVector(studentSkills, all, (s) => Number(s.proficiency ?? 3) / 5);
  const target = toVector(requiredSkills, all, (s) => Number(s.weight ?? 0));
  const weight = new Map(requiredSkills.map((s) => [s.name, Number(s.weight ?? 0)]));

  const norms = Math.sqrt(dot(student, student)) * Math.sqrt(dot(target, target));
  const similarity = norms === 0 ? 0 : dot(student, target) / norms;

  const gaps = [];
  const matched = [];
  all.forEach((name, i) => {
    if (target[i] <= 0) return; // not required for this career path
    const importance = weight.get(name);
    if (target[i] > student[i]) {
      const deficit = target[i] - student[i];
      gaps.push({
        skill: name,
        importance: round(importance, 2),
        currentLevel: round(student[i] * 5, 1),
        targetLevel: round(target[i] * 5, 1),
        deficit: round(deficit, 3),
        priority: round(importance * deficit, 4),
      });
    } else {
      matched.push({ skill: name, importance: round(importance, 2), level: round(student[i] * 5, 1) });
    }
  });
  // Stable sorts, as in Python: equal values keep the skill list's order.
  gaps.sort((a, b) => b.priority - a.priority);
  matched.sort((a, b) => b.importance - a.importance);

  return {
    similarity: round(similarity, 4),
    matchPercent: round(similarity * 100, 2),
    skillScore: round(similarity * 100, 2),
    gaps: gaps.slice(0, topN),
    totalGaps: gaps.length,
    matched,
    matchedCount: matched.length,
    requiredCount: requiredSkills.length,
  };
};
