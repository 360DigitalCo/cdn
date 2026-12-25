(function () {
  "use strict";

  if (window.Aegis) return;

  const VERSION = "0.4.0";
  const LOAD_KEY = "aegis.load-history.v1";
  const RELOAD_WINDOW = 60000;
  const RELOAD_LIMIT = 3;
  const DECISION_DELAY = 1550;
  const CHALLENGE_TIMEOUT = 35000;
  const COLS = 12;
  const ROWS = 6;

  const markup = `
    <main class="panel" role="status" aria-live="polite">
      <div class="status">
        <span class="indicator" aria-hidden="true"></span>
        <div class="copy">
          <p class="heading">Checking your browser</p>
          <p class="detail">AEGIS is checking this request.</p>
        </div>
      </div>
      <section class="challenge" aria-label="Additional verification">
        <p class="instruction">Move from S through dots 1, 2 and 3 in order.</p>
        <div class="grid" tabindex="0" role="application"
          aria-label="Verification grid. Start at S, then move through dots 1, 2 and 3 in order. Use arrow keys to move the cursor.">
          <svg class="trace" aria-hidden="true">
            <polyline points=""></polyline>
          </svg>
          <span class="key-cursor" aria-hidden="true"></span>
        </div>
        <p class="help">Follow the points in order. Keep your movement inside the grid. Keyboard users can use the arrow keys.</p>
        <button class="retry" type="button">Try again</button>
      </section>
    </main>`;

  function recentLoads() {
    const now = Date.now();
    let loads = [];

    try {
      loads = JSON.parse(sessionStorage.getItem(LOAD_KEY) || "[]");
      if (!Array.isArray(loads)) loads = [];
    } catch (_) {
      loads = [];
    }

    loads = loads.filter((stamp) =>
      Number.isFinite(stamp) &&
      now - stamp >= 0 &&
      now - stamp < RELOAD_WINDOW
    );

    loads.push(now);

    try {
      sessionStorage.setItem(LOAD_KEY, JSON.stringify(loads));
    } catch (_) {
      /* Storage can be blocked. */
    }

    return loads.length;
  }

  const PAGE_RELOADS = recentLoads();

  function mount(host) {
    if (!host || host.dataset.aegisMounted === "true") return;

    host.dataset.aegisMounted = "true";

    const root = host.shadowRoot || host.attachShadow({ mode: "open" });

    const stylesheet = document.createElement("style");
    stylesheet.textContent = AEGIS_CSS;

    const stylesheetReady = Promise.resolve(true);

    const template = document.createElement("template");
    template.innerHTML = markup;

    root.replaceChildren(
      stylesheet,
      template.content.cloneNode(true)
    );

    const panel = root.querySelector(".panel");
    const heading = root.querySelector(".heading");
    const detail = root.querySelector(".detail");
    const grid = root.querySelector(".grid");
    const trace = root.querySelector("polyline");
    const keyCursor = root.querySelector(".key-cursor");
    const help = root.querySelector(".help");
    const retry = root.querySelector(".retry");

    const reloads = PAGE_RELOADS;

    const signals = {
      pointerMoved: false,
      reloads,
      webdriver: navigator.webdriver === true
    };

    let decisionTimer = 0;
    let challengeTimer = 0;
    let active = false;
    let state = null;
    let keyPosition = null;
    let terminal = false;

    function emit(name, detailValue) {
      const event = new CustomEvent("aegis:" + name, {
        bubbles: true,
        composed: true,
        detail: detailValue
      });

      host.dispatchEvent(event);

      window.dispatchEvent(new CustomEvent("aegis:" + name, {
        detail: detailValue
      }));
    }

    function pass(risk, method) {
      if (terminal) return;

      terminal = true;
      active = false;

      clearTimeout(decisionTimer);
      clearTimeout(challengeTimer);

      panel.classList.remove("challenge-on", "failed");
      panel.classList.add("done");

      heading.textContent = "Verification complete";
      detail.textContent = "This request has been cleared.";

      host.dataset.aegisStatus = "verified";

      const result = {
        risk,
        method,
        version: VERSION,
        clientVerified: true
      };

      emit("verified", result);
    }

    function fail(message) {
      if (!active || terminal || panel.classList.contains("failed")) {
        return;
      }

      clearTimeout(challengeTimer);

      panel.classList.add("failed");
      grid.classList.add("bad");

      heading.textContent = "Verification failed";
      detail.textContent = message;

      help.textContent =
        "Try again and follow each point in order. Keep your movement inside the grid.";

      host.dataset.aegisStatus = "failed";

      emit("failed", {
        reason: message,
        version: VERSION
      });
    }

    function distance(a, b) {
      return Math.hypot(a.col - b.col, a.row - b.row);
    }

    function shuffledCells() {
      const cells = [];

      for (let row = 0; row < ROWS; row += 1) {
        for (let col = 0; col < COLS; col += 1) {
          cells.push({ col, row });
        }
      }

      for (let i = cells.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [cells[i], cells[j]] = [cells[j], cells[i]];
      }

      return cells;
    }

    function chooseCell(selected, minDistance) {
      const cells = shuffledCells();

      return cells.find((cell) =>
        selected.every((point) =>
          distance(cell, point) >= minDistance
        )
      ) || cells.find((cell) =>
        selected.every((point) =>
          distance(cell, point) >= 1.5
        )
      );
    }

    function addDot(kind, label, cell, bounds) {
      const dot = document.createElement("span");

      dot.className = "dot " + kind;
      dot.textContent = label;

      dot.style.left =
        ((cell.col + 0.5) / COLS * bounds.width) + "px";

      dot.style.top =
        ((cell.row + 0.5) / ROWS * bounds.height) + "px";

      grid.appendChild(dot);

      return dot;
    }

    function cellAt(x, y, bounds) {
      return {
        col: Math.max(
          0,
          Math.min(
            COLS - 1,
            Math.floor(x / bounds.width * COLS)
          )
        ),

        row: Math.max(
          0,
          Math.min(
            ROWS - 1,
            Math.floor(y / bounds.height * ROWS)
          )
        )
      };
    }

    function atTarget(point, x, y, bounds) {
      const px =
        (point.cell.col + 0.5) / COLS * bounds.width;

      const py =
        (point.cell.row + 0.5) / ROWS * bounds.height;

      return Math.hypot(x - px, y - py) <= 16;
    }

    function startLeg(x, y, time, bounds) {
      const cell = cellAt(x, y, bounds);

      state.started = true;
      state.lastX = x;
      state.lastY = y;
      state.originX = x;
      state.originY = y;
      state.lastTime = time;
      state.legStartedAt = time;
      state.samples = 0;
      state.length = 0;
      state.speeds = [];
      state.cells = new Set([
        cell.col + ":" + cell.row
      ]);
      state.path = [{ x, y }];

      drawPath();

      heading.textContent = "Follow the dots";
      detail.textContent =
        "Keep moving through the numbered points.";

      help.textContent = "Good. Now move to dot 1.";
    }

    function drawPath() {
      trace.setAttribute(
        "points",
        state.path.map((point) =>
          point.x + "," + point.y
        ).join(" ")
      );
    }

    function processPosition(clientX, clientY, time) {
      if (
        !active ||
        terminal ||
        panel.classList.contains("failed")
      ) {
        return;
      }

      const bounds = grid.getBoundingClientRect();

      const x = clientX - bounds.left;
      const y = clientY - bounds.top;

      const inside =
        x >= 0 &&
        y >= 0 &&
        x <= bounds.width &&
        y <= bounds.height;

      if (!inside) {
        if (state.started) {
          fail("The pointer left the grid. Try again.");
        }
        return;
      }

      if (!state.started) {
        if (atTarget({ cell: state.start }, x, y, bounds)) {
          startLeg(x, y, time, bounds);
        }
        return;
      }

      const elapsed = Math.max(1, time - state.lastTime);
      const step = Math.hypot(
        x - state.lastX,
        y - state.lastY
      );

      if (step < 1) return;

      const speed = step / elapsed;

      if ((step > 84 && elapsed < 180) || speed > 4.5) {
        fail(
          "That movement jumped across the grid too quickly. Try again."
        );
        return;
      }

      state.samples += 1;
      state.length += step;
      state.speeds.push(speed);

      state.lastX = x;
      state.lastY = y;
      state.lastTime = time;

      const cell = cellAt(x, y, bounds);

      state.cells.add(cell.col + ":" + cell.row);
      state.path.push({ x, y });

      if (state.path.length > 220) {
        state.path.shift();
      }

      drawPath();

      const current = state.targets[state.targetIndex];

      for (
        let index = state.targetIndex + 1;
        index < state.targets.length;
        index += 1
      ) {
        if (atTarget(state.targets[index], x, y, bounds)) {
          fail(
            "The points were not followed in order. Try again."
          );
          return;
        }
      }

      if (!atTarget(current, x, y, bounds)) return;

      const duration = time - state.legStartedAt;

      const meanSpeed =
        state.speeds.reduce((sum, value) => sum + value, 0) /
        Math.max(1, state.speeds.length);

      const speedVariance =
        state.speeds.reduce(
          (sum, value) =>
            sum + Math.pow(value - meanSpeed, 2),
          0
        ) / Math.max(1, state.speeds.length);

      const speedVariation =
        meanSpeed > 0
          ? Math.sqrt(speedVariance) / meanSpeed
          : 0;

      const targetX =
        (current.cell.col + 0.5) / COLS * bounds.width;

      const targetY =
        (current.cell.row + 0.5) / ROWS * bounds.height;

      const vectorX = targetX - state.originX;
      const vectorY = targetY - state.originY;

      const vectorLengthSquared = Math.max(
        1,
        vectorX * vectorX + vectorY * vectorY
      );

      const lineDeviation = state.path.reduce(
        (maximum, point) => {
          const position = Math.max(
            0,
            Math.min(
              1,
              (
                (point.x - state.originX) * vectorX +
                (point.y - state.originY) * vectorY
              ) / vectorLengthSquared
            )
          );

          const projectedX =
            state.originX + position * vectorX;

          const projectedY =
            state.originY + position * vectorY;

          return Math.max(
            maximum,
            Math.hypot(
              point.x - projectedX,
              point.y - projectedY
            )
          );
        },
        0
      );

      if (
        state.samples < 8 ||
        duration < 260 ||
        state.length < 38 ||
        state.cells.size < 2
      ) {
        fail(
          "That movement was too abrupt to verify. Try again with a continuous movement."
        );
        return;
      }

      if (
        state.inputMode !== "keyboard" &&
        lineDeviation < 4.5 &&
        speedVariation < 0.35
      ) {
        fail(
          "The movement pattern was unusually straight and uniform. Try again."
        );
        return;
      }

      current.element.classList.remove("current");
      current.element.classList.add("visited");

      state.targetIndex += 1;

      if (state.targetIndex === state.targets.length) {
        pass("challenged", "grid-path");
        return;
      }

      const next = state.targets[state.targetIndex];

      next.element.classList.add("current");

      state.lastX = x;
      state.lastY = y;
      state.originX = x;
      state.originY = y;
      state.lastTime = time;
      state.legStartedAt = time;
      state.samples = 0;
      state.length = 0;
      state.speeds = [];
      state.cells = new Set([
        cell.col + ":" + cell.row
      ]);

      help.textContent =
        "Dot " + state.targetIndex +
        " reached. Now move to dot " +
        (state.targetIndex + 1) + ".";
    }

    function handlePointerMove(event) {
      if (
        !active ||
        !event.isTrusted ||
        panel.classList.contains("failed")
      ) {
        return;
      }

      if (state) state.inputMode = "pointer";

      const events =
        typeof event.getCoalescedEvents === "function"
          ? event.getCoalescedEvents()
          : [];

      const samples = events.length ? events : [event];

      for (const sample of samples) {
        processPosition(
          sample.clientX,
          sample.clientY,
          Number.isFinite(sample.timeStamp)
            ? sample.timeStamp
            : performance.now()
        );

        if (panel.classList.contains("failed") || terminal) {
          break;
        }
      }
    }

    function makeChallenge(reason) {
      if (terminal || active) return;

      active = true;

      clearTimeout(decisionTimer);

      panel.classList.add("challenge-on");

      heading.textContent = "One more step";
      detail.textContent = reason;

      help.textContent =
        "Start at S, then move to 1, 2 and 3 in order. Avoid sudden jumps.";

      host.dataset.aegisStatus = "challenge";

      buildChallenge();

      grid.focus({ preventScroll: true });

      challengeTimer = setTimeout(
        () => fail("The verification timed out. Try again."),
        CHALLENGE_TIMEOUT
      );

      emit("challenge", {
        risk: signals.webdriver || reloads >= RELOAD_LIMIT
          ? "high"
          : "medium",
        reloads,
        version: VERSION
      });
    }

    function buildChallenge() {
      clearTimeout(challengeTimer);

      const svg = grid.querySelector("svg");

      grid.replaceChildren(svg, keyCursor);

      const bounds = grid.getBoundingClientRect();

      svg.setAttribute(
        "viewBox",
        "0 0 " + bounds.width + " " + bounds.height
      );

      trace.setAttribute("points", "");

      keyCursor.style.display = "none";
      keyPosition = null;

      grid.classList.remove("bad");

      const selected = [];

      const start = chooseCell(selected, 3.2);
      selected.push(start);

      const targets = [];

      for (let index = 0; index < 3; index += 1) {
        const cell = chooseCell(selected, 3.2);

        selected.push(cell);

        targets.push({
          cell,
          element: null
        });
      }

      const decoys = [];

      for (let index = 0; index < 3; index += 1) {
        const cell = chooseCell(selected, 1.6);

        if (cell) {
          selected.push(cell);
          decoys.push(cell);
        }
      }

      addDot("start", "S", start, bounds);

      targets.forEach((target, index) => {
        target.element = addDot(
          "target",
          String(index + 1),
          target.cell,
          bounds
        );
      });

      decoys.forEach((cell) => {
        addDot("decoy", "", cell, bounds);
      });

      targets[0].element.classList.add("current");

      state = {
        start,
        targets,
        targetIndex: 0,
        started: false,
        lastX: 0,
        lastY: 0,
        originX: 0,
        originY: 0,
        lastTime: 0,
        legStartedAt: 0,
        samples: 0,
        length: 0,
        speeds: [],
        inputMode: "pointer",
        cells: new Set(),
        path: []
      };
    }

    function onKeyboard(event) {
      if (!event.isTrusted) return;

      const directions = {
        ArrowUp: [0, -9],
        ArrowDown: [0, 9],
        ArrowLeft: [-9, 0],
        ArrowRight: [9, 0]
      };

      const delta = directions[event.key];

      if (
        !delta ||
        !active ||
        panel.classList.contains("failed")
      ) {
        return;
      }

      event.preventDefault();

      if (state) state.inputMode = "keyboard";

      const bounds = grid.getBoundingClientRect();

      if (!keyPosition) {
        keyPosition = {
          x: (state.start.col + 0.5) / COLS * bounds.width,
          y: (state.start.row + 0.5) / ROWS * bounds.height
        };
      }

      keyPosition.x = Math.max(
        2,
        Math.min(
          bounds.width - 2,
          keyPosition.x + delta[0]
        )
      );

      keyPosition.y = Math.max(
        2,
        Math.min(
          bounds.height - 2,
          keyPosition.y + delta[1]
        )
      );

      keyCursor.style.display = "block";
      keyCursor.style.left = keyPosition.x + "px";
      keyCursor.style.top = keyPosition.y + "px";

      processPosition(
        bounds.left + keyPosition.x,
        bounds.top + keyPosition.y,
        performance.now()
      );
    }

    function resetChallenge() {
      if (!active || terminal) return;

      panel.classList.remove("failed");

      buildChallenge();

      grid.focus({ preventScroll: true });

      heading.textContent = "One more step";
      detail.textContent = "Follow the new set of points.";

      help.textContent =
        "Start at S, then move to 1, 2 and 3 in order.";

      challengeTimer = setTimeout(
        () => fail("The verification timed out. Try again."),
        CHALLENGE_TIMEOUT
      );
    }

    document.addEventListener("pointermove", (event) => {
      if (
        !event.isTrusted ||
        (event.pointerType !== "mouse" &&
         event.pointerType !== "pen")
      ) {
        return;
      }

      signals.pointerMoved = true;
    }, { passive: true });

    window.addEventListener(
      "pointermove",
      handlePointerMove,
      { passive: true }
    );

    grid.addEventListener("keydown", onKeyboard);
    retry.addEventListener("click", resetChallenge);

    const elevated =
      signals.webdriver ||
      reloads >= RELOAD_LIMIT;

    stylesheetReady.then((loaded) => {
      if (terminal) return;

      if (!loaded) {
        terminal = true;

        heading.textContent = "Verification unavailable";
        detail.textContent =
          "AEGIS could not load its stylesheet. Refresh and try again.";

        host.dataset.aegisStatus = "error";

        emit("failed", {
          reason: "stylesheet-load-failed",
          version: VERSION
        });

        return;
      }

      if (elevated) {
        decisionTimer = setTimeout(
          () => makeChallenge(
            "We need an additional check for this request."
          ),
          700
        );
      } else {
        decisionTimer = setTimeout(() => {
          if (signals.pointerMoved) {
            pass("low", "browser-interaction");
          } else {
            makeChallenge(
              "No cursor movement was detected, so this request needs another check."
            );
          }
        }, DECISION_DELAY);
      }
    });
  }

  const AEGIS_CSS = ":host {\n  display: block;\n  width: min(100%, 360px);\n  color: #252b27;\n  font: 14px/1.45 -apple-system, BlinkMacSystemFont, \"Segoe UI\", Arial, sans-serif;\n  -webkit-font-smoothing: antialiased;\n}\n\n* {\n  box-sizing: border-box;\n}\n\n.panel {\n  width: 100%;\n  padding: 17px;\n  border: 1px solid #d9ded9;\n  border-radius: 8px;\n  background: #fff;\n  box-shadow: 0 2px 8px rgba(25, 35, 28, 0.045);\n}\n\n.status {\n  display: flex;\n  align-items: center;\n  gap: 13px;\n  min-height: 44px;\n}\n\n.indicator {\n  position: relative;\n  width: 23px;\n  height: 23px;\n  flex: 0 0 23px;\n  border: 2px solid #e1e5e1;\n  border-top-color: #59655d;\n  border-radius: 50%;\n  animation: aegis-spin 0.8s linear infinite;\n  transition: border-color 220ms ease, transform 260ms ease;\n}\n\n.indicator:after {\n  content: \"\";\n  position: absolute;\n  left: 6px;\n  top: 2px;\n  width: 6px;\n  height: 10px;\n  border: solid #347b50;\n  border-width: 0 2px 2px 0;\n  opacity: 0;\n  transform: translateY(-2px) rotate(45deg) scale(0.35);\n  transition: opacity 150ms ease, transform 260ms cubic-bezier(0.18, 0.75, 0.25, 1.2);\n}\n\n.panel.done .indicator {\n  border-color: #347b50;\n  animation: none;\n  transform: scale(1.04);\n}\n\n.panel.done .indicator:after {\n  opacity: 1;\n  transform: translateY(0) rotate(45deg) scale(1);\n  transition-delay: 80ms;\n}\n\n.panel.failed .indicator {\n  border-color: #b94d4d;\n  animation: none;\n}\n\n.panel.failed .indicator:after {\n  content: \"×\";\n  left: 1px;\n  top: -5px;\n  width: auto;\n  height: auto;\n  border: 0;\n  color: #b94d4d;\n  font-size: 23px;\n  opacity: 1;\n  transform: none;\n}\n\n.copy {\n  min-width: 0;\n}\n\n.heading {\n  margin: 0;\n  color: #242a26;\n  font-size: 14px;\n  line-height: 1.35;\n  font-weight: 650;\n  letter-spacing: -0.01em;\n}\n\n.detail {\n  margin: 3px 0 0;\n  color: #727a74;\n  font-size: 12px;\n  line-height: 1.4;\n}\n\n.challenge {\n  display: none;\n  margin-top: 16px;\n  padding-top: 14px;\n  border-top: 1px solid #edf0ed;\n}\n\n.panel.challenge-on .challenge {\n  display: block;\n  animation: aegis-reveal 180ms ease-out both;\n}\n\n.instruction {\n  margin: 0 0 10px;\n  color: #454e48;\n  font-size: 12px;\n  font-weight: 550;\n}\n\n.grid {\n  position: relative;\n  height: 190px;\n  overflow: hidden;\n  border: 1px solid #dce2dc;\n  border-radius: 6px;\n  background-color: #fbfcfa;\n  background-image:\n    linear-gradient(to right, rgba(104, 123, 109, 0.13) 1px, transparent 1px),\n    linear-gradient(to bottom, rgba(104, 123, 109, 0.13) 1px, transparent 1px);\n  background-size: calc(100% / 12) calc(100% / 6);\n  cursor: crosshair;\n  touch-action: none;\n  user-select: none;\n  outline: none;\n  transition: border-color 160ms ease, background-color 160ms ease;\n}\n\n.grid:focus-visible {\n  outline: 2px solid #71927b;\n  outline-offset: 3px;\n}\n\n.grid.bad {\n  border-color: #c77a7a;\n  background-color: #fffafa;\n  animation: aegis-shake 260ms ease-in-out;\n}\n\n.trace {\n  position: absolute;\n  inset: 0;\n  width: 100%;\n  height: 100%;\n  overflow: visible;\n  pointer-events: none;\n}\n\n.trace polyline {\n  fill: none;\n  stroke: #64856d;\n  stroke-width: 2.25;\n  stroke-linecap: round;\n  stroke-linejoin: round;\n  opacity: 0.9;\n  vector-effect: non-scaling-stroke;\n}\n\n.dot {\n  position: absolute;\n  z-index: 1;\n  display: grid;\n  place-items: center;\n  transform: translate(-50%, -50%);\n  pointer-events: none;\n  animation: aegis-dot-in 180ms ease-out both;\n}\n\n.start {\n  width: 27px;\n  height: 27px;\n  border: 2px solid #34463a;\n  border-radius: 50%;\n  background: #fff;\n  color: #34463a;\n  box-shadow: 0 1px 3px rgba(25, 35, 28, 0.12);\n  font-size: 10px;\n  font-weight: 700;\n}\n\n.target {\n  width: 25px;\n  height: 25px;\n  border: 1px solid #4d5d51;\n  border-radius: 50%;\n  background: #526b58;\n  color: #fff;\n  box-shadow: 0 1px 3px rgba(25, 35, 28, 0.14);\n  font-size: 10px;\n  font-weight: 700;\n  transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease, box-shadow 150ms ease;\n}\n\n.target.current {\n  border-color: #2e7046;\n  background: #2e7046;\n  box-shadow: 0 0 0 4px rgba(66, 129, 82, 0.15), 0 1px 4px rgba(25, 35, 28, 0.16);\n  transform: translate(-50%, -50%) scale(1.12);\n  animation: aegis-target-pulse 1.6s ease-in-out infinite;\n}\n\n.target.visited {\n  border-color: #9ab6a0;\n  background: #9ab6a0;\n  color: #fff;\n  box-shadow: none;\n  animation: none;\n}\n\n.decoy {\n  width: 7px;\n  height: 7px;\n  border: 1px solid #aeb8b0;\n  border-radius: 50%;\n  background: #cbd2cc;\n  box-shadow: 0 0 0 3px rgba(190, 200, 192, 0.12);\n}\n\n.key-cursor {\n  position: absolute;\n  z-index: 2;\n  display: none;\n  width: 10px;\n  height: 10px;\n  border: 2px solid #fff;\n  border-radius: 50%;\n  background: #25372a;\n  box-shadow: 0 0 0 1px #25372a, 0 1px 4px rgba(0, 0, 0, 0.2);\n  transform: translate(-50%, -50%);\n  pointer-events: none;\n}\n\n.help {\n  min-height: 18px;\n  margin: 9px 0 0;\n  color: #737c75;\n  font-size: 11px;\n  line-height: 1.45;\n}\n\n.retry {\n  display: none;\n  margin-top: 11px;\n  padding: 7px 12px;\n  border: 1px solid #cbd4cc;\n  border-radius: 4px;\n  background: #fff;\n  color: #34463a;\n  font: inherit;\n  font-size: 12px;\n  font-weight: 600;\n  cursor: pointer;\n  transition: background-color 140ms ease, border-color 140ms ease;\n}\n\n.retry:hover {\n  border-color: #9eafa1;\n  background: #f6f8f6;\n}\n\n.retry:focus-visible {\n  outline: 2px solid #71927b;\n  outline-offset: 2px;\n}\n\n.panel.failed .retry {\n  display: inline-block;\n}\n\n.panel.done .challenge {\n  display: none;\n}\n\n@keyframes aegis-spin {\n  to { transform: rotate(360deg); }\n}\n\n@keyframes aegis-reveal {\n  from { opacity: 0; transform: translateY(4px); }\n  to { opacity: 1; transform: translateY(0); }\n}\n\n@keyframes aegis-dot-in {\n  from { opacity: 0; scale: 0.75; }\n  to { opacity: 1; scale: 1; }\n}\n\n@keyframes aegis-target-pulse {\n  0%, 100% { box-shadow: 0 0 0 4px rgba(66, 129, 82, 0.12), 0 1px 4px rgba(25, 35, 28, 0.16); }\n  50% { box-shadow: 0 0 0 7px rgba(66, 129, 82, 0.06), 0 1px 4px rgba(25, 35, 28, 0.16); }\n}\n\n@keyframes aegis-shake {\n  0%, 100% { transform: translateX(0); }\n  25% { transform: translateX(-2px); }\n  75% { transform: translateX(2px); }\n}\n\n@media (max-width: 360px) {\n  .panel { padding: 14px; }\n  .grid { height: 174px; }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .indicator,\n  .target.current,\n  .panel.challenge-on .challenge,\n  .dot,\n  .grid.bad {\n    animation: none;\n  }\n\n  .indicator,\n  .indicator:after,\n  .target,\n  .grid,\n  .retry {\n    transition-duration: 1ms;\n    transition-delay: 0ms;\n  }\n}\n";

  const script = document.currentScript;

  function start() {
    let hosts = Array.from(
      document.querySelectorAll("[data-aegis]")
    );

    if (!hosts.length) {
      const host = document.createElement("div");

      host.setAttribute("data-aegis", "");

      if (
        script &&
        script.parentNode &&
        script.parentNode !== document.head
      ) {
        script.parentNode.insertBefore(
          host,
          script.nextSibling
        );
      } else {
        (document.body || document.documentElement)
          .appendChild(host);
      }

      hosts = [host];
    }

    hosts.forEach(mount);
  }

  window.Aegis = Object.freeze({
    version: VERSION,

    mount: (target) => mount(
      typeof target === "string"
        ? document.querySelector(target)
        : target
    )
  });

  if (document.body) {
    start();
  } else {
    document.addEventListener(
      "DOMContentLoaded",
      start,
      { once: true }
    );
  }
})();
