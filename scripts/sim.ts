import { playMatch } from "../src/game/ai";

const MATCHES = Number(process.env.SIM_MATCHES ?? 400);
const firstTurnFireAllowed = process.env.SIM_FIRST_TURN_FIRE !== "0";

let p1 = 0;
let p2 = 0;
let draws = 0;
let flagWins = 0;
let elimWins = 0;
let turns = 0;
let smokeShots = 0;
let smokeCounterHits = 0;

for (let i = 0; i < MATCHES; i++) {
  const result = playMatch({
    seed: 1000 + i * 17,
    firstTurnFireAllowed,
    maxTurns: 200,
  });
  turns += result.turns;
  smokeShots += result.smokeShots;
  smokeCounterHits += result.smokeCounterHits;
  if (result.draws || result.winner === null) {
    draws += 1;
    continue;
  }
  if (result.winner === 0) p1 += 1;
  else p2 += 1;
  if (result.winReason === "flag") flagWins += 1;
  if (result.winReason === "elimination") elimWins += 1;
}

const decided = p1 + p2;
const p1Rate = decided ? p1 / decided : 0;
const p2Rate = decided ? p2 / decided : 0;
const flagRate = decided ? flagWins / decided : 0;
const elimRate = decided ? elimWins / decided : 0;
const counterRate = smokeShots ? smokeCounterHits / smokeShots : 0;

const report = {
  matches: MATCHES,
  firstTurnFireAllowed,
  p1Wins: p1,
  p2Wins: p2,
  draws,
  p1WinRate: Number((p1Rate * 100).toFixed(1)),
  p2WinRate: Number((p2Rate * 100).toFixed(1)),
  averageTurns: Number((turns / MATCHES).toFixed(2)),
  flagCaptureWins: flagWins,
  fleetEliminationWins: elimWins,
  flagCaptureRate: Number((flagRate * 100).toFixed(1)),
  fleetEliminationRate: Number((elimRate * 100).toFixed(1)),
  smokeShots,
  smokeCounterHits,
  smokeCounterHitRate: Number((counterRate * 100).toFixed(1)),
};

console.log(JSON.stringify(report, null, 2));

const skewed = p1Rate < 0.47 || p1Rate > 0.53 || p2Rate < 0.47 || p2Rate > 0.53;
const missingWin = flagRate < 0.15 || flagRate > 0.85 || elimRate < 0.15 || elimRate > 0.85;
const longOrShort = turns / MATCHES < 15 || turns / MATCHES > 31;
const smokeOff = counterRate < 0.3 || counterRate > 0.5;
if (skewed || missingWin || draws / MATCHES > 0.02 || longOrShort || smokeOff) {
  console.error("Balance thresholds missed.");
  process.exitCode = 2;
}
