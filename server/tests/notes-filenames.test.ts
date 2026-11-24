// Slice 2: file names — path tricks, Windows-reserved characters, long and non-English names,
// duplicates. Saved files must stay inside the course folder whatever the name is.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive, upload, uploadParts } from "./helpers/upload.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});
afterEach(async () => assert.ok(await stillAlive(app)));

const MD = "# Topic\nSome real notes text.\n";

/** Every file under dir, relative. */
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name]);

const hasLoneSurrogate = (s: string) => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

describe("names that try to escape the folder", () => {
  for (const [raw, expected] of [
    ["../../evil.md", "evil.md"],
    ["..\\..\\evil2.md", "evil2.md"],
    ["/etc/passwd.md", "passwd.md"],
    ["C:\\Windows\\win.md", "win.md"],
  ]) {
    test(`"${raw}" → saved as "${expected}", only <uuid> files written inside the course`, async () => {
      const course = await newCourse(app, "Paths");
      const r = await upload(app, course, raw, MD);
      assert.equal(r.status, 201, JSON.stringify(r.data));
      assert.equal(r.data.fileName, expected);
      const files = walk(app.dataDir);
      const uuid = "[0-9a-f-]{36}";
      for (const f of files) {
        assert.match(f, new RegExp(`^(courses\\.json|courses/${uuid}/(notes/${uuid}\\.json|uploads/${uuid}\\.md))$`), `unexpected file ${f}`);
      }
    });
  }
});

describe("odd characters", () => {
  test('Windows-reserved characters <>:"|?* are stripped from the shown name', async () => {
    const course = await newCourse(app, "Chars");
    const r = await upload(app, course, "a<b>c:d|e?f*g.md", MD);
    assert.equal(r.status, 201);
    assert.equal(r.data.fileName, "abcdefg.md");
  });

  test("reserved device names (CON.md, nul.txt) upload fine (stored by id)", async () => {
    const course = await newCourse(app, "Dev");
    assert.equal((await upload(app, course, "CON.md", MD)).status, 201);
    assert.equal((await upload(app, course, "nul.txt", "text")).status, 201);
  });

  test("control characters via RFC 5987 filename* are removed", async () => {
    const course = await newCourse(app, "Ctl");
    const rawHeader = `Content-Disposition: form-data; name="file"; filename*=UTF-8''bad%0A%09name%07.md\r\nContent-Type: text/markdown`;
    const r = await uploadParts(app, course, [{ rawHeader, data: MD }]);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.doesNotMatch(r.data.fileName, /[\u0000-\u001f]/);
    assert.match(r.data.fileName, /\.md$/);
  });

  for (const name of ["محاضرة ١ - الشبكات العصبية.md", "📚 notes 😀.md", "Ünïcödé — résumé.txt", "日本語ノート.md"]) {
    test(`unicode name "${name}" is kept exactly`, async () => {
      const course = await newCourse(app, "Uni");
      const r = await upload(app, course, name, MD);
      assert.equal(r.status, 201);
      assert.equal(r.data.fileName, name);
      const list = (await api(app, "GET", `/api/courses/${course}/notes`)).data;
      assert.equal(list[0].fileName, name);
    });
  }

  test("empty filename → 400 { error }", async () => {
    const course = await newCourse(app, "Empty");
    const r = await upload(app, course, "", MD);
    assert.equal(r.status, 400);
    assert.ok(isJsonError(r));
  });
});

describe("long names", () => {
  test("300-char name → capped at 120 chars, extension kept", async () => {
    const course = await newCourse(app, "Long");
    const r = await upload(app, course, "n".repeat(300) + ".md", MD);
    assert.equal(r.status, 201);
    assert.ok(r.data.fileName.length <= 120, `${r.data.fileName.length} chars`);
    assert.match(r.data.fileName, /^n+\.md$/);
  });

  test("capping a long emoji/Arabic name never cuts a character in half", async () => {
    const course = await newCourse(app, "Cut");
    for (const [i, name] of ["a".repeat(115) + "😀😀😀.md", "😀".repeat(80) + ".md", "b".repeat(114) + "😀😀😀😀.txt"].entries()) {
      const r = await upload(app, course, name, MD + i);
      assert.equal(r.status, 201);
      assert.ok(!hasLoneSurrogate(r.data.fileName), `name ${i} ends with a broken character: ${JSON.stringify(r.data.fileName.slice(-4))}`);
    }
  });
});

describe("duplicates", () => {
  test("same name twice → 409 { error }; case-insensitive; original kept", async () => {
    const course = await newCourse(app, "Dup");
    const first = await upload(app, course, "Week1.md", MD);
    assert.equal(first.status, 201);
    for (const name of ["Week1.md", "WEEK1.MD", "week1.md"]) {
      const r = await upload(app, course, name, MD);
      assert.equal(r.status, 409, name);
      assert.ok(isJsonError(r));
    }
    const list = (await api(app, "GET", `/api/courses/${course}/notes`)).data;
    assert.deepEqual(list.map((n: any) => n.id), [first.data.id]);
  });

  test("names that only differ after cleaning count as duplicates ('a?.md' vs 'a.md')", async () => {
    const course = await newCourse(app, "Dup2");
    assert.equal((await upload(app, course, "a.md", MD)).status, 201);
    assert.equal((await upload(app, course, "a?.md", MD)).status, 409);
  });
});
