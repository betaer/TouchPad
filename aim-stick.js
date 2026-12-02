"use strict";

// Start at the current Mac pointer each time the mouse enters the hardware.
// Pressed pointers belong to the existing tap/drag gesture recognizer.
window.trackMouseHover = function trackMouseHover(surface, accepts, onMove) {
  let previous = null;
  const reset = () => { previous = null; };
  function track(event) {
    if (event.pointerType !== "mouse" || event.buttons || !accepts(event)) {
      reset();
      return;
    }
    const last = previous;
    previous = {x: event.clientX, y: event.clientY};
    if (!last || event.type === "pointerenter") return;
    const dx = previous.x - last.x, dy = previous.y - last.y;
    if (dx || dy) onMove(dx, dy, event);
  }
  surface.addEventListener("pointerenter", track);
  surface.addEventListener("pointermove", track);
  for (const type of ["pointerleave", "pointerdown", "pointercancel", "lostpointercapture"]) {
    surface.addEventListener(type, reset);
  }
  return reset;
};

window.createAimStick = function createAimStick({stick, pad, enabled, onAim, onHome}) {
  const travel = 15;
  let x = 0, y = 0;
  let pointer = null;
  let generation = 0;

  function drawThumb() {
    // A circle on the controller covers the entire rectangular display.
    const length = Math.hypot(x, y);
    const scale = length ? travel * Math.max(Math.abs(x), Math.abs(y)) / length : 0;
    stick.style.setProperty("--stick-x", (x * scale) + "px");
    stick.style.setProperty("--stick-y", (y * scale) + "px");
  }

  function set(nextX, nextY) {
    if (!enabled()) return;
    const previousX = x, previousY = y;
    x = Math.max(-1, Math.min(1, nextX));
    y = Math.max(-1, Math.min(1, nextY));
    drawThumb();
    onAim(x, y, previousX, previousY);
  }

  function reset() {
    x = 0;
    y = 0;
    drawThumb();
  }

  function sync() {
    if (!enabled()) return false;
    onAim(x, y, x, y);
    return true;
  }

  function cancel() {
    generation++;
    if (pointer !== null && stick.hasPointerCapture(pointer)) stick.releasePointerCapture(pointer);
    pointer = null;
  }

  function beginSwing(event) {
    if (!enabled() || pointer !== null) return;
    const startX = x, startY = y;
    const originX = event.clientX, originY = event.clientY;
    const width = pad.clientWidth, height = pad.clientHeight;
    const started = generation;
    return next => {
      if (started === generation) set(startX + 2 * (next.clientX - originX) / width,
        startY + 2 * (next.clientY - originY) / height);
    };
  }

  function aimAtPoint(event) {
    const rect = stick.getBoundingClientRect();
    const dx = event.clientX - rect.left - rect.width / 2;
    const dy = event.clientY - rect.top - rect.height / 2;
    const largest = Math.max(Math.abs(dx), Math.abs(dy));
    const scale = largest ? Math.min(1, Math.hypot(dx, dy) / travel) / largest : 0;
    set(dx * scale, dy * scale);
  }

  stick.addEventListener("pointerdown", event => {
    if (!enabled() || !event.isPrimary || event.button !== 0 || pad.dataset.touching === "true" || pointer !== null) return;
    pointer = event.pointerId;
    stick.setPointerCapture(pointer);
    aimAtPoint(event);
  });
  stick.addEventListener("pointermove", event => {
    if (event.pointerId === pointer) aimAtPoint(event);
  });
  function endPointer(event) {
    if (event.pointerId === pointer) pointer = null;
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) stick.addEventListener(type, endPointer);

  function handleKey(event) {
    if (!enabled()) return;
    const step = event.shiftKey ? .18 : .05;
    switch (event.key) {
      case "ArrowLeft": set(x - step, y); break;
      case "ArrowRight": set(x + step, y); break;
      case "ArrowUp": set(x, y - step); break;
      case "ArrowDown": set(x, y + step); break;
      case "Home":
        if (!onHome) return;
        onHome();
        break;
      default: return;
    }
    event.preventDefault();
  }
  stick.addEventListener("keydown", handleKey);
  pad.addEventListener("keydown", handleKey, {capture: true});

  return {set, reset, sync, beginSwing, cancel, active: () => pointer !== null};
};
