export interface ClientIpRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string | undefined } | undefined;
}

/**
 * Extracts the client IP from x-forwarded-for or socket.remoteAddress,
 * falling back to 127.0.0.1 when unavailable.
 */
export function getClientIp(req: ClientIpRequestLike): string {
  const forwarded = req.headers?.["x-forwarded-for"];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;

  if (typeof rawForwarded === "string") {
    const firstIp = rawForwarded.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const socketIp = req.socket?.remoteAddress?.trim();
  if (socketIp) {
    return socketIp;
  }

  return "127.0.0.1";
}