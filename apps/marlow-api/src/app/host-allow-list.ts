import { forbidden } from '@org/marlow-api-errors';
import { FastifyInstance } from 'fastify';

const LOOPBACK_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

/** A bracketed IPv6 address or a name/IPv4 address, then an optional port. */
const HOST_HEADER = /^(\[[0-9a-f:.]+\]|[^:@/\s[\]]+)(?::\d+)?$/i;

const parseHostname = (header: string | undefined): string | undefined =>
  header === undefined
    ? undefined
    : HOST_HEADER.exec(header)?.[1]?.toLowerCase();

/** `MARLOW_HOST` holds a bare IPv6 address; a Host header brackets it. */
const toHeaderHostname = (bindHost: string): string =>
  (bindHost.includes(':') ? `[${bindHost}]` : bindHost).toLowerCase();

/**
 * Rejects requests whose Host header names neither loopback nor the configured
 * bind host. Marlow has no authentication, so without this a web page could
 * point its own domain at 127.0.0.1 (DNS rebinding) and call Marlow as if it
 * were same-origin. The browser still sends the page's domain as Host.
 *
 * Only the hostname is compared: a page cannot choose it freely, but it can
 * choose the port. `onRequest` runs before Fastify parses the body.
 */
export const registerHostAllowList = (
  fastify: FastifyInstance,
  bindHost: string,
): void => {
  const allowed = new Set([...LOOPBACK_HOSTNAMES, toHeaderHostname(bindHost)]);

  fastify.addHook('onRequest', async (request) => {
    const hostname = parseHostname(request.headers.host);
    if (hostname === undefined || !allowed.has(hostname)) {
      throw forbidden('Host header is not allowed');
    }
  });
};
