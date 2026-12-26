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
const SEAT_KEY = "ghost-bearing-seat";
const HEARTBEAT_MS = 20_000;
const PONG_WAIT_MS = 8_000;

function nodeServerAvailable(): boolean {
  return document.querySelector('meta[name="ghost-bearing-server"]')?.getAttribute("content") === "node";
}

interface OnlineState {
  code: string | null;
  you: PlayerId | null;
  waiting: boolean;
  view: PlayerView | null;
  error: string | null;
  revision: number;
  reconnecting: boolean;
}

interface SeatMemory {
  code: string;
  token: string;
  you: PlayerId;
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

function loadSeat(): SeatMemory | null {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(SEAT_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as SeatMemory;
      if (isRoomCode(parsed.code) && parsed.token && (parsed.you === 0 || parsed.you === 1)) return parsed;
    } catch {
      /* ignore broken storage */
    }
  }
  return null;
}

function saveSeat(seat: SeatMemory) {
  const raw = JSON.stringify(seat);
  sessionStorage.setItem(SEAT_KEY, raw);
  localStorage.setItem(SEAT_KEY, raw);
}

function clearSeat() {
  sessionStorage.removeItem(SEAT_KEY);
  localStorage.removeItem(SEAT_KEY);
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
    revision: 0,
    reconnecting: false,
  });
  const [endTurnPending, setEndTurnPending] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const aiTimer = useRef<number | null>(null);
  const onlineReady = useRef(false);
  const socketGen = useRef(0);
  const copiedTimer = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteMenuOpen, setInviteMenuOpen] = useState(false);
  const gameRef = useRef<GameState | null>(null);
  const seatRef = useRef<PlayerId>(0);
  const handoffRef = useRef<PlayerId | null>(null);
  const screenRef = useRef<Screen>("lobby");
  const tokenRef = useRef<string | null>(null);
  const codeRef = useRef<string | null>(null);
  const youRef = useRef<PlayerId | null>(null);
  const revisionRef = useRef(0);
  const intentionalClose = useRef(false);
  const reconnectTimer = useRef<number | null>(null);
  const pingTimer = useRef<number | null>(null);
  const pongTimer = useRef<number | null>(null);
  const pendingEndTurn = useRef(false);
  const lastTurnKey = useRef("");

  gameRef.current = game;
  seatRef.current = seat;
  handoffRef.current = handoff;
  screenRef.current = screen;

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
    const stored = loadSeat();
    if (stored && stored.code === code) connectOnline("rejoin", code, stored.token);
    else connectOnline("join", code);
    return () => {
      intentionalClose.current = true;
      stopHeartbeat();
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
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      syncOrReconnect();
    };
    const onFocus = () => syncOrReconnect();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
      socketGen.current += 1;
      intentionalClose.current = true;
      stopHeartbeat();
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
    const next = createGame();
    gameRef.current = next;
    setGame(next);
    setSeat(0);
    setHandoff(null);
    setScreen(kind);
    setFlash("");
    setEndTurnPending(false);
    resetSelection();
  }

  function stopHeartbeat() {
    if (pingTimer.current) window.clearInterval(pingTimer.current);
    if (pongTimer.current) window.clearTimeout(pongTimer.current);
    pingTimer.current = null;
    pongTimer.current = null;
  }

  function startHeartbeat(ws: WebSocket) {
    stopHeartbeat();
    pingTimer.current = window.setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: "ping" }));
      if (pongTimer.current) window.clearTimeout(pongTimer.current);
      pongTimer.current = window.setTimeout(() => {
        if (wsRef.current === ws) ws.close();
      }, PONG_WAIT_MS);
    }, HEARTBEAT_MS);
  }

  function rememberSeat(code: string, token: string, you: PlayerId) {
    tokenRef.current = token;
    codeRef.current = code;
    youRef.current = you;
    saveSeat({ code, token, you });
  }

  function applyOnlineState(msg: {
    code?: string;
    you?: PlayerId;
    token?: string | null;
    revision?: number;
    waiting?: boolean;
    view?: PlayerView | null;
  }) {
    const revision = Number(msg.revision ?? 0);
    if (revision && revision < revisionRef.current) return;
    if (revision) revisionRef.current = revision;
    if (msg.view) onlineReady.current = true;
    if (msg.code && msg.token && (msg.you === 0 || msg.you === 1)) {
      rememberSeat(msg.code, msg.token, msg.you);
    }
    const turnKey = msg.view ? `${msg.view.turn}:${msg.view.activePlayer}:${msg.you ?? ""}` : "";
    if (turnKey && turnKey !== lastTurnKey.current) {
      lastTurnKey.current = turnKey;
      resetSelection();
    }
    if (msg.view && (msg.view.activePlayer !== msg.you || msg.view.winner !== null)) {
      pendingEndTurn.current = false;
      setEndTurnPending(false);
    }
    setOnline((prev) => ({
      ...prev,
      code: msg.code ?? prev.code,
      you: msg.you ?? prev.you,
      waiting: Boolean(msg.waiting),
      view: msg.view ?? prev.view,
      error: null,
      revision: revision || prev.revision,
      reconnecting: false,
    }));
    if (pendingEndTurn.current && msg.view && msg.view.activePlayer === msg.you && msg.view.winner === null) {
      pendingEndTurn.current = false;
      wsRef.current?.send(JSON.stringify({ type: "endTurn" }));
    }
  }

  function scheduleReconnect() {
    if (intentionalClose.current || screenRef.current !== "online") return;
    if (!codeRef.current || !tokenRef.current) return;
    if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
    setOnline((prev) => ({ ...prev, reconnecting: true, error: null }));
    reconnectTimer.current = window.setTimeout(() => {
      if (!codeRef.current || !tokenRef.current) return;
      connectOnline("rejoin", codeRef.current, tokenRef.current);
    }, 400);
  }

  function syncOrReconnect() {
    if (screenRef.current !== "online") return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "sync" }));
      return;
    }
    scheduleReconnect();
  }

  function connectOnline(intent: "create" | "join" | "rejoin", code?: string, token?: string) {
    setOnlineNotice("");
    if (!nodeServerAvailable()) {
      setScreen("lobby");
      setOnlineNotice(ONLINE_NOTICE);
      return;
    }
    intentionalClose.current = false;
    const previous = wsRef.current;
    const gen = ++socketGen.current;
    if (intent !== "rejoin") {
      onlineReady.current = false;
      revisionRef.current = 0;
      lastTurnKey.current = "";
      pendingEndTurn.current = false;
      setEndTurnPending(false);
    }
    stopHeartbeat();
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    if (previous && previous !== ws) previous.close();
    setScreen("online");
    if (intent !== "rejoin") {
      setOnline({
        code: code ?? null,
        you: null,
        waiting: true,
        view: null,
        error: null,
        revision: 0,
        reconnecting: false,
      });
      setFlash("");
      resetSelection();
    } else {
      setOnline((prev) => ({ ...prev, reconnecting: true, error: null }));
    }

    ws.addEventListener("open", () => {
      if (gen !== socketGen.current) return;
      startHeartbeat(ws);
      if (intent === "create") ws.send(JSON.stringify({ type: "create" }));
      else if (intent === "rejoin") ws.send(JSON.stringify({ type: "rejoin", code, token }));
      else ws.send(JSON.stringify({ type: "join", code }));
    });
    ws.addEventListener("message", (event) => {
      if (gen !== socketGen.current) return;
      const msg = JSON.parse(String(event.data)) as {
        type: string;
        code?: string;
        you?: PlayerId;
        token?: string | null;
        revision?: number;
        waiting?: boolean;
        view?: PlayerView | null;
        error?: string;
      };
      if (msg.type === "pong") {
        if (pongTimer.current) window.clearTimeout(pongTimer.current);
        pongTimer.current = null;
        return;
      }
      if (msg.type === "created" || msg.type === "joined" || msg.type === "rejoined") {
        onlineReady.current = true;
        const nextCode = msg.code ?? null;
        if (nextCode && msg.token && (msg.you === 0 || msg.you === 1)) {
          rememberSeat(nextCode, msg.token, msg.you);
        }
        setOnline((prev) => ({
          ...prev,
          code: nextCode,
          you: msg.you ?? prev.you,
          error: null,
          reconnecting: false,
          revision: msg.revision ?? prev.revision,
        }));
        if (nextCode) {
          const url = new URL(window.location.href);
          url.searchParams.set("room", nextCode);
          window.history.replaceState({}, "", url);
        }
      }
      if (msg.type === "state") applyOnlineState(msg);
      if (msg.type === "error") {
        pendingEndTurn.current = false;
        setEndTurnPending(false);
        setOnline((prev) => ({ ...prev, error: msg.error ?? "Request failed.", reconnecting: false }));
        setFlash(msg.error ?? "Request failed.");
      }
    });
    ws.addEventListener("close", () => {
      if (gen !== socketGen.current || wsRef.current !== ws) return;
      stopHeartbeat();
      if (intentionalClose.current) return;
      if (!onlineReady.current && intent !== "rejoin") {
        setScreen("lobby");
        setOnlineNotice(
          nodeServerAvailable()
            ? "Could not reach the online room. Try Create or Join again."
            : ONLINE_NOTICE,
        );
        return;
      }
      scheduleReconnect();
    });
  }

  function sendOnline(payload: unknown) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      scheduleReconnect();
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }

  function applyLocal(action: Parameters<typeof applyAction>[1]) {
    const current = gameRef.current;
    if (!current) return;
    if (action.type === "endTurn" && handoffRef.current !== null) return;
    if (action.type === "endTurn" && current.activePlayer !== seatRef.current) return;
    const result = applyAction(current, action);
    if (!result.ok) {
      setFlash(result.error);
      setEndTurnPending(false);
      return;
    }
    setFlash("");
    gameRef.current = result.state;
    if (action.type === "endTurn" && screenRef.current === "hotseat" && result.state.winner === null) {
      setGame(result.state);
      setHandoff(result.state.activePlayer);
      setSeat(result.state.activePlayer);
      setEndTurnPending(false);
      resetSelection();
      return;
    }
    setGame(result.state);
    setEndTurnPending(false);
    if (result.state.activePlayer !== seatRef.current) resetSelection();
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

  function onUndo() {
    if (screen === "online") {
      sendOnline({ type: "undo" });
      return;
    }
    applyLocal({ type: "undo" });
  }

  function onEndTurn() {
    if (endTurnPending) return;
    if (!view || view.activePlayer !== view.you || view.winner !== null) return;
    setEndTurnPending(true);
    if (screen === "online") {
      pendingEndTurn.current = true;
      if (!sendOnline({ type: "endTurn" })) return;
      return;
    }
    applyLocal({ type: "endTurn" });
  }

  function leaveToLobby() {
    intentionalClose.current = true;
    socketGen.current += 1;
    stopHeartbeat();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "leave" }));
    }
    wsRef.current?.close();
    clearSeat();
    tokenRef.current = null;
    codeRef.current = null;
    setScreen("lobby");
    setGame(null);
    setInviteMenuOpen(false);
    setEndTurnPending(false);
    window.history.replaceState({}, "", window.location.pathname);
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
        {online.reconnecting && <p className="status">Reconnecting to the room…</p>}
        <button type="button" className="ghost" onClick={leaveToLobby}>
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
    (online.reconnecting
      ? "Reconnecting — restoring the latest chart…"
      : view.winner !== null
        ? `${PLAYER_NAMES[view.winner]} wins by ${view.winReason === "flag" ? "flag capture" : "fleet elimination"}.`
        : canAct && view.actionsUsed.fired
          ? "Shot fired — End Turn when ready."
          : canAct && view.actionsUsed.moved
            ? "Moved — tap Fire or Undo, or End Turn."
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
          <button type="button" className="ghost" data-testid="leave-game" onClick={leaveToLobby}>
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
          endTurnPending={endTurnPending}
          onSelect={onShip}
          onMode={setMode}
          onEndTurn={onEndTurn}
          onUndo={onUndo}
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
