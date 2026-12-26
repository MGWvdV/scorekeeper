import { useState, useEffect, useRef, useMemo, createContext, useContext, Fragment } from "react";
import { load, save } from "./storage.js";

const PHASES = { IDLE: "idle", TOEPING: "toeping", PICK_WINNER: "pick_winner" };
const BB_PHASES = { BIDDING: "bidding", PLAYING: "playing" };
const uid = () => Math.random().toString(36).slice(2, 9);

const C = {
  bg: "#0f1117", surface: "#1a1d27", card: "#242836",
  accent: "#e8aa3a", accentDim: "#b8872e",
  red: "#e05252", green: "#4ecb71", blue: "#5b8def",
  purple: "#a87bef", orange: "#e88a3a",
  text: "#eaedf3", textDim: "#7a7f91", border: "#2e3244", eliminated: "#3a2020",
};

const pill = {
  padding: "6px 14px", borderRadius: 20, border: "none",
  fontSize: 13, fontWeight: 600, cursor: "pointer",
  transition: "all .15s", fontFamily: "inherit",
};

// Bigger style for top control buttons (undo, menu, back, finish, exit)
const ctrlBtn = {
  ...pill, padding: "10px 16px", fontSize: 14, borderRadius: 10,
};

const RECENT_NAMES_DEFAULT = ["Max", "Tim", "Sanne", "Luuk", "Emma", "Daan"];

const DEFAULT_SETTINGS = {
  eliminationLimit: 15, povertyLevel: 0, jackMode: "off",
  bbMaxCards: 8, bbBaseBonus: 10, bbUnderPenalty: -3, bbOverPenalty: -2, bbBonusPerTrick: 3, bbNoTrumpRound: true,
  yzMultiple: false,
  dartsMode: "x01", dartsStart: "501", dartsDoubleOut: true, dartsBull: false, dartsInput: "dart",
  drinkMode: false, drinkFreq: "1", counterView: "auto",
};

const GAME_INFO = {
  toepen: { id: "toepen", name: "Toepen", emoji: "🃏", color: C.accent },
  boerenbridge: { id: "boerenbridge", name: "Boerenbridge", emoji: "🂡", color: C.purple },
  yahtzee: { id: "yahtzee", name: "Yahtzee", emoji: "🎲", color: C.orange },
  qwixx: { id: "qwixx", name: "Qwixx", emoji: "🟥", color: C.green },
  darts: { id: "darts", name: "Darts", emoji: "🎯", color: C.red },
  counter: { id: "counter", name: "Counter", emoji: "🔢", color: C.blue },
};

// Safe area top padding for notched iPhones in PWA mode
const safeTop = "max(20px, env(safe-area-inset-top, 20px))";

const YZ_UPPER = [
  { key: "ones", label: "Ones", desc: "Total of ones" },
  { key: "twos", label: "Twos", desc: "Total of twos" },
  { key: "threes", label: "Threes", desc: "Total of threes" },
  { key: "fours", label: "Fours", desc: "Total of fours" },
  { key: "fives", label: "Fives", desc: "Total of fives" },
  { key: "sixes", label: "Sixes", desc: "Total of sixes" },
];
const YZ_LOWER = [
  { key: "threeOfKind", label: "3 of a Kind", desc: "Sum all dice" },
  { key: "fourOfKind", label: "Carré", desc: "Sum all dice" },
  { key: "fullHouse", label: "Full House", desc: "25 pts", fixed: 25 },
  { key: "smStraight", label: "Small Straight", desc: "30 pts", fixed: 30 },
  { key: "lgStraight", label: "Large Straight", desc: "40 pts", fixed: 40 },
  { key: "yahtzee", label: "Yahtzee", desc: "50 pts", fixed: 50 },
  { key: "chance", label: "Chance", desc: "Sum all dice" },
];
const YZ_ALL = [...YZ_UPPER, ...YZ_LOWER];

function useAutoSave(key, state) {
  useEffect(() => { save(key, state); }, [key, state]);
}
function clearSavedGame() { save("activeGame", null); }

function NumStepper({ value, onChange, min, max, color = C.accent, label, suffix }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, background: C.surface, padding: "10px 16px", borderRadius: 12 }}>
      <span style={{ fontSize: 13, color: C.textDim, flex: 1 }}>{label}</span>
      <button onClick={() => onChange(Math.max(min ?? -999, value - 1))} style={{ ...pill, background: C.card, color: C.text, width: 32, padding: "4px 0", textAlign: "center" }}>−</button>
      <span style={{ fontSize: 18, fontWeight: 800, minWidth: 28, textAlign: "center", color }}>{value}</span>
      <button onClick={() => onChange(Math.min(max ?? 999, value + 1))} style={{ ...pill, background: C.card, color: C.text, width: 32, padding: "4px 0", textAlign: "center" }}>+</button>
      {suffix && <span style={{ fontSize: 13, color: C.textDim }}>{suffix}</span>}
    </div>
  );
}

// ═══════════════════════════════════════════
// DRINK MODE — a layer on top of every game. Games call drink.turn(players) at the end of a turn
// and show <DrinkBar />; the draw is a random player, or a challenge that fits the game being played.
// ═══════════════════════════════════════════
const DrinkCtx = createContext(null);
const DR_ADTJE = 0.01;  // chance per draw of having to empty the glass
const DR_WATER = 0.04;
const DR_MAX_OPEN = 2;  // challenges waiting for someone to trigger them
const DR_FRESH = { draw: null, open: [] };
const drPick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const drSips = () => drPick([1, 1, 1, 2, 2, 3]);
const drN = (n) => `${n} sip${n > 1 ? "s" : ""}`;
// Each entry is [who, "drinks" or "hands out"]
const DR_CHALLENGES = {
  toepen: () => [
    [`First to play a ${drPick(["7", "8", "9", "10", "jack", "queen", "king"])}`, "drinks"],
    [`First to play the ${drPick(["7", "10", "jack", "queen", "king", "ace"])} of ${drPick(["hearts", "spades", "diamonds", "clubs"])}`, "hands out"],
    ["Next to toep", "drinks"], ["Next to quit a round", "drinks"], ["Next round winner", "hands out"],
  ],
  boerenbridge: () => [
    [`First to play a ${drPick(["2", "3", "4", "5", "6", "7", "8", "9", "10", "jack", "queen", "king"])}`, "drinks"],
    [`First to play ${drPick(["hearts", "spades", "diamonds", "clubs"])}`, "drinks"],
    ["Next to miss their bid", "drinks"], ["Next to win a trick", "hands out"],
  ],
  yahtzee: () => [
    [`First to roll three ${drPick(["ones", "twos", "threes", "fours", "fives", "sixes"])} at once`, "hands out"],
    ["Next to strike a box", "drinks"], ["Next Full House", "hands out"], ["First to roll no sixes in a turn", "drinks"],
  ],
  qwixx: () => [
    [`First to cross off a ${drPick([4, 5, 6, 7, 8, 9, 10])}`, "drinks"],
    ["First to roll a double with the white dice", "hands out"], ["Next penalty", "drinks"], ["Next to lock a row", "hands out"],
  ],
  darts: () => [
    [`First to hit ${drPick(Array.from({ length: 20 }, (_, i) => i + 1))}`, "drinks"],
    ["Next triple", "hands out"], ["Next double", "hands out"], ["Next to miss the board", "drinks"],
  ],
  counter: () => [["Next to lose points", "drinks"], ["Next to score 10 or more", "hands out"], ["Next to take the lead", "drinks"]],
};
function drawDrink(gameId, names, open) {
  const name = drPick(names);
  const n = drSips();
  const r = Math.random();
  if (r < DR_ADTJE) return { icon: "🚨", text: `ADTJE! ${name} empties the glass (or passes)`, big: true };
  if (r < DR_ADTJE + DR_WATER) return { icon: "💧", text: "Water break for everyone" };
  if (r < 0.45 && open.length < DR_MAX_OPEN && DR_CHALLENGES[gameId]) {
    const [who, verb] = drPick(DR_CHALLENGES[gameId]());
    if (!open.some((c) => c.who === who)) return { challenge: true, who, text: `${who} ${verb} ${drN(n)}` };
  }
  if (names.length > 1 && r > 0.95) return { icon: "🥂", text: "Everyone drinks 1 sip" };
  if (names.length > 1 && r > 0.85) return { icon: "👉", text: `${name} hands out ${drN(n)}` };
  return { icon: "🍺", text: `${name} drinks ${drN(n)}` };
}

function DrinkSettings() {
  const drink = useContext(DrinkCtx);
  return (<>
    <ToggleRow label="🍻 Drink mode" value={drink.on} onChange={(v) => drink.updateSetting("drinkMode", v)} />
    {drink.on && <ChoiceRow label="How often" value={drink.freq} options={[["1", "Every turn"], ["0.5", "1 in 2"], ["0.25", "1 in 4"]]} onChange={(v) => drink.updateSetting("drinkFreq", v)} />}
  </>);
}

function DrinkBar({ players }) {
  const drink = useContext(DrinkCtx);
  if (!drink.on) return null;
  const { draw, open } = drink.state;
  return (
    <div data-drink style={{ position: "sticky", top: "max(4px, env(safe-area-inset-top, 0px))", zIndex: 15, flexShrink: 0, background: draw?.big ? "#4a1d1d" : "#2b2519", border: `1px solid ${draw?.big ? C.red : C.accent + "66"}`, borderRadius: 12, padding: "8px 8px 8px 12px", marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span key={drink.state.seq} style={{ flex: 1, minWidth: 0, fontSize: draw ? 16 : 13, fontWeight: draw ? 800 : 600, color: draw ? C.text : C.textDim, lineHeight: 1.25, overflowWrap: "anywhere" }}>{draw ? `${draw.icon} ${draw.text}` : open.length ? "🍻 Open challenges" : "🍻 Nobody drinks right now"}</span>
        <button onClick={() => drink.draw(players)} style={{ ...pill, background: C.accent + "33", color: C.accent, padding: "8px 12px" }}>Draw</button>
      </div>
      {open.map((c) => (
        <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: C.accent, lineHeight: 1.25 }}>⚡ {c.text}</span>
          <button aria-label="Challenge done" onClick={() => drink.close(c.id)} style={{ ...pill, background: C.green + "22", color: C.green, padding: "6px 14px" }}>✓</button>
        </div>
      ))}
    </div>
  );
}

// ─── MAIN APP ───
export default function App() {
  const [screen, setScreen] = useState("home");
  const [selectedGame, setSelectedGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [resumeData, setResumeData] = useState(null);
  const [recentNames, setRecentNames] = useState(load("recentNames", RECENT_NAMES_DEFAULT));
  // Merge with defaults so settings added in newer versions get a value for existing users
  const [gameSettings, setGameSettings] = useState(() => ({ ...DEFAULT_SETTINGS, ...load("gameSettings", {}) }));
  const [gameLog, setGameLog] = useState(load("gameLog", []));

  useEffect(() => { const saved = load("activeGame", null); if (saved && saved.gameId) setResumeData(saved); }, []);
  useEffect(() => { save("gameSettings", gameSettings); }, [gameSettings]);
  useEffect(() => { save("recentNames", recentNames); }, [recentNames]);
  useEffect(() => { save("gameLog", gameLog); }, [gameLog]);

  const updateSetting = (key, val) => setGameSettings((s) => ({ ...s, [key]: val }));
  const [drinkState, setDrinkState] = useState(() => load("drinkState", null) || DR_FRESH);
  const lastDraw = useRef(0);
  useEffect(() => { save("drinkState", drinkState); }, [drinkState]);
  const doDraw = (players) => {
    if (!players.length) return;
    lastDraw.current = Date.now();
    const d = drawDrink(selectedGame?.id, players.map((p) => p.name), drinkState.open);
    const seq = (drinkState.seq || 0) + 1;
    setDrinkState(d.challenge ? { seq, draw: null, open: [...drinkState.open, { id: uid(), who: d.who, text: d.text }] } : { ...drinkState, seq, draw: d });
  };
  const drink = {
    on: gameSettings.drinkMode, freq: gameSettings.drinkFreq, state: drinkState, updateSetting, draw: doDraw,
    // minGap: for games without a clear end of turn, ignore calls that follow the last draw too quickly
    turn: (players, minGap = 0) => {
      if (!gameSettings.drinkMode || Date.now() - lastDraw.current < minGap) return;
      if (Math.random() < parseFloat(gameSettings.drinkFreq)) doDraw(players);
      else setDrinkState({ ...drinkState, draw: null });
    },
    close: (id) => setDrinkState({ ...drinkState, open: drinkState.open.filter((c) => c.id !== id) }),
  };
  // Store a finished game's result for the stats screen, then go home
  const finishGame = (gameId, results) => { setGameLog((l) => [...l, { id: uid(), t: Date.now(), game: gameId, results }]); backToHome(); };
  const addToRecent = (name) => { const t = name.trim(); if (!t) return; setRecentNames((prev) => [t, ...prev.filter((n) => n.toLowerCase() !== t.toLowerCase())].slice(0, 20)); };
  const startGame = (game) => { setSelectedGame(game); setScreen("setup"); };
  const beginGame = () => { setDrinkState(DR_FRESH); players.forEach((p) => addToRecent(p.name)); setScreen("game"); };
  const backToHome = () => { clearSavedGame(); setScreen("home"); setPlayers([]); setResumeData(null); };

  const resumeGame = () => {
    if (!resumeData) return;
    setSelectedGame(GAME_INFO[resumeData.gameId]); setScreen("game");
  };
  const dismissResume = () => { clearSavedGame(); setResumeData(null); };

  return (
    <DrinkCtx.Provider value={drink}>
    <div style={{ fontFamily: "'DM Sans','Avenir Next',system-ui,sans-serif", background: C.bg, color: C.text, minHeight: "100vh", maxWidth: screen === "game" && selectedGame?.id === "qwixx" ? "none" : 480, margin: "0 auto" }}>
      {screen === "home" && <HomeScreen onSelect={startGame} onStats={() => setScreen("stats")} resumeData={resumeData} onResume={resumeGame} onDismissResume={dismissResume} />}
      {screen === "stats" && <StatsScreen gameLog={gameLog} onBack={() => setScreen("home")} onClear={() => setGameLog([])} />}
      {screen === "setup" && <SetupScreen game={selectedGame} players={players} setPlayers={setPlayers} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onStart={beginGame} onBack={backToHome} />}
      {screen === "game" && selectedGame.id === "toepen" && <ToepGameScreen game={selectedGame} initialPlayers={players} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} onFinish={finishGame} savedState={resumeData?.gameId === "toepen" ? resumeData : null} />}
      {screen === "game" && selectedGame.id === "counter" && <CounterGameScreen game={selectedGame} initialPlayers={players} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} savedState={resumeData?.gameId === "counter" ? resumeData : null} />}
      {screen === "game" && selectedGame.id === "boerenbridge" && <BBGameScreen game={selectedGame} initialPlayers={players} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} onFinish={finishGame} savedState={resumeData?.gameId === "boerenbridge" ? resumeData : null} />}
      {screen === "game" && selectedGame.id === "darts" && <DartsGameScreen game={selectedGame} initialPlayers={players} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} onFinish={finishGame} savedState={resumeData?.gameId === "darts" ? resumeData : null} />}
      {screen === "game" && selectedGame.id === "qwixx" && <QwixxGameScreen game={selectedGame} initialPlayers={players} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} onFinish={finishGame} savedState={resumeData?.gameId === "qwixx" ? resumeData : null} />}
      {screen === "game" && selectedGame.id === "yahtzee" && <YahtzeeGameScreen game={selectedGame} initialPlayers={players} settings={gameSettings} updateSetting={updateSetting} recentNames={recentNames} addToRecent={addToRecent} onExit={backToHome} onFinish={finishGame} savedState={resumeData?.gameId === "yahtzee" ? resumeData : null} />}
    </div>
    </DrinkCtx.Provider>
  );
}

// ═══════════════════════════════════════════
// HOME SCREEN
// ═══════════════════════════════════════════
function HomeScreen({ onSelect, onStats, resumeData, onResume, onDismissResume }) {
  const games = [GAME_INFO.toepen, GAME_INFO.boerenbridge, GAME_INFO.yahtzee, GAME_INFO.qwixx, GAME_INFO.darts, GAME_INFO.counter];
  const resumeGameInfo = resumeData ? games.find((g) => g.id === resumeData.gameId) : null;

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 40px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40 }}>
      <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 4, letterSpacing: -0.5 }}>Score Keeper</h1>
      <p style={{ color: C.textDim, fontSize: 14, marginBottom: 32 }}>Pick a game to get started</p>
      {resumeGameInfo && (
        <div style={{ background: C.green + "18", border: `1px solid ${C.green}44`, borderRadius: 12, padding: "14px 16px", marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.green, marginBottom: 8 }}>{resumeGameInfo.emoji} Game in progress — {resumeGameInfo.name}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onResume} style={{ ...pill, flex: 1, padding: "10px 0", background: C.green, color: C.bg, fontWeight: 800, borderRadius: 10, fontSize: 14 }}>Resume</button>
            <button onClick={onDismissResume} style={{ ...pill, padding: "10px 16px", background: C.surface, color: C.textDim, border: `1px solid ${C.border}`, borderRadius: 10 }}>Discard</button>
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {games.map((g) => (
          <div key={g.id} onClick={() => onSelect(g)} style={{ display: "flex", alignItems: "center", gap: 16, background: C.card, borderRadius: 14, padding: "18px 20px", cursor: "pointer", border: `1px solid ${g.color}33`, transition: "transform .12s, box-shadow .12s" }}
            onMouseEnter={(e) => { e.currentTarget.style.transform = "translateX(4px)"; e.currentTarget.style.boxShadow = `0 4px 16px ${g.color}18`; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = "translateX(0)"; e.currentTarget.style.boxShadow = "none"; }}>
            <span style={{ fontSize: 36, width: 44, textAlign: "center", flexShrink: 0 }}>{g.emoji}</span>
            <span style={{ fontSize: 20, fontWeight: 700, color: g.color }}>{g.name}</span>
          </div>
        ))}
        <div onClick={onStats} style={{ display: "flex", alignItems: "center", gap: 16, background: C.surface, borderRadius: 14, padding: "14px 20px", cursor: "pointer", border: `1px solid ${C.border}`, marginTop: 6 }}>
          <span style={{ fontSize: 28, width: 44, textAlign: "center", flexShrink: 0 }}>📊</span>
          <span style={{ fontSize: 17, fontWeight: 700, color: C.textDim }}>Stats</span>
        </div>
        <DrinkSettings />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════
// SETUP SCREEN
// ═══════════════════════════════════════════
function SetupScreen({ game, players, setPlayers, settings, updateSetting, recentNames, addToRecent, onStart, onBack }) {
  const [nameInput, setNameInput] = useState("");
  const addPlayer = (name) => { const t = name.trim(); if (!t || players.find((p) => p.name === t)) return; setPlayers([...players, { id: uid(), name: t, score: 0 }]); addToRecent(t); setNameInput(""); };
  const removePlayer = (id) => setPlayers(players.filter((p) => p.id !== id));
  const movePlayer = (i, d) => { const n = [...players]; const s = i + d; if (s < 0 || s >= n.length) return; [n[i], n[s]] = [n[s], n[i]]; setPlayers(n); };
  const suggestions = recentNames.filter((n) => !players.find((p) => p.name === n) && (nameInput === "" || n.toLowerCase().includes(nameInput.toLowerCase())));
  const minPlayers = ["counter", "qwixx", "darts"].includes(game.id) ? 1 : 2;

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40 }}>
      <button onClick={onBack} style={{ ...ctrlBtn, background: "transparent", color: C.textDim, padding: "8px 0", marginBottom: 12 }}>← Back</button>
      <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>{game.emoji} {game.name}</h2>
      <p style={{ color: C.textDim, fontSize: 13, marginBottom: 24 }}>Add players and set the rules</p>

      <div style={{ marginBottom: 24, display: "flex", flexDirection: "column", gap: 8 }}><SettingsPanel gameId={game.id} settings={settings} updateSetting={updateSetting} /><DrinkSettings /></div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input value={nameInput} onChange={(e) => setNameInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addPlayer(nameInput)} placeholder="Player name..."
          style={{ flex: 1, padding: "10px 14px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.surface, color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none" }} />
        <button onClick={() => addPlayer(nameInput)} style={{ ...pill, background: C.accent, color: C.bg, fontSize: 14 }}>Add</button>
      </div>
      {suggestions.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 20 }}>{suggestions.slice(0, 10).map((n) => <button key={n} onClick={() => addPlayer(n)} style={{ ...pill, background: C.surface, color: C.textDim, border: `1px solid ${C.border}`, fontSize: 12 }}>+ {n}</button>)}</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 32 }}>
        {players.map((p, i) => (
          <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, background: C.card, padding: "10px 14px", borderRadius: 10 }}>
            <span style={{ fontSize: 12, color: C.textDim, width: 18 }}>{i + 1}.</span>
            <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{p.name}</span>
            <button onClick={() => movePlayer(i, -1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "2px 6px", fontSize: 16, opacity: i === 0 ? 0.2 : 1 }}>↑</button>
            <button onClick={() => movePlayer(i, 1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "2px 6px", fontSize: 16, opacity: i === players.length - 1 ? 0.2 : 1 }}>↓</button>
            <button onClick={() => removePlayer(p.id)} style={{ ...pill, background: "transparent", color: C.red, padding: "2px 8px", fontSize: 14 }}>✕</button>
          </div>
        ))}
      </div>

      {players.length >= minPlayers ? (
        <button onClick={onStart} style={{ ...pill, width: "100%", padding: "14px 0", fontSize: 16, background: `linear-gradient(135deg, ${C.accent}, ${C.accentDim})`, color: C.bg, borderRadius: 12, fontWeight: 800 }}>Start Game →</button>
      ) : <p style={{ color: C.textDim, fontSize: 13, textAlign: "center" }}>Add at least {minPlayers} player{minPlayers > 1 ? "s" : ""} to start</p>}
    </div>
  );
}

// ═══════════════════════════════════════════
// SHARED COMPONENTS
// ═══════════════════════════════════════════
function AddPlayerPopup({ players, recentNames, onAdd, onClose }) {
  const [name, setName] = useState("");
  const suggestions = recentNames.filter((n) => !players.find((p) => p.name === n) && (name === "" || n.toLowerCase().includes(name.toLowerCase())));
  const doAdd = (n) => { onAdd(n); setName(""); };
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, marginBottom: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doAdd(name)} placeholder="Name..." autoFocus
          style={{ flex: 1, padding: "8px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" }} />
        <button onClick={() => doAdd(name)} style={{ ...pill, background: C.accent, color: C.bg }}>Add</button>
        <button onClick={onClose} style={{ ...pill, background: C.surface, color: C.textDim }}>✕</button>
      </div>
      {suggestions.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{suggestions.slice(0, 10).map((n) => <button key={n} onClick={() => doAdd(n)} style={{ ...pill, background: C.surface, color: C.textDim, border: `1px solid ${C.border}`, fontSize: 12 }}>+ {n}</button>)}</div>}
    </div>
  );
}

function GameMenu({ onAddPlayer, onSettings, onReset, onExit }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, marginBottom: 16, display: "flex", flexDirection: "column", gap: 8 }}>
      {onAddPlayer && <button onClick={onAddPlayer} style={{ ...ctrlBtn, background: C.surface, color: C.text, textAlign: "left" }}>+ Add Player</button>}
      {onSettings && <button onClick={onSettings} style={{ ...ctrlBtn, background: C.surface, color: C.text, textAlign: "left" }}>⚙ Settings</button>}
      {onReset && <button onClick={() => confirmReset ? onReset() : setConfirmReset(true)} style={{ ...ctrlBtn, background: confirmReset ? C.accent + "33" : C.surface, color: confirmReset ? C.accent : C.text, textAlign: "left" }}>{confirmReset ? "Tap again to reset scores" : "↺ Reset game"}</button>}
      <DrinkSettings />
      <button onClick={() => confirmEnd ? onExit() : setConfirmEnd(true)} style={{ ...ctrlBtn, background: C.red + "22", color: C.red, textAlign: "left" }}>{confirmEnd ? "Tap again — result is not saved" : "End Game"}</button>
    </div>
  );
}

// Older versions stored a plain on/off toggle that meant +100
const yzBonusMode = (s) => s.yzBonus || (s.yzMultiple ? "100" : "off");

function ToggleRow({ label, value, onChange }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, background: C.surface, padding: "10px 16px", borderRadius: 12 }}>
      <span style={{ fontSize: 13, color: C.textDim, flex: 1 }}>{label}</span>
      <button onClick={() => onChange(!value)} style={{ ...pill, padding: "6px 16px", background: value ? C.accent + "33" : C.card, color: value ? C.accent : C.textDim, border: `1px solid ${value ? C.accent + "66" : C.border}` }}>{value ? "ON" : "OFF"}</button>
    </div>
  );
}

function ChoiceRow({ label, value, options, onChange }) {
  return (
    <div style={{ background: C.surface, padding: "10px 16px", borderRadius: 12 }}>
      <div style={{ fontSize: 13, color: C.textDim, marginBottom: 8 }}>{label}</div>
      <div style={{ display: "flex", gap: 6 }}>
        {options.map(([val, text]) => (
          <button key={val} onClick={() => onChange(val)} style={{ ...pill, flex: 1, padding: "8px 0", textAlign: "center", background: value === val ? C.accent + "33" : C.card, color: value === val ? C.accent : C.textDim, border: `1px solid ${value === val ? C.accent + "66" : C.border}` }}>{text}</button>
        ))}
      </div>
    </div>
  );
}

// Rules for each game. Used on the setup screen and inside a running game (inGame hides settings that can't change mid-game).
function SettingsPanel({ gameId, settings, updateSetting, inGame }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {gameId === "toepen" && (<>
        <NumStepper label="Elimination at" value={settings.eliminationLimit} onChange={(v) => updateSetting("eliminationLimit", v)} min={5} max={50} color={C.accent} suffix="lives" />
        <NumStepper label="Armoede at (0 = off)" value={settings.povertyLevel} onChange={(v) => updateSetting("povertyLevel", v)} min={0} max={Math.max(0, settings.eliminationLimit - 1)} color={C.accent} suffix="pts" />
        <ChoiceRow label="Winning with a boer (J)" value={settings.jackMode} options={[["off", "No effect"], ["plus1", "+1 for losers"], ["x2", "Stake ×2"]]} onChange={(v) => updateSetting("jackMode", v)} />
      </>)}
      {gameId === "boerenbridge" && (<>
        {!inGame && <NumStepper label="Max cards per round" value={settings.bbMaxCards} onChange={(v) => updateSetting("bbMaxCards", v)} min={3} max={13} color={C.text} />}
        <NumStepper label="Base bonus (correct)" value={settings.bbBaseBonus} onChange={(v) => updateSetting("bbBaseBonus", v)} min={0} max={20} color={C.text} />
        <NumStepper label="Bonus per trick" value={settings.bbBonusPerTrick} onChange={(v) => updateSetting("bbBonusPerTrick", v)} min={0} max={10} color={C.text} />
        <NumStepper label="Penalty under (per diff)" value={settings.bbUnderPenalty} onChange={(v) => updateSetting("bbUnderPenalty", v)} min={-10} max={0} color={C.red} />
        <NumStepper label="Penalty over (per diff)" value={settings.bbOverPenalty} onChange={(v) => updateSetting("bbOverPenalty", v)} min={-10} max={0} color={C.red} />
        {!inGame && <ToggleRow label="No-trump round at max cards" value={settings.bbNoTrumpRound} onChange={(v) => updateSetting("bbNoTrumpRound", v)} />}
      </>)}
      {gameId === "darts" && !inGame && (<>
        <ChoiceRow label="Game" value={settings.dartsMode} options={[["x01", "x01"], ["world", "Around the World"]]} onChange={(v) => updateSetting("dartsMode", v)} />
        {settings.dartsMode === "x01" && <ChoiceRow label="Start score" value={settings.dartsStart} options={[["301", "301"], ["501", "501"], ["701", "701"]]} onChange={(v) => updateSetting("dartsStart", v)} />}
        {settings.dartsMode === "x01" && <ToggleRow label="Finish on a double" value={settings.dartsDoubleOut} onChange={(v) => updateSetting("dartsDoubleOut", v)} />}
        {settings.dartsMode === "world" && <div style={{ fontSize: 12, color: C.textDim, padding: "0 4px" }}>Hit 20, 19, 18 … down to 1. A double counts as 2 steps, a triple as 3.</div>}
        {settings.dartsMode === "world" && <ToggleRow label="Finish on the bull" value={settings.dartsBull} onChange={(v) => updateSetting("dartsBull", v)} />}
      </>)}
      {gameId === "yahtzee" && <ChoiceRow label="Extra Yahtzees (only if your Yahtzee box has 50)" value={yzBonusMode(settings)} options={[["off", "Not allowed"], ["50", "+50 each"], ["100", "+100 each"]]} onChange={(v) => updateSetting("yzBonus", v)} />}
    </div>
  );
}

function InGameSettings({ gameId, settings, updateSetting, onClose }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <span style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1 }}>Settings — apply immediately</span>
        <button onClick={onClose} style={{ ...pill, background: C.surface, color: C.textDim }}>✕</button>
      </div>
      <SettingsPanel gameId={gameId} settings={settings} updateSetting={updateSetting} inGame />
    </div>
  );
}

// ═══════════════════════════════════════════
// STATS — built from the saved results of finished games
// ═══════════════════════════════════════════
function StatsScreen({ gameLog, onBack, onClear }) {
  const [filter, setFilter] = useState("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const filters = [["all", "All"], ["toepen", "Toepen"], ["boerenbridge", "Boerenbridge"], ["yahtzee", "Yahtzee"], ["qwixx", "Qwixx"], ["darts", "Darts"]];
  const entries = gameLog.filter((e) => filter === "all" || e.game === filter);

  const [open, setOpen] = useState(null);
  const byPlayer = {};
  // Solo games (1 player) have no opponent, so they don't count towards win/lose
  entries.filter((e) => e.results.length > 1).forEach((e) => e.results.forEach((r) => {
    const k = r.name.trim().toLowerCase();
    if (!byPlayer[k]) byPlayer[k] = { name: r.name, played: 0, won: 0, form: [], perGame: {} };
    const s = byPlayer[k];
    s.played += 1; if (r.won) s.won += 1;
    s.form.push(!!r.won);
    if (!s.perGame[e.game]) s.perGame[e.game] = { played: 0, won: 0 };
    s.perGame[e.game].played += 1; if (r.won) s.perGame[e.game].won += 1;
  }));
  const rows = Object.values(byPlayer).sort((a, b) => b.won - a.won || (b.won / b.played) - (a.won / a.played));
  const fmtDate = (t) => new Date(t).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
  const fmtDateTime = (t) => new Date(t).toLocaleString("nl-NL", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  // Final standings: winners first, then by score (in toepen a low score is better)
  const ranked = (e) => [...e.results].sort((a, b) => (b.won - a.won) || (e.game === "toepen" || e.game === "darts" ? a.score - b.score : b.score - a.score));
  const Standings = ({ e }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {ranked(e).map((r, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
          <span style={{ width: 22, fontWeight: 800, color: r.won ? C.accent : C.textDim }}>{r.won ? "🏆" : `#${i + 1}`}</span>
          <span style={{ flex: 1, fontWeight: r.won ? 800 : 600 }}>{r.name}</span>
          <span style={{ fontWeight: 800, color: r.won ? C.accent : C.text }}>{r.score ?? "—"}</span>
        </div>
      ))}
    </div>
  );
  const lastGame = entries[entries.length - 1];

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40 }}>
      <button onClick={onBack} style={{ ...ctrlBtn, background: "transparent", color: C.textDim, padding: "8px 0", marginBottom: 12 }}>← Back</button>
      <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>📊 Stats</h2>
      <p style={{ color: C.textDim, fontSize: 13, marginBottom: 16 }}>{gameLog.length} saved game{gameLog.length === 1 ? "" : "s"} — saved when you finish a game via "Save result"</p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
        {filters.map(([val, text]) => (
          <button key={val} onClick={() => setFilter(val)} style={{ ...pill, background: filter === val ? C.accent + "33" : C.surface, color: filter === val ? C.accent : C.textDim, border: `1px solid ${filter === val ? C.accent + "66" : C.border}` }}>{text}</button>
        ))}
      </div>
      {lastGame && <div style={{ background: C.card, borderRadius: 14, padding: "14px 16px", border: `1px solid ${C.accent}55`, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
          <span style={{ fontSize: 11, color: C.accent, textTransform: "uppercase", letterSpacing: 1, fontWeight: 700 }}>Last game · {GAME_INFO[lastGame.game]?.emoji} {GAME_INFO[lastGame.game]?.name}</span>
          <span style={{ fontSize: 11, color: C.textDim }}>{fmtDateTime(lastGame.t)}</span>
        </div>
        <Standings e={lastGame} />
      </div>}
      {rows.length === 0 ? <p style={{ color: C.textDim, fontSize: 14 }}>{entries.length ? "Only solo games so far — win rates need 2+ players." : "No games yet. Finish a game and tap \"Save result & Home\" to start tracking."}</p> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {rows.map((s) => {
            const rate = Math.round((s.won / s.played) * 100);
            return (
              <div key={s.name} style={{ background: C.card, borderRadius: 14, padding: "14px 16px", border: `1px solid ${C.border}` }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ fontSize: 16, fontWeight: 700 }}>{s.name}</span>
                  <span style={{ fontSize: 24, fontWeight: 900, color: rate >= 50 ? C.green : C.text }}>{rate}%</span>
                </div>
                <div style={{ fontSize: 13, color: C.textDim, marginBottom: 8 }}>{s.won} won · {s.played - s.won} lost · {s.played} played</div>
                <div style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: filter === "all" ? 8 : 0 }}>
                  <span style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginRight: 4 }}>Form</span>
                  {s.form.slice(-10).map((w, i) => <span key={i} style={{ width: 14, height: 14, borderRadius: 7, background: w ? C.green : C.red + "88" }} />)}
                </div>
                {filter === "all" && <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {Object.entries(s.perGame).map(([g, v]) => <span key={g} style={{ fontSize: 12, color: C.textDim }}>{GAME_INFO[g]?.emoji} {v.won}/{v.played}</span>)}
                </div>}
              </div>
            );
          })}
        </div>
      )}
      {entries.length > 0 && <div style={{ background: C.surface, borderRadius: 12, padding: "12px 14px", marginBottom: 24 }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Recent games</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {[...entries].reverse().slice(0, 15).map((e) => {
            const winners = e.results.filter((r) => r.won).map((r) => r.name).join(", ");
            const solo = e.results.length === 1;
            return <div key={e.id}>
              <div onClick={() => setOpen(open === e.id ? null : e.id)} style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "center", cursor: "pointer", padding: "2px 0" }}>
                <span style={{ color: C.textDim, fontSize: 11, width: 44 }}>{fmtDate(e.t)}</span>
                <span>{GAME_INFO[e.game]?.emoji}</span>
                <span style={{ flex: 1 }}>{solo ? `${e.results[0].name}: ${e.results[0].score}` : <>🏆 {winners} <span style={{ color: C.textDim }}>({e.results.length} players)</span></>}</span>
                {!solo && <span style={{ color: C.textDim, fontSize: 11 }}>{open === e.id ? "▲" : "▼"}</span>}
              </div>
              {open === e.id && !solo && <div style={{ margin: "6px 0 8px 52px" }}><Standings e={e} /></div>}
            </div>;
          })}
        </div>
      </div>}
      {gameLog.length > 0 && <button onClick={() => confirmClear ? (onClear(), setConfirmClear(false)) : setConfirmClear(true)} style={{ ...ctrlBtn, width: "100%", background: C.red + "22", color: C.red }}>{confirmClear ? "Tap again to delete all stats" : "Clear all stats"}</button>}
    </div>
  );
}

// ═══════════════════════════════════════════
// TOEPEN — finish round always available
// ═══════════════════════════════════════════
function ToepGameScreen({ game, initialPlayers, settings, updateSetting, recentNames, addToRecent, onExit, onFinish, savedState }) {
  const drink = useContext(DrinkCtx);
  const eliminationLimit = settings.eliminationLimit;
  const povertyLevel = settings.povertyLevel || 0;
  const jackMode = settings.jackMode || "off";
  const init = savedState || { players: initialPlayers.map((p) => ({ ...p, score: 0, inRound: true, quitThisRound: false })), stake: 1, phase: PHASES.IDLE, history: [], povertyId: null, wonWithJack: false };
  const [players, setPlayers] = useState(init.players);
  const [stake, setStake] = useState(init.stake);
  const [phase, setPhase] = useState(init.phase);
  const [history, setHistory] = useState(init.history || []);
  const [povertyId, setPovertyId] = useState(init.povertyId || null);
  const [wonWithJack, setWonWithJack] = useState(init.wonWithJack || false);
  const [showMenu, setShowMenu] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useAutoSave("activeGame", { gameId: "toepen", players, stake, phase, history, povertyId, wonWithJack });

  const inRoundPlayers = players.filter((p) => p.inRound && !p.quitThisRound && p.score < eliminationLimit);
  const alive = players.filter((p) => p.score < eliminationLimit);
  const gameOver = players.length >= 2 && alive.length <= 1 && phase === PHASES.IDLE;
  const gameWinner = gameOver ? (alive[0] || [...players].sort((a, b) => a.score - b.score)[0]) : null;
  const povertyPlayer = povertyId ? players.find((p) => p.id === povertyId) : null;
  const jackActive = jackMode !== "off";

  const snapshot = () => JSON.parse(JSON.stringify({ players, stake, phase, povertyId, wonWithJack }));
  const pushHistory = (label) => setHistory((h) => [...h, { label, state: snapshot() }]);

  const handleToep = (pid) => { pushHistory(`Toep by ${players.find((p) => p.id === pid)?.name}`); setStake((s) => s + 1); setPhase(PHASES.TOEPING); };
  const handleQuit = (pid) => {
    const p = players.find((pl) => pl.id === pid);
    const quitStake = stake - 1;
    pushHistory(`${p.name} quits (+${quitStake})`);
    setPlayers(players.map((pl) => pl.id === pid ? { ...pl, quitThisRound: true, score: pl.score + quitStake } : pl));
  };
  // Finish round = go to pick winner (available in both IDLE and TOEPING)
  const handleFinishRound = () => { pushHistory("Finish round → pick winner"); setPhase(PHASES.PICK_WINNER); };
  const handlePickWinner = (wid) => {
    const winner = players.find((p) => p.id === wid);
    const jack = wonWithJack && jackActive;
    const penalty = jack ? (jackMode === "x2" ? stake * 2 : stake + 1) : stake;
    pushHistory(`${winner.name} wins round${jack ? ` with boer (${jackMode === "x2" ? "×2" : "+1"}, losers +${penalty})` : ""}`);
    const next = players.map((p) => {
      if (p.id === wid || p.quitThisRound || p.score >= eliminationLimit || !p.inRound) return { ...p, inRound: true, quitThisRound: false };
      return { ...p, score: p.score + penalty, inRound: true, quitThisRound: false };
    });
    setPlayers(next);
    setWonWithJack(false);
    if (next.filter((p) => p.score < eliminationLimit).length > 1) drink.turn(next);
    // Poverty (armoede): the first player sitting exactly on the poverty score toeps automatically
    const aliveNext = next.filter((p) => p.score < eliminationLimit);
    const pov = povertyLevel > 0 && aliveNext.length > 1 ? aliveNext.find((p) => p.score === povertyLevel) : null;
    if (pov) { setStake(2); setPhase(PHASES.TOEPING); setPovertyId(pov.id); }
    else { setStake(1); setPhase(PHASES.IDLE); setPovertyId(null); }
  };
  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1].state;
    setPlayers(prev.players); setStake(prev.stake); setPhase(prev.phase); setPovertyId(prev.povertyId || null); setWonWithJack(prev.wonWithJack || false);
    setHistory((h) => h.slice(0, -1));
  };
  const handleReset = () => {
    pushHistory("Reset game");
    setPlayers(players.map((p) => ({ ...p, score: 0, inRound: true, quitThisRound: false })));
    setStake(1); setPhase(PHASES.IDLE); setPovertyId(null); setWonWithJack(false); setShowMenu(false);
  };
  const adjustScore = (pid, d) => { pushHistory("Manual adjust"); setPlayers(players.map((p) => p.id === pid ? { ...p, score: Math.max(0, p.score + d) } : p)); };
  const addMid = (name) => { const t = name.trim(); if (!t || players.find((p) => p.name === t)) return; addToRecent(t); setPlayers([...players, { id: uid(), name: t, score: 0, inRound: true, quitThisRound: false }]); };
  const removeMid = (id) => setPlayers(players.filter((p) => p.id !== id));
  const moveMid = (i, d) => { const n = [...players]; const s = i + d; if (s < 0 || s >= n.length) return; [n[i], n[s]] = [n[s], n[i]]; setPlayers(n); };
  const saveAndHome = () => onFinish("toepen", players.map((p) => ({ name: p.name, score: p.score, won: p.id === gameWinner.id })));

  // Grid: up to 3 across, 4 players → 2x2, 5+ → rows of 3
  const n = players.length;
  const cols = n <= 3 ? Math.max(n, 1) : n === 4 ? 2 : 3;

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 8px)`, paddingLeft: 12, paddingRight: 12, paddingBottom: 20, minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 2 }}>Current Stake</div>
          <div style={{ fontSize: 36, fontWeight: 900, color: C.accent, textShadow: `0 0 20px ${C.accent}44` }}>{stake}</div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={handleUndo} disabled={!history.length} style={{ ...ctrlBtn, background: C.surface, color: history.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: history.length ? 1 : 0.4 }}>↩ Undo</button>
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "8px 14px" }}>⋮</button>
        </div>
      </div>
      {gameOver ? (
        <div style={{ padding: "14px 16px", borderRadius: 12, marginBottom: 16, background: C.accent + "22", border: `1px solid ${C.accent}55` }}>
          <div style={{ fontSize: 18, fontWeight: 900, color: C.accent, marginBottom: 10 }}>🏆 {gameWinner.name} wins the game!</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={saveAndHome} style={{ ...ctrlBtn, flex: 1, background: C.accent, color: C.bg, fontWeight: 800 }}>Save result & Home</button>
            <button onClick={() => updateSetting("eliminationLimit", eliminationLimit + 5)} style={{ ...ctrlBtn, flex: 1, background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>Play on (+5 lives)</button>
          </div>
        </div>
      ) : (
        <div style={{ padding: "8px 14px", borderRadius: 8, marginBottom: 16, fontSize: 13, fontWeight: 600, background: phase === PHASES.IDLE ? C.surface : phase === PHASES.TOEPING ? C.accent + "22" : C.green + "22", color: phase === PHASES.IDLE ? C.textDim : phase === PHASES.TOEPING ? C.accent : C.green, border: `1px solid ${phase === PHASES.IDLE ? C.border : phase === PHASES.TOEPING ? C.accent + "44" : C.green + "44"}` }}>
          {phase === PHASES.IDLE && "Ready — tap Toep or finish the round"}
          {phase === PHASES.TOEPING && `${povertyPlayer ? `Armoede! ${povertyPlayer.name} toept automatisch. ` : "Toep! "}Stake is ${stake}. Quitting costs ${stake - 1}.`}
          {phase === PHASES.PICK_WINNER && "Pick the round winner"}
        </div>
      )}
      <DrinkBar players={players} />
      {showMenu && <GameMenu onAddPlayer={() => { setShowAddPlayer(true); setShowMenu(false); }} onSettings={() => { setShowSettings(!showSettings); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showAddPlayer && <AddPlayerPopup players={players} recentNames={recentNames} onAdd={addMid} onClose={() => setShowAddPlayer(false)} />}
      {showSettings && <InGameSettings gameId="toepen" settings={settings} updateSetting={updateSetting} onClose={() => setShowSettings(false)} />}
      {phase === PHASES.PICK_WINNER && jackActive && (
        <button onClick={() => setWonWithJack(!wonWithJack)} style={{ ...pill, width: "100%", padding: "12px 14px", marginBottom: 12, borderRadius: 10, fontSize: 13, textAlign: "left", background: wonWithJack ? C.accent + "33" : C.surface, color: wonWithJack ? C.accent : C.textDim, border: `1px solid ${wonWithJack ? C.accent + "66" : C.border}` }}>
          {wonWithJack ? "✓ " : "○ "}Won with boer (J) — {jackMode === "x2" ? "stake ×2" : "+1 point"} for the others
        </button>
      )}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 6, paddingBottom: 12 }}>
        {players.map((p, idx) => {
          const elim = p.score >= eliminationLimit; const quit = p.quitThisRound; const active = !elim && !quit && p.inRound;
          const isPoverty = p.id === povertyId;
          return (
            <div key={p.id} style={{ minWidth: 0, background: elim ? C.eliminated : quit ? C.surface : C.card, borderRadius: 14, padding: "14px 8px", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, border: `1px solid ${isPoverty ? C.accent + "88" : elim ? C.red + "33" : C.border}`, opacity: elim ? 0.5 : quit ? 0.65 : 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700, textAlign: "center", lineHeight: 1.2, minHeight: 28, display: "flex", alignItems: "center", wordBreak: "break-word" }}>{p.name}</div>
              <div><div style={{ fontSize: 34, fontWeight: 900, color: elim ? C.red : p.score >= eliminationLimit - 3 ? C.red : C.text, textAlign: "center" }}>{p.score}</div>
                {elim && <div style={{ fontSize: 9, color: C.red, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, textAlign: "center" }}>OUT</div>}
                {isPoverty && !elim && <div style={{ fontSize: 9, color: C.accent, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, textAlign: "center" }}>Armoede</div>}</div>
              {!elim && <div style={{ display: "flex", gap: 6, width: "100%" }}>
                <button onClick={() => adjustScore(p.id, -1)} style={{ ...pill, flex: 1, padding: "10px 0", fontSize: 22, fontWeight: 800, background: C.surface, color: C.textDim, textAlign: "center", borderRadius: 10, lineHeight: 1 }}>−</button>
                <button onClick={() => adjustScore(p.id, 1)} style={{ ...pill, flex: 1, padding: "10px 0", fontSize: 22, fontWeight: 800, background: C.surface, color: C.textDim, textAlign: "center", borderRadius: 10, lineHeight: 1 }}>+</button>
              </div>}
              {!elim && <div style={{ marginTop: 2, width: "100%" }}>
                {phase === PHASES.IDLE && <button onClick={() => handleToep(p.id)} style={{ ...pill, width: "100%", padding: "10px 0", background: `linear-gradient(135deg, ${C.accent}, ${C.accentDim})`, color: C.bg, fontSize: 13, fontWeight: 700, borderRadius: 10 }}>Toep</button>}
                {phase === PHASES.TOEPING && active && <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <button onClick={() => handleToep(p.id)} style={{ ...pill, width: "100%", padding: "9px 0", background: C.accent + "22", color: C.accent, fontSize: 12, fontWeight: 700, border: `1px solid ${C.accent}44`, borderRadius: 10 }}>Toep</button>
                  {!(isPoverty && stake === 2) && <button onClick={() => handleQuit(p.id)} style={{ ...pill, width: "100%", padding: "9px 0", background: C.red + "22", color: C.red, fontSize: 12, fontWeight: 700, border: `1px solid ${C.red}44`, borderRadius: 10 }}>Quit</button>}
                </div>}
                {phase === PHASES.TOEPING && quit && <div style={{ fontSize: 12, color: C.red, fontWeight: 700, textAlign: "center", padding: "8px 0" }}>Quit</div>}
                {phase === PHASES.PICK_WINNER && active && <button onClick={() => handlePickWinner(p.id)} style={{ ...pill, width: "100%", padding: "10px 0", background: C.green + "22", color: C.green, fontSize: 13, fontWeight: 700, border: `1px solid ${C.green}44`, borderRadius: 10 }}>Winner</button>}
              </div>}
              <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                <button onClick={() => moveMid(idx, -1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "2px 6px", fontSize: 14, opacity: idx === 0 ? 0.2 : 0.6 }}>◀</button>
                <button onClick={() => removeMid(p.id)} style={{ ...pill, background: "transparent", color: C.red, padding: "2px 6px", fontSize: 11, opacity: 0.5 }}>✕</button>
                <button onClick={() => moveMid(idx, 1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "2px 6px", fontSize: 14, opacity: idx === players.length - 1 ? 0.2 : 0.6 }}>▶</button>
              </div>
            </div>
          );
        })}
      </div>
      {/* Finish round button — always available when not already picking winner */}
      {!gameOver && phase !== PHASES.PICK_WINNER && inRoundPlayers.length >= 1 && (
        <button onClick={handleFinishRound} style={{ ...pill, width: "100%", padding: "14px 0", marginTop: 12, background: `linear-gradient(135deg, ${C.green}, #38a85c)`, color: C.bg, fontSize: 15, fontWeight: 800, borderRadius: 12 }}>Finish Round → Pick Winner</button>
      )}
      {history.length > 0 && <div style={{ marginTop: 24, padding: "12px 14px", background: C.surface, borderRadius: 12 }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Round Log</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, maxHeight: 120, overflowY: "auto" }}>{[...history].reverse().slice(0, 10).map((h, i) => <div key={i} style={{ fontSize: 12, color: C.textDim }}>{h.label}</div>)}</div>
      </div>}
    </div>
  );
}

// ═══════════════════════════════════════════
// COUNTER — numeric keyboard on inputs, with change log
// ═══════════════════════════════════════════
function CounterGameScreen({ game, initialPlayers, settings, updateSetting, recentNames, addToRecent, onExit, savedState }) {
  const drink = useContext(DrinkCtx);
  const init = savedState || { players: initialPlayers.map((p) => ({ ...p, score: 0 })), history: [], log: [] };
  const [players, setPlayers] = useState(init.players);
  const [addInputs, setAddInputs] = useState({});
  const [showMenu, setShowMenu] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [history, setHistory] = useState(init.history || []);
  const [log, setLog] = useState(init.log || []);
  const [showLog, setShowLog] = useState(true);
  const [selId, setSelId] = useState(null); // player the compact view's control panel acts on
  const compact = settings.counterView === "compact" || (settings.counterView !== "large" && players.length > 4);
  const selIdx = Math.max(0, players.findIndex((p) => p.id === selId));
  const sel = players[selIdx];

  useAutoSave("activeGame", { gameId: "counter", players, history, log });

  // History entries hold players + log (older saved games stored just the players array)
  const pushHistory = () => setHistory((h) => [...h, JSON.parse(JSON.stringify({ players, log }))]);
  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    if (Array.isArray(prev)) setPlayers(prev);
    else { setPlayers(prev.players); setLog(prev.log || []); }
    setHistory((h) => h.slice(0, -1));
  };
  const addMid = (name) => { const t = name.trim(); if (!t || players.find((p) => p.name === t)) return; addToRecent(t); pushHistory(); setPlayers([...players, { id: uid(), name: t, score: 0 }]); };
  const removeMid = (id) => { pushHistory(); setPlayers(players.filter((p) => p.id !== id)); };
  const moveMid = (i, d) => { const n = [...players]; const s = i + d; if (s < 0 || s >= n.length) return; pushHistory(); [n[i], n[s]] = [n[s], n[i]]; setPlayers(n); };
  const handleReset = () => { pushHistory(); setPlayers(players.map((p) => ({ ...p, score: 0 }))); setLog([]); setAddInputs({}); setShowMenu(false); };
  const getV = (id) => addInputs[id] || "";
  const setV = (id, v) => setAddInputs({ ...addInputs, [id]: v });
  const change = (pid, delta) => {
    const p = players.find((pl) => pl.id === pid);
    if (!p || !delta) return;
    pushHistory();
    const total = p.score + delta;
    setPlayers(players.map((pl) => pl.id === pid ? { ...pl, score: total } : pl));
    setLog([...log, { id: uid(), pid, name: p.name, delta, total, t: Date.now() }]);
    // several taps for the same player in a row count as one turn
    const prev = log[log.length - 1];
    if (!prev || prev.pid !== pid || Date.now() - prev.t > 10000) drink.turn(players);
  };
  const applyAdd = (id) => { const v = parseInt(getV(id)); if (isNaN(v)) return; change(id, v); setAddInputs({ ...addInputs, [id]: "" }); };
  // Group consecutive changes to the same player within 10s into one "turn" (sum shown, parts in brackets)
  const turns = [];
  log.forEach((e) => {
    const g = turns[turns.length - 1];
    if (g && g.pid === e.pid && e.t - g.lastT <= 10000) { g.parts.push(e.delta); g.sum += e.delta; g.total = e.total; g.lastT = e.t; }
    else turns.push({ id: e.id, pid: e.pid, name: e.name, parts: [e.delta], sum: e.delta, total: e.total, t: e.t, lastT: e.t });
  });
  const fmtTime = (t) => new Date(t).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 8px)`, paddingLeft: 12, paddingRight: 12, paddingBottom: compact ? "calc(190px + env(safe-area-inset-bottom, 0px))" : 20, minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{game.emoji}</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={handleUndo} disabled={!history.length} style={{ ...ctrlBtn, background: C.surface, color: history.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: history.length ? 1 : 0.4 }}>↩ Undo</button>
          <button onClick={() => updateSetting("counterView", compact ? "large" : "compact")} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, padding: "8px 12px" }}>{compact ? "Large" : "Compact"}</button>
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "8px 14px" }}>⋮</button>
        </div>
      </div>
      <DrinkBar players={players} />
      {showMenu && <GameMenu onAddPlayer={() => { setShowAddPlayer(true); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showAddPlayer && <AddPlayerPopup players={players} recentNames={recentNames} onAdd={addMid} onClose={() => setShowAddPlayer(false)} />}
      {compact && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {players.map((p) => (
            <button key={p.id} onClick={() => setSelId(p.id)} style={{ ...pill, display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "10px 12px", borderRadius: 10, textAlign: "left", color: C.text, background: p.id === sel?.id ? C.blue + "33" : C.card, border: `1px solid ${p.id === sel?.id ? C.blue : C.border}` }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
              <span style={{ fontSize: 22, fontWeight: 900, color: C.blue }}>{p.score}</span>
            </button>
          ))}
        </div>
      )}
      {compact && sel && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 20, background: C.surface, borderTop: `1px solid ${C.border}`, padding: "10px 12px calc(10px + env(safe-area-inset-bottom, 0px))" }}>
          <div style={{ maxWidth: 456, margin: "0 auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8 }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sel.name} <span style={{ color: C.blue }}>{sel.score}</span></span>
              <button aria-label="Move up" onClick={() => { setSelId(sel.id); moveMid(selIdx, -1); }} style={{ ...pill, background: C.card, color: C.textDim, padding: "6px 12px", opacity: selIdx === 0 ? 0.3 : 1 }}>▲</button>
              <button aria-label="Move down" onClick={() => { setSelId(sel.id); moveMid(selIdx, 1); }} style={{ ...pill, background: C.card, color: C.textDim, padding: "6px 12px", opacity: selIdx === players.length - 1 ? 0.3 : 1 }}>▼</button>
              <button aria-label="Remove player" onClick={() => removeMid(sel.id)} style={{ ...pill, background: C.card, color: C.red, padding: "6px 12px" }}>✕</button>
            </div>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              {[-10, -5, -1, 1, 5, 10].map((val) => (
                <button key={val} onClick={() => change(sel.id, val)} style={{ ...pill, flex: 1, padding: "12px 0", fontSize: 15, fontWeight: 700, textAlign: "center", borderRadius: 8, background: val > 0 ? C.green + "18" : C.red + "18", color: val > 0 ? C.green : C.red, border: `1px solid ${val > 0 ? C.green + "33" : C.red + "33"}`, touchAction: "manipulation" }}>{val > 0 ? "+" : ""}{val}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={getV(sel.id)} inputMode="numeric" pattern="-?[0-9]*" placeholder="± points"
                onChange={(e) => { if (/^-?\d*$/.test(e.target.value)) setV(sel.id, e.target.value); }} onKeyDown={(e) => e.key === "Enter" && applyAdd(sel.id)}
                style={{ flex: 1, minWidth: 0, padding: "10px 14px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 18, fontFamily: "inherit", outline: "none", textAlign: "center", fontWeight: 700 }} />
              <button onClick={() => applyAdd(sel.id)} style={{ ...pill, padding: "10px 22px", fontSize: 16, fontWeight: 800, background: C.blue, color: "#fff", borderRadius: 10 }}>Add</button>
            </div>
          </div>
        </div>
      )}
      {!compact && <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {players.map((p, idx) => (
          <div key={p.id} style={{ background: C.card, borderRadius: 14, padding: "16px 18px", border: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <button onClick={() => moveMid(idx, -1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "0 4px", fontSize: 12, opacity: idx === 0 ? 0.2 : 0.6 }}>▲</button>
                  <button onClick={() => moveMid(idx, 1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "0 4px", fontSize: 12, opacity: idx === players.length - 1 ? 0.2 : 0.6 }}>▼</button>
                </div>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{p.name}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 32, fontWeight: 900, color: C.blue }}>{p.score}</span>
                <button onClick={() => removeMid(p.id)} style={{ ...pill, background: "transparent", color: C.red, padding: "2px 6px", fontSize: 12, opacity: 0.5 }}>✕</button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={getV(p.id)} inputMode="numeric" pattern="-?[0-9]*"
                onChange={(e) => { const v = e.target.value; if (v === "" || v === "-" || /^-?\d*$/.test(v)) setV(p.id, v); }}
                onKeyDown={(e) => e.key === "Enter" && applyAdd(p.id)} placeholder="± points"
                style={{ flex: 1, padding: "12px 14px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.surface, color: C.text, fontSize: 18, fontFamily: "inherit", outline: "none", textAlign: "center", fontWeight: 700 }} />
              <button onClick={() => applyAdd(p.id)} style={{ ...pill, padding: "12px 22px", fontSize: 16, fontWeight: 800, background: `linear-gradient(135deg, ${C.blue}, #4a7ad8)`, color: "#fff", borderRadius: 10 }}>Add</button>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
              {[1, 5, 10, -1, -5, -10].map((val) => (
                <button key={val} onClick={() => change(p.id, val)}
                  style={{ ...pill, padding: "10px 0", fontSize: 14, fontWeight: 700, background: val > 0 ? C.green + "18" : C.red + "18", color: val > 0 ? C.green : C.red, border: `1px solid ${val > 0 ? C.green + "33" : C.red + "33"}`, borderRadius: 8, flex: 1, minWidth: 44, textAlign: "center" }}>{val > 0 ? "+" : ""}{val}</button>
              ))}
            </div>
          </div>
        ))}
      </div>}
      <div style={{ marginTop: 20, padding: "12px 14px", background: C.surface, borderRadius: 12 }}>
        <div onClick={() => setShowLog(!showLog)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", marginBottom: showLog ? 8 : 0 }}>
          <span style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1 }}>Log ({turns.length})</span>
          <span style={{ fontSize: 12, color: C.textDim }}>{showLog ? "▲" : "▼"}</span>
        </div>
        {showLog && (log.length === 0
          ? <div style={{ fontSize: 12, color: C.textDim }}>No changes yet</div>
          : <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 260, overflowY: "auto" }}>
            {[...turns].reverse().map((e) => (
              <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <span style={{ color: C.textDim, fontSize: 11, width: 38 }}>{fmtTime(e.t)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontWeight: 600 }}>{e.name}</span>
                  {e.parts.length > 1 && <span style={{ color: C.textDim, fontSize: 11, marginLeft: 6 }}>({e.parts.map((d) => (d > 0 ? "+" : "") + d).join(" ")})</span>}
                </span>
                <span style={{ fontWeight: 800, color: e.sum > 0 ? C.green : e.sum < 0 ? C.red : C.textDim }}>{e.sum > 0 ? "+" : ""}{e.sum}</span>
                <span style={{ color: C.textDim, width: 56, textAlign: "right" }}>→ {e.total}</span>
              </div>
            ))}
          </div>)}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════
// BOERENBRIDGE — muted colors, tricks total validation
// ═══════════════════════════════════════════
function BBGameScreen({ game, initialPlayers, settings, updateSetting, recentNames, addToRecent, onExit, onFinish, savedState }) {
  const drink = useContext(DrinkCtx);
  const maxC = settings.bbMaxCards;
  const buildRounds = () => {
    const f = [];
    for (let i = 1; i <= maxC; i++) f.push({ cards: i, noTrump: false });
    if (settings.bbNoTrumpRound) f.push({ cards: maxC, noTrump: true });
    for (let i = maxC - 1; i >= 1; i--) f.push({ cards: i, noTrump: false });
    return f;
  };
  const init = savedState || { players: initialPlayers.map((p) => ({ ...p, totalScore: 0 })), currentRound: 0, phase: BB_PHASES.BIDDING, bids: {}, tricks: {}, roundHistory: [], extraCycles: 0 };
  const [baseRounds] = useState(buildRounds);
  const [extraCycles, setExtraCycles] = useState(init.extraCycles || 0);
  // "Play another cycle" appends the full round sequence again, so a game can be extended
  const rounds = useMemo(() => Array.from({ length: 1 + extraCycles }).flatMap(() => baseRounds), [baseRounds, extraCycles]);
  const [currentRound, setCurrentRound] = useState(init.currentRound);
  const [phase, setPhase] = useState(init.phase);
  const [players, setPlayers] = useState(init.players);
  const [bids, setBids] = useState(init.bids);
  const [tricks, setTricks] = useState(init.tricks);
  const [roundHistory, setRoundHistory] = useState(init.roundHistory || []);
  const [showMenu, setShowMenu] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useAutoSave("activeGame", { gameId: "boerenbridge", players, currentRound, phase, bids, tricks, roundHistory, extraCycles });

  const round = rounds[currentRound];
  const isLastRound = currentRound >= rounds.length - 1;
  const isGameOver = currentRound >= rounds.length;
  const getBid = (id) => bids[id] ?? "";
  const getTricks = (id) => tricks[id] ?? "";
  const setBid = (id, v) => setBids({ ...bids, [id]: v });
  const setTrick = (id, v) => setTricks({ ...tricks, [id]: v });
  const allBidsIn = players.every((p) => bids[p.id] !== undefined && bids[p.id] !== "");
  const allTricksIn = players.every((p) => tricks[p.id] !== undefined && tricks[p.id] !== "");
  const totalBids = players.reduce((sum, p) => sum + (typeof bids[p.id] === "number" ? bids[p.id] : 0), 0);
  const showBidWarning = round && round.cards >= 3 && allBidsIn && totalBids === round.cards;

  // Tricks total validation
  const totalTricks = players.reduce((sum, p) => sum + (typeof tricks[p.id] === "number" ? tricks[p.id] : 0), 0);
  const showTricksWarning = round && allTricksIn && totalTricks !== round.cards;

  const confirmBids = () => { if (!allBidsIn) return; setPhase(BB_PHASES.PLAYING); drink.turn(players); };
  const calcScore = (bid, actual) => {
    const b = parseInt(bid); const a = parseInt(actual);
    if (isNaN(b) || isNaN(a)) return 0;
    if (a === b) return settings.bbBaseBonus + (settings.bbBonusPerTrick * a);
    const diff = Math.abs(a - b);
    return a < b ? settings.bbUnderPenalty * diff : settings.bbOverPenalty * diff;
  };
  const confirmRound = () => {
    if (!allTricksIn || showTricksWarning) return;
    const scores = {};
    const updated = players.map((p) => { const s = calcScore(bids[p.id], tricks[p.id]); scores[p.id] = s; return { ...p, totalScore: p.totalScore + s }; });
    setRoundHistory([...roundHistory, { roundIdx: currentRound, round, bids: { ...bids }, tricks: { ...tricks }, scores }]);
    setPlayers(updated); setBids({}); setTricks({}); setCurrentRound(currentRound + 1); setPhase(BB_PHASES.BIDDING);
  };
  const undoLastRound = () => {
    if (!roundHistory.length) return;
    const last = roundHistory[roundHistory.length - 1];
    setPlayers(players.map((p) => ({ ...p, totalScore: p.totalScore - (last.scores[p.id] || 0) })));
    setRoundHistory(roundHistory.slice(0, -1)); setCurrentRound(last.roundIdx); setBids(last.bids); setTricks(last.tricks); setPhase(BB_PHASES.PLAYING);
  };
  const addMid = (name) => { const t = name.trim(); if (!t || players.find((p) => p.name === t)) return; addToRecent(t); setPlayers([...players, { id: uid(), name: t, totalScore: 0 }]); };
  const removeMid = (id) => setPlayers(players.filter((p) => p.id !== id));
  const moveMid = (i, d) => { const n = [...players]; const s = i + d; if (s < 0 || s >= n.length) return; [n[i], n[s]] = [n[s], n[i]]; setPlayers(n); };
  const sorted = [...players].sort((a, b) => b.totalScore - a.totalScore);
  const handleReset = () => {
    setPlayers(players.map((p) => ({ ...p, totalScore: 0 })));
    setCurrentRound(0); setPhase(BB_PHASES.BIDDING); setBids({}); setTricks({}); setRoundHistory([]); setExtraCycles(0); setShowMenu(false);
  };
  const saveAndHome = () => { const top = sorted[0]?.totalScore; onFinish("boerenbridge", players.map((p) => ({ name: p.name, score: p.totalScore, won: p.totalScore === top }))); };

  // Muted BB accent — use text color instead of purple for most elements
  const bbAccent = C.text;
  const bbDim = C.textDim;

  if (isGameOver) {
    return (
      <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40, minHeight: "100vh" }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 4, color: C.accent }}>🏆 Game Over!</h2>
        <p style={{ color: C.textDim, fontSize: 13, marginBottom: 24 }}>{rounds.length} rounds completed</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 32 }}>
          {sorted.map((p, i) => (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12, background: i === 0 ? C.accent + "22" : C.card, border: `1px solid ${i === 0 ? C.accent + "55" : C.border}`, borderRadius: 12, padding: "14px 16px" }}>
              <span style={{ fontSize: 20, fontWeight: 900, color: i === 0 ? C.accent : C.textDim, width: 30 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{p.name}</span>
              <span style={{ fontSize: 24, fontWeight: 900, color: p.totalScore >= 0 ? C.green : C.red }}>{p.totalScore}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={undoLastRound} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>↩ Undo last round</button>
          <button onClick={() => setExtraCycles(extraCycles + 1)} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>Play another cycle</button>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={saveAndHome} style={{ ...ctrlBtn, flex: 2, padding: "12px 0", background: C.accent, color: C.bg, fontWeight: 800 }}>Save result & Home</button>
          <button onClick={onExit} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.surface, color: C.textDim, border: `1px solid ${C.border}` }}>Discard</button>
        </div>
        {roundHistory.length > 0 && <div style={{ marginTop: 24, overflowX: "auto" }}>
          <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Score History</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr><th style={{ padding: "6px 8px", color: C.textDim, textAlign: "left", borderBottom: `1px solid ${C.border}` }}>Rnd</th>
              {players.map((p) => <th key={p.id} style={{ padding: "6px 8px", color: C.text, textAlign: "center", borderBottom: `1px solid ${C.border}` }}>{p.name}</th>)}</tr></thead>
            <tbody>{roundHistory.map((rh, ri) => <tr key={ri}><td style={{ padding: "4px 8px", color: C.textDim, borderBottom: `1px solid ${C.border}22` }}>{rh.round.cards}{rh.round.noTrump ? "★" : ""}</td>
              {players.map((p) => { const s = rh.scores[p.id] || 0; return <td key={p.id} style={{ padding: "4px 8px", textAlign: "center", color: s >= 0 ? C.green : C.red, borderBottom: `1px solid ${C.border}22` }}>{rh.bids[p.id]}→{rh.tricks[p.id]} ({s > 0 ? "+" : ""}{s})</td>; })}</tr>)}</tbody>
          </table>
        </div>}
      </div>
    );
  }

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 8px)`, paddingLeft: 12, paddingRight: 12, paddingBottom: 20, minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 2 }}>Round {currentRound + 1} / {rounds.length}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 900, color: C.text }}>{round.cards} card{round.cards > 1 ? "s" : ""}</span>
            {round.noTrump && <span style={{ fontSize: 11, fontWeight: 700, color: C.accent, background: C.accent + "22", padding: "2px 8px", borderRadius: 6 }}>NO TRUMP</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={undoLastRound} disabled={!roundHistory.length} style={{ ...ctrlBtn, background: C.surface, color: roundHistory.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: roundHistory.length ? 1 : 0.4 }}>↩ Undo</button>
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "8px 14px" }}>⋮</button>
        </div>
      </div>
      <div style={{ padding: "8px 14px", borderRadius: 8, marginBottom: 16, fontSize: 13, fontWeight: 600, background: C.surface, color: phase === BB_PHASES.BIDDING ? C.textDim : C.green, border: `1px solid ${phase === BB_PHASES.BIDDING ? C.border : C.green + "44"}` }}>
        {phase === BB_PHASES.BIDDING && "Enter each player's bid (predicted tricks)"}
        {phase === BB_PHASES.PLAYING && "Round over — enter actual tricks won"}
      </div>
      {phase === BB_PHASES.BIDDING && showBidWarning && (
        <div style={{ padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, fontWeight: 700, background: C.red + "22", color: C.red, border: `1px solid ${C.red}44` }}>
          ⚠ Total bids ({totalBids}) equals the number of cards ({round.cards}) — not allowed from 3 cards!
        </div>
      )}
      {phase === BB_PHASES.PLAYING && showTricksWarning && (
        <div style={{ padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, fontWeight: 700, background: C.red + "22", color: C.red, border: `1px solid ${C.red}44` }}>
          ⚠ Total tricks ({totalTricks}) must equal {round.cards} cards. Currently off by {Math.abs(totalTricks - round.cards)}.
        </div>
      )}
      <DrinkBar players={players} />
      {showMenu && <GameMenu onAddPlayer={() => { setShowAddPlayer(true); setShowMenu(false); }} onSettings={() => { setShowSettings(!showSettings); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showAddPlayer && <AddPlayerPopup players={players} recentNames={recentNames} onAdd={addMid} onClose={() => setShowAddPlayer(false)} />}
      {showSettings && <InGameSettings gameId="boerenbridge" settings={settings} updateSetting={updateSetting} onClose={() => setShowSettings(false)} />}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {players.map((p, idx) => {
          const bid = getBid(p.id); const trick = getTricks(p.id);
          const preview = phase === BB_PHASES.PLAYING && bid !== "" && trick !== "" ? calcScore(bid, trick) : null;
          return (
            <div key={p.id} style={{ background: C.card, borderRadius: 12, padding: "12px 16px", border: `1px solid ${C.border}` }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    <button onClick={() => moveMid(idx, -1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "0 3px", fontSize: 10, opacity: idx === 0 ? 0.2 : 0.6 }}>▲</button>
                    <button onClick={() => moveMid(idx, 1)} style={{ ...pill, background: "transparent", color: C.textDim, padding: "0 3px", fontSize: 10, opacity: idx === players.length - 1 ? 0.2 : 0.6 }}>▼</button>
                  </div>
                  <span style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 20, fontWeight: 900, color: p.totalScore >= 0 ? C.green : C.red }}>{p.totalScore}</span>
                  <button onClick={() => removeMid(p.id)} style={{ ...pill, background: "transparent", color: C.red, padding: "2px 5px", fontSize: 11, opacity: 0.4 }}>✕</button>
                </div>
              </div>
              <div><div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Bid</div>
                <div style={{ display: "flex", gap: 4 }}>{Array.from({ length: round.cards + 1 }, (_, i) => i).map((n) => (
                  <button key={n} onClick={() => setBid(p.id, n)} style={{ ...pill, flex: 1, padding: "8px 0", fontSize: 14, fontWeight: 700, background: bid === n ? C.accent : C.surface, color: bid === n ? C.bg : C.textDim, border: `1px solid ${bid === n ? C.accent : C.border}`, borderRadius: 8, textAlign: "center", minWidth: 0 }}>{n}</button>
                ))}</div></div>
              {phase === BB_PHASES.PLAYING && <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Tricks won</div>
                <div style={{ display: "flex", gap: 4 }}>{Array.from({ length: round.cards + 1 }, (_, i) => i).map((n) => (
                  <button key={n} onClick={() => setTrick(p.id, n)} style={{ ...pill, flex: 1, padding: "8px 0", fontSize: 14, fontWeight: 700, background: trick === n ? C.green : C.surface, color: trick === n ? "#fff" : C.textDim, border: `1px solid ${trick === n ? C.green : C.border}`, borderRadius: 8, textAlign: "center", minWidth: 0 }}>{n}</button>
                ))}</div>
                {preview !== null && <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: preview >= 0 ? C.green : C.red, textAlign: "right" }}>{preview >= 0 ? "+" : ""}{preview} pts</div>}
              </div>}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 16 }}>
        {phase === BB_PHASES.BIDDING && <button onClick={confirmBids} disabled={!allBidsIn || showBidWarning} style={{ ...pill, width: "100%", padding: "14px 0", fontSize: 15, fontWeight: 800, borderRadius: 12, background: allBidsIn && !showBidWarning ? `linear-gradient(135deg, ${C.accent}, ${C.accentDim})` : C.surface, color: allBidsIn && !showBidWarning ? C.bg : C.textDim, border: allBidsIn && !showBidWarning ? "none" : `1px solid ${C.border}` }}>Confirm Bids → Play Round</button>}
        {phase === BB_PHASES.PLAYING && <button onClick={confirmRound} disabled={!allTricksIn || showTricksWarning} style={{ ...pill, width: "100%", padding: "14px 0", fontSize: 15, fontWeight: 800, borderRadius: 12, background: allTricksIn && !showTricksWarning ? `linear-gradient(135deg, ${C.green}, #38a85c)` : C.surface, color: allTricksIn && !showTricksWarning ? "#fff" : C.textDim, border: allTricksIn && !showTricksWarning ? "none" : `1px solid ${C.border}` }}>{isLastRound ? "Finish Game" : "Score Round → Next"}</button>}
      </div>
      <div style={{ marginTop: 16, display: "flex", gap: 2, flexWrap: "wrap" }}>{rounds.map((r, i) => <div key={i} style={{ flex: 1, minWidth: 8, height: 6, borderRadius: 3, background: i < currentRound ? C.accent : i === currentRound ? C.text : C.surface, opacity: i < currentRound ? 0.5 : 1 }} />)}</div>
      {roundHistory.length > 0 && <div style={{ marginTop: 16, overflowX: "auto" }}>
        <div style={{ fontSize: 11, color: C.textDim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>Previous rounds</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead><tr><th style={{ padding: "4px 6px", color: C.textDim, textAlign: "left" }}>Rnd</th>{players.map((p) => <th key={p.id} style={{ padding: "4px 6px", color: C.text, textAlign: "center" }}>{p.name.slice(0, 6)}</th>)}</tr></thead>
          <tbody>{[...roundHistory].reverse().slice(0, 5).map((rh, ri) => <tr key={ri}><td style={{ padding: "3px 6px", color: C.textDim }}>{rh.round.cards}{rh.round.noTrump ? "★" : ""}</td>
            {players.map((p) => { const s = rh.scores[p.id] || 0; return <td key={p.id} style={{ padding: "3px 6px", textAlign: "center", color: s >= 0 ? C.green : C.red }}>{rh.bids[p.id]}→{rh.tricks[p.id]} ({s > 0 ? "+" : ""}{s})</td>; })}</tr>)}</tbody>
        </table>
      </div>}
    </div>
  );
}

// ═══════════════════════════════════════════
// YAHTZEE — numeric keyboard on inputs
// ═══════════════════════════════════════════
function YahtzeeGameScreen({ game, initialPlayers, settings, updateSetting, recentNames, addToRecent, onExit, onFinish, savedState }) {
  const drink = useContext(DrinkCtx);
  const initScores = () => { const s = {}; YZ_ALL.forEach((c) => s[c.key] = null); s.yahtzeeBonus = 0; return s; };
  const init = savedState || { players: initialPlayers.map((p) => ({ ...p, scores: initScores() })), finished: false };
  const [players, setPlayers] = useState(init.players);
  const [editingCell, setEditingCell] = useState(null);
  const [editValue, setEditValue] = useState("");
  const [finished, setFinished] = useState(init.finished || false);
  const [showMenu, setShowMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [history, setHistory] = useState(init.history || []);
  const [last, setLast] = useState(init.last || null); // last filled cell { pid, key }, highlighted
  const bonusMode = yzBonusMode(settings);
  const bonusPts = bonusMode === "off" ? 0 : parseInt(bonusMode);

  useAutoSave("activeGame", { gameId: "yahtzee", players, finished, history: history.slice(-40), last });

  const pushHistory = () => setHistory((h) => [...h.slice(-40), JSON.parse(JSON.stringify({ players, last }))]);
  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setPlayers(prev.players); setLast(prev.last);
    setHistory((h) => h.slice(0, -1));
  };
  const setScore = (pid, key, val) => {
    const cur = players.find((p) => p.id === pid)?.scores[key];
    if (cur !== val) {
      pushHistory();
      setPlayers(players.map((p) => p.id !== pid ? p : { ...p, scores: { ...p.scores, [key]: val } }));
      setLast(val === null ? null : { pid, key });
      if (cur === null) drink.turn(players);
    }
    setEditingCell(null); setEditValue("");
  };
  const addYahtzeeBonus = (pid) => {
    if (!bonusPts) return;
    pushHistory();
    setPlayers(players.map((p) => p.id === pid ? { ...p, scores: { ...p.scores, yahtzeeBonus: (p.scores.yahtzeeBonus || 0) + bonusPts } } : p));
    setLast({ pid, key: "yahtzeeBonus" });
  };
  const calcUpperTotal = (scores) => YZ_UPPER.reduce((s, c) => s + (scores[c.key] || 0), 0);
  const calcUpperBonus = (scores) => calcUpperTotal(scores) >= 63 ? 35 : 0;
  const calcLowerTotal = (scores) => YZ_LOWER.reduce((s, c) => s + (scores[c.key] || 0), 0);
  const calcGrandTotal = (scores) => calcUpperTotal(scores) + calcUpperBonus(scores) + calcLowerTotal(scores) + (scores.yahtzeeBonus || 0);
  const startEdit = (pid, key) => { const p = players.find((pl) => pl.id === pid); setEditingCell({ playerId: pid, key }); setEditValue(p.scores[key] !== null ? String(p.scores[key]) : ""); };
  const confirmEdit = () => { if (!editingCell) return; const val = editValue.trim() === "" ? null : parseInt(editValue); if (editValue.trim() !== "" && isNaN(val)) return; setScore(editingCell.playerId, editingCell.key, val); };
  const closeEdit = () => { setEditingCell(null); setEditValue(""); };
  const sorted = [...players].sort((a, b) => calcGrandTotal(b.scores) - calcGrandTotal(a.scores));
  const handleReset = () => { pushHistory(); setPlayers(players.map((p) => ({ ...p, scores: initScores() }))); setLast(null); setEditingCell(null); setEditValue(""); setFinished(false); setShowMenu(false); };
  const saveAndHome = () => { const top = sorted[0] ? calcGrandTotal(sorted[0].scores) : 0; onFinish("yahtzee", players.map((p) => ({ name: p.name, score: calcGrandTotal(p.scores), won: calcGrandTotal(p.scores) === top }))); };

  if (finished) {
    return (
      <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40, minHeight: "100vh" }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 4, color: C.orange }}>🎲 Final Scores!</h2>
        <p style={{ color: C.textDim, fontSize: 13, marginBottom: 24 }}>Yahtzee game complete</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 32 }}>
          {sorted.map((p, i) => (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12, background: i === 0 ? C.orange + "22" : C.card, border: `1px solid ${i === 0 ? C.orange + "55" : C.border}`, borderRadius: 12, padding: "14px 16px" }}>
              <span style={{ fontSize: 20, fontWeight: 900, color: i === 0 ? C.orange : C.textDim, width: 30 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{p.name}</span>
              <span style={{ fontSize: 24, fontWeight: 900, color: C.orange }}>{calcGrandTotal(p.scores)}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setFinished(false)} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>← Back to scorecard</button>
          <button onClick={saveAndHome} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.accent, color: C.bg, fontWeight: 800 }}>Save result & Home</button>
        </div>
        <button onClick={onExit} style={{ ...ctrlBtn, width: "100%", marginTop: 8, background: C.surface, color: C.textDim, border: `1px solid ${C.border}` }}>Discard & Home</button>
      </div>
    );
  }

  const tapCell = (p, catKey) => {
    const cat = YZ_ALL.find((c) => c.key === catKey);
    const v = p.scores[catKey];
    if (!cat.fixed) return startEdit(p.id, catKey);
    if (v === null) return setScore(p.id, catKey, cat.fixed);
    if (v === cat.fixed) {
      if (catKey === "yahtzee" && bonusPts > 0) return setEditingCell({ playerId: p.id, key: catKey });
      return setScore(p.id, catKey, 0);
    }
    return setScore(p.id, catKey, null);
  };
  const renderScoreCell = (p, catKey) => {
    const v = p.scores[catKey];
    const struck = v === 0;
    const isLast = last && last.pid === p.id && last.key === catKey;
    return <button onClick={() => tapCell(p, catKey)} style={{ ...pill, padding: "6px 2px", width: "100%", fontSize: 14, fontWeight: 700, background: isLast ? C.accent + "40" : v !== null ? C.card : C.surface, color: v === null ? C.textDim + "66" : struck ? C.red : C.text, border: isLast ? `2px solid ${C.accent}` : `1px solid ${C.border}`, borderRadius: 6, minWidth: 0 }}>{v === null ? "—" : struck ? "✗" : v}</button>;
  };

  // Bottom sheet for entering a score: fixed-score categories get one tap for the standard points, every category can be struck (0)
  const editPlayer = editingCell ? players.find((pl) => pl.id === editingCell.playerId) : null;
  const editCat = editingCell ? YZ_ALL.find((c) => c.key === editingCell.key) : null;
  const sheetBtn = { ...pill, padding: "14px 0", fontSize: 15, fontWeight: 800, borderRadius: 12, flex: 1, textAlign: "center" };
  const scoreSheet = editingCell && editPlayer && editCat && (
    <div onClick={closeEdit} style={{ position: "fixed", inset: 0, background: "#000a", zIndex: 50, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 480, background: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: "16px 16px calc(16px + env(safe-area-inset-bottom, 0px))", border: `1px solid ${C.border}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div><div style={{ fontSize: 16, fontWeight: 800 }}>{editPlayer.name}</div><div style={{ fontSize: 12, color: C.textDim }}>{editCat.label}{editCat.fixed ? ` — ${editCat.fixed} pts` : " — " + editCat.desc.toLowerCase()}</div></div>
          <button onClick={closeEdit} style={{ ...pill, background: C.surface, color: C.textDim }}>✕</button>
        </div>
        {editCat.key === "yahtzee" && editPlayer.scores.yahtzee === 50 && bonusPts > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button onClick={() => { addYahtzeeBonus(editPlayer.id); closeEdit(); }} style={{ ...sheetBtn, background: C.green, color: C.bg }}>🎲 Extra Yahtzee +{bonusPts}</button>
            <button onClick={() => setScore(editPlayer.id, "yahtzee", 0)} style={{ ...sheetBtn, background: C.red + "22", color: C.red, border: `1px solid ${C.red}55` }}>✗ Strike Yahtzee instead</button>
          </div>
        ) : editCat.fixed ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setScore(editPlayer.id, editCat.key, editCat.fixed)} style={{ ...sheetBtn, background: C.green, color: C.bg }}>✓ {editCat.fixed} pts</button>
            <button onClick={() => setScore(editPlayer.id, editCat.key, 0)} style={{ ...sheetBtn, background: C.red + "22", color: C.red, border: `1px solid ${C.red}55` }}>✗ Strike</button>
          </div>
        ) : (<>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <input value={editValue} inputMode="numeric" pattern="[0-9]*" autoFocus placeholder="Points"
              onChange={(e) => { if (/^\d*$/.test(e.target.value)) setEditValue(e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Enter") confirmEdit(); if (e.key === "Escape") closeEdit(); }}
              style={{ flex: 1, minWidth: 0, padding: "12px 14px", borderRadius: 12, border: `2px solid ${C.accent}`, background: C.surface, color: C.text, fontSize: 20, fontWeight: 800, textAlign: "center", fontFamily: "inherit", outline: "none" }} />
            <button onClick={confirmEdit} style={{ ...sheetBtn, flex: "0 0 90px", background: C.green, color: C.bg }}>OK</button>
          </div>
          <button onClick={() => setScore(editPlayer.id, editCat.key, 0)} style={{ ...sheetBtn, width: "100%", background: C.red + "22", color: C.red, border: `1px solid ${C.red}55` }}>✗ Strike (0)</button>
        </>)}
        {editPlayer.scores[editCat.key] !== null && <button onClick={() => setScore(editPlayer.id, editCat.key, null)} style={{ ...pill, width: "100%", marginTop: 8, padding: "10px 0", background: "transparent", color: C.textDim, textAlign: "center" }}>Clear this cell</button>}
      </div>
    </div>
  );

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 8px)`, paddingLeft: 8, paddingRight: 8, paddingBottom: 20, minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{game.emoji} Yahtzee</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={handleUndo} disabled={!history.length} style={{ ...ctrlBtn, background: C.surface, color: history.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: history.length ? 1 : 0.4 }}>↩ Undo</button>
          <button onClick={() => setFinished(true)} style={{ ...ctrlBtn, background: `linear-gradient(135deg, ${C.orange}, #c87830)`, color: "#fff" }}>Finish</button>
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "8px 14px" }}>⋮</button>
        </div>
      </div>
      <DrinkBar players={players} />
      {showMenu && <GameMenu onSettings={() => { setShowSettings(!showSettings); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showSettings && <InGameSettings gameId="yahtzee" settings={settings} updateSetting={updateSetting} onClose={() => setShowSettings(false)} />}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead><tr>
            <th style={{ padding: "6px 4px", textAlign: "left", color: C.textDim, borderBottom: `2px solid ${C.border}`, position: "sticky", left: 0, background: C.bg, width: "1%", whiteSpace: "nowrap" }}></th>
            {players.map((p) => <th key={p.id} style={{ padding: "6px 4px", textAlign: "center", color: C.text, borderBottom: `2px solid ${C.border}`, minWidth: 48 }}>{p.name.slice(0, 6)}</th>)}
          </tr></thead>
          <tbody>
            <tr><td colSpan={players.length + 1} style={{ padding: "8px 8px 4px", fontSize: 10, fontWeight: 700, color: C.textDim, textTransform: "uppercase", letterSpacing: 1 }}>Upper Section</td></tr>
            {YZ_UPPER.map((cat) => (
              <tr key={cat.key}>
                <td style={{ padding: "6px 4px", color: C.textDim, borderBottom: `1px solid ${C.border}22`, position: "sticky", left: 0, background: C.bg, whiteSpace: "nowrap" }}><div style={{ fontWeight: 600, color: C.text, fontSize: 11 }}>{cat.label}</div></td>
                {players.map((p) => <td key={p.id} style={{ padding: "4px 4px", textAlign: "center", borderBottom: `1px solid ${C.border}22` }}>{renderScoreCell(p, cat.key)}</td>)}
              </tr>
            ))}
            <tr style={{ background: C.surface }}>
              <td style={{ padding: "6px 4px", fontWeight: 700, fontSize: 11, color: C.textDim, position: "sticky", left: 0, background: C.surface, whiteSpace: "nowrap" }}>Upper total</td>
              {players.map((p) => <td key={p.id} style={{ padding: "6px 4px", textAlign: "center", fontWeight: 800, color: C.text }}>{calcUpperTotal(p.scores)}</td>)}
            </tr>
            <tr style={{ background: C.surface }}>
              <td style={{ padding: "4px 4px", fontSize: 11, color: C.textDim, position: "sticky", left: 0, background: C.surface, whiteSpace: "nowrap" }}>Bonus (≥ 63)</td>
              {players.map((p) => <td key={p.id} style={{ padding: "4px 4px", textAlign: "center", fontWeight: 700, fontSize: 11, color: calcUpperBonus(p.scores) > 0 ? C.green : C.textDim }}>{calcUpperBonus(p.scores) > 0 ? "+35" : `${calcUpperTotal(p.scores)}/63`}</td>)}
            </tr>
            <tr><td colSpan={players.length + 1} style={{ padding: "8px 8px 4px", fontSize: 10, fontWeight: 700, color: C.textDim, textTransform: "uppercase", letterSpacing: 1 }}>Lower Section</td></tr>
            {YZ_LOWER.map((cat) => (
              <tr key={cat.key}>
                <td style={{ padding: "6px 4px", color: C.textDim, borderBottom: `1px solid ${C.border}22`, position: "sticky", left: 0, background: C.bg, whiteSpace: "nowrap" }}>
                  <div style={{ fontWeight: 600, color: C.text, fontSize: 11 }}>{cat.label}</div>
                </td>
                {players.map((p) => <td key={p.id} style={{ padding: "4px 4px", textAlign: "center", borderBottom: `1px solid ${C.border}22` }}>{renderScoreCell(p, cat.key)}</td>)}
              </tr>
            ))}
            {(bonusPts > 0 || players.some((p) => p.scores.yahtzeeBonus > 0)) && (
              <tr>
                <td style={{ padding: "6px 4px", fontWeight: 600, color: C.text, fontSize: 11, position: "sticky", left: 0, background: C.bg, whiteSpace: "nowrap" }}>Yahtzee bonus</td>
                {players.map((p) => (
                  <td key={p.id} style={{ padding: "4px 4px", textAlign: "center" }}>
                    <div style={{ padding: "4px 0", borderRadius: 6, border: last && last.pid === p.id && last.key === "yahtzeeBonus" ? `2px solid ${C.accent}` : "2px solid transparent", background: last && last.pid === p.id && last.key === "yahtzeeBonus" ? C.accent + "40" : "transparent" }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: p.scores.yahtzeeBonus > 0 ? C.green : C.textDim }}>{p.scores.yahtzeeBonus > 0 ? `+${p.scores.yahtzeeBonus}` : "0"}</span>
                    </div>
                  </td>
                ))}
              </tr>
            )}
            <tr style={{ background: C.card }}>
              <td style={{ padding: "10px 4px", fontWeight: 800, fontSize: 13, color: C.accent, position: "sticky", left: 0, background: C.card, whiteSpace: "nowrap" }}>Grand total</td>
              {players.map((p) => <td key={p.id} style={{ padding: "10px 4px", textAlign: "center", fontWeight: 900, fontSize: 18, color: C.accent }}>{calcGrandTotal(p.scores)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      {scoreSheet}
    </div>
  );
}


// ═══════════════════════════════════════════
// QWIXX — the real scoresheet: tap the numbers you cross off
// ═══════════════════════════════════════════
const QX_ROWS = [
  { key: "red", label: "Red", color: "#e05252", nums: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { key: "yellow", label: "Yellow", color: "#f2d04b", nums: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { key: "green", label: "Green", color: "#4ecb71", nums: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2] },
  { key: "blue", label: "Blue", color: "#5b8def", nums: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2] },
];
const QX_LAST = 10;        // index of the last number in a row (12 or 2)
const QX_MIN_TO_LOCK = 5;  // marks needed before the last number may be crossed
const QX_PENALTY = 5;
const QX_MAX_PENALTIES = 4;

const qxFresh = () => ({ marks: { red: Array(11).fill(false), yellow: Array(11).fill(false), green: Array(11).fill(false), blue: Array(11).fill(false) }, pen: 0 });
const qxCount = (p, key) => p.marks[key].filter(Boolean).length;
// Crossing the last number also earns the lock, which counts as one extra mark
const qxRowPoints = (p, key) => { const m = qxCount(p, key) + (p.marks[key][QX_LAST] ? 1 : 0); return (m * (m + 1)) / 2; };
const qxTotal = (p) => QX_ROWS.reduce((s, row) => s + qxRowPoints(p, row.key), 0) - p.pen * QX_PENALTY;
const qxRightmost = (arr) => arr.lastIndexOf(true);

function QwixxGameScreen({ game, initialPlayers, recentNames, addToRecent, onExit, onFinish, savedState }) {
  const drink = useContext(DrinkCtx);
  // Saved games from the old count-based version can't be converted; start fresh then
  const valid = savedState && savedState.players?.[0]?.marks;
  const init = valid ? savedState : { players: initialPlayers.map((p) => ({ ...p, ...qxFresh() })), closed: {}, active: initialPlayers[0]?.id, finished: false, history: [], last: null };
  const [players, setPlayers] = useState(init.players);
  const [closed, setClosed] = useState(init.closed || {});      // rows closed for everyone (by a lock or manually)
  const [active, setActive] = useState(init.active || init.players[0]?.id);
  const [finished, setFinished] = useState(init.finished || false);
  const [history, setHistory] = useState(init.history || []);
  const [last, setLast] = useState(init.last || null);          // last crossed cell, highlighted
  const [showMenu, setShowMenu] = useState(false);
  const [showScore, setShowScore] = useState(init.showScore ?? true);

  useAutoSave("activeGame", { gameId: "qwixx", players, closed, active, finished, history: history.slice(-40), last, showScore });

  const pushHistory = () => setHistory((h) => [...h.slice(-40), JSON.parse(JSON.stringify({ players, closed, last }))]);
  const handleUndo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setPlayers(prev.players); setClosed(prev.closed); setLast(prev.last);
    setHistory((h) => h.slice(0, -1));
  };

  const p = players.find((pl) => pl.id === active) || players[0];
  const lockedBy = (key) => players.find((pl) => pl.marks[key][QX_LAST]);
  const isClosed = (key) => !!closed[key] || !!lockedBy(key);
  const closedCount = QX_ROWS.filter((r) => isClosed(r.key)).length;
  const gameOverReason = closedCount >= 2 ? "Two rows are closed" : players.some((pl) => pl.pen >= QX_MAX_PENALTIES) ? "Someone has 4 penalties" : null;

  const canMark = (pl, key, i) => {
    const arr = pl.marks[key];
    if (arr[i]) return false;
    if (i <= qxRightmost(arr)) return false;                       // numbers left of a cross are gone
    if (i === QX_LAST && qxCount(pl, key) < QX_MIN_TO_LOCK) return false;
    if (isClosed(key) && !(lockedBy(key)?.id === pl.id)) return false;
    return true;
  };
  const tapCell = (key, i) => {
    const arr = p.marks[key];
    // tapping your rightmost cross removes it again (quick fix for a mis-tap)
    if (arr[i] && i === qxRightmost(arr)) {
      pushHistory();
      setPlayers(players.map((pl) => pl.id === p.id ? { ...pl, marks: { ...pl.marks, [key]: arr.map((v, j) => j === i ? false : v) } } : pl));
      setLast(null);
      return;
    }
    if (!canMark(p, key, i)) return;
    pushHistory();
    setPlayers(players.map((pl) => pl.id === p.id ? { ...pl, marks: { ...pl.marks, [key]: arr.map((v, j) => j === i ? true : v) } } : pl));
    setLast({ pid: p.id, key, i });
    drink.turn(players, 20000);
  };
  const toggleClosed = (key) => { if (lockedBy(key)) return; pushHistory(); setClosed({ ...closed, [key]: !closed[key] }); };
  const setPenalty = (i) => { pushHistory(); setPlayers(players.map((pl) => pl.id === p.id ? { ...pl, pen: pl.pen === i + 1 ? i : i + 1 } : pl)); setLast(null); };
  const handleReset = () => { pushHistory(); setPlayers(players.map((pl) => ({ ...pl, ...qxFresh() }))); setClosed({}); setLast(null); setFinished(false); setShowMenu(false); };
  const addMid = (name) => { const t = name.trim(); if (!t || players.find((pl) => pl.name === t)) return; addToRecent(t); setPlayers([...players, { id: uid(), name: t, ...qxFresh() }]); };

  const sorted = [...players].sort((a, b) => qxTotal(b) - qxTotal(a));
  const saveAndHome = () => { const top = sorted[0] ? qxTotal(sorted[0]) : 0; onFinish("qwixx", players.map((pl) => ({ name: pl.name, score: qxTotal(pl), won: qxTotal(pl) === top }))); };
  const [showAddPlayer, setShowAddPlayer] = useState(false);

  if (finished) {
    return (
      <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40, minHeight: "100vh" }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 4, color: game.color }}>{game.emoji} Final Scores!</h2>
        <p style={{ color: C.textDim, fontSize: 13, marginBottom: 24 }}>Qwixx game complete</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 32 }}>
          {sorted.map((pl, i) => (
            <div key={pl.id} style={{ background: i === 0 ? game.color + "22" : C.card, border: `1px solid ${i === 0 ? game.color + "55" : C.border}`, borderRadius: 12, padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: i === 0 ? game.color : C.textDim, width: 30 }}>#{i + 1}</span>
                <span style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{pl.name}</span>
                <span style={{ fontSize: 24, fontWeight: 900, color: game.color }}>{qxTotal(pl)}</span>
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 6, marginLeft: 42, fontSize: 12 }}>
                {QX_ROWS.map((row) => <span key={row.key} style={{ color: row.color, fontWeight: 700 }}>{qxRowPoints(pl, row.key)}</span>)}
                {pl.pen > 0 && <span style={{ color: C.textDim }}>−{pl.pen * QX_PENALTY}</span>}
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setFinished(false)} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>← Back to board</button>
          <button onClick={saveAndHome} style={{ ...ctrlBtn, flex: 1, padding: "12px 0", background: C.accent, color: C.bg, fontWeight: 800 }}>Save result & Home</button>
        </div>
        <button onClick={onExit} style={{ ...ctrlBtn, width: "100%", marginTop: 8, background: C.surface, color: C.textDim, border: `1px solid ${C.border}` }}>Discard & Home</button>
      </div>
    );
  }

  const multi = players.length > 1;
  const hid = "•••";
  const cellFont = "min(6.2vw, 5.5vh)";
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", paddingTop: "max(8px, env(safe-area-inset-top, 0px))", paddingLeft: "max(6px, env(safe-area-inset-left, 0px))", paddingRight: "max(6px, env(safe-area-inset-right, 0px))", paddingBottom: multi ? 0 : "calc(6px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6, padding: "0 4px", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 20, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
          <span style={{ fontSize: 20, fontWeight: 900, color: C.accent }}>{showScore ? qxTotal(p) : ""}</span>
        </div>
        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
          <button onClick={() => setShowScore(!showScore)} title={showScore ? "Hide score" : "Show score"} style={{ ...ctrlBtn, padding: "8px 10px", background: showScore ? C.accent + "33" : C.surface, color: showScore ? C.accent : C.textDim, border: `1px solid ${showScore ? C.accent + "66" : C.border}`, display: "flex", alignItems: "center" }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" />{!showScore && <line x1="3" y1="3" x2="21" y2="21" />}</svg>
          </button>
          <button onClick={handleUndo} disabled={!history.length} style={{ ...ctrlBtn, padding: "8px 12px", background: C.surface, color: history.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: history.length ? 1 : 0.4 }}>↩</button>
          <button onClick={() => setFinished(true)} style={{ ...ctrlBtn, padding: "8px 12px", background: `linear-gradient(135deg, ${game.color}, ${C.blue})`, color: "#fff" }}>Finish</button>
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "6px 12px" }}>⋮</button>
        </div>
      </div>
      <DrinkBar players={players} />
      {showMenu && <GameMenu onAddPlayer={() => { setShowAddPlayer(true); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showAddPlayer && <AddPlayerPopup players={players} recentNames={recentNames} onAdd={addMid} onClose={() => setShowAddPlayer(false)} />}
      {gameOverReason && <div style={{ padding: "6px 10px", borderRadius: 8, marginBottom: 6, fontSize: 13, fontWeight: 700, background: C.accent + "22", color: C.accent, border: `1px solid ${C.accent}44`, flexShrink: 0 }}>{gameOverReason} — game over, tap Finish</div>}

      {/* The board takes all remaining height: four equal rows */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 5 }}>
        {QX_ROWS.map((row) => {
          const arr = p.marks[row.key];
          const right = qxRightmost(arr);
          const rowClosed = isClosed(row.key);
          const myLock = arr[QX_LAST];
          return (
            <div key={row.key} style={{ flex: 1, minHeight: 0, background: row.color + (rowClosed && !myLock ? "18" : "33"), border: `1px solid ${row.color}88`, borderRadius: 10, padding: 4, display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: 3, opacity: rowClosed && !myLock ? 0.55 : 1 }}>
              {row.nums.map((num, i) => {
                const marked = arr[i];
                const skipped = !marked && i < right;
                const isLast = last && last.pid === p.id && last.key === row.key && last.i === i;
                const enabled = marked ? i === right : canMark(p, row.key, i);
                return (
                  <button key={i} onClick={() => tapCell(row.key, i)} style={{
                    ...pill, padding: 0, height: "100%", minWidth: 0, minHeight: 0, borderRadius: 6, fontSize: cellFont, fontWeight: 900, textAlign: "center",
                    background: marked ? C.bg : skipped ? row.color + "40" : "#f6f6f2",
                    color: marked ? row.color : skipped ? C.bg + "88" : row.key === "yellow" ? "#8a6d00" : row.color,
                    border: isLast ? `2px solid ${C.text}` : `1px solid ${row.color}`,
                    boxShadow: isLast ? `0 0 0 2px ${C.accent}` : "none",
                    opacity: !marked && !enabled ? (skipped ? 0.6 : 0.75) : 1,
                    cursor: enabled ? "pointer" : "default",
                  }}>
                    {marked ? "✕" : num}
                  </button>
                );
              })}
              <button onClick={() => toggleClosed(row.key)} title="Lock / closed row" style={{ ...pill, padding: 0, height: "100%", minWidth: 0, minHeight: 0, borderRadius: 999, fontSize: "min(5vw, 4.5vh)", textAlign: "center", background: myLock ? row.color : rowClosed ? C.bg : "#f6f6f2", color: row.color, border: `1px solid ${row.color}` }}>
                {myLock ? "🔒" : rowClosed ? "✕" : "🔓"}
              </button>
            </div>
          );
        })}
      </div>

      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 6, padding: "6px 8px", background: C.surface, borderRadius: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12, color: C.textDim, fontWeight: 700 }}>Penalties</span>
          {Array.from({ length: QX_MAX_PENALTIES }).map((_, i) => (
            <button key={i} onClick={() => setPenalty(i)} style={{ ...pill, width: 34, height: 34, padding: 0, borderRadius: 8, fontSize: 16, fontWeight: 800, textAlign: "center", background: i < p.pen ? C.red + "33" : C.card, color: i < p.pen ? C.red : C.textDim + "66", border: `1px solid ${i < p.pen ? C.red + "88" : C.border}` }}>{i < p.pen ? "✗" : ""}</button>
          ))}
        </div>
        {showScore && (
          // Score like the paper sheet: points per colour (from the number of crosses) − penalties = total
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 5, fontWeight: 900 }}>
            {QX_ROWS.map((row, i) => {
              const m = qxCount(p, row.key) + (p.marks[row.key][QX_LAST] ? 1 : 0);
              return (
                <Fragment key={row.key}>
                  {i > 0 && <span style={{ color: C.textDim, fontSize: 16 }}>+</span>}
                  <div style={{ minWidth: 38, textAlign: "center", border: `2px solid ${row.color}`, borderRadius: 8, padding: "2px 4px", lineHeight: 1.1 }}>
                    <div style={{ fontSize: 17, color: row.color }}>{qxRowPoints(p, row.key)}</div>
                    <div style={{ fontSize: 9, color: C.textDim, fontWeight: 700 }}>{m}✕</div>
                  </div>
                </Fragment>
              );
            })}
            <span style={{ color: C.textDim, fontSize: 16 }}>−</span>
            <div style={{ minWidth: 38, textAlign: "center", border: `2px solid ${C.red}88`, borderRadius: 8, padding: "2px 4px", lineHeight: 1.1 }}>
              <div style={{ fontSize: 17, color: C.red }}>{p.pen * QX_PENALTY}</div>
              <div style={{ fontSize: 9, color: C.textDim, fontWeight: 700 }}>{p.pen}× −5</div>
            </div>
            <span style={{ color: C.textDim, fontSize: 16 }}>=</span>
            <div style={{ minWidth: 48, textAlign: "center", border: `2px solid ${C.accent}`, background: C.accent + "22", borderRadius: 8, padding: "2px 6px", lineHeight: 1.1 }}>
              <div style={{ fontSize: 20, color: C.accent }}>{qxTotal(p)}</div>
              <div style={{ fontSize: 9, color: C.textDim, fontWeight: 700 }}>total</div>
            </div>
          </div>
        )}
      </div>

      {multi && (
        <div style={{ flexShrink: 0, display: "flex", gap: 6, overflowX: "auto", marginTop: 6, padding: "0 0 calc(6px + env(safe-area-inset-bottom, 0px))" }}>
          {players.map((pl) => (
            <button key={pl.id} onClick={() => setActive(pl.id)} style={{ ...pill, flex: "1 0 auto", minWidth: 70, padding: "8px 10px", borderRadius: 10, textAlign: "center", background: pl.id === p.id ? game.color + "33" : C.surface, color: pl.id === p.id ? C.text : C.textDim, border: `1px solid ${pl.id === p.id ? game.color : C.border}` }}>
              <div style={{ fontSize: 13, fontWeight: 800 }}>{pl.name}</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: pl.id === p.id ? game.color : C.textDim }}>{showScore ? qxTotal(pl) : hid}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════
// DARTS — x01 (301/501/...) and Around the World (20 → 1)
// ═══════════════════════════════════════════
const DT_IMPOSSIBLE = [179, 178, 176, 175, 173, 172, 169, 166, 163]; // totals you can't throw with 3 darts
const DT_DOUBLES = [20, 16, 18, 12, 10, 8, 14, 6, 4, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1, 25]; // preferred finishing doubles first
const dtConfig = (s) => ({ mode: s.dartsMode, start: parseInt(s.dartsStart), doubleOut: s.dartsDoubleOut, bull: s.dartsBull });
const dtValue = (d) => d.n * d.m;
const dtLabel = (d) => d.n === 0 ? "Miss" : d.n === 25 ? (d.m === 2 ? "Bull" : "25") : (d.m === 3 ? "T" : d.m === 2 ? "D" : "") + d.n;
// Around the World: `left` = targets still to hit. With the bull finish on, the bull is the extra last target.
const dtFresh = (cfg) => ({ left: cfg.mode === "world" ? (cfg.bull ? 21 : 20) : cfg.start, darts: 0, scored: 0, lastTurn: null });
const dtTarget = (cfg, left) => { const t = cfg.bull ? left - 1 : left; return t === 0 ? "Bull" : t; };
const dtWorldStep = (cfg, left, m) => {
  if (m === 0) return left;
  if (cfg.bull && left > 1) return Math.max(1, left - m); // the bull itself can't be skipped
  return Math.max(0, left - m);
};
const DT_SETUPS = [1, 3].flatMap((m) => Array.from({ length: 20 }, (_, i) => ({ n: 20 - i, m })));
// Shortest way to finish `left` with the darts still in hand, or null
function dtCheckout(left, darts, doubleOut) {
  const last = [...(doubleOut ? [] : DT_SETUPS), ...DT_DOUBLES.map((n) => ({ n, m: 2 }))];
  const solve = (rest, k) => {
    if (k === 1) { const d = last.find((x) => dtValue(x) === rest); return d ? [d] : null; }
    // two darts: pick the nicest double first; three darts: start with the highest triple
    if (k === 2) {
      for (const d of last) { const s = DT_SETUPS.find((x) => dtValue(x) === rest - dtValue(d)); if (s) return [s, d]; }
      return null;
    }
    for (const s of [...DT_SETUPS.slice(20), ...DT_SETUPS.slice(0, 20)]) {
      const tail = rest > dtValue(s) ? solve(rest - dtValue(s), 2) : null;
      if (tail) return [s, ...tail];
    }
    return null;
  };
  for (let k = 1; k <= darts; k++) { const r = solve(left, k); if (r) return r; }
  return null;
}

function DartsGameScreen({ game, initialPlayers, settings, updateSetting, recentNames, addToRecent, onExit, onFinish, savedState }) {
  const drink = useContext(DrinkCtx);
  const [cfg] = useState(() => savedState?.cfg || dtConfig(settings)); // rules are fixed once the game starts
  const init = savedState || { players: initialPlayers.map((p) => ({ id: p.id, name: p.name, ...dtFresh(cfg) })), active: 0, turn: [], history: [], note: null };
  const [st, setSt] = useState({ players: init.players, active: init.active, turn: init.turn, note: init.note });
  const [history, setHistory] = useState(init.history || []);
  const [mult, setMult] = useState(1);
  const [total, setTotal] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const { players, active, turn, note } = st;
  const world = cfg.mode === "world";
  const p = players[active];
  const winner = players.find((pl) => pl.left === 0);

  useAutoSave("activeGame", { gameId: "darts", cfg, ...st, history });

  const commit = (next) => { setHistory((h) => [...h.slice(-60), st]); setSt(next); setMult(1); setTotal(""); };
  const handleUndo = () => { if (!history.length) return; setSt(history[history.length - 1]); setHistory(history.slice(0, -1)); setMult(1); setTotal(""); };
  const withPlayer = (patch) => players.map((pl, i) => i === active ? { ...pl, ...patch } : pl);
  const nextIdx = (active + 1) % players.length;
  const endTurn = (patch, newNote = null) => { commit({ players: withPlayer(patch), active: nextIdx, turn: [], note: newNote }); drink.turn(players); };
  const isBust = (left, lastDart) => left < 0 || (cfg.doubleOut && (left === 1 || (left === 0 && lastDart && lastDart.m !== 2)));

  const throwDart = (d) => {
    if (winner) return;
    const t = [...turn, d];
    const labels = t.map(dtLabel).join(" ");
    if (world) {
      const patch = { left: dtWorldStep(cfg, p.left, d.m), darts: p.darts + 1, lastTurn: labels };
      if (patch.left === 0) return commit({ players: withPlayer(patch), active, turn: t, note: null });
      return t.length === 3 ? endTurn(patch) : commit({ players: withPlayer(patch), active, turn: t, note: null });
    }
    const left = p.left - dtValue(d);
    if (isBust(left, d)) {
      const before = turn.reduce((s, x) => s + dtValue(x), 0);
      return endTurn({ left: p.left + before, scored: p.scored - before, darts: p.darts + 3 - turn.length, lastTurn: "Bust" }, `${p.name} is bust — back to ${p.left + before}`);
    }
    const patch = { left, darts: p.darts + 1, scored: p.scored + dtValue(d), lastTurn: String(t.reduce((s, x) => s + dtValue(x), 0)) };
    if (left !== 0 && t.length === 3) return endTurn(patch);
    commit({ players: withPlayer(patch), active, turn: t, note: null });
  };
  const totalNum = parseInt(total);
  const totalOk = totalNum >= 0 && totalNum <= 180 && !DT_IMPOSSIBLE.includes(totalNum);
  const enterTotal = () => {
    if (!totalOk || winner) return;
    const left = p.left - totalNum;
    if (isBust(left)) return endTurn({ darts: p.darts + 3, lastTurn: "Bust" }, `${p.name} is bust — back to ${p.left}`);
    const patch = { left, darts: p.darts + 3, scored: p.scored + totalNum, lastTurn: String(totalNum) };
    if (left === 0) return commit({ players: withPlayer(patch), active, turn: [], note: null });
    endTurn(patch);
  };
  const handleReset = () => { commit({ players: players.map((pl) => ({ ...pl, ...dtFresh(cfg) })), active: 0, turn: [], note: null }); setShowMenu(false); };
  const addMid = (name) => { const t = name.trim(); if (!t || players.find((pl) => pl.name === t)) return; addToRecent(t); commit({ ...st, players: [...players, { id: uid(), name: t, ...dtFresh(cfg) }] }); };
  const avg = (pl) => pl.darts ? ((pl.scored / pl.darts) * 3).toFixed(1) : "–";
  const undoBtn = <button onClick={handleUndo} disabled={!history.length} style={{ ...ctrlBtn, background: C.surface, color: history.length ? C.text : C.textDim, border: `1px solid ${C.border}`, opacity: history.length ? 1 : 0.4 }}>↩ Undo</button>;

  if (winner) {
    const sorted = [...players].sort((a, b) => a.left - b.left);
    return (
      <div style={{ paddingTop: `calc(${safeTop} + 20px)`, paddingLeft: 20, paddingRight: 20, paddingBottom: 40, minHeight: "100vh" }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 4, color: game.color }}>{game.emoji} {winner.name} wins!</h2>
        <p style={{ color: C.textDim, fontSize: 13, marginBottom: 24 }}>{world ? "Around the World" : cfg.start} · finished in {winner.darts} darts</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 32 }}>
          {sorted.map((pl, i) => (
            <div key={pl.id} style={{ display: "flex", alignItems: "center", gap: 12, background: i === 0 ? game.color + "22" : C.card, border: `1px solid ${i === 0 ? game.color + "55" : C.border}`, borderRadius: 12, padding: "14px 16px" }}>
              <span style={{ fontSize: 20, fontWeight: 900, color: i === 0 ? game.color : C.textDim, width: 30 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{pl.name}</span>
              <span style={{ fontSize: 12, color: C.textDim }}>{world ? `${pl.darts} darts` : `avg ${avg(pl)}`}</span>
              <span style={{ fontSize: 20, fontWeight: 900, color: game.color }}>{pl.left === 0 ? "🏆" : `${pl.left} left`}</span>
            </div>
          ))}
        </div>
        <button onClick={() => onFinish("darts", players.map((pl) => ({ name: pl.name, score: pl.left, won: pl.left === 0 })))} style={{ ...ctrlBtn, width: "100%", padding: "14px 0", background: C.accent, color: C.bg, fontWeight: 800 }}>Save result & Home</button>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={handleUndo} style={{ ...ctrlBtn, flex: 1, background: C.surface, color: C.text, border: `1px solid ${C.border}` }}>↩ Undo last throw</button>
          <button onClick={onExit} style={{ ...ctrlBtn, flex: 1, background: C.surface, color: C.textDim, border: `1px solid ${C.border}` }}>Discard & Home</button>
        </div>
      </div>
    );
  }

  const byTotal = !world && settings.dartsInput === "total" && turn.length === 0;
  const checkout = !world && p.left <= 170 ? dtCheckout(p.left, 3 - turn.length, cfg.doubleOut) : null;
  const target = world ? dtTarget(cfg, p.left) : null;
  const bigBtn = { ...pill, borderRadius: 10, textAlign: "center", padding: "14px 0", fontSize: 17, fontWeight: 800, touchAction: "manipulation" };

  return (
    <div style={{ paddingTop: `calc(${safeTop} + 8px)`, paddingLeft: 12, paddingRight: 12, paddingBottom: 24, minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>{game.emoji} {world ? "Around the World" : cfg.start}</h2>
        <div style={{ display: "flex", gap: 6 }}>
          {undoBtn}
          <button onClick={() => setShowMenu(!showMenu)} style={{ ...ctrlBtn, background: C.surface, color: C.text, border: `1px solid ${C.border}`, fontSize: 18, padding: "8px 14px" }}>⋮</button>
        </div>
      </div>
      <DrinkBar players={players} />
      {showMenu && <GameMenu onAddPlayer={() => { setShowAddPlayer(true); setShowMenu(false); }} onReset={handleReset} onExit={onExit} />}
      {showAddPlayer && <AddPlayerPopup players={players} recentNames={recentNames} onAdd={addMid} onClose={() => setShowAddPlayer(false)} />}

      <div style={{ display: "grid", gridTemplateColumns: `repeat(${players.length > 1 ? 2 : 1}, minmax(0, 1fr))`, gap: 6, marginBottom: 10 }}>
        {players.map((pl, i) => (
          <div key={pl.id} style={{ display: "flex", alignItems: "center", gap: 8, background: i === active ? game.color + "22" : C.card, border: `1px solid ${i === active ? game.color : C.border}`, borderRadius: 10, padding: "8px 10px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pl.name}</div>
              <div style={{ fontSize: 11, color: C.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{world ? (pl.lastTurn || "–") : `last ${pl.lastTurn ?? "–"} · avg ${avg(pl)}`}</div>
            </div>
            <span style={{ fontSize: 24, fontWeight: 900, color: i === active ? game.color : C.text }}>{world ? dtTarget(cfg, pl.left) : pl.left}</span>
          </div>
        ))}
      </div>

      {note && <div style={{ padding: "8px 12px", borderRadius: 8, marginBottom: 10, fontSize: 13, fontWeight: 700, background: C.red + "22", color: C.red }}>{note}</div>}

      <div style={{ background: C.surface, borderRadius: 12, padding: "12px 14px", marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 12, color: C.textDim }}>{world ? `${p.name} aims for` : `${p.name} needs`}</div>
            <div style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 900, color: game.color }}>{world ? target : p.left}</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {[0, 1, 2].map((i) => <div key={i} style={{ width: 50, height: 40, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800, background: C.card, color: turn[i] ? C.text : C.textDim, border: `1px solid ${i === turn.length ? game.color : C.border}` }}>{turn[i] ? dtLabel(turn[i]) : "·"}</div>)}
          </div>
        </div>
        {checkout && <div style={{ fontSize: 13, color: C.green, fontWeight: 700, marginTop: 6 }}>Checkout: {checkout.map(dtLabel).join(" → ")}</div>}
      </div>

      {world ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {(target === "Bull" ? [[1, "Hit bull", "25 or bullseye"]] : [[1, `Single ${target}`, "1 step"], [2, `Double ${target}`, "2 steps"], [3, `Triple ${target}`, "3 steps"]]).map(([m, label, sub]) => (
            <button key={m} onClick={() => throwDart({ n: target === "Bull" ? 25 : target, m })} style={{ ...bigBtn, padding: "20px 0", background: game.color + "22", color: game.color, border: `1px solid ${game.color}66` }}>{label}<div style={{ fontSize: 11, fontWeight: 600, color: C.textDim }}>{sub}</div></button>
          ))}
          <button onClick={() => throwDart({ n: 0, m: 0 })} style={{ ...bigBtn, padding: "20px 0", background: C.card, color: C.textDim, border: `1px solid ${C.border}` }}>Miss</button>
        </div>
      ) : (<>
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          {[["dart", "Per dart"], ["total", "Turn total"]].map(([val, text]) => {
            const on = byTotal === (val === "total");
            return <button key={val} disabled={turn.length > 0} onClick={() => updateSetting("dartsInput", val)} style={{ ...pill, flex: 1, textAlign: "center", background: on ? C.accent + "33" : C.card, color: on ? C.accent : C.textDim, border: `1px solid ${on ? C.accent + "66" : C.border}`, opacity: turn.length && !on ? 0.4 : 1 }}>{text}</button>;
          })}
        </div>
        {byTotal ? (<>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={total} inputMode="numeric" pattern="[0-9]*" placeholder="Total of 3 darts" onChange={(e) => /^\d{0,3}$/.test(e.target.value) && setTotal(e.target.value)} onKeyDown={(e) => e.key === "Enter" && enterTotal()}
              style={{ flex: 1, minWidth: 0, padding: "14px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.surface, color: C.text, fontSize: 20, fontFamily: "inherit", outline: "none", textAlign: "center", fontWeight: 700 }} />
            <button onClick={enterTotal} disabled={!totalOk} style={{ ...bigBtn, padding: "14px 24px", background: C.accent, color: C.bg, opacity: totalOk ? 1 : 0.4 }}>OK</button>
          </div>
          {total !== "" && !totalOk && <div style={{ fontSize: 12, color: C.red, marginTop: 6 }}>You can't throw {total} with 3 darts</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 8 }}>
            {[0, 26, 41, 45, 60, 85, 100, 140].map((v) => <button key={v} onClick={() => setTotal(String(v))} style={{ ...bigBtn, background: C.card, color: C.text, border: `1px solid ${C.border}` }}>{v}</button>)}
          </div>
        </>) : (<>
          <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            {[[2, "Double"], [3, "Triple"]].map(([m, text]) => <button key={m} onClick={() => setMult(mult === m ? 1 : m)} style={{ ...bigBtn, flex: 1, background: mult === m ? C.accent : C.card, color: mult === m ? C.bg : C.accent, border: `1px solid ${C.accent}66` }}>{text}</button>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => <button key={n} onClick={() => throwDart({ n, m: mult })} style={{ ...bigBtn, background: mult > 1 ? C.accent + "22" : C.card, color: C.text, border: `1px solid ${C.border}` }}>{dtLabel({ n, m: mult })}</button>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 6 }}>
            <button onClick={() => throwDart({ n: 0, m: 0 })} style={{ ...bigBtn, background: C.card, color: C.textDim, border: `1px solid ${C.border}` }}>Miss</button>
            <button onClick={() => throwDart({ n: 25, m: 1 })} style={{ ...bigBtn, background: C.green + "22", color: C.green, border: `1px solid ${C.green}44` }}>25</button>
            <button onClick={() => throwDart({ n: 25, m: 2 })} style={{ ...bigBtn, background: C.red + "22", color: C.red, border: `1px solid ${C.red}44` }}>Bull 50</button>
          </div>
        </>)}
      </>)}
    </div>
  );
}
