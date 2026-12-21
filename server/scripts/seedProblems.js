// Adds the first "Problems we solve" from scripts/data/problems-seed.json.
// Only adds problems whose page address (slug) isn't in the database yet, so it never
// overwrites edits made in the dashboard. Safe to run again.
//   docker exec -it devsync-backend node scripts/seedProblems.js --dry-run
//   docker exec -it devsync-backend node scripts/seedProblems.js
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
require("../db/conn");
const Problem = require("../models/problemSchema");
const { cleanInput } = require("../router/problems");
const seed = require("./data/problems-seed.json");

const dryRun = process.argv.includes("--dry-run");

(async () => {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve) => mongoose.connection.once("open", resolve));
  }
  let added = 0;
  for (const item of seed) {
    if (await Problem.exists({ slug: item.slug })) {
      console.log(`skip  ${item.slug} (already there)`);
      continue;
    }
    const data = cleanInput({ ...item, status: "published" });
    console.log(`${dryRun ? "would add" : "add"}  ${item.slug}`);
    if (!dryRun) await Problem.create({ ...data, slug: item.slug, publishedAt: new Date() });
    added++;
  }
  console.log(`${dryRun ? "Would add" : "Added"} ${added} of ${seed.length}.${dryRun ? " Run again without --dry-run to save." : ""}`);
  if (!dryRun && added && process.env.CLOUDFLARE_DEPLOY_WEBHOOK) {
    await fetch(process.env.CLOUDFLARE_DEPLOY_WEBHOOK, { method: "POST" }).catch(console.error);
    console.log("Website rebuild started.");
  }
  await mongoose.disconnect();
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
