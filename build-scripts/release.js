'use strict';

/**
 * One-command release script:
 *   npm run release
 *   npm run release -- "Added new feature"
 *   npm run release -- minor "Big feature update"
 *
 * Bumps version in package.json, app/index.html, and version.json,
 * commits all changes, and pushes to origin/main so GitHub Actions
 * automatically builds and publishes the new Windows Setup.exe.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const pkgPath = path.join(root, 'package.json');
const htmlPath = path.join(root, 'app', 'index.html');
const verPath = path.join(root, 'version.json');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const currentVersion = pkg.version;

// Parse args: optional bump type (patch|minor|major|x.y.z) and optional summary
const args = process.argv.slice(2);
let bumpType = 'patch';
let summary = '';

if (args.length > 0) {
  if (['patch', 'minor', 'major'].includes(args[0]) || /^\d+\.\d+\.\d+$/.test(args[0])) {
    bumpType = args[0];
    summary = args.slice(1).join(' ').trim();
  } else {
    summary = args.join(' ').trim();
  }
}

function nextVersion(cur, type) {
  if (/^\d+\.\d+\.\d+$/.test(type)) return type;
  const [maj, min, pat] = cur.split('.').map(Number);
  if (type === 'major') return `${maj + 1}.0.0`;
  if (type === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

const newVersion = nextVersion(currentVersion, bumpType);
if (!summary) summary = `Release v${newVersion} — Improvements and updates`;
const today = new Date().toISOString().split('T')[0];

console.log(`Bumping version: ${currentVersion} -> ${newVersion}`);

// 1. Update package.json
pkg.version = newVersion;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

// 2. Update APP_VERSION in app/index.html
let html = fs.readFileSync(htmlPath, 'utf8');
const versionRegex = /const APP_VERSION='[^']+';/;
if (!versionRegex.test(html)) {
  console.error('Could not find const APP_VERSION in app/index.html');
  process.exit(1);
}
html = html.replace(versionRegex, `const APP_VERSION='${newVersion}';`);
fs.writeFileSync(htmlPath, html, 'utf8');

// 3. Update version.json
const verData = JSON.parse(fs.readFileSync(verPath, 'utf8'));
verData.version = newVersion;
verData.summary = summary;
verData.changelog = `• ${summary}`;
verData.downloadUrl = 'https://github.com/ahmedyasinofficial/POS-System/releases/latest/download/Pets-Life-Care-POS-Setup.exe';
verData.releaseDate = today;
fs.writeFileSync(verPath, JSON.stringify(verData, null, 2) + '\n', 'utf8');

console.log('Updated package.json, app/index.html, and version.json.');

// 4. Commit and push to main
try {
  execSync('git add -A', { cwd: root, stdio: 'inherit' });
  execSync(`git commit -m "Release v${newVersion}: ${summary.replace(/"/g, '\\"')}"`, { cwd: root, stdio: 'inherit' });
  execSync('git push origin main', { cwd: root, stdio: 'inherit' });
  console.log(`\nReleased v${newVersion}! GitHub Actions is now building Pets-Life-Care-POS-Setup.exe.`);
  console.log('All installed apps will automatically show the update notification.');
} catch (err) {
  console.error('\nGit commit/push failed. Check git status and try again.');
  process.exit(1);
}
