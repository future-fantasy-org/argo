import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead > 0) {
        hash.update(buffer.subarray(0, bytesRead));
      }
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export function writeSha256File(artifactPath) {
  const sha256 = computeFileSha256(artifactPath);
  const fileName = path.basename(artifactPath);
  const checksumPath = `${artifactPath}.sha256`;
  fs.writeFileSync(checksumPath, `${sha256}  ${fileName}\n`, 'utf8');
  return { sha256, checksumPath };
}
