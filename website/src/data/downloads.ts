export type DownloadPlatform = "windows" | "macos" | "linux" | "other";

export const GITHUB_LATEST_RELEASE_URL =
  "https://github.com/LeNomade75/Kami-Launcher/releases/latest";

const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/LeNomade75/Kami-Launcher/releases/latest";

export function detectDownloadPlatform(): DownloadPlatform {
  if (typeof navigator === "undefined") return "other";

  const userAgent = navigator.userAgent.toLowerCase();
  const platform = (navigator.platform || "").toLowerCase();

  // Mobile operating systems do not have a supported desktop installer.
  if (/android|iphone|ipad|ipod/.test(userAgent)) return "other";
  if (/mac/.test(platform) || /macintosh|mac os/.test(userAgent)) return "macos";
  if (/win/.test(platform) || /windows/.test(userAgent)) return "windows";
  if (/linux/.test(platform) || /linux/.test(userAgent)) return "linux";

  return "other";
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubRelease {
  assets?: GitHubReleaseAsset[];
}

const ASSET_PATTERNS: Record<Exclude<DownloadPlatform, "other">, RegExp> = {
  windows: /-Windows-x64-setup\.exe$/i,
  macos: /-macOS-universal\.dmg$/i,
  linux: /-Linux-amd64\.AppImage$/i,
};

/**
 * Resolve the newest matching release asset at click time, so the website
 * never needs a hard-coded release version.
 */
export async function downloadLatestBuild(platform: DownloadPlatform): Promise<void> {
  if (platform === "other") {
    window.location.assign(GITHUB_LATEST_RELEASE_URL);
    return;
  }

  try {
    const response = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`GitHub API responded with ${response.status}`);

    const release = (await response.json()) as GitHubRelease;
    const pattern = ASSET_PATTERNS[platform];
    const asset = release.assets?.find((candidate) => pattern.test(candidate.name));

    if (!asset?.browser_download_url) {
      throw new Error(`No installer found for ${platform}`);
    }

    window.location.assign(asset.browser_download_url);
  } catch (error) {
    console.error("Unable to resolve the latest Kami Launcher installer:", error);
    window.location.assign(GITHUB_LATEST_RELEASE_URL);
  }
}
