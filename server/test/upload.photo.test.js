import "./env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import express from "express";

// Uploads go to a throwaway folder, set before upload.js reads UPLOAD_DIR.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-upload-"));
process.env.UPLOAD_DIR = dir;
const { handlePhotoUpload, UPLOAD_DIR } = await import("../middleware/upload.js");

let server;
let url;

before(async () => {
  const app = express();
  app.post("/photo", (req, res, next) => { req.user = { _id: "u1" }; next(); }, handlePhotoUpload, (req, res) =>
    res.json({ filename: req.file.filename }),
  );
  await new Promise((r) => { server = app.listen(0, r); });
  url = `http://127.0.0.1:${server.address().port}/photo`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const upload = (name, type) => {
  const form = new FormData();
  form.append("photo", new Blob(["<script>alert(1)</script>"], { type }), name);
  return fetch(url, { method: "POST", body: form });
};

test("a photo's extension comes from its checked type, never the client's filename", async () => {
  const png = await (await upload("evil.html", "image/png")).json();
  assert.equal(png.filename, "u1.png");
  const jpg = await (await upload("evil.js", "image/jpeg")).json();
  assert.equal(jpg.filename, "u1.jpg");
  assert.ok(!fs.readdirSync(UPLOAD_DIR).some((f) => /\.(html|js)$/.test(f)), "no page or script is stored");
});

test("a non-image type is refused", async () => {
  const r = await upload("page.html", "text/html");
  assert.equal(r.status, 400);
});
