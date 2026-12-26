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
import { PLAYER_NAMES } from "../game/constants";
import { shipDisplayName } from "../game/geometry";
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
    if (code) setJoinCode(code);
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
    wsRef.current?.close();
    onlineReady.current = false;
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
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
      if (!onlineReady.current) {
        setScreen("lobby");
        setOnlineNotice(ONLINE_NOTICE);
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

  async function copyRoomLink() {
    if (!online.code) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${online.code}`;
    await navigator.clipboard.writeText(url);
    setFlash("Room link copied.");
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
          <div className="invite">
            <code data-testid="room-code">{online.code}</code>
            <button type="button" data-testid="copy-link" onClick={() => void copyRoomLink()}>
              Copy invite URL
            </button>
          </div>
        )}
        {online.error && <p className="error">{online.error}</p>}
        <button
          type="button"
          className="ghost"
          onClick={() => {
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
          ? `${shipDisplayName(selected.class)} ready — tap an orange tile to fire.`
          : selected.length > 1
            ? `${shipDisplayName(selected.class)} selected — sail a gold tile or turn 90°.`
            : `${shipDisplayName(selected.class)} selected — tap a gold tile to move.`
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
        <button
          type="button"
          className="ghost"
          data-testid="leave-game"
          onClick={() => {
            wsRef.current?.close();
            setScreen("lobby");
            setGame(null);
            window.history.replaceState({}, "", window.location.pathname);
          }}
        >
          Leave
        </button>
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
