/**
 * Minimal, zero-dependency, loopback-only gRPC server-streaming client built on node:http2.
 * Supports only server-streaming calls to 127.0.0.1:<port> with plaintext HTTP/2 (h2c),
 * gRPC Length-Prefixed-Message framing (identity/gzip/deflate), Trailers-Only and trailing
 * status decoding, and cooperative cancellation.
 */

import http2 from 'node:http2';
import { EventEmitter } from 'node:events';
import { gunzipSync, inflateSync } from 'node:zlib';

const DEFAULT_MAX_RECEIVE_LENGTH = 8 * 1024 * 1024;
const LOOPBACK_TARGET_RE = /^127\.0\.0\.1:(\d+)$/;

export const status = Object.freeze({
  OK: 0,
  CANCELLED: 1,
  UNKNOWN: 2,
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  UNIMPLEMENTED: 12,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  UNAUTHENTICATED: 16,
});

export const credentials = Object.freeze({
  createInsecure() { return Object.freeze({}); },
});

export class Metadata {
  constructor() { this._map = new Map(); }
  set(key, value) {
    const k = String(key).toLowerCase();
    this._map.set(k, String(value));
  }
  get(key) {
    const v = this._map.get(String(key).toLowerCase());
    return v === undefined ? [] : [v];
  }
  entries() { return this._map.entries(); }
}

function parseLoopbackTarget(target) {
  if (typeof target !== 'string') throw new Error('gRPC target must be 127.0.0.1:<port>');
  const m = LOOPBACK_TARGET_RE.exec(target.trim());
  if (!m) throw new Error('gRPC target must be loopback 127.0.0.1:<port>');
  const port = Number(m[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('gRPC port must be 1-65535');
  return { target: '127.0.0.1:' + port, port };
}

function decodeGrpcMessage(raw) {
  if (raw == null || raw === '') return '';
  const text = Array.isArray(raw) ? raw.join(', ') : String(raw);
  try { return decodeURIComponent(text); } catch { return text; }
}

function parseGrpcStatus(raw) {
  if (raw == null || raw === '') return null;
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function mapHttpStatus(httpStatus) {
  if (httpStatus === 400) return status.INTERNAL;
  if (httpStatus === 401) return status.UNAUTHENTICATED;
  if (httpStatus === 403) return status.PERMISSION_DENIED;
  if (httpStatus === 404) return status.UNIMPLEMENTED;
  if (httpStatus === 429 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return status.UNAVAILABLE;
  return status.UNKNOWN;
}

function frameMessage(payload) {
  const buf = payload instanceof Uint8Array
    ? Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength)
    : Buffer.alloc(0);
  const out = Buffer.allocUnsafe(5 + buf.length);
  out[0] = 0; // uncompressed
  out.writeUInt32BE(buf.length, 1);
  buf.copy(out, 5);
  return out;
}

function decompress(payload, encoding, maxOutputLength) {
  const enc = String(encoding ?? 'identity').toLowerCase().trim();
  if (!enc || enc === 'identity') throw new Error('compressed flag set with identity encoding');
  if (enc === 'gzip') return gunzipSync(payload, { maxOutputLength });
  if (enc === 'deflate') return inflateSync(payload, { maxOutputLength });
  throw new Error('unsupported grpc-encoding: ' + enc);
}

export class Client {
  constructor(target, _creds, options = {}) {
    const parsed = parseLoopbackTarget(target);
    this._target = parsed.target;
    this._port = parsed.port;
    const maxLen = Number(options?.['grpc.max_receive_message_length']);
    this._maxReceiveLength = Number.isInteger(maxLen) && maxLen > 0 ? maxLen : DEFAULT_MAX_RECEIVE_LENGTH;
    this._session = null;
    this._sessions = new Set();
    this._activeCalls = new Set();
    this._closed = false;
  }

  getChannel() {
    return { getTarget: () => this._target };
  }

  _ensureSession() {
    if (this._session && !this._session.closed && !this._session.destroyed) return this._session;
    const session = http2.connect('http://127.0.0.1:' + this._port);
    this._session = session;
    this._sessions.add(session);
    const failSession = (err) => {
      if (this._session === session) this._session = null;
      const details = err?.message ? String(err.message) : 'telemetry connection unavailable';
      for (const entry of [...this._activeCalls]) {
        if (entry.session === session) entry.fail(status.UNAVAILABLE, details, err);
      }
    };
    session.on('error', (err) => failSession(err));
    session.on('goaway', () => {
      if (this._session === session) this._session = null;
      let hasActive = false;
      for (const entry of this._activeCalls) {
        if (entry.session === session) { hasActive = true; break; }
      }
      if (!hasActive) {
        try { session.close(); } catch { /* already closed */ }
      }
    });
    session.on('close', () => {
      this._sessions.delete(session);
      failSession(null);
    });
    return session;
  }

  makeServerStreamRequest(path, serialize, deserialize, request, metadata) {
    if (typeof path !== 'string' || !path.startsWith('/')) {
      throw new Error('gRPC method path must start with "/"');
    }
    const call = new EventEmitter();
    if (this._closed) {
      call.cancel = () => {};
      queueMicrotask(() => {
        if (call.listenerCount('error') > 0) call.emit('error', { code: status.UNAVAILABLE, details: 'client closed' });
        call.emit('status', { code: status.UNAVAILABLE, details: 'client closed' });
      });
      return call;
    }

    const headers = {
      ':method': 'POST',
      ':path': path,
      'content-type': 'application/grpc',
      te: 'trailers',
      'grpc-accept-encoding': 'identity,gzip,deflate',
      'user-agent': 'dsh-sc-telemetry-http2/1.0',
    };
    if (metadata && typeof metadata.entries === 'function') {
      for (const [k, v] of metadata.entries()) {
        const lower = String(k).toLowerCase();
        if (lower.startsWith(':') || lower === 'content-type' || lower === 'te') continue;
        headers[lower] = String(v);
      }
    }

    const maxLen = this._maxReceiveLength;
    let settled = false;
    let cancelled = false;
    let httpStatus = null;
    let grpcEncoding = 'identity';
    let trailerStatus = null;
    let trailerMessage = '';
    let pending = Buffer.alloc(0);
    let stream = null;
    let session = null;

    const entry = {
      session: null,
      fail(code, details, err) {
        if (trailerStatus !== null) { settle(trailerStatus, trailerMessage); return; }
        if (httpStatus !== null && httpStatus !== 200) { settle(mapHttpStatus(httpStatus), 'HTTP status ' + httpStatus); return; }
        settle(code, details, err);
      },
      cancel(reason = 'cancelled by client') {
        if (settled) return;
        cancelled = true;
        try {
          if (stream && !stream.closed && !stream.destroyed) stream.close(http2.constants.NGHTTP2_CANCEL);
        } catch { /* already closed */ }
        settle(status.CANCELLED, reason);
      },
    };

    const settle = (code, details = '', err = null) => {
      if (settled) return;
      settled = true;
      this._activeCalls.delete(entry);
      const finalDetails = String(details ?? '');
      if (code !== status.OK && call.listenerCount('error') > 0) {
        const errorObj = new Error(finalDetails || ('gRPC status ' + code));
        errorObj.code = code;
        errorObj.details = finalDetails;
        if (err && typeof err === 'object') errorObj.cause = err;
        call.emit('error', errorObj);
      }
      call.emit('status', { code, details: finalDetails });
    };

    const abortStream = (code, details) => {
      try {
        if (stream && !stream.closed && !stream.destroyed) stream.close(http2.constants.NGHTTP2_CANCEL);
      } catch { /* already closed */ }
      settle(code, details);
    };

    call.cancel = () => {
      entry.cancel('cancelled by client');
    };

    const consume = (chunk) => {
      if (settled) return;
      const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      pending = pending.length === 0 ? piece : Buffer.concat([pending, piece]);
      let offset = 0;
      while (offset + 5 <= pending.length) {
        const compressed = pending[offset];
        const msgLen = pending.readUInt32BE(offset + 1);
        if (msgLen > maxLen) {
          abortStream(status.RESOURCE_EXHAUSTED, 'gRPC message exceeds max receive length');
          return;
        }
        if (compressed !== 0 && compressed !== 1) {
          abortStream(status.INTERNAL, 'invalid gRPC compression flag: ' + compressed);
          return;
        }
        if (offset + 5 + msgLen > pending.length) break;
        const rawPayload = pending.subarray(offset + 5, offset + 5 + msgLen);
        offset += 5 + msgLen;
        let payload = rawPayload;
        if (compressed === 1) {
          try {
            payload = decompress(rawPayload, grpcEncoding, maxLen);
          } catch (err) {
            if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
              abortStream(status.RESOURCE_EXHAUSTED, 'decompressed gRPC message exceeds max receive length');
            } else {
              abortStream(status.INTERNAL, 'failed to decompress gRPC message: ' + (err?.message ?? err));
            }
            return;
          }
        }
        let message;
        try {
          message = typeof deserialize === 'function' ? deserialize(payload) : payload;
        } catch (err) {
          abortStream(status.INTERNAL, 'failed to deserialize gRPC message: ' + (err?.message ?? err));
          return;
        }
        call.emit('data', message);
        if (settled) return;
      }
      if (offset > 0) pending = offset === pending.length ? Buffer.alloc(0) : Buffer.from(pending.subarray(offset));
    };

    try {
      session = this._ensureSession();
      entry.session = session;
      this._activeCalls.add(entry);
      stream = session.request(headers);
    } catch (err) {
      queueMicrotask(() => settle(status.UNAVAILABLE, err?.message ?? String(err), err));
      return call;
    }

    stream.on('response', (respHeaders) => {
      if (settled) return;
      const st = Number(respHeaders?.[':status']);
      if (Number.isInteger(st)) httpStatus = st;
      if (respHeaders?.['grpc-encoding']) grpcEncoding = String(respHeaders['grpc-encoding']);
      const gs = parseGrpcStatus(respHeaders?.['grpc-status']);
      if (gs !== null) {
        trailerStatus = gs;
        trailerMessage = decodeGrpcMessage(respHeaders?.['grpc-message']);
      }
    });

    stream.on('data', consume);

    stream.on('trailers', (trailers) => {
      const gs = parseGrpcStatus(trailers?.['grpc-status']);
      if (gs !== null) {
        trailerStatus = gs;
        trailerMessage = decodeGrpcMessage(trailers?.['grpc-message']);
      }
    });

    stream.on('end', () => {
      if (settled) return;
      if (cancelled) { settle(status.CANCELLED, 'cancelled by client'); return; }
      if (trailerStatus !== null) {
        if (trailerStatus === status.OK && pending.length > 0) {
          settle(status.INTERNAL, 'incomplete gRPC frame at end of stream');
          return;
        }
        settle(trailerStatus, trailerMessage);
        return;
      }
      if (httpStatus !== null && httpStatus !== 200) {
        settle(mapHttpStatus(httpStatus), 'HTTP status ' + httpStatus);
        return;
      }
      settle(status.UNAVAILABLE, 'stream ended without grpc-status');
    });

    stream.on('error', (err) => {
      if (settled) return;
      if (cancelled) { settle(status.CANCELLED, 'cancelled by client', err); return; }
      settle(status.UNAVAILABLE, err?.message ?? String(err), err);
    });

    stream.on('close', () => {
      if (settled) return;
      if (cancelled || stream.rstCode === http2.constants.NGHTTP2_CANCEL) {
        settle(status.CANCELLED, 'cancelled');
        return;
      }
      if (trailerStatus !== null) { settle(trailerStatus, trailerMessage); return; }
      if (httpStatus !== null && httpStatus !== 200) {
        settle(mapHttpStatus(httpStatus), 'HTTP status ' + httpStatus);
        return;
      }
      settle(status.UNAVAILABLE, 'stream closed without grpc-status');
    });

    try {
      const payload = typeof serialize === 'function' ? serialize(request) : request;
      stream.end(frameMessage(payload));
    } catch (err) {
      queueMicrotask(() => abortStream(status.INTERNAL, 'failed to send request: ' + (err?.message ?? err)));
    }

    return call;
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    for (const entry of [...this._activeCalls]) {
      entry.cancel('client closed');
    }
    this._session = null;
    for (const session of [...this._sessions]) {
      if (!session.destroyed) {
        try { session.destroy(); } catch { /* already closed */ }
      }
    }
    this._sessions.clear();
  }
}

export default { status, Metadata, credentials, Client };
