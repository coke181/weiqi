const BOARD_SIZE = 19;
const KOMI = 7.5;
const ELEMENTS = [
  { key: "fire", name: "火" },
  { key: "water", name: "水" },
  { key: "electro", name: "雷" },
  { key: "cryo", name: "冰" },
  { key: "dendro", name: "草" },
  { key: "anemo", name: "风" },
  { key: "geo", name: "岩" },
];
const SPREADABLE_ELEMENTS = new Set(["fire", "water", "electro", "cryo", "dendro"]);
const CRYSTALLIZE_ELEMENTS = new Set(["fire", "water", "electro", "cryo", "dendro"]);
const STAR_POINTS = new Set([
  "3,3",
  "3,9",
  "3,15",
  "9,3",
  "9,9",
  "9,15",
  "15,3",
  "15,9",
  "15,15",
]);
const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const OPENING_POINTS = [
  [3, 3],
  [3, 15],
  [15, 3],
  [15, 15],
  [3, 9],
  [9, 3],
  [9, 15],
  [15, 9],
  [9, 9],
];

const state = createInitialState();

const boardEl = document.getElementById("board");
const logEl = document.getElementById("log");
const turnIndicatorEl = document.getElementById("turn-indicator");
const capturedBlackEl = document.getElementById("captured-black");
const capturedWhiteEl = document.getElementById("captured-white");
const passCountEl = document.getElementById("pass-count");
const resetButton = document.getElementById("reset-button");
const passButton = document.getElementById("pass-button");
const modeSelectEl = document.getElementById("mode-select");
const humanColorSelectEl = document.getElementById("human-color-select");
const aiStatusEl = document.getElementById("ai-status");
const elementPickerEl = document.getElementById("element-picker");
const actionHintEl = document.getElementById("action-hint");
const rulesModalEl = document.getElementById("rules-modal");
const openRulesButtonEl = document.getElementById("open-rules-button");
const closeRulesButtonEl = document.getElementById("close-rules-button");

boot();

function boot() {
  renderBoard();
  renderElementPicker();
  bindEvents();
  addLog("对局开始", `中国规则计分，白棋贴 ${KOMI} 目。每手先落子，再附着一个元素动作。`);
  processStartOfTurn();
  render();
  queueAiIfNeeded();
}

function createInitialState() {
  const board = createEmptyBoard();
  return {
    board,
    currentPlayer: "black",
    captures: {
      black: 0,
      white: 0,
    },
    passStreak: 0,
    turnNumber: 1,
    logs: [],
    gameOver: false,
    previousBoardHashes: new Set([serializeBoard(board)]),
    result: null,
    gameMode: "pvp",
    humanColor: "black",
    aiThinking: false,
    selectedElement: "fire",
    pendingAction: null,
    rulesModalOpen: true,
  };
}

function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => null),
  );
}

function createStone(owner) {
  return {
    owner,
    hp: 1,
    maxHp: 1,
    shield: 0,
    element: null,
    burning: 0,
  };
}

function bindEvents() {
  resetButton.addEventListener("click", resetGame);
  passButton.addEventListener("click", handlePass);
  modeSelectEl.addEventListener("change", () => {
    state.gameMode = modeSelectEl.value;
    syncHumanColorAvailability();
    resetGame();
  });
  humanColorSelectEl.addEventListener("change", () => {
    state.humanColor = humanColorSelectEl.value;
    resetGame();
  });
  openRulesButtonEl.addEventListener("click", openRulesModal);
  closeRulesButtonEl.addEventListener("click", closeRulesModal);
  syncHumanColorAvailability();
}

function syncHumanColorAvailability() {
  humanColorSelectEl.disabled = state.gameMode !== "ai";
}

function renderElementPicker() {
  elementPickerEl.innerHTML = "";
  for (const element of ELEMENTS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `element-button ${element.key}`;
    button.textContent = element.name;
    button.dataset.element = element.key;
    button.addEventListener("click", () => {
      state.selectedElement = element.key;
      render();
    });
    elementPickerEl.appendChild(button);
  }
}

function renderBoard() {
  boardEl.innerHTML = "";
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cell";
      if (STAR_POINTS.has(toKey(row, col))) {
        button.classList.add("star-point");
      }
      button.dataset.row = String(row);
      button.dataset.col = String(col);
      button.addEventListener("click", () => handleCellClick(row, col));
      boardEl.appendChild(button);
    }
  }
}

function render() {
  modeSelectEl.value = state.gameMode;
  humanColorSelectEl.value = state.humanColor;
  syncHumanColorAvailability();

  turnIndicatorEl.textContent = state.gameOver
    ? state.result?.summary ?? "对局结束"
    : `${getPlayerName(state.currentPlayer)}行棋`;
  capturedBlackEl.textContent = String(state.captures.black);
  capturedWhiteEl.textContent = String(state.captures.white);
  passCountEl.textContent = String(state.passStreak);
  aiStatusEl.textContent = getAiStatusText();
  passButton.disabled =
    state.gameOver || state.aiThinking || isAiTurn() || state.pendingAction !== null || state.rulesModalOpen;
  actionHintEl.textContent = getActionHintText();
  rulesModalEl.classList.toggle("visible", state.rulesModalOpen);

  for (const button of elementPickerEl.children) {
    button.classList.toggle("active", button.dataset.element === state.selectedElement);
    button.disabled =
      state.aiThinking || isAiTurn() || state.pendingAction !== null || state.gameOver || state.rulesModalOpen;
  }

  const validKeys = state.pendingAction ? state.pendingAction.validKeys : new Set();
  for (const button of boardEl.children) {
    const row = Number(button.dataset.row);
    const col = Number(button.dataset.col);
    const stone = state.board[row][col];
    const key = toKey(row, col);
    button.innerHTML = "";
    button.classList.toggle("selectable", validKeys.has(key));
    button.classList.toggle("placed", state.pendingAction?.placedKey === key);
    button.disabled = state.rulesModalOpen || state.gameOver || state.aiThinking || isAiTurn()
      ? !validKeys.has(key)
      : false;

    if (stone === null) {
      continue;
    }

    const stoneEl = document.createElement("div");
    stoneEl.className = `stone ${stone.owner}`;
    if (stone.element) {
      stoneEl.classList.add(stone.element);
    }

    const hpEl = document.createElement("span");
    hpEl.className = "stone-hp";
    hpEl.textContent = String(stone.hp);
    stoneEl.appendChild(hpEl);

    const markers = document.createElement("div");
    markers.className = "status-markers";
    if (stone.shield > 0) {
      markers.appendChild(createMarker(`盾${stone.shield}`, "shield"));
    }
    if (stone.burning > 0) {
      markers.appendChild(createMarker("燃", "burning"));
    }
    if (stone.element) {
      markers.appendChild(createMarker(getElementShort(stone.element), stone.element));
    }
    if (markers.children.length > 0) {
      stoneEl.appendChild(markers);
    }

    button.appendChild(stoneEl);
  }

  logEl.innerHTML = "";
  for (const entry of state.logs) {
    const item = document.createElement("article");
    item.className = `log-entry ${entry.kind ?? "neutral"}`;
    item.innerHTML = `<strong>${entry.title}</strong><span>${entry.body}</span>`;
    logEl.appendChild(item);
  }
}

function createMarker(text, className) {
  const marker = document.createElement("div");
  marker.className = `marker ${className}`;
  marker.textContent = text;
  return marker;
}

function getAiStatusText() {
  if (state.gameMode !== "ai") {
    return "双人对弈";
  }
  if (state.gameOver) {
    return "对局结束";
  }
  if (state.aiThinking) {
    return "AI 思考中";
  }
  return isAiTurn() ? "轮到 AI" : "轮到你";
}

function getActionHintText() {
  if (state.gameOver) {
    return "对局已结束。";
  }
  if (!state.pendingAction) {
    return `当前元素：${getElementName(state.selectedElement)}。先落子，再执行元素动作。`;
  }
  if (state.pendingAction.step === "target") {
    return `为新落子选择 ${getElementName(state.pendingAction.element)} 的作用目标。可选自己或四邻棋子。`;
  }
  if (state.pendingAction.step === "wind-source") {
    return "风元素：先选择相邻棋子的一个可扩散元素来源。";
  }
  if (state.pendingAction.step === "wind-target") {
    return `风元素：把 ${getElementName(state.pendingAction.spreadElement)} 扩散给目标棋子。`;
  }
  return "";
}

function handleCellClick(row, col) {
  if (state.rulesModalOpen || state.gameOver || state.aiThinking || isAiTurn()) {
    return;
  }
  if (state.pendingAction) {
    handlePendingActionClick(row, col);
    return;
  }
  beginPlacement(row, col, state.selectedElement);
}

function beginPlacement(row, col, element) {
  if (state.board[row][col] !== null) {
    addLog("落子失败", `(${row + 1}, ${col + 1}) 已有棋子。`);
    render();
    return;
  }

  const snapshot = snapshotState();
  state.board[row][col] = createStone(state.currentPlayer);
  const captured = captureGroupsWithoutLibertiesOnBoard(state.board, getOpponent(state.currentPlayer));
  state.captures[state.currentPlayer] += captured;
  if (captured > 0) {
    addLog("提子", `${getPlayerName(state.currentPlayer)} 先手提掉 ${captured} 子。`);
  }

  const placedKey = toKey(row, col);
  if (element === "anemo") {
    const sourceKeys = getWindSourceKeys(row, col);
    if (sourceKeys.size === 0) {
      const result = finalizeTurnWithPlan({
        element: "anemo",
        placed: { row, col },
        source: null,
        target: null,
      }, snapshot);
      if (!result.ok) {
        restoreSnapshot(snapshot);
      addLog("无效落子", result.reason, "warn");
      render();
      return;
    }
    addLog("落子", `${getPlayerName(state.currentPlayer)}落在 (${row + 1}, ${col + 1})。`, "move");
    addLog("风元素", "周围没有可扩散元素，本手仅完成普通落子。", "element");
    finishTurnAfterAction();
    return;
  }
    state.pendingAction = {
      element,
      step: "wind-source",
      placed: { row, col },
      placedKey,
      validKeys: sourceKeys,
      snapshot,
    };
  } else {
    state.pendingAction = {
      element,
      step: "target",
      placed: { row, col },
      placedKey,
      validKeys: getDirectTargetKeys(row, col),
      snapshot,
    };
  }

  addLog("落子", `${getPlayerName(state.currentPlayer)}落在 (${row + 1}, ${col + 1})。`, "move");
  render();
}

function handlePendingActionClick(row, col) {
  const key = toKey(row, col);
  if (!state.pendingAction.validKeys.has(key)) {
    return;
  }

  if (state.pendingAction.step === "target") {
    const plan = {
      element: state.pendingAction.element,
      placed: state.pendingAction.placed,
      target: { row, col },
      source: null,
    };
    const snapshot = state.pendingAction.snapshot;
    state.pendingAction = null;
    const result = finalizeTurnWithPlan(plan, snapshot);
    if (!result.ok) {
      restoreSnapshot(snapshot);
      addLog("无效落子", result.reason, "warn");
      render();
      return;
    }
    finishTurnAfterAction();
    return;
  }

  if (state.pendingAction.step === "wind-source") {
    const sourceStone = state.board[row][col];
    state.pendingAction.step = "wind-target";
    state.pendingAction.source = { row, col };
    state.pendingAction.spreadElement = sourceStone.element;
    state.pendingAction.validKeys = getWindTargetKeys(
      state.pendingAction.placed.row,
      state.pendingAction.placed.col,
      row,
      col,
    );
    render();
    return;
  }

  if (state.pendingAction.step === "wind-target") {
    const plan = {
      element: "anemo",
      placed: state.pendingAction.placed,
      source: state.pendingAction.source,
      target: { row, col },
    };
    const snapshot = state.pendingAction.snapshot;
    state.pendingAction = null;
    const result = finalizeTurnWithPlan(plan, snapshot);
    if (!result.ok) {
      restoreSnapshot(snapshot);
      addLog("无效落子", result.reason, "warn");
      render();
      return;
    }
    finishTurnAfterAction();
  }
}

function finalizeTurnWithPlan(plan, snapshot) {
  const result = resolvePlanOnCurrentBoard(plan, state.currentPlayer);
  if (!result.ok) {
    return result;
  }

  const boardHash = serializeBoard(state.board);
  if (state.previousBoardHashes.has(boardHash)) {
    return { ok: false, reason: "本手形成了重复局面，违反打劫禁手。" };
  }

  const placedStone = state.board[plan.placed.row][plan.placed.col];
  if (!placedStone) {
    return { ok: false, reason: "本手落下的棋子在结算后死亡，属于非法自杀手。" };
  }

  if (hasLibertylessGroup(state.board, state.currentPlayer)) {
    return { ok: false, reason: "结算后己方出现无气棋群，本手非法。" };
  }

  state.previousBoardHashes.add(boardHash);
  state.passStreak = 0;
    addResolutionLogs(result.logs);
  return { ok: true };
}

function resolvePlanOnCurrentBoard(plan, player) {
  const logs = [];
  if (plan.element === "anemo") {
    if (!plan.source || !plan.target) {
      return { ok: true, logs };
    }
    const sourceStone = state.board[plan.source.row][plan.source.col];
    const targetStone = state.board[plan.target.row][plan.target.col];
    if (!sourceStone || !targetStone || !SPREADABLE_ELEMENTS.has(sourceStone.element)) {
      return { ok: false, reason: "风元素扩散条件不成立。" };
    }
    logs.push(`风扩散：将 (${plan.source.row + 1}, ${plan.source.col + 1}) 的 ${getElementName(sourceStone.element)} 扩散到 (${plan.target.row + 1}, ${plan.target.col + 1})。`);
    applyElementToStone(
      state.board,
      player,
      plan.target.row,
      plan.target.col,
      sourceStone.element,
      logs,
      state.captures,
    );
  } else {
    const targetStone = state.board[plan.target.row][plan.target.col];
    if (!targetStone) {
      return { ok: false, reason: "目标棋子不存在。" };
    }
    logs.push(`${getElementName(plan.element)} 附着到 (${plan.target.row + 1}, ${plan.target.col + 1})。`);
    applyElementToStone(
      state.board,
      player,
      plan.target.row,
      plan.target.col,
      plan.element,
      logs,
      state.captures,
    );
  }

  const captured = captureGroupsWithoutLibertiesOnBoard(state.board, getOpponent(player));
  if (captured > 0) {
    state.captures[player] += captured;
    logs.push(`围棋提子：${getPlayerName(player)} 再提掉 ${captured} 子。`);
  }
  return { ok: true, logs };
}

function applyElementToStone(board, actingPlayer, row, col, element, logs, captures) {
  const stone = board[row][col];
  if (!stone) {
    return;
  }

  if (element === "geo") {
    if (!CRYSTALLIZE_ELEMENTS.has(stone.element)) {
      logs.push(`结晶失败：(${row + 1}, ${col + 1}) 没有可与岩共存的元素，不能生成护盾。`);
      return;
    }
    stone.shield = Math.max(stone.shield, 1);
    logs.push(`结晶护盾：(${row + 1}, ${col + 1}) 保留 ${getElementName(stone.element)} 并获得 1 点护盾。`);
    return;
  }

  const previous = stone.element;
  if (previous && previous !== element) {
    resolveReaction(board, actingPlayer, row, col, previous, element, logs, captures);
  }

  if (!board[row][col]) {
    return;
  }

  stone.element = element;
}

function resolveReaction(board, actingPlayer, row, col, oldElement, newElement, logs, captures) {
  const pair = [oldElement, newElement].sort().join("+");

  switch (pair) {
    case "electro+water": {
      const chain = collectWaterChain(board, row, col);
      logs.push(`感电：同阵营水元素连通块至多 ${chain.length} 子各受 1 点伤害。`);
      for (const point of chain) {
        dealDamage(board, point.row, point.col, 1, false, logs, "感电");
      }
      cleanupDefeatedStones(board, actingPlayer, captures);
      return;
    }
    case "electro+fire":
      logs.push(`超载：(${row + 1}, ${col + 1}) 受到 2 点伤害。`);
      dealDamage(board, row, col, 2, false, logs, "火雷");
      cleanupDefeatedStones(board, actingPlayer, captures);
      return;
    case "fire+water":
      logs.push(`蒸发：(${row + 1}, ${col + 1}) 受到 2 点伤害。`);
      dealDamage(board, row, col, 2, false, logs, "水火");
      cleanupDefeatedStones(board, actingPlayer, captures);
      return;
    case "cryo+electro":
      logs.push(`超导：(${row + 1}, ${col + 1}) 无视护盾受到 1 点伤害。`);
      dealDamage(board, row, col, 1, true, logs, "冰雷");
      cleanupDefeatedStones(board, actingPlayer, captures);
      return;
    case "dendro+fire": {
      logs.push(`燃烧：(${row + 1}, ${col + 1}) 立刻受 1 点伤害，并在其下回合开始时再受 1 点伤害。`);
      dealDamage(board, row, col, 1, false, logs, "燃烧");
      cleanupDefeatedStones(board, actingPlayer, captures);
      const stone = board[row][col];
      if (stone) {
        stone.burning = 1;
        stone.element = "fire";
      }
      return;
    }
    case "dendro+electro":
      logs.push(`激化：(${row + 1}, ${col + 1}) 受到 2 点伤害。`);
      dealDamage(board, row, col, 2, false, logs, "草雷");
      cleanupDefeatedStones(board, actingPlayer, captures);
      return;
    case "dendro+water": {
      const stone = board[row][col];
      if (!stone) {
        return;
      }
      if (stone.burning > 0) {
        logs.push(`生长失败：(${row + 1}, ${col + 1}) 处于燃烧状态，不能通过水草回复生命。`);
        return;
      }
      if (stone.maxHp < 2) {
        stone.maxHp = 2;
        stone.hp = Math.min(stone.hp + 1, stone.maxHp);
        logs.push(`生长：(${row + 1}, ${col + 1}) 获得 1 点生命上限，并回复 1 点生命。`);
      } else {
        if (stone.hp < stone.maxHp) {
          stone.hp = Math.min(stone.hp + 1, stone.maxHp);
          logs.push(`生长：(${row + 1}, ${col + 1}) 回复 1 点生命。`);
        } else {
          stone.shield = Math.max(stone.shield, 1);
          logs.push(`生长强化：(${row + 1}, ${col + 1}) 生命已满，转而获得 1 点护盾。`);
        }
      }
      return;
    }
    default:
      return;
  }
}

function collectWaterChain(board, startRow, startCol) {
  const origin = board[startRow][startCol];
  if (!origin) {
    return [];
  }
  const queue = [[startRow, startCol]];
  const visited = new Set([toKey(startRow, startCol)]);
  const points = [];
  const owner = origin.owner;

  while (queue.length > 0) {
    const [row, col] = queue.shift();
    const stone = board[row][col];
    if (!stone) {
      continue;
    }
    points.push({ row, col });
    if (points.length >= 3) {
      break;
    }
    for (const [nextRow, nextCol] of getNeighbors(row, col)) {
      const key = toKey(nextRow, nextCol);
      const nextStone = board[nextRow][nextCol];
      if (
        nextStone &&
        nextStone.owner === owner &&
        nextStone.element === "water" &&
        !visited.has(key)
      ) {
        visited.add(key);
        queue.push([nextRow, nextCol]);
      }
    }
  }

  return points;
}

function dealDamage(board, row, col, amount, ignoreShield, logs, reason) {
  const stone = board[row][col];
  if (!stone) {
    return;
  }

  let remaining = amount;
  if (!ignoreShield && stone.shield > 0) {
    const absorbed = Math.min(stone.shield, remaining);
    stone.shield -= absorbed;
    remaining -= absorbed;
    if (absorbed > 0) {
      logs.push(`护盾：(${row + 1}, ${col + 1}) 吸收了 ${absorbed} 点伤害。`);
    }
  }

  if (remaining > 0) {
    stone.hp -= remaining;
    logs.push(`${reason}：(${row + 1}, ${col + 1}) 当前生命 ${Math.max(stone.hp, 0)}。`);
  }
}

function cleanupDefeatedStones(board, actingPlayer, captures) {
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = board[row][col];
      if (!stone || stone.hp > 0) {
        continue;
      }
      captures[actingPlayer] += 1;
      board[row][col] = null;
    }
  }
}

function processStartOfTurn() {
  const logs = [];
  let removed = 0;
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = state.board[row][col];
      if (!stone || stone.owner !== state.currentPlayer || stone.burning <= 0) {
        continue;
      }
      stone.burning = 0;
      dealDamage(
        state.board,
        row,
        col,
        1,
        false,
        logs,
        "燃烧持续",
      );
    }
  }

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = state.board[row][col];
      if (!stone || stone.hp > 0) {
        continue;
      }
      state.captures[getOpponent(state.currentPlayer)] += 1;
      state.board[row][col] = null;
      removed += 1;
    }
  }

  if (removed > 0) {
    addLog("回合开始", `${getPlayerName(state.currentPlayer)} 的燃烧结算移除了 ${removed} 子。`, "element");
    addResolutionLogs(logs);
  }
}

function handlePass() {
  if (state.rulesModalOpen || state.gameOver || state.aiThinking || isAiTurn() || state.pendingAction) {
    return;
  }
  addLog("停一手", `${getPlayerName(state.currentPlayer)} 选择停一手。`, "move");
  state.passStreak += 1;
  finishTurnAfterAction();
}

function finishTurnAfterAction() {
  state.pendingAction = null;
  if (state.passStreak >= 2) {
    finishGame();
    render();
    return;
  }
  advanceTurn();
  processStartOfTurn();
  render();
  queueAiIfNeeded();
}

function advanceTurn() {
  state.currentPlayer = getOpponent(state.currentPlayer);
  state.turnNumber += 1;
}

function finishGame() {
  state.gameOver = true;
  state.aiThinking = false;
  state.pendingAction = null;
  state.result = scoreGame();
  addLog(
    "对局结束",
    `${state.result.summary} 黑棋 ${state.result.blackScore}，白棋 ${state.result.whiteScore}。黑地 ${state.result.blackTerritory}，白地 ${state.result.whiteTerritory}，黑子 ${state.result.blackStones}，白子 ${state.result.whiteStones}，贴目 ${KOMI}。`,
    "result",
  );
}

function scoreGame() {
  const visited = new Set();
  let blackTerritory = 0;
  let whiteTerritory = 0;
  let blackStones = 0;
  let whiteStones = 0;

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = state.board[row][col];
      if (stone?.owner === "black") {
        blackStones += 1;
        continue;
      }
      if (stone?.owner === "white") {
        whiteStones += 1;
        continue;
      }

      const key = toKey(row, col);
      if (visited.has(key)) {
        continue;
      }

      const region = collectEmptyRegion(state.board, row, col);
      for (const point of region.points) {
        visited.add(toKey(point.row, point.col));
      }

      if (region.borders.size === 1) {
        if (region.borders.has("black")) {
          blackTerritory += region.points.length;
        } else if (region.borders.has("white")) {
          whiteTerritory += region.points.length;
        }
      }
    }
  }

  const blackScore = blackStones + blackTerritory;
  const whiteScore = whiteStones + whiteTerritory + KOMI;
  let summary = `黑胜 ${(blackScore - whiteScore).toFixed(1)} 目`;
  if (whiteScore > blackScore) {
    summary = `白胜 ${(whiteScore - blackScore).toFixed(1)} 目`;
  } else if (whiteScore === blackScore) {
    summary = "平局";
  }

  return {
    blackScore,
    whiteScore,
    blackTerritory,
    whiteTerritory,
    blackStones,
    whiteStones,
    summary,
  };
}

function queueAiIfNeeded() {
  if (!isAiTurn() || state.gameOver || state.pendingAction) {
    return;
  }

  state.aiThinking = true;
  render();
  window.setTimeout(() => {
    if (!isAiTurn() || state.gameOver || state.pendingAction) {
      state.aiThinking = false;
      render();
      return;
    }

    const decision = chooseAiTurn(state.currentPlayer);
    state.aiThinking = false;

    if (decision.type === "pass") {
      addLog("AI 决策", `${getPlayerName(state.currentPlayer)} 选择停一手。`, "ai");
      state.passStreak += 1;
      finishTurnAfterAction();
      return;
    }

    const snapshot = snapshotState();
    state.board[decision.row][decision.col] = createStone(state.currentPlayer);
    const initialCapture = captureGroupsWithoutLibertiesOnBoard(state.board, getOpponent(state.currentPlayer));
    state.captures[state.currentPlayer] += initialCapture;
    if (initialCapture > 0) {
      addLog("提子", `${getPlayerName(state.currentPlayer)} 先手提掉 ${initialCapture} 子。`, "move");
    }
    addLog(
      "AI 落子",
      `${getPlayerName(state.currentPlayer)}落在 (${decision.row + 1}, ${decision.col + 1})，动作是 ${describePlan(decision.plan)}。`,
      "ai",
    );

    const result = finalizeTurnWithPlan({
      element: decision.plan.element,
      placed: { row: decision.row, col: decision.col },
      target: decision.plan.target,
      source: decision.plan.source,
    }, snapshot);

    if (!result.ok) {
      restoreSnapshot(snapshot);
      addLog("AI 降级", "候选动作失效，AI 改为停一手。", "warn");
      state.passStreak += 1;
      finishTurnAfterAction();
      return;
    }

    finishTurnAfterAction();
  }, 260);
}

function chooseAiTurn(player) {
  const candidates = getCandidatePoints(state.board);
  const plans = [];

  for (const [row, col] of candidates) {
    if (state.board[row][col] !== null) {
      continue;
    }
    const turnPlans = generateTurnPlans(player, row, col);
    for (const plan of turnPlans) {
      const simulation = simulateTurn(player, row, col, plan);
      if (!simulation.ok) {
        continue;
      }
      plans.push({
        row,
        col,
        plan,
        score: evaluateSimulation(simulation, player, row, col, plan),
      });
    }
  }

  if (plans.length === 0) {
    return { type: "pass" };
  }

  plans.sort((a, b) => b.score - a.score);
  if (countOccupied(state.board) > 330 && plans[0].score < -1 && state.passStreak > 0) {
    return { type: "pass" };
  }
  return { type: "move", row: plans[0].row, col: plans[0].col, plan: plans[0].plan };
}

function generateTurnPlans(player, row, col) {
  const tempBoard = cloneBoard(state.board);
  tempBoard[row][col] = createStone(player);
  captureGroupsWithoutLibertiesOnBoard(tempBoard, getOpponent(player));
  const directTargets = getDirectTargetsOnBoard(tempBoard, row, col);
  const plans = [];

  for (const element of ELEMENTS) {
    if (element.key === "anemo") {
      const sources = getWindSourcesOnBoard(tempBoard, row, col);
      if (sources.length === 0) {
        plans.push({ element: "anemo", source: null, target: null });
        continue;
      }
      for (const source of sources) {
        const targets = getWindTargetsOnBoard(tempBoard, row, col, source.row, source.col);
        for (const target of targets) {
          plans.push({ element: "anemo", source, target });
        }
      }
      continue;
    }

    for (const target of directTargets) {
      plans.push({ element: element.key, source: null, target });
    }
  }

  return plans;
}

function simulateTurn(player, row, col, plan) {
  const simBoard = cloneBoard(state.board);
  const simCaptures = {
    black: state.captures.black,
    white: state.captures.white,
  };

  if (simBoard[row][col] !== null) {
    return { ok: false };
  }

  simBoard[row][col] = createStone(player);
  simCaptures[player] += captureGroupsWithoutLibertiesOnBoard(simBoard, getOpponent(player));

  const actionLogs = [];
  if (plan.element === "anemo") {
    if (plan.source && plan.target) {
      const sourceStone = simBoard[plan.source.row][plan.source.col];
      if (!sourceStone || !SPREADABLE_ELEMENTS.has(sourceStone.element) || !simBoard[plan.target.row][plan.target.col]) {
        return { ok: false };
      }
      applyElementToStone(
        simBoard,
        player,
        plan.target.row,
        plan.target.col,
        sourceStone.element,
        actionLogs,
        simCaptures,
      );
    }
  } else {
    if (!simBoard[plan.target.row][plan.target.col]) {
      return { ok: false };
    }
    applyElementToStone(
      simBoard,
      player,
      plan.target.row,
      plan.target.col,
      plan.element,
      actionLogs,
      simCaptures,
    );
  }

  simCaptures[player] += captureGroupsWithoutLibertiesOnBoard(simBoard, getOpponent(player));

  const placedStone = simBoard[row][col];
  if (!placedStone || hasLibertylessGroup(simBoard, player)) {
    return { ok: false };
  }

  const boardHash = serializeBoard(simBoard);
  if (state.previousBoardHashes.has(boardHash)) {
    return { ok: false };
  }

  return {
    ok: true,
    board: simBoard,
    captures: simCaptures,
  };
}

function evaluateSimulation(simulation, player, row, col, plan) {
  let score = 0;
  const opponent = getOpponent(player);
  const placedStone = simulation.board[row][col];
  score += (simulation.captures[player] - state.captures[player]) * 14;
  score -= (simulation.captures[opponent] - state.captures[opponent]) * 16;

  for (let boardRow = 0; boardRow < BOARD_SIZE; boardRow += 1) {
    for (let boardCol = 0; boardCol < BOARD_SIZE; boardCol += 1) {
      const stone = simulation.board[boardRow][boardCol];
      if (!stone) {
        continue;
      }
      const liberties = collectGroup(simulation.board, boardRow, boardCol).liberties.size;
      const value =
        7 +
        stone.hp * 4 +
        stone.shield * 2 +
        (stone.maxHp - 1) * 3 +
        liberties * 0.5 +
        (stone.burning > 0 ? -2 : 0);
      score += stone.owner === player ? value : -value;
    }
  }

  score += evaluateElementTactics(simulation.board, player, row, col, plan, placedStone);
  score -= estimateEnemyCounterplay(simulation.board, player, row, col);
  score += 5 - (Math.abs(row - 9) + Math.abs(col - 9)) / 4;
  return score;
}

function evaluateElementTactics(board, player, row, col, plan, placedStone) {
  const opponent = getOpponent(player);
  let score = 0;
  const placedGroup = placedStone ? collectGroup(board, row, col) : null;

  if (placedGroup) {
    if (placedGroup.liberties.size <= 1) {
      score -= 18;
    } else if (placedGroup.liberties.size === 2) {
      score -= 6;
    } else {
      score += Math.min(placedGroup.liberties.size, 5) * 1.6;
    }
  }

  if (plan.element === "geo" && plan.target) {
    const stone = board[plan.target.row][plan.target.col];
    if (stone?.owner === player && CRYSTALLIZE_ELEMENTS.has(stone.element)) {
      const group = collectGroup(board, plan.target.row, plan.target.col);
      score += 2 + (group.liberties.size <= 2 ? 9 : 0) + (stone.hp === 1 ? 2 : 0);
    } else {
      score -= 12;
    }
  }

  if (plan.element === "water" && plan.target) {
    const stone = board[plan.target.row][plan.target.col];
    if (stone?.owner === player) {
      const group = collectGroup(board, plan.target.row, plan.target.col);
      score += stone.maxHp > 1 ? 4 : 1;
      score += stone.hp > 1 ? 2 : 0;
      score += stone.shield > 0 ? 3 : 0;
      score += group.liberties.size <= 2 ? 6 : 0;
      score -= group.liberties.size >= 4 && stone.hp === stone.maxHp ? 4 : 0;
      score -= stone.burning > 0 ? 10 : 0;
    }
  }

  if (plan.element === "anemo" && plan.source && plan.target) {
    const sourceStone = state.board[plan.source.row][plan.source.col];
    const targetStone = board[plan.target.row][plan.target.col];
    if (sourceStone?.element && targetStone) {
      score += 3;
      if (targetStone.owner === opponent) {
        score += 4;
      }
      if (sourceStone.element === "electro" || sourceStone.element === "fire" || sourceStone.element === "cryo") {
        score += 4;
      }
    }
  }

  if (plan.element === "fire" && plan.target) {
    const targetStone = board[plan.target.row][plan.target.col];
    if (targetStone?.owner === opponent && targetStone.burning > 0) {
      score += 6;
    }
    if (targetStone?.owner === opponent && targetStone.burning > 0 && targetStone.maxHp > 1) {
      score += 4;
    }
  }

  if (plan.element === "electro" && plan.target) {
    const targetStone = board[plan.target.row][plan.target.col];
    if (targetStone?.element === "water") {
      const chain = collectWaterChain(board, plan.target.row, plan.target.col);
      score += chain.filter((point) => board[point.row][point.col]?.owner === opponent).length * 6;
    }
  }

  if (plan.target) {
    const stone = board[plan.target.row][plan.target.col];
    if (stone) {
      if (stone.owner === opponent && stone.hp <= 0) {
        score += 18;
      }
      if (stone.owner === player && stone.hp <= 0) {
        score -= 20;
      }
      if (stone.owner === opponent && stone.burning > 0) {
        score += 5;
      }
    }
  }

  for (const [nRow, nCol] of getNeighbors(row, col)) {
    const before = state.board[nRow][nCol];
    const after = board[nRow][nCol];
    if (before && before.owner === opponent && !after) {
      score += 12;
    }
    if (before && before.owner === player && !after) {
      score -= 14;
    }
  }

  return score;
}

function estimateEnemyCounterplay(board, player, row, col) {
  const opponent = getOpponent(player);
  const placedStone = board[row][col];
  if (!placedStone) {
    return 0;
  }

  let risk = 0;
  const group = collectGroup(board, row, col);
  if (group.liberties.size <= 1) {
    risk += 14;
  } else if (group.liberties.size === 2) {
    risk += 6;
  }

  for (const [nRow, nCol] of getNeighbors(row, col)) {
    const stone = board[nRow][nCol];
    if (!stone || stone.owner !== opponent) {
      continue;
    }
    if (stone.element === "fire" || stone.element === "electro") {
      risk += 4;
    }
    if (stone.element === "water" && placedStone.element === "electro") {
      risk += 6;
    }
    if (stone.element === "dendro" && placedStone.element === "fire") {
      risk += 5;
    }
  }

  if (placedStone.shield > 0) {
    risk -= 3;
  }
  if (placedStone.maxHp > 1 || placedStone.hp > 1) {
    risk -= 4;
  }

  return Math.max(risk, 0);
}

function getDirectTargetKeys(row, col) {
  return new Set(getDirectTargetsOnBoard(state.board, row, col).map((point) => toKey(point.row, point.col)));
}

function getDirectTargetsOnBoard(board, row, col) {
  const targets = [{ row, col }];
  for (const [nextRow, nextCol] of getNeighbors(row, col)) {
    if (board[nextRow][nextCol]) {
      targets.push({ row: nextRow, col: nextCol });
    }
  }
  return targets;
}

function getWindSourceKeys(row, col) {
  return new Set(getWindSourcesOnBoard(state.board, row, col).map((point) => toKey(point.row, point.col)));
}

function getWindSourcesOnBoard(board, row, col) {
  const sources = [];
  for (const [nextRow, nextCol] of getNeighbors(row, col)) {
    const stone = board[nextRow][nextCol];
    if (stone && SPREADABLE_ELEMENTS.has(stone.element)) {
      sources.push({ row: nextRow, col: nextCol });
    }
  }
  return sources;
}

function getWindTargetKeys(row, col, sourceRow, sourceCol) {
  return new Set(
    getWindTargetsOnBoard(state.board, row, col, sourceRow, sourceCol).map((point) => toKey(point.row, point.col)),
  );
}

function getWindTargetsOnBoard(board, row, col, sourceRow, sourceCol) {
  return getDirectTargetsOnBoard(board, row, col).filter((point) => {
    if (point.row === sourceRow && point.col === sourceCol) {
      return false;
    }
    if (point.row === row && point.col === col) {
      return true;
    }
    const stone = board[point.row][point.col];
    return stone && stone.owner !== board[row][col]?.owner;
  });
}

function collectEmptyRegion(board, startRow, startCol) {
  const queue = [[startRow, startCol]];
  const visited = new Set([toKey(startRow, startCol)]);
  const points = [];
  const borders = new Set();

  while (queue.length > 0) {
    const [row, col] = queue.shift();
    points.push({ row, col });

    for (const [nextRow, nextCol] of getNeighbors(row, col)) {
      const neighbor = board[nextRow][nextCol];
      if (neighbor === null) {
        const key = toKey(nextRow, nextCol);
        if (!visited.has(key)) {
          visited.add(key);
          queue.push([nextRow, nextCol]);
        }
      } else {
        borders.add(neighbor.owner);
      }
    }
  }

  return { points, borders };
}

function captureGroupsWithoutLibertiesOnBoard(board, owner) {
  const visited = new Set();
  let capturedCount = 0;

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = board[row][col];
      const key = toKey(row, col);
      if (!stone || stone.owner !== owner || visited.has(key)) {
        continue;
      }

      const group = collectGroup(board, row, col);
      for (const point of group.stones) {
        visited.add(toKey(point.row, point.col));
      }

      if (group.liberties.size !== 0) {
        continue;
      }

      for (const point of group.stones) {
        board[point.row][point.col] = null;
        capturedCount += 1;
      }
    }
  }

  return capturedCount;
}

function hasLibertylessGroup(board, owner) {
  const visited = new Set();
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const stone = board[row][col];
      const key = toKey(row, col);
      if (!stone || stone.owner !== owner || visited.has(key)) {
        continue;
      }
      const group = collectGroup(board, row, col);
      for (const point of group.stones) {
        visited.add(toKey(point.row, point.col));
      }
      if (group.liberties.size === 0) {
        return true;
      }
    }
  }
  return false;
}

function collectGroup(board, startRow, startCol) {
  const startStone = board[startRow][startCol];
  if (startStone === null) {
    return null;
  }

  const queue = [[startRow, startCol]];
  const visited = new Set([toKey(startRow, startCol)]);
  const stones = [];
  const liberties = new Set();

  while (queue.length > 0) {
    const [row, col] = queue.shift();
    stones.push({ row, col });

    for (const [nextRow, nextCol] of getNeighbors(row, col)) {
      const neighbor = board[nextRow][nextCol];
      if (neighbor === null) {
        liberties.add(toKey(nextRow, nextCol));
        continue;
      }
      if (neighbor.owner !== startStone.owner) {
        continue;
      }
      const key = toKey(nextRow, nextCol);
      if (!visited.has(key)) {
        visited.add(key);
        queue.push([nextRow, nextCol]);
      }
    }
  }

  return { stones, liberties };
}

function resetGame() {
  const next = createInitialState();
  state.board = next.board;
  state.currentPlayer = next.currentPlayer;
  state.captures = next.captures;
  state.passStreak = next.passStreak;
  state.turnNumber = next.turnNumber;
  state.logs = [];
  state.gameOver = next.gameOver;
  state.previousBoardHashes = next.previousBoardHashes;
  state.result = next.result;
  state.aiThinking = false;
  state.pendingAction = null;
  state.rulesModalOpen = true;
  addLog(
    "重新开局",
    state.gameMode === "ai"
      ? `棋盘已重置，你执${getPlayerName(state.humanColor)}。`
      : "棋盘已重置，黑子先行。",
  );
  processStartOfTurn();
  render();
  queueAiIfNeeded();
}

function addResolutionLogs(lines) {
  for (const line of lines) {
    addLog("元素结算", line, "element");
  }
}

function addLog(title, body, kind = "neutral") {
  state.logs.unshift({ title, body, kind });
  state.logs = state.logs.slice(0, 22);
}

function snapshotState() {
  return JSON.stringify({
    board: cloneBoard(state.board),
    currentPlayer: state.currentPlayer,
    captures: state.captures,
    passStreak: state.passStreak,
    turnNumber: state.turnNumber,
    logs: state.logs,
    gameOver: state.gameOver,
    previousBoardHashes: Array.from(state.previousBoardHashes),
    result: state.result,
    selectedElement: state.selectedElement,
    pendingAction: null,
  });
}

function restoreSnapshot(snapshot) {
  const parsed = JSON.parse(snapshot);
  state.board = parsed.board;
  state.currentPlayer = parsed.currentPlayer;
  state.captures = parsed.captures;
  state.passStreak = parsed.passStreak;
  state.turnNumber = parsed.turnNumber;
  state.logs = parsed.logs;
  state.gameOver = parsed.gameOver;
  state.previousBoardHashes = new Set(parsed.previousBoardHashes);
  state.result = parsed.result;
  state.selectedElement = parsed.selectedElement;
  state.pendingAction = null;
}

function cloneBoard(board) {
  return board.map((row) => row.map((stone) => (stone ? { ...stone } : null)));
}

function countOccupied(board) {
  let total = 0;
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if (board[row][col] !== null) {
        total += 1;
      }
    }
  }
  return total;
}

function getCandidatePoints(board) {
  const candidates = new Set();
  let occupiedCount = 0;

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if (board[row][col] === null) {
        continue;
      }
      occupiedCount += 1;
      for (let dRow = -2; dRow <= 2; dRow += 1) {
        for (let dCol = -2; dCol <= 2; dCol += 1) {
          const nextRow = row + dRow;
          const nextCol = col + dCol;
          if (!isOnBoard(nextRow, nextCol) || board[nextRow][nextCol] !== null) {
            continue;
          }
          candidates.add(toKey(nextRow, nextCol));
        }
      }
    }
  }

  if (occupiedCount === 0) {
    for (const [row, col] of OPENING_POINTS) {
      candidates.add(toKey(row, col));
    }
  }

  if (candidates.size === 0) {
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        if (board[row][col] === null) {
          candidates.add(toKey(row, col));
        }
      }
    }
  }

  return Array.from(candidates, fromKey);
}

function isAiTurn() {
  return state.gameMode === "ai" && state.currentPlayer !== state.humanColor;
}

function openRulesModal() {
  state.rulesModalOpen = true;
  render();
}

function closeRulesModal() {
  state.rulesModalOpen = false;
  render();
}

function getNeighbors(row, col) {
  return DIRECTIONS.map(([dRow, dCol]) => [row + dRow, col + dCol]).filter(
    ([nextRow, nextCol]) => isOnBoard(nextRow, nextCol),
  );
}

function isOnBoard(row, col) {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

function serializeBoard(board) {
  return board
    .map((row) =>
      row
        .map((stone) => {
          if (!stone) {
            return ".";
          }
          return [
            stone.owner === "black" ? "b" : "w",
            stone.hp,
            stone.maxHp,
            stone.shield,
            stone.element ?? "-",
            stone.burning,
          ].join("_");
        })
        .join("|"),
    )
    .join("/");
}

function getOpponent(player) {
  return player === "black" ? "white" : "black";
}

function getPlayerName(player) {
  return player === "black" ? "黑子" : "白子";
}

function getElementName(key) {
  return ELEMENTS.find((item) => item.key === key)?.name ?? "";
}

function getElementShort(key) {
  return getElementName(key);
}

function describePlan(plan) {
  if (plan.element === "anemo") {
    if (!plan.source || !plan.target) {
      return "风元素空扩散";
    }
    const sourceStone = state.board[plan.source.row][plan.source.col];
    return `风扩散 ${getElementName(sourceStone?.element ?? "anemo")} 到 (${plan.target.row + 1}, ${plan.target.col + 1})`;
  }
  if (!plan.target) {
    return getElementName(plan.element);
  }
  return `${getElementName(plan.element)} 附着到 (${plan.target.row + 1}, ${plan.target.col + 1})`;
}

function toKey(row, col) {
  return `${row},${col}`;
}

function fromKey(key) {
  const [row, col] = key.split(",").map(Number);
  return [row, col];
}
