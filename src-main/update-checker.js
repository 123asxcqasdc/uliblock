const fs = require('fs');
const http = require('http');
const https = require('https');
const settings = require('./settings');
const UpdateWindow = require('./windows/update');
const packageJSON = require('../package.json');

const REPO = '123asxcqasdc/uliblock';
const LATEST_RELEASE_URL = `https://github.com/${REPO}/releases/latest`;
const currentVersion = packageJSON.version;

const isWritablePath = (targetPath) => {
  try {
    fs.accessSync(targetPath, fs.constants.W_OK);
    return true;
  } catch (_e) {
    return false;
  }
};

/**
 * Returns the expected installer/AppImage asset filename for the current OS & arch,
 * or null if this platform has no single fixed asset filename.
 * @param {string} version
 * @returns {string | null}
 */
const getExpectedAssetNameForPlatform = (version) => {
  const cleanVersion = String(version || '').replace(/^v/i, '');
  if (!cleanVersion) return null;

  if (process.platform === 'win32') {
    return `UliBlock-Setup-${cleanVersion}-x64.msi`;
  }

  if (process.platform === 'linux') {
    const isArm64 = process.arch === 'arm64';
    const currentAppImage = process.env.APPIMAGE;
    if (currentAppImage && isWritablePath(currentAppImage)) {
      const appImageArch = isArm64 ? 'arm64' : 'x86_64';
      return `UliBlock-linux-${appImageArch}-${cleanVersion}.AppImage`;
    }
    const installerArch = isArm64 ? 'arm64' : 'x64';
    return `UliBlock-Installer-linux-${installerArch}-${cleanVersion}.AppImage`;
  }

  return null;
};

/**
 * Performs a HEAD request (following redirects) to verify a remote asset URL exists.
 * @param {string} url
 * @param {number} [redirectsLeft]
 * @returns {Promise<boolean>}
 */
const checkRemoteUrlExists = (url, redirectsLeft = 6) => new Promise((resolve) => {
  if (redirectsLeft < 0) {
    resolve(false);
    return;
  }

  let parsedURL;
  try {
    parsedURL = new URL(url);
  } catch (_e) {
    resolve(false);
    return;
  }

  const mod = parsedURL.protocol === 'http:' ? http : https;
  const req = mod.request(url, {
    method: 'HEAD',
    timeout: 10000,
    headers: {
      'user-agent': `${packageJSON.name}/${currentVersion}`
    }
  }, (res) => {
    res.resume();
    const status = res.statusCode || 0;
    if (status >= 200 && status < 300) {
      resolve(true);
      return;
    }
    if (status >= 300 && status < 400 && res.headers.location) {
      const nextUrl = new URL(res.headers.location, url).toString();
      checkRemoteUrlExists(nextUrl, redirectsLeft - 1).then(resolve);
      return;
    }
    resolve(false);
  });

  req.on('timeout', () => {
    req.destroy();
    resolve(false);
  });
  req.on('error', () => resolve(false));
  req.end();
});

/**
 * Fetches GitHub's expanded_assets HTML fragment (no REST API rate limit)
 * to check whether any downloadable asset is attached to the release.
 * @param {string} tag
 * @returns {Promise<boolean>}
 */
const checkExpandedAssetsExist = (tag) => new Promise((resolve) => {
  const url = `https://github.com/${REPO}/releases/expanded_assets/${encodeURIComponent(tag)}`;
  const req = https.get(url, {
    timeout: 10000,
    headers: {
      'user-agent': `${packageJSON.name}/${currentVersion}`
    }
  }, (res) => {
    if (res.statusCode !== 200) {
      res.resume();
      resolve(false);
      return;
    }
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => {
      const html = Buffer.concat(chunks).toString('utf-8');
      resolve(/\/releases\/download\/[^"'\s<>]+/i.test(html));
    });
  });

  req.on('timeout', () => {
    req.destroy();
    resolve(false);
  });
  req.on('error', () => resolve(false));
});

/**
 * Best-effort fetch of release metadata (notes + assets) from GitHub API.
 * Returns null if rate-limited or unavailable.
 * @param {string} tag
 * @returns {Promise<{body: string, assetsCount: number, assetNames: string[]} | null>}
 */
const fetchReleaseMetadata = (tag) => new Promise((resolve) => {
  const apiUrl = `https://api.github.com/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`;
  const req = https.get(apiUrl, {
    timeout: 8000,
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': `${packageJSON.name}/${currentVersion}`
    }
  }, (res) => {
    if (res.statusCode !== 200) {
      res.resume();
      resolve(null);
      return;
    }
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
        const assets = Array.isArray(data.assets) ? data.assets : [];
        resolve({
          body: typeof data.body === 'string' ? data.body : '',
          assetsCount: assets.length,
          assetNames: assets.map((a) => (a && typeof a.name === 'string' ? a.name : '')).filter(Boolean)
        });
      } catch (_e) {
        resolve(null);
      }
    });
  });
  req.on('timeout', () => {
    req.destroy();
    resolve(null);
  });
  req.on('error', () => resolve(null));
});

/**
 * Checks that the release actually has uploaded assets (and the expected asset for this OS
 * if applicable), so we do not prompt users while GitHub Actions is still building.
 * @param {string} tag
 * @param {string} version
 * @param {{body: string, assetsCount: number, assetNames: string[]} | null} metadata
 * @returns {Promise<boolean>}
 */
const releaseHasReadyAssets = async (tag, version, metadata) => {
  if (metadata && metadata.assetsCount === 0) {
    return false;
  }

  const expectedAsset = getExpectedAssetNameForPlatform(version);
  if (expectedAsset) {
    if (metadata && metadata.assetNames.length > 0) {
      return metadata.assetNames.includes(expectedAsset);
    }
    const assetUrl = `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(expectedAsset)}`;
    return checkRemoteUrlExists(assetUrl);
  }

  if (metadata) {
    return metadata.assetsCount > 0;
  }

  return checkExpandedAssetsExist(tag);
};

/**
 * Determines whether the update checker is allowed to run in this build.
 * @returns {boolean}
 */
const isUpdateCheckerAllowed = () => {
  if (process.env.ULIBLOCK_DISABLE_UPDATE_CHECKER) {
    return false;
  }
  return true;
};

/**
 * Resolves the latest release tag via HTTP redirect on github.com/.../releases/latest
 * (avoids GitHub REST API rate limits).
 * @param {string} url
 * @param {number} [redirectsLeft]
 * @returns {Promise<{tag: string, version: string, releaseUrl: string} | null>}
 */
const resolveLatestReleaseRedirect = (url = LATEST_RELEASE_URL, redirectsLeft = 5) => new Promise((resolve, reject) => {
  if (redirectsLeft < 0) {
    resolve(null);
    return;
  }

  const parsedURL = new URL(url);
  const mod = parsedURL.protocol === 'http:' ? http : https;
  const req = mod.request(url, {
    method: 'HEAD',
    timeout: 12000,
    headers: {
      'user-agent': `${packageJSON.name}/${currentVersion}`
    }
  }, (res) => {
    res.resume();
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      const nextUrl = new URL(res.headers.location, url).toString();
      const tagMatch = nextUrl.match(/\/releases\/tag\/([^/?#]+)/i);
      if (tagMatch) {
        const tag = decodeURIComponent(tagMatch[1]);
        const version = tag.replace(/^v/i, '');
        resolve({
          tag,
          version,
          releaseUrl: nextUrl
        });
        return;
      }
      resolveLatestReleaseRedirect(nextUrl, redirectsLeft - 1).then(resolve, reject);
      return;
    }

    const tagMatch = url.match(/\/releases\/tag\/([^/?#]+)/i);
    if (tagMatch) {
      const tag = decodeURIComponent(tagMatch[1]);
      resolve({
        tag,
        version: tag.replace(/^v/i, ''),
        releaseUrl: url
      });
      return;
    }

    resolve(null);
  });

  req.on('timeout', () => {
    req.destroy(new Error('Timeout checking latest UliBlock release'));
  });
  req.on('error', reject);
  req.end();
});

const checkForUpdates = async () => {
  if (!isUpdateCheckerAllowed() || settings.updateChecker === 'never') {
    return;
  }

  if (UpdateWindow.isOpen()) {
    return;
  }

  const latestInfo = await resolveLatestReleaseRedirect(LATEST_RELEASE_URL);
  if (!latestInfo || !latestInfo.version) {
    return;
  }

  const semverValid = require('semver/functions/valid');
  const semverLt = require('semver/functions/lt');

  const latestVersion = semverValid(latestInfo.version);
  const currentValid = semverValid(currentVersion);
  if (!latestVersion || !currentValid) {
    return;
  }

  const now = Date.now();
  const ignoredUpdate = settings.ignoredUpdate;
  const ignoredUpdateUntil = settings.ignoredUpdateUntil * 1000;
  if (ignoredUpdate === latestVersion && now < ignoredUpdateUntil) {
    return;
  }

  if (semverLt(currentValid, latestVersion)) {
    const metadata = await fetchReleaseMetadata(latestInfo.tag);
    const ready = await releaseHasReadyAssets(latestInfo.tag, latestVersion, metadata);
    if (!ready) {
      return;
    }
    const releaseNotes = metadata ? metadata.body : '';
    UpdateWindow.updateAvailable({
      currentVersion: currentValid,
      latestVersion,
      tag: latestInfo.tag,
      releaseUrl: latestInfo.releaseUrl,
      releaseNotes
    });
  }
};

/**
 * @param {string} version
 * @param {Date} until
 */
const ignoreUpdate = async (version, until) => {
  settings.ignoredUpdate = version;
  settings.ignoredUpdateUntil = Math.floor(until.getTime() / 1000);
  await settings.save();
};

module.exports = {
  isUpdateCheckerAllowed,
  checkForUpdates,
  ignoreUpdate,
  getExpectedAssetNameForPlatform,
  releaseHasReadyAssets
};
