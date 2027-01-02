import fs from 'node:fs';
import path from 'node:path';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function main() {
  const [, , rawTag, outputPath] = process.argv;
  if (!rawTag || !rawTag.trim()) {
    console.error('Usage: node scripts/extract-release-notes.mjs <tag-or-version> [output-path]');
    process.exit(1);
  }

  const version = rawTag.trim().replace(/^v/i, '');
  if (!version) {
    console.error(`Invalid tag or version: ${rawTag}`);
    process.exit(1);
  }

  const changelogPath = path.resolve(process.cwd(), 'CHANGELOG.md');
  if (!fs.existsSync(changelogPath)) {
    console.error(`CHANGELOG.md not found at ${changelogPath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
  const lines = content.split('\n');
  const targetHeaderRe = new RegExp(`^##\\s+\\[${escapeRegExp(version)}\\](?:\\s+-\\s+.*)?\\s*$`);
  const nextReleaseRe = /^##\s+\[[^\]]+\]/;

  const startIndex = lines.findIndex((line) => targetHeaderRe.test(line));
  if (startIndex === -1) {
    console.error(`Release section for version "${version}" not found in CHANGELOG.md`);
    process.exit(1);
  }

  const sectionLines = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    if (nextReleaseRe.test(lines[i])) {
      break;
    }
    sectionLines.push(lines[i]);
  }

  const trimmedBody = sectionLines
    .join('\n')
    .trim()
    .replace(/^###\s+/gm, '## ');

  if (!trimmedBody) {
    console.error(`Release section for version "${version}" is empty`);
    process.exit(1);
  }

  const formatted = `# Aphrodite Stable Release\n\n${trimmedBody}\n`;

  if (outputPath) {
    const resolvedOut = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, formatted, 'utf8');
  } else {
    process.stdout.write(formatted);
  }
}

main();
