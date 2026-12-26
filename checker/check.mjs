// Looks for new public codes on the official Pokémon TCG Live Bluesky account
// and writes them to public/data/found-codes.json. Run by
// .github/workflows/check-codes.yml. Nothing is shown to visitors from here:
// the website only lists a code after the admin approves it.
import fs from "node:fs";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { findCodes, findReward, findEnd, findNews, findNewsDay } from "./parse.mjs";

const ACCOUNT = "pokemontcglive.bsky.social";
const API = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed";
const OUT = new URL("../public/data/found-codes.json", import.meta.url);
const DAY = 86400000;
const LOOK_BACK_DAYS = 100;     // longest codes so far last about three months
const UNDATED_DAYS = 14;        // codes with no end date drop off after this
const WATCH_DAYS = 30;          // after news of a coming code, check daily for this long
const NEWS_PAGE = "https://community.pokemon.com/en-us/categories/tcg-live-news-announcements";

const get = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r;
};

export async function readFeed(sinceMs) {
  const posts = [];
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const d = await (await get(`${API}?actor=${ACCOUNT}&limit=100&filter=posts_no_replies` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""))).json();
    for (const x of d.feed || []) if (!x.reason) posts.push(x.post);
    cursor = d.cursor;
    const last = d.feed && d.feed[d.feed.length - 1];
    if (!cursor || !last || Date.parse(last.post.record.createdAt) < sinceMs) break;
  }
  return posts.filter((p) => Date.parse(p.record.createdAt) >= sinceMs);
}

export const imagesOf = (post) => {
  const e = post.embed || {};
  return e.images || (e.media && e.media.images) || [];
};

// The end date is small print, so when the whole picture gives nothing, enlarge
// the places where it is printed and try light-on-dark text the other way round.
const AREAS = [
  null,
  { x: 0, y: 0.5, w: 0.6, h: 0.5 },
  { x: 0.45, y: 0.6, w: 0.45, h: 0.4 },
  { x: 0.42, y: 0.6, w: 0.58, h: 0.3 },
  { x: 0, y: 0.78, w: 0.6, h: 0.22 },
  { x: 0.48, y: 0.84, w: 0.32, h: 0.16 },
];
export async function endFromImage(worker, buf, postedAt) {
  const { width, height } = await sharp(buf).metadata();
  for (const a of AREAS) {
    for (const negate of [false, true]) {
      if (!a && negate) continue;
      let img = sharp(buf).greyscale();
      if (a) {
        const w = Math.floor(a.w * width);
        img = img.extract({ left: Math.floor(a.x * width), top: Math.floor(a.y * height), width: w, height: Math.floor(a.h * height) })
          .resize({ width: w * (a.w < 0.4 ? 4 : 2) }).normalise();
        if (negate) img = img.negate();
      }
      const { data } = await worker.recognize(await img.withMetadata({ density: 150 }).png().toBuffer());
      const end = findEnd(data.text, postedAt);
      if (end) return end;
    }
  }
  return null;
}

// Official forum announcements from the last few weeks that mention a coming code.
async function forumNews(now) {
  const list = await (await get(NEWS_PAGE)).text();
  const links = [...new Set(list.match(/https:\/\/community\.pokemon\.com\/en-us\/discussion\/\d+\/[a-z0-9-]+/g) || [])]
    .filter((u) => !/patch-notes|maintenance|rules|welcome/.test(u))
    .sort((a, b) => b.match(/\/(\d+)\//)[1] - a.match(/\/(\d+)\//)[1]).slice(0, 6);
  const out = [];
  for (const url of links) {
    const html = await (await get(url)).text();
    const when = (html.match(/"date(?:Published|Created)":\s*"([^"]+)"/) || [])[1];
    if (!when || now - Date.parse(when) > WATCH_DAYS * DAY) continue;
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<\/(p|h\d|li|div)>/g, ". ").replace(/<[^>]+>/g, " ")
      .replace(/&#0?39;|&rsquo;|&#8217;/g, "\u2019").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");
    const note = findNews(text);
    if (note) out.push({ note, day: findNewsDay(note, when), posted_at: new Date(when).toISOString(), post_url: url, image_url: null });
  }
  return out;
}

const watchEnd = (n) => Math.max(Date.parse(n.posted_at) + WATCH_DAYS * DAY, n.day ? Date.parse(n.day) + 2 * DAY : 0);

async function main() {
  const now = Date.now();

  let old = { codes: [], news: [] };
  try { old = { ...old, ...JSON.parse(fs.readFileSync(OUT, "utf8")) }; } catch { /* first run */ }

  // Normal days are Monday and Thursday. Other days only count while a code is expected.
  const weekday = new Date(now).getUTCDay();
  const expecting = old.news.some((n) => watchEnd(n) > now);
  if (process.env.EVENT === "schedule" && weekday !== 1 && weekday !== 4 && !expecting) {
    console.log("Not a check day and no code is expected. Nothing to do.");
    return;
  }

  const posts = await readFeed(now - LOOK_BACK_DAYS * DAY);
  if (!posts.length) throw new Error("The official account returned no posts");

  const known = new Map(old.codes.map((c) => [c.code, c]));

  const found = new Map();
  let worker;
  for (const post of posts.reverse()) {
    const text = post.record.text || "";
    const codes = findCodes(text);
    if (codes.length !== 1 || found.has(codes[0])) continue;   // reminders list several old codes
    const code = codes[0];
    const posted = post.record.createdAt;
    const image = imagesOf(post)[0];

    let ends = (known.get(code) || {}).ends_at || null;
    if (!ends && image) {
      worker = worker || await createWorker("eng");
      ends = await endFromImage(worker, Buffer.from(await (await get(image.fullsize)).arrayBuffer()), posted);
    }
    if (!ends) ends = findEnd(`${text} ${(image && image.alt) || ""}`, posted);

    if (ends ? Date.parse(ends) <= now : now - Date.parse(posted) > UNDATED_DAYS * DAY) continue;
    found.set(code, {
      code, reward: findReward(text), ends_at: ends, posted_at: posted,
      post_url: `https://bsky.app/profile/${ACCOUNT}/post/${post.uri.split("/").pop()}`,
      image_url: image ? image.fullsize : null,
    });
  }
  if (worker) await worker.terminate();

  let news = posts.map((post) => {
    const text = post.record.text || "";
    const image = imagesOf(post)[0];
    const note = findCodes(text).length ? "" : findNews(text);
    return note && { note, day: findNewsDay(`${note} ${(image && image.alt) || ""}`, post.record.createdAt), posted_at: post.record.createdAt,
      post_url: `https://bsky.app/profile/${ACCOUNT}/post/${post.uri.split("/").pop()}`, image_url: image ? image.fullsize : null };
  }).filter(Boolean);
  try { news.push(...await forumNews(now)); }
  catch (e) {   // the forum is a bonus source: keep what it said last time
    console.log(`Could not read the news page: ${e.message}`);
    news.push(...old.news.filter((n) => n.post_url.startsWith("https://community.")));
  }
  news = news.filter((n) => watchEnd(n) > now).sort((a, b) => b.posted_at.localeCompare(a.posted_at));

  // Lines for the e-mail alert: dated codes that were not in the last result, and
  // news that names today.
  const today = new Date(now).toISOString().slice(0, 10);
  const alerts = [...found.values()].filter((c) => c.ends_at && !known.has(c.code))
    .map((c) => `New official code: ${c.code} (ends ${c.ends_at.slice(0, 10)})`);
  if (news.some((n) => n.day === today)) alerts.push("Pok\u00e9mon said a new code comes out today");
  if (process.env.ALERT_FILE && alerts.length) fs.writeFileSync(process.env.ALERT_FILE, alerts.join("\n") + "\n");

  const out = { last_checked: new Date(now).toISOString(), source: `https://bsky.app/profile/${ACCOUNT}`, codes: [...found.values()].reverse(), news };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`Checked ${posts.length} posts, ${out.codes.length} current code(s):`);
  for (const c of out.codes) console.log(`- ${c.code} | ends ${c.ends_at || "not stated"} | ${c.reward}`);
  for (const n of news) console.log(`- NEWS ${n.posted_at.slice(0, 10)} day ${n.day || "not stated"} | ${n.note}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) await main();
