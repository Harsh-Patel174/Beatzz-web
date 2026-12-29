import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import dotenv from 'dotenv';
import { handleApiFetch } from './apiFetchHandler.ts';

dotenv.config();

async function readNodeBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const rawUrl = req.url || '/';
  if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
    return false;
  }

  const host = req.headers.host || 'localhost';
  const fullUrl = new URL(rawUrl, `http://${host}`);

  const headers = new Headers();
  for (const [key, val] of Object.entries(req.headers)) {
    if (Array.isArray(val)) {
      val.forEach((v) => headers.append(key, v));
    } else if (typeof val === 'string') {
      headers.set(key, val);
    }
  }

  const body = await readNodeBody(req);
  const webRequest = new Request(fullUrl.toString(), {
    method: req.method || 'GET',
    headers,
    body: body as BodyInit | undefined,
  });

  const webResponse = await handleApiFetch(webRequest, process.env);

  res.statusCode = webResponse.status;
  webResponse.headers.forEach((val, key) => {
    res.setHeader(key, val);
  });

  if (!webResponse.body) {
    res.end();
    return true;
  }

  const nodeStream = Readable.fromWeb(webResponse.body as Parameters<typeof Readable.fromWeb>[0]);
  nodeStream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  nodeStream.pipe(res);
  return true;
}
