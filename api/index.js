const express = require("express");
const axios = require("axios");
const cheerio = require("cheerio");
const cors = require("cors");

const app = express();
app.use(cors());

const BASE_URL = "https://animesalt.cx";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36",
  "Referer": BASE_URL + "/"
};

async function fetchHtml(url) {
  const { data } = await axios.get(url, { headers: HEADERS, timeout: 15000 });
  return cheerio.load(data);
}

function extractSlug(url) {
  if (!url) return "";
  return url.replace(/\/+$/, "").split("/").pop() || "";
}

function parseCards($) {
  const items = [];
  const seen = new Set();

  $("article.post, li.post, .post-lst article, .post-lst li").each((_, el) => {
    const linkEl = $(el).find("a[href]").first();
    const url = linkEl.attr("href");
    if (!url || seen.has(url)) return;

    const title =
      $(el).find(".entry-title, h2, h3, .title").first().text().trim() ||
      linkEl.attr("title") ||
      "";
    if (!title) return;

    const imgEl = $(el).find("img").first();
    let poster = imgEl.attr("data-src") || imgEl.attr("src") || "";
    if (poster.startsWith("//")) poster = "https:" + poster;

    const type = url.includes("/episode/")
      ? "episode"
      : url.includes("/movies/")
      ? "movie"
      : "series";

    seen.add(url);
    items.push({
      title,
      slug: extractSlug(url),
      type,
      poster,
      url
    });
  });

  return items;
}

app.get("/", (req, res) => {
  res.json({
    app: "AnimeSalt API",
    status: "ok",
    endpoints: [
      "/home",
      "/search?q=naruto",
      "/anime/:slug",
      "/episode/:slug"
    ]
  });
});

app.get("/home", async (req, res) => {
  try {
    const $ = await fetchHtml(BASE_URL);
    const results = parseCards($);
    res.json({ count: results.length, results });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch home", details: err.message });
  }
});

app.get("/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "Missing query parameter ?q=" });

  try {
    const $ = await fetchHtml(`${BASE_URL}/?s=${encodeURIComponent(q)}`);
    const results = parseCards($);
    res.json({ query: q, count: results.length, results });
  } catch (err) {
    res.status(500).json({ error: "Search failed", details: err.message });
  }
});

app.get("/anime/:slug", async (req, res) => {
  const { slug } = req.params;
  try {
    let $;
    let pageUrl = `${BASE_URL}/series/${slug}/`;
    try {
      $ = await fetchHtml(pageUrl);
    } catch {
      pageUrl = `${BASE_URL}/movies/${slug}/`;
      $ = await fetchHtml(pageUrl);
    }

    const title = $("h1.entry-title, h1").first().text().trim();
    const overview = $(".description p, .entry-content p").first().text().trim();
    const imgEl = $(".post-thumbnail img, .poster img").first();
    let poster = imgEl.attr("data-src") || imgEl.attr("src") || "";
    if (poster.startsWith("//")) poster = "https:" + poster;

    const episodes = [];
    const seenEp = new Set();
    $("a[href*='/episode/']").each((_, el) => {
      const epUrl = $(el).attr("href");
      if (!epUrl || seenEp.has(epUrl)) return;
      seenEp.add(epUrl);
      const epSlug = extractSlug(epUrl);
      const epTitle = $(el).text().trim().replace(/\s+/g, " ") || epSlug;
      episodes.push({
        title: epTitle,
        slug: epSlug,
        url: epUrl
      });
    });

    res.json({
      slug,
      title,
      poster,
      overview,
      url: pageUrl,
      episodesCount: episodes.length,
      episodes
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch anime details", details: err.message });
  }
});

app.get("/episode/:slug", async (req, res) => {
  const { slug } = req.params;
  const pageUrl = `${BASE_URL}/episode/${slug}/`;

  try {
    const $ = await fetchHtml(pageUrl);
    const title = $("h1.entry-title, h1").first().text().trim() || slug;
    const servers = [];

    $("#aa-options iframe, .video-player iframe").each((idx, el) => {
      const rawUrl = $(el).attr("data-src") || $(el).attr("src") || "";
      if (!rawUrl) return;

      if (rawUrl.includes("player.php?data=")) {
        try {
          const urlObj = new URL(rawUrl);
          const encoded = urlObj.searchParams.get("data");
          if (encoded) {
            const decodedStr = Buffer.from(encoded, "base64").toString("utf-8");
            const langList = JSON.parse(decodedStr);
            if (Array.isArray(langList)) {
              langList.forEach((entry) => {
                if (entry.link) {
                  servers.push({
                    name: `Abyss (${entry.language || "Audio"})`,
                    language: entry.language || "Unknown",
                    url: entry.link
                  });
                }
              });
              return;
            }
          }
        } catch (_) {}
      }

      let serverName = `Server ${idx + 1}`;
      if (rawUrl.includes("ravok")) serverName = "Ravok (Multi/Auto)";
      else if (rawUrl.includes("cybervynx")) serverName = "Cybervynx";

      servers.push({
        name: serverName,
        url: rawUrl
      });
    });

    res.json({
      slug,
      title,
      url: pageUrl,
      serversCount: servers.length,
      servers
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch episode streams", details: err.message });
  }
});

module.exports = app;
