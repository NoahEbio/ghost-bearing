import { describe, expect, it } from "vitest";
import { isGithubPagesHost, resolveOnlineEndpoint } from "../src/client/onlineEndpoint";

describe("online endpoint routing", () => {
  it("keeps local and Render hosts on the same-origin websocket", () => {
    expect(
      resolveOnlineEndpoint({ protocol: "http:", host: "127.0.0.1:3000", hostname: "127.0.0.1" }, true),
    ).toEqual({
      available: true,
      remote: false,
      wsUrl: "ws://127.0.0.1:3000/ws",
      healthUrl: "http://127.0.0.1:3000/api/health",
    });
    expect(
      resolveOnlineEndpoint(
        { protocol: "https:", host: "ghost-bearing.onrender.com", hostname: "ghost-bearing.onrender.com" },
        true,
      ).wsUrl,
    ).toBe("wss://ghost-bearing.onrender.com/ws");
  });

  it("sends GitHub Pages clients to the Render websocket", () => {
    expect(isGithubPagesHost("noahebio.github.io")).toBe(true);
    expect(
      resolveOnlineEndpoint(
        { protocol: "https:", host: "noahebio.github.io", hostname: "noahebio.github.io" },
        false,
      ),
    ).toEqual({
      available: true,
      remote: true,
      wsUrl: "wss://ghost-bearing.onrender.com/ws",
      healthUrl: "https://ghost-bearing.onrender.com/api/health",
    });
  });

  it("refuses online play on a static host that is not GitHub Pages", () => {
    expect(
      resolveOnlineEndpoint({ protocol: "http:", host: "127.0.0.1:4173", hostname: "127.0.0.1" }, false).available,
    ).toBe(false);
  });
});
