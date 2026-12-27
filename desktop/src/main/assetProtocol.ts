import fs from 'node:fs/promises';
import path from 'node:path';
import { protocol } from 'electron';
import { ARGO_DESKTOP_APP_SCHEME } from '../shared/bridge.js';
import { buildContentSecurityPolicy, resolveLocalAssetPath, type SecurityOriginOptions } from './security.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function mimeTypeForFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

export function registerAppSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ARGO_DESKTOP_APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: false,
      },
    },
  ]);
}

export function installLocalAssetProtocol(webDistDir: string, securityOptions: SecurityOriginOptions = {}): void {
  const csp = buildContentSecurityPolicy(securityOptions);

  protocol.handle(ARGO_DESKTOP_APP_SCHEME, async (request) => {
    const resolved = resolveLocalAssetPath(webDistDir, request.url);
    if (!resolved) {
      return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    let filePath = resolved;
    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
    } catch {
      // Fallback to index.html for SPA routes without an explicit file extension.
      if (!path.extname(filePath)) {
        filePath = path.join(path.resolve(webDistDir), 'index.html');
      } else {
        return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    }

    try {
      const data = await fs.readFile(filePath);
      const headers: Record<string, string> = {
        'Content-Type': mimeTypeForFile(filePath),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      };
      if (filePath.endsWith('.html')) {
        headers['Content-Security-Policy'] = csp;
      }
      return new Response(data, { status: 200, headers });
    } catch {
      return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  });
}
