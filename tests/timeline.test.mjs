// The clock: names, words, frames, captions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build, reader, shown, spoken, unbar } from "../assets/film/lib/timeline.js";
import { words } from "../assets/film/lib/thai.js";
import { makeCues, toSrt } from "../scripts/lib/captions.mjs";

// A recording of 2 s in which every character takes the same time, with 0.2 s of silence before it.
const said = text => ({ in: .2, out: 2.2, score: 1, chars: [...Array(text.length)].map((_, i) => [i, i + 1, .2 + 2 * i / text.length, .2 + 2 * (i + 1) / text.length]) });
const film = (extra = {}) => build({
  fps: 30, lang: "en",
  voice: { start: 1, gap: .5, lines: [{ id: "a", text: "one two one", file: "a.wav" }, { id: "b", text: "three four", file: "b.wav" }] },
  marks: { hit: "a:two + 2f" }, shots: [{ id: "s1", at: 0 }, { id: "s2", at: "b - 0.1" }], tail: 1, ...extra,
}, { measured: { "a.wav": 2.5, "b.wav": 2.5 }, align: { a: said("one two one"), b: said("three four") } });

test("lines follow each other by what is heard, not by the length of the files", () => {
  const t = film(), [a, b] = t.lines;
  assert.equal(a.start, 1); assert.equal(a.end, 3); assert.equal(b.start, 3.5);
  assert.ok(Math.abs(a.fileStart - .8) < 1e-9, "the file starts before its first word");
  assert.equal(t.duration, 6.5);
});

test("times are read from words, edges, frames and the end of the film", () => {
  const t = film(), at = reader(t), near = (x, y) => assert.ok(Math.abs(at(x) - y) < 1e-6, `${x} is ${at(x)}, not ${y}`);
  near("a:one", 1); near("a:one#2", 1 + 2 * 8 / 11); near("a.end + 0.4", 3.4); near("b.mid", 4.5); near("a - 3f", .9); near("end - 1.5", 5); near("2.5", 2.5);
  assert.equal(at("hit"), Math.round((1 + 2 * 4 / 11 + 2 / 30) * 30) / 30, "marks stand on whole frames");
  assert.equal(t.shots[0].end, t.shots[1].start);
});

test("a mistake in timeline.json is named", () => {
  assert.throws(() => film({ marks: { x: "nowhere" } }), /unknown name "nowhere"\. Known: a, b/);
  assert.throws(() => film({ marks: { x: "a:five" } }), /does not contain "five"/);
  assert.throws(() => film({ marks: { x: "y", y: "x" } }), /circle: x -> y -> x/);
  assert.throws(() => film({ marks: { a: 1 } }), /used twice/);
  assert.throws(() => film({ marks: { 7: 1 } }), /read as seconds/);
  assert.throws(() => film({ marks: { x: "a+0.4" } }), /with spaces/);
  assert.throws(() => film({ sfx: [{ id: "late", at: 60 }] }), /after the end/);
});

test("shown, spoken and forced breaks", () => {
  const text = "ปี 2014|เล่น [[Steam|สตีม]] กัน";
  assert.equal(shown(text), "ปี 2014เล่น Steam กัน");
  assert.equal(spoken(text), "ปี 2014เล่น สตีม กัน");
  assert.equal(unbar(text), "ปี 2014เล่น [[Steam|สตีม]] กัน");
  assert.equal(shown("on fire 🔥!"), "on fire 🔥!"); assert.equal(spoken("on fire 🔥!"), "on fire !");
});

const cues = (text, extra = {}, more = {}) => makeCues(build({ lang: "th", voice: { lines: [{ id: "a", text, ...more }] }, ...extra }));

test("a bar breaks a caption, and names stay whole", () => {
  assert.deepEqual(cues("เงาหมุน|กลับด้าน").map(c => c.text), ["เงาหมุน", "กลับด้าน"]);
  for (const c of cues("เมื่อปี 2014 โบลิเวียเลยกลับนาฬิกาบนตึกรัฐสภาให้หมุนย้อน")) assert.ok(!/โบ$|^ลิเวีย/.test(c.text), c.text);
  for (const c of cues("ต้มไข่ในน้ำเดือดนานประมาณ 7 นาทีแล้วเอาลงแช่น้ำเย็นทันที")) assert.ok(!/7$|^นาที/.test(c.text), c.text);
});

test("speech without spaces breaks between phrases, not in them", () => {
  const list = text => cues(text).map(c => c.text);
  assert.deepEqual(list("เปิดร้านมาสองปีเต็มแล้วเพิ่งจะมีลูกค้าประจำ"), ["เปิดร้านมาสองปีเต็ม", "แล้วเพิ่งจะมีลูกค้าประจำ"]);
  assert.deepEqual(list("แค่นี้ก็ได้กาแฟดริปหอมๆแล้วครับลองทำดูนะครับ").at(-1), "ลองทำดูนะครับ");
  assert.equal(list("สวัสดีครับวันนี้จะมาเล่าเรื่องการชงกาแฟดริปให้อร่อย")[0], "สวัสดีครับ");
  assert.deepEqual(makeCues(build({ lang: "en", voice: { lines: [{ id: "a", text: "Set the timer for seven minutes, then put the eggs into ice water." }] } })).map(c => c.text),
    ["Set the timer", "for seven minutes,", "then put the eggs", "into ice water."]);
  assert.deepEqual(makeCues(build({ lang: "en", voice: { lines: [{ id: "a", text: "This game is on fire 🔥 and nobody told you" }] } })).map(c => c.text), ["This game is on fire 🔥", "and nobody told you"]);
});

test("a line that is in the picture already stays in the .srt but is not drawn", () => {
  const all = cues("ทำไมเข็มนาฬิกาทั่วโลก ต้องหมุนไปทางขวา", {}, { caption: false });
  assert.ok(all.length && all.every(c => c.hidden));
  assert.match(toSrt(all), /^1\r?\n00:00:00,\d{3} --> 00:00:\d\d,\d{3}\r?\nทำไม/);
});

test("Thai words are not torn", () => {
  assert.deepEqual(words("ไอเดียเทรนด์แบรนด์", "th"), ["ไอเดีย", "เทรนด์", "แบรนด์"]);
  assert.ok(words("เล่นเกมสแลชกัน", "th", ["เกมสแลช"]).includes("เกมสแลช"));
  const names = ["โควิด-19", "ไอโฟน17", "PlayStation 5", "Go"];
  assert.deepEqual(words("โควิด-19 ไอโฟน17 เล่นPlayStation 5ที่บ้าน", "th", names), ["โควิด-19", " ", "ไอโฟน17", " ", "เล่น", "PlayStation 5", "ที่", "บ้าน"]);
  assert.deepEqual(words("Google PlayStation 50", "en", names), ["Google", " ", "PlayStation", " ", "50"]);
  assert.deepEqual(words("เล่นPlayStation", "th"), ["เล่น", "PlayStation"]);
  for (const w of words("เข็มนาฬิกาหมุนไปทางขวา", "th")) assert.ok(!/^[\u0e30-\u0e3a\u0e45\u0e47-\u0e4e]/.test(w), w);
});
