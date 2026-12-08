/**
 * A random version 4 UUID. `crypto.randomUUID()` only exists on secure pages (HTTPS or `localhost`), so it
 * fails when the dev server is opened from another device by its network address, such as an iPad on the
 * local network; `crypto.getRandomValues()` works everywhere.
 */
export function createId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // The version (4) and variant (10xx) bits, as RFC 9562 sets them.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
