import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "android", "app", "src", "main", "assets", "would");

fs.mkdirSync(path.join(ASSETS_DIR, "themes"), { recursive: true });
fs.mkdirSync(path.join(ASSETS_DIR, "plugins"), { recursive: true });

fs.copyFileSync(
    path.join(ROOT, "src", "network", "discord-domains.txt"),
    path.join(ASSETS_DIR, "discord-domains.txt")
);
fs.copyFileSync(
    path.join(ROOT, "src", "shared", "badges.json"),
    path.join(ASSETS_DIR, "badges.json")
);
fs.copyFileSync(
    path.join(ROOT, "src", "plugins", "profileStyle", "index.js"),
    path.join(ASSETS_DIR, "plugins", "profileStyle.js")
);
fs.copyFileSync(
    path.join(ROOT, "src", "plugins", "modSettings", "index.js"),
    path.join(ASSETS_DIR, "plugins", "modSettings.js")
);
fs.copyFileSync(
    path.join(ROOT, "src", "plugins", "mobileLayout", "index.js"),
    path.join(ASSETS_DIR, "plugins", "mobileLayout.js")
);

for (const file of fs.readdirSync(path.join(ROOT, "src", "themes"))) {
    if (file.endsWith(".css")) {
        fs.copyFileSync(
            path.join(ROOT, "src", "themes", file),
            path.join(ASSETS_DIR, "themes", file)
        );
    }
}

console.log("[sync-android-assets] Synced themes, plugins, domains, and badges to Android assets.");
