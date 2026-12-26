import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyAction,
  createGame,
  getPlayerView,
  playAiTurn,
  type Coord,
  type GameState,
  type PlayerId,
  type PlayerView,
  type PublicShip,
} from "../game";
import { FLEET_ROSTER, PLAYER_NAMES, SHIP_STATS } from "../game/constants";
import { Board } from "./Board";
import { Hud } from "./Hud";
import { canFireNow, canRotateFromView, fireableFromView, reachableFromView } from "./viewRules";
import type { TurnDirection } from "../game/types";

type Screen = "lobby" | "hotseat" | "ai" | "online";
type ActionMode = "move" | "fire" | "idle";

const ONLINE_NOTICE =
  "Online rooms require the Node server — Solo vs AI and Hot-Seat are ready to play right here.";

function nodeServerAvailable(): boolean {
  return document.querySelector('meta[name="ghost-bearing-server"]')?.getAttribute("content") === "node";
}

interface OnlineState {
  code: string | null;
  you: PlayerId | null;
  waiting: boolean;
  view: PlayerView | null;
  error: string | null;
}

function wsUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${window.location.host}/ws`;
}

function roomFromUrl(): string {
  return new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? "";
}

function isRoomCode(code: string): boolean {
  return /^[A-Z0-9]{6}$/.test(code);
}

function inviteUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}?room=${code}`;
}

function InviteActions({
  code,
  copied,
  onShare,
  onCopy,
}: {
  code: string;
  copied: boolean;
  onShare: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="invite">
      <code data-testid="room-code">{code}</code>
      <p className="invite-url" data-testid="invite-url">
        {inviteUrl(code)}
      </p>
      <div className="invite-actions">
        <button type="button" data-testid="share-invite" onClick={onShare}>
          Share Invite Link
        </button>
        <button type="button" data-testid="copy-link" onClick={onCopy}>
          {copied ? "Copied!" : "Copy Invite Link"}
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>("lobby");
  const [joinCode, setJoinCode] = useState(roomFromUrl());
  const [game, setGame] = useState<GameState | null>(null);
  const [seat, setSeat] = useState<PlayerId>(0);
  const [handoff, setHandoff] = useState<PlayerId | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<ActionMode>("move");
  const [flash, setFlash] = useState("");
  const [onlineNotice, setOnlineNotice] = useState("");
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  const [online, setOnline] = useState<OnlineState>({
    code: roomFromUrl() || null,
    you: null,
    waiting: false,
    view: null,
    error: null,
  });
  const wsRef = useRef<WebSocket | null>(null);
  const aiTimer = useRef<number | null>(null);
  const onlineReady = useRef(false);
  const socketGen = useRef(0);
  const copiedTimer = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteMenuOpen, setInviteMenuOpen] = useState(false);

  const localView = useMemo(() => {
    if (!game) return null;
    return getPlayerView(game, seat);
  }, [game, seat]);

  const view = screen === "online" ? online.view : localView;
  const selected = view?.ships.find((s) => s.id === selectedId) ?? null;

  const highlights = useMemo(() => {
    if (!view || !selected || selected.owner !== view.you) return [];
    if (view.activePlayer !== view.you || view.winner !== null) return [];
    if (mode === "move" && !view.actionsUsed.moved) return reachableFromView(view, selected);
    if (mode === "fire" && canFireNow(view)) return fireableFromView(view, selected);
    return [];
  }, [view, selected, mode]);

  useEffect(() => {
    const code = roomFromUrl();
    if (!code) return;
    setJoinCode(code);
    if (!isRoomCode(code)) return;
    connectOnline("join", code);
    return () => {
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (screen !== "ai" || !game || game.winner !== null) return;
    if (game.activePlayer !== 1) return;
    aiTimer.current = window.setTimeout(() => {
      setGame((current) => (current ? playAiTurn(current) : current));
      setSelectedId(null);
      setMode("move");
    }, 550);
    return () => {
      if (aiTimer.current) window.clearTimeout(aiTimer.current);
    };
  }, [screen, game]);

  useEffect(() => {
    return () => {
      socketGen.current += 1;
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!onlineNotice) return;
    noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [onlineNotice]);

  function resetSelection() {
    setSelectedId(null);
    setMode("move");
  }

  function startLocal(kind: "hotseat" | "ai") {
    setGame(createGame());
    setSeat(0);
    setHandoff(null);
    setScreen(kind);
    setFlash("");
    resetSelection();
  }

  function connectOnline(intent: "create" | "join", code?: string) {
    setOnlineNotice("");
    if (!nodeServerAvailable()) {
      setScreen("lobby");
      setOnlineNotice(ONLINE_NOTICE);
      return;
    }
    const previous = wsRef.current;
    const gen = ++socketGen.current;
    onlineReady.current = false;
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    previous?.close();
    setScreen("online");
    setOnline({ code: code ?? null, you: null, waiting: true, view: null, error: null });
    setFlash("");
    resetSelection();

    ws.addEventListener("open", () => {
      if (intent === "create") ws.send(JSON.stringify({ type: "create" }));
      else ws.send(JSON.stringify({ type: "join", code }));
    });
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data)) as {
        type: string;
        code?: string;
        you?: PlayerId;
        waiting?: boolean;
        view?: PlayerView | null;
        error?: string;
      };
      if (msg.type === "created" || msg.type === "joined") {
        onlineReady.current = true;
        const nextCode = msg.code ?? null;
        setOnline((prev) => ({ ...prev, code: nextCode, you: msg.you ?? prev.you, error: null }));
        if (nextCode) {
          const url = new URL(window.location.href);
          url.searchParams.set("room", nextCode);
          window.history.replaceState({}, "", url);
        }
      }
      if (msg.type === "state") {
        if (msg.view) onlineReady.current = true;
        setOnline((prev) => ({
          ...prev,
          code: msg.code ?? prev.code,
          you: msg.you ?? prev.you,
          waiting: Boolean(msg.waiting),
          view: msg.view ?? null,
          error: null,
        }));
        resetSelection();
      }
      if (msg.type === "error") {
        setOnline((prev) => ({ ...prev, error: msg.error ?? "Request failed." }));
        setFlash(msg.error ?? "Request failed.");
      }
    });
    ws.addEventListener("close", () => {
      if (gen !== socketGen.current || wsRef.current !== ws) return;
      if (!onlineReady.current) {
        setScreen("lobby");
        setOnlineNotice(
          nodeServerAvailable()
            ? "Could not reach the online room. Try Create or Join again."
            : ONLINE_NOTICE,
        );
        return;
      }
      setOnline((prev) => ({ ...prev, error: prev.error ?? "Connection closed." }));
    });
  }

  function sendOnline(payload: unknown) {
    wsRef.current?.send(JSON.stringify(payload));
  }

  function applyLocal(action: Parameters<typeof applyAction>[1]) {
    if (!game) return;
    const result = applyAction(game, action);
    if (!result.ok) {
      setFlash(result.error);
      return;
    }
    setFlash("");
    if (action.type === "endTurn" && screen === "hotseat" && result.state.winner === null) {
      setGame(result.state);
      setHandoff(result.state.activePlayer);
      setSeat(result.state.activePlayer);
      resetSelection();
      return;
    }
    setGame(result.state);
    if (result.state.activePlayer !== seat) resetSelection();
  }

  function onShip(ship: PublicShip) {
    if (!view || ship.owner !== view.you) return;
    setSelectedId(ship.id);
    if (!view.actionsUsed.moved) setMode("move");
    else if (canFireNow(view)) setMode("fire");
  }

  function onTile(coord: Coord) {
    if (!view || !selected) return;
    if (screen === "online") {
      if (mode === "move") sendOnline({ type: "move", shipId: selected.id, to: coord });
      if (mode === "fire") sendOnline({ type: "fire", shipId: selected.id, target: coord });
      return;
    }
    if (mode === "move") applyLocal({ type: "move", shipId: selected.id, to: coord });
    if (mode === "fire") applyLocal({ type: "fire", shipId: selected.id, target: coord });
  }

  function onTurn(direction: TurnDirection) {
    if (!selected) return;
    if (screen === "online") {
      sendOnline({ type: "rotate", shipId: selected.id, direction });
      return;
    }
    applyLocal({ type: "rotate", shipId: selected.id, direction });
  }

  function onEndTurn() {
    if (screen === "online") {
      sendOnline({ type: "endTurn" });
      return;
    }
    applyLocal({ type: "endTurn" });
  }

  function markCopied() {
    setCopied(true);
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
  }

  async function copyRoomLink() {
    if (!online.code) return;
    await navigator.clipboard.writeText(inviteUrl(online.code));
    markCopied();
  }

  async function shareRoomLink() {
    if (!online.code) return;
    const url = inviteUrl(online.code);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Ghost Bearing",
          text: `Join my Ghost Bearing room ${online.code}`,
          url,
        });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copyRoomLink();
  }

  if (screen === "lobby") {
    return (
      <main className="shell lobby" data-testid="lobby">
        <header className="hero">
          <p className="eyebrow">Two-player naval chart</p>
          <h1>Ghost Bearing</h1>
          <p className="lede">
            Capture the flag with a living fleet. Every salvo leaves a smoke trail the enemy can read
            for one turn.
          </p>
        </header>
        <section className="mode-grid">
          <button type="button" className="mode-card" data-testid="mode-hotseat" onClick={() => startLocal("hotseat")}>
            <strong>Hot-Seat</strong>
            <span>Pass-and-play with a privacy handoff between turns.</span>
          </button>
          <button type="button" className="mode-card" data-testid="mode-ai" onClick={() => startLocal("ai")}>
            <strong>Solo vs Tactical AI</strong>
            <span>Take the Azure Fleet against a fog-fair opponent.</span>
          </button>
          <button
            type="button"
            className="mode-card"
            data-testid="mode-create"
            onClick={() => connectOnline("create")}
          >
            <strong>Create Online Room</strong>
            <span>Get a 6-character code and a copyable invite link.</span>
          </button>
          <form
            className="mode-card join-card"
            onSubmit={(e) => {
              e.preventDefault();
              connectOnline("join", joinCode.trim().toUpperCase());
            }}
          >
            <strong>Join Online Room</strong>
            <input
              data-testid="join-code"
              value={joinCode}
              maxLength={6}
              placeholder="ABC123"
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <button type="submit" data-testid="join-room">
              Join
            </button>
          </form>
        </section>
        {onlineNotice && (
          <p ref={noticeRef} className="online-notice" data-testid="online-notice" role="status">
            {onlineNotice}
          </p>
        )}
        <section className="rules-panel" data-testid="rules-panel">
          <h2>Fleet rules</h2>
          <p>
            Each side sails {FLEET_ROSTER.map((ship) => ship.name).join(", ")}. Scout HP is below Cruiser HP, and
            Cruiser HP is below Battleship HP. Battleship shots deal {SHIP_STATS.battleship.damage} damage; Scout and
            Cruiser shots deal 1.
          </p>
          <table>
            <thead>
              <tr>
                <th>Ship</th>
                <th>HP</th>
                <th>Move</th>
                <th>Vis</th>
                <th>Fire</th>
                <th>Dmg</th>
              </tr>
            </thead>
            <tbody>
              {(["scout", "cruiser", "battleship"] as const).map((shipClass) => (
                <tr key={shipClass}>
                  <td>{shipClass === "scout" ? "Scout" : shipClass === "cruiser" ? "Cruiser" : "Battleship"}</td>
                  <td>{SHIP_STATS[shipClass].hp}</td>
                  <td>{SHIP_STATS[shipClass].move}</td>
                  <td>{SHIP_STATS[shipClass].vision}</td>
                  <td>{SHIP_STATS[shipClass].fireRange}</td>
                  <td>{SHIP_STATS[shipClass].damage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    );
  }

  if (screen === "online" && (online.waiting || !online.view)) {
    return (
      <main className="shell lobby waiting-room" data-testid="waiting-room">
        <p className="eyebrow">Ghost Bearing · Online room</p>
        <h1>{online.code ?? "Connecting…"}</h1>
        <p className="lede">Share this code or link. The chart opens when the second captain arrives.</p>
        {online.code && (
          <InviteActions
            code={online.code}
            copied={copied}
            onShare={() => void shareRoomLink()}
            onCopy={() => void copyRoomLink()}
          />
        )}
        {online.error && <p className="error">{online.error}</p>}
        <button
          type="button"
          className="ghost"
          onClick={() => {
            socketGen.current += 1;
            wsRef.current?.close();
            setScreen("lobby");
          }}
        >
          Back
        </button>
      </main>
    );
  }

  if (!view) return null;

  if (handoff !== null && screen === "hotseat") {
    return (
      <main className="shell handoff" data-testid="handoff">
        <p className="eyebrow">Ghost Bearing · Privacy handoff</p>
        <h1>Pass the chart to {PLAYER_NAMES[handoff]}</h1>
        <p className="lede">The previous fleet’s fog of war is hidden. Continue only when the next captain is ready.</p>
        <button
          type="button"
          data-testid="handoff-continue"
          onClick={() => {
            setHandoff(null);
            setFlash("");
          }}
        >
          I am {PLAYER_NAMES[handoff]}
        </button>
      </main>
    );
  }

  const canAct = view.activePlayer === view.you && view.winner === null && (screen !== "ai" || view.you === 0);
  const status =
    flash ||
    (view.winner !== null
      ? `${PLAYER_NAMES[view.winner]} wins by ${view.winReason === "flag" ? "flag capture" : "fleet elimination"}.`
      : canAct && selected
        ? mode === "fire"
          ? `${selected.name} ready — tap an orange tile to fire.`
          : selected.length > 1
            ? `${selected.name} selected — sail a gold tile or turn 90°.`
            : `${selected.name} selected — tap a gold tile to move.`
        : view.smokeTrails.some((t) => t.shooter !== view.you)
          ? "Enemy smoke is on the chart — read the firing line."
          : canAct
            ? "Select a ship, then move and/or fire."
            : "Stand by.");

  return (
    <main className="shell play" data-testid="play-screen">
      <header className="topbar">
        <div>
          <p className="eyebrow">Ghost Bearing</p>
          <strong>{screen === "hotseat" ? "Hot-Seat" : screen === "ai" ? "Solo vs AI" : `Room ${online.code}`}</strong>
        </div>
        <div className="topbar-actions">
          {screen === "online" && online.waiting && online.code && (
            <div className="invite-menu">
              <button
                type="button"
                className="ghost"
                data-testid="invite-menu"
                onClick={() => setInviteMenuOpen((open) => !open)}
              >
                Invite
              </button>
              {inviteMenuOpen && (
                <div className="invite-menu-panel" data-testid="invite-menu-panel">
                  <InviteActions
                    code={online.code}
                    copied={copied}
                    onShare={() => void shareRoomLink()}
                    onCopy={() => void copyRoomLink()}
                  />
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="ghost"
            data-testid="leave-game"
            onClick={() => {
              socketGen.current += 1;
              wsRef.current?.close();
              setScreen("lobby");
              setGame(null);
              setInviteMenuOpen(false);
              window.history.replaceState({}, "", window.location.pathname);
            }}
          >
            Leave
          </button>
        </div>
      </header>
      <div className="play-grid">
        <Board
          view={view}
          selectedId={selectedId}
          mode={mode}
          highlights={highlights}
          onTile={onTile}
          onShip={onShip}
        />
        <Hud
          view={view}
          selected={selected}
          mode={mode}
          status={status}
          canAct={canAct}
          onSelect={onShip}
          onMode={setMode}
          onEndTurn={onEndTurn}
          onTurn={onTurn}
          canTurnLeft={Boolean(selected && canRotateFromView(view, selected, "left"))}
          canTurnRight={Boolean(selected && canRotateFromView(view, selected, "right"))}
        />
      </div>
      {view.winner !== null && (
        <div className="victory" data-testid="victory">
          <h2>{PLAYER_NAMES[view.winner]} wins</h2>
          <p>{view.winReason === "flag" ? "Enemy flag brought home." : "Enemy fleet sent to the bottom."}</p>
        </div>
      )}
    </main>
  );
}
