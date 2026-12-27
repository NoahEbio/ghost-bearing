export const RENDER_ONLINE_HOST = "ghost-bearing.onrender.com";

export interface OnlineEndpoint {
  available: boolean;
  remote: boolean;
  wsUrl: string;
  healthUrl: string;
}

export function nodeServerMetaPresent(doc: Pick<Document, "querySelector"> = document): boolean {
  return doc.querySelector('meta[name="ghost-bearing-server"]')?.getAttribute("content") === "node";
}

export function isGithubPagesHost(hostname: string): boolean {
  return hostname === "github.io" || hostname.endsWith(".github.io");
}

export function resolveOnlineEndpoint(
  location: { protocol: string; host: string; hostname: string },
  nodeServer: boolean,
): OnlineEndpoint {
  if (nodeServer) {
    const wsProto = location.protocol === "https:" ? "wss" : "ws";
    const httpProto = location.protocol === "https:" ? "https" : "http";
    return {
      available: true,
      remote: false,
      wsUrl: `${wsProto}://${location.host}/ws`,
      healthUrl: `${httpProto}://${location.host}/api/health`,
    };
  }
  if (isGithubPagesHost(location.hostname)) {
    return {
      available: true,
      remote: true,
      wsUrl: `wss://${RENDER_ONLINE_HOST}/ws`,
      healthUrl: `https://${RENDER_ONLINE_HOST}/api/health`,
    };
  }
  return { available: false, remote: false, wsUrl: "", healthUrl: "" };
}

export async function wakeRemoteServer(
  healthUrl: string,
  attempts = 10,
  waitMs = 1200,
): Promise<boolean> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(healthUrl, { cache: "no-store" });
      if (response.ok) return true;
    } catch {
      /* Render free tier can take a few seconds to wake. */
    }
    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  return false;
}
