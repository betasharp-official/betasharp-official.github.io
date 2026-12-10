// Release sources. The key is used in the URL (?source=<key>) so links can be shared.
const SOURCES = {
  official: { label: "Official", owner: "betasharp-official" },
  millenniumambiguity: { label: "Other", owner: "millennIumAMbiguity"},
};
const REPO = "betasharp";
const DEFAULT_SOURCE = "official";


// One cache entry per source, filled on first use only.
// Stores the promise so switching back mid-fetch doesn't fetch twice.
const releaseCache = {};

let currentSource = null;

function getSourceFromUrl() {
  const key = new URLSearchParams(window.location.search).get("source");
  return key && SOURCES[key.toLowerCase()] ? key.toLowerCase() : DEFAULT_SOURCE;
}

function getReleases(sourceKey) {
  if (!releaseCache[sourceKey]) {
    const { owner } = SOURCES[sourceKey];
    const url = `https://git.gay/api/v1/repos/${owner}/${REPO}/releases`;
    releaseCache[sourceKey] = fetch(url, {
      headers: {
        // This enables rendered HTML (body_html)
        Accept: "application/vnd.github+json",
      },
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .catch((error) => {
        delete releaseCache[sourceKey]; // allow retry next time
        throw error;
      });
  }
  return releaseCache[sourceKey];
}

function buildSourceSwitch() {
  const switcher = document.getElementById("source-switch");
  Object.entries(SOURCES).forEach(([key, source]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.source = key;
    button.textContent = source.label;
    button.setAttribute("role", "tab");
    button.onclick = () => selectSource(key, true);
    switcher.appendChild(button);
  });
}

async function selectSource(sourceKey, updateUrl) {
  if (sourceKey === currentSource) return;
  currentSource = sourceKey;

  document.querySelectorAll("#source-switch button").forEach((button) => {
    const active = button.dataset.source === sourceKey;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active);
  });

  if (updateUrl) {
    const url = new URL(window.location.href);
    if (sourceKey === DEFAULT_SOURCE) url.searchParams.delete("source");
    else url.searchParams.set("source", sourceKey);
    history.pushState({ source: sourceKey }, "", url);
  }

  const container = document.getElementById("releases");
  container.replaceChildren(statusMessage("Loading releases…"));

  try {
    const releases = await getReleases(sourceKey);
    if (currentSource !== sourceKey) return; // user switched while loading
    container.replaceChildren();
    if (releases.length === 0) {
      container.appendChild(statusMessage("No releases found."));
    } else {
      renderReleases(releases, container);
    }
  } catch (error) {
    if (currentSource !== sourceKey) return;
    container.replaceChildren(statusMessage(`Failed to load releases (${error.message}).`));
  }
}

function statusMessage(text) {
  const p = document.createElement("p");
  p.className = "releases-status";
  p.textContent = text;
  return p;
}

function renderReleases(releases, container) {
  releases.forEach((release) => {
    const div = document.createElement("a");
    div.className = "release";
    div.onclick = function (event) {
      if (event.target.nodeName === "H3" || event.target.nodeName === "SPAN") {
        window.location = release.html_url;
      }
    };

    const title = document.createElement("h3");
    title.textContent = release.name || release.tag_name;

    if (release.prerelease) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Pre-release";
      title.appendChild(badge);
    }

    const assetsDiv = document.createElement("div");
    assetsDiv.className = "assets";

    if (release.assets.length === 0) {
      const noAssets = document.createElement("p");
      noAssets.textContent = "No downloadable files.";
      assetsDiv.appendChild(noAssets);
    } else {
      const groups = groupByPlatform(release.assets);
      if (groups) {
        groups.forEach((group) => assetsDiv.appendChild(renderPlatformGroup(release, group)));
      } else {
        release.assets.forEach((asset) => {
          const assetWrapper = document.createElement("div");
          assetWrapper.appendChild(assetLink(release, asset, asset.name));

          const downloadCount = document.createElement("p");
          downloadCount.textContent = `${asset.download_count} ↓`;
          assetWrapper.appendChild(downloadCount);

          assetsDiv.appendChild(assetWrapper);
        });
      }
    }

    const date = document.createElement("p");
    const releaseDate = new Date(release.published_at);
    date.textContent = `${releaseDate.toLocaleDateString()}`;
    title.appendChild(date);

    div.appendChild(title);
    div.appendChild(assetsDiv);

    if (release.reactions && release.reactions.total_count > 0) {
      const reactionsDiv = document.createElement("div");
      reactionsDiv.className = "reactions";

      const reactionMap = {
        "+1": "👍",
        //"-1": "👎",
        laugh: "😄",
        hooray: "🎉",
        //confused: "😕",
        heart: "❤️",
        rocket: "🚀",
        eyes: "👀",
      };

      Object.entries(reactionMap).forEach(([key, emoji]) => {
        const count = release.reactions[key];
        if (count && count > 0) {
          const span = document.createElement("span");
          span.textContent = `${emoji} ${count}`;
          reactionsDiv.appendChild(span);
        }
      });

      if (reactionsDiv.childElementCount > 0) {
        div.appendChild(reactionsDiv);
      }
    }

    container.appendChild(div);
  });
}

// Asset names like "client-win-x64.zip": optional component, then os-arch.
const PLATFORM_ASSET = /^(?:(.+)-)?(win|linux|osx)-([a-z0-9]+)\.zip$/i;
const OS_LABELS = { win: "Windows", linux: "Linux", osx: "macOS" };
const OS_ORDER = ["win", "linux", "osx"];
const HIDDEN_IN_GROUPS = ["manifest.json"];

// Returns platform groups when the release ships for 2+ platforms, otherwise null
// (so older single-file releases keep the flat layout).
function groupByPlatform(assets) {
  const groups = new Map();
  for (const asset of assets) {
    if (HIDDEN_IN_GROUPS.includes(asset.name.toLowerCase())) continue;
    const match = PLATFORM_ASSET.exec(asset.name);
    if (!match) return null; // unknown file: don't risk hiding it
    const [, component, os, arch] = match;
    const key = `${os.toLowerCase()}-${arch.toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, { os: os.toLowerCase(), arch: arch.toLowerCase(), files: [], downloads: 0 });
    }
    const group = groups.get(key);
    group.files.push({ asset, component });
    group.downloads += asset.download_count;
  }
  if (groups.size < 2) return null;

  return [...groups.values()].sort(
    (a, b) => OS_ORDER.indexOf(a.os) - OS_ORDER.indexOf(b.os) || a.arch.localeCompare(b.arch),
  );
}

// One button per platform; clicking it opens a popup with a button per file.
function renderPlatformGroup(release, group) {
  const wrapper = document.createElement("div");
  const platformLabel = `${OS_LABELS[group.os] || group.os} ${group.arch}`;

  // Only one file for this platform: plain download button, no popup.
  if (group.files.length === 1) {
    const { asset } = group.files[0];
    const link = assetLink(release, asset, platformLabel);
    link.title = asset.name;
    wrapper.appendChild(link);

    const downloadCount = document.createElement("p");
    downloadCount.textContent = `${asset.download_count} ↓`;
    wrapper.appendChild(downloadCount);
    return wrapper;
  }

  wrapper.className = "platform";

  const toggle = document.createElement("a");
  toggle.href = "#";
  toggle.className = "platform-toggle";
  toggle.setAttribute("role", "button");
  toggle.setAttribute("aria-haspopup", "true");
  toggle.setAttribute("aria-expanded", "false");
  toggle.textContent = `${platformLabel} ▾`;
  wrapper.appendChild(toggle);

  const downloadCount = document.createElement("p");
  downloadCount.textContent = `${group.downloads} ↓`;
  wrapper.appendChild(downloadCount);

  const menu = document.createElement("div");
  menu.className = "platform-menu";
  menu.hidden = true;
  group.files
    .sort((a, b) => (a.component || "").localeCompare(b.component || ""))
    .forEach(({ asset, component }) => {
      const item = document.createElement("div");
      const label = component ? component[0].toUpperCase() + component.slice(1) : "Download";
      const link = assetLink(release, asset, label);
      link.title = asset.name;
      item.appendChild(link);

      const count = document.createElement("p");
      count.textContent = `${asset.download_count} ↓`;
      item.appendChild(count);

      menu.appendChild(item);
    });
  wrapper.appendChild(menu);

  toggle.onclick = (event) => {
    event.preventDefault();
    const opening = menu.hidden;
    closePlatformMenus();
    if (opening) {
      menu.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
    }
  };

  return wrapper;
}

function closePlatformMenus() {
  document.querySelectorAll(".platform-menu").forEach((menu) => (menu.hidden = true));
  document
    .querySelectorAll(".platform-toggle")
    .forEach((toggle) => toggle.setAttribute("aria-expanded", "false"));
}

document.addEventListener("click", (event) => {
  if (!event.target.closest(".platform")) closePlatformMenus();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closePlatformMenus();
});

function assetLink(release, asset, text) {
  const link = document.createElement("a");
  link.href = asset.browser_download_url;
  link.textContent = text;
  link.download = (release.name || release.tag_name) + "-" + asset.name;
  return link;
}

window.addEventListener("popstate", () => selectSource(getSourceFromUrl(), false));

buildSourceSwitch();
selectSource(getSourceFromUrl(), false);
