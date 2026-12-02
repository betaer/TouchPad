"use strict";

window.createAirControls = function createAirControls(actions) {
  const el = id => document.getElementById(id);
  const root = el("air-device");
  const pad = el("air-pad");
  const canvas = el("air-scene");
  const poster = el("air-photo");
  const ears = {left: true, right: true};
  const frontPose = {yaw: 0, pitch: 0, roll: 0};
  const inspectPose = {yaw: -12, pitch: 15, roll: 0};
  let pose = {...frontPose};
  let mode = "case", moving = false, open = false, worn = false;
  let neutral = {x: 0, y: 0}, aligning = false;
  let session, scene, loading, failed = false;
  const contacts = new Map();
  let twist = 0, twistFrame = 0, lastTwistTime = 0;
  const physicalReady = () => mode === "head" ? worn && (!ears.left || !ears.right)
    : !open && ears.left && ears.right;
  const inputReady = () => mode !== "inspect" && physicalReady();
  const setupStatus = () => mode === "inspect" ? "查看外观" : mode === "head" && !physicalReady() ? "等待佩戴" : "";
  const isRear = () => Math.cos(pose.yaw * Math.PI / 180) * Math.cos(pose.pitch * Math.PI / 180) < 0;
  const modeButtons = [...root.querySelectorAll("[data-air-mode]")];
  const earButtons = [...root.querySelectorAll("[data-ear]")];

  function setPose(next) {
    pose = {...pose, ...next};
    scene?.setPose({...pose, roll: pose.roll + (moving ? twist : 0)});
  }

  function canSteer() {
    return mode === "case" && session?.active && session.ready;
  }

  const aimStick = window.createAimStick({
    stick: el("air-stick"), pad, enabled: canSteer,
    onAim(x, y) {
      if (aligning) return;
      if (moving) setPose({
        yaw: Math.max(-65, Math.min(65, (x - neutral.x) * 60)),
        pitch: Math.max(-42, Math.min(42, (y - neutral.y) * 38))
      });
      actions.aim(x, y);
    }
  });

  function alignToCursor(keepPose = false) {
    const {x, y} = actions.readAim();
    if (moving && keepPose) neutral = {x: x - pose.yaw / 60, y: y - pose.pitch / 38};
    aligning = true;
    aimStick.set(x, y);
    aligning = false;
  }

  function onHardware(event) {
    if (mode !== "case") return true;
    if (scene && !failed) return scene.hitClosedCase(event.clientX, event.clientY);
    const rect = pad.getBoundingClientRect();
    return Math.abs((event.clientX - rect.left) / rect.width - .5) < .39 &&
      Math.abs((event.clientY - rect.top) / rect.height - .5) < .33;
  }

  const resetHover = window.trackMouseHover(pad,
    event => canSteer() && !aimStick.active() && pad.dataset.touching !== "true" && onHardware(event),
    (dx, dy) => {
      const {x, y} = actions.readAim();
      aimStick.set(x + 2 * dx / pad.clientWidth, y + 2 * dy / pad.clientHeight);
    });

  function stopMotion() {
    resetHover();
    for (const id of contacts.keys()) if (pad.hasPointerCapture(id)) pad.releasePointerCapture(id);
    contacts.clear();
    aimStick.cancel();
    stopTwist();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error(src));
      document.head.appendChild(script);
    });
  }

  function showFailure() {
    failed = true;
    poster.hidden = false;
    el("air-view-hint").textContent = "三维视图未能载入";
  }

  function ensureScene() {
    if (loading) { scene?.resize(); return; }
    loading = (async () => {
      await loadScript("assets/airpods-model.js");
      await loadScript("air-scene.js");
      scene = window.createAirScene(canvas, {onError: showFailure});
      scene.setLid(open);
      scene.setEar("left", ears.left);
      scene.setEar("right", ears.right);
      setPose(pose);
      await scene.ready;
      poster.hidden = true;
    })().catch(showFailure);
  }

  function setEar(side, inside) {
    ears[side] = inside;
    scene?.setEar(side, inside);
    if (ears.left && ears.right) worn = false;
  }

  function setLid(value, immediate = false) {
    open = value;
    scene?.setLid(open, immediate);
  }

  function stopTwist() {
    cancelAnimationFrame(twistFrame);
    twistFrame = 0;
    lastTwistTime = 0;
    if (twist) {
      twist = 0;
      el("air-twist").value = 0;
      setPose(pose);
    }
  }

  function activateRemote() {
    stopMotion();
    mode = "case";
    moving = false;
    setLid(false, true);
    setEar("left", true);
    setEar("right", true);
    setPose(frontPose);
    el("air-options").open = false;
  }

  function render(next) {
    const wasSteering = canSteer();
    session = next;
    const toggle = el("air-toggle-remote");
    toggle.hidden = !session.active || mode !== "case";
    toggle.disabled = !session.ready && !moving;
    toggle.setAttribute("aria-pressed", moving);
    toggle.querySelector("span").textContent = moving ? "返回固定姿势" : "开启遥控";
    el("air-steering").hidden = !moving || !canSteer();
    if (!session.active) { stopMotion(); return; }
    ensureScene();
    const inspect = mode === "inspect";
    const head = mode === "head";
    const prepared = physicalReady();
    const connected = session.owner === "air";
    const paused = connected && session.paused;
    if (!session.ready || session.held) stopTwist();
    root.dataset.airMode = mode;
    root.dataset.poseMode = inspect ? "inspect" : moving ? "motion" : "fixed";
    for (const button of modeButtons) button.setAttribute("aria-pressed", button.dataset.airMode === mode);
    pad.dataset.usage = inspect ? "inspect" : "remote";
    pad.setAttribute("aria-disabled", !inspect && !session.ready);
    pad.setAttribute("aria-label", inspect ? "旋转 AirPods Pro 3 三维模型" : head ? "AirPods 头部遥控" : "AirPods 充电盒遥控");
    pad.setAttribute("aria-describedby", inspect || session.ready ? "air-view-hint" : "case-state");
    const orbitHint = matchMedia("(pointer: coarse)").matches ? "拖动旋转 · 双指扭转" : "拖动旋转 · 按住 Shift 拖动可倾转";
    const touch = matchMedia("(pointer: coarse)").matches;
    const hint = inspect ? orbitHint : !session.ready ? "" : head ? "拖动转头，点头选取"
      : moving ? (touch ? "滑动盒面或拨动摇杆" : "移动鼠标或拨动摇杆")
      : touch ? "滑动盒面以控制 Mac 指针" : "在盒面移动鼠标以控制 Mac 指针";
    el("air-view-hint").textContent = failed ? "三维视图未能载入" : hint;
    el("air-inspector").hidden = !inspect;
    el("air-remote").hidden = inspect && connected && !paused;
    el("lid").textContent = open ? "合盖" : "开盖";
    el("lid").setAttribute("aria-pressed", open);
    for (const button of earButtons) {
      const left = button.dataset.ear === "left";
      const side = left ? "左耳" : "右耳";
      const inside = ears[button.dataset.ear];
      button.setAttribute("aria-pressed", inside);
      button.setAttribute("aria-label", inside ? "取出" + side : "放回" + side);
      button.title = button.getAttribute("aria-label");
      button.querySelector("span").textContent = inside ? "盒内" : "盒外";
    }
    const wear = el("wear-earbuds");
    wear.hidden = !head || !connected || !session.listening || paused || prepared;
    wear.textContent = ears.left && ears.right ? "取出并佩戴" : "佩戴耳机";
    const pair = el("pair-case");
    pair.hidden = connected || !session.listening || !!session.pending;
    pair.textContent = session.disconnected === "air" ? "重新连接" : "连接 Mac";
    const setupNote = setupStatus();
    el("case-state").textContent = !session.listening ? "请在 Mac 打开「接受连接」"
      : session.pending === "air" ? "等待确认连接"
      : paused ? "控制已暂停"
      : connected ? (setupNote ? "已连接 · " + setupNote : "已连接 Mac OS")
      : session.disconnected === "air" ? "与 Mac 的连接已断开" : "尚未连接 Mac";
    el("air-commands").hidden = inspect || !prepared || !connected || !session.listening;
    el("air-tap").textContent = head ? "点头点按" : "正面轻敲";
    el("air-secondary").textContent = head ? "辅助点按" : "背面轻敲";
    el("air-grab").textContent = head ? (paused ? "摇头恢复" : "摇头暂停") : session.held ? "轻敲放下" : "三敲拾取";
    el("air-grab").setAttribute("aria-pressed", head ? paused : session.held);
    el("air-twist-row").hidden = head;
    el("air-twist").disabled = !session.ready || session.held;
    for (const id of ["air-tap", "air-secondary"]) el(id).disabled = !session.ready;
    el("air-grab").disabled = !session.ready && !(head && paused);
    if (canSteer() && !wasSteering) alignToCursor();
  }

  for (const button of modeButtons) button.onclick = () => {
    el("air-options").open = false;
    if (mode === button.dataset.airMode) return;
    actions.abort();
    mode = button.dataset.airMode;
    if (mode === "case") activateRemote();
    else {
      moving = false;
      setPose(mode === "inspect" ? inspectPose : frontPose);
    }
    actions.refresh();
  };
  el("air-toggle-remote").onclick = () => {
    if (!session.active || mode !== "case" || (!session.ready && !moving)) return;
    actions.abort();
    moving = !moving;
    neutral = actions.readAim();
    setPose(frontPose);
    actions.refresh();
  };
  for (const button of earButtons) button.onclick = () => {
    actions.abort();
    setEar(button.dataset.ear, !ears[button.dataset.ear]);
    actions.refresh();
  };
  el("lid").onclick = () => { actions.abort(); setLid(!open); actions.refresh(); };
  el("flip").onclick = () => setPose({yaw: pose.yaw + 180, pitch: -pose.pitch});
  el("air-roll").onclick = () => setPose({roll: pose.roll + 90});
  el("air-reset").onclick = () => setPose(inspectPose);
  el("wear-earbuds").onclick = () => {
    if (mode !== "head") return;
    actions.abort();
    if (ears.left && ears.right) { setEar("left", false); setEar("right", false); }
    worn = true;
    actions.refresh();
  };
  el("pair-case").onclick = actions.request;
  el("air-tap").onclick = () => { if (session.ready) mode === "head" ? actions.left() : actions.tap(false); };
  el("air-secondary").onclick = () => { if (session.ready) actions.right(); };
  el("air-grab").onclick = () => {
    if (mode === "head" && session.owner === "air" && session.listening && physicalReady()) actions.pause();
    else if (session.ready) actions.drag();
  };

  function tick(now) {
    twistFrame = 0;
    if (!session.ready || mode !== "case" || Math.abs(twist) < 20 || session.held) return;
    if (lastTwistTime) actions.scroll(twist * Math.min(48, now - lastTwistTime) / 65);
    lastTwistTime = now;
    twistFrame = requestAnimationFrame(tick);
  }
  const slider = el("air-twist");
  slider.oninput = () => {
    if (!session.ready || session.held) return;
    twist = Number(slider.value);
    setPose(pose);
    if (Math.abs(twist) < 20) { lastTwistTime = 0; return; }
    if (!twistFrame) twistFrame = requestAnimationFrame(tick);
  };
  for (const event of ["pointerup", "pointercancel", "keyup", "blur", "lostpointercapture"]) slider.addEventListener(event, stopTwist);
  slider.addEventListener("pointerdown", e => slider.setPointerCapture(e.pointerId));

  function orbit(event) {
    const previous = contacts.get(event.pointerId);
    if (!previous) return;
    const next = {x:event.clientX, y:event.clientY};
    const other = [...contacts].find(([id]) => id !== event.pointerId)?.[1];
    contacts.set(event.pointerId, next);
    if (other) {
      const angle = p => Math.atan2(p.y - other.y, p.x - other.x);
      setPose({roll: pose.roll + (angle(next) - angle(previous)) * 180 / Math.PI});
    } else if (event.shiftKey) {
      setPose({roll: pose.roll + (next.x - previous.x) * .8});
    } else {
      setPose({yaw: pose.yaw + (next.x - previous.x) * .7, pitch: pose.pitch + (next.y - previous.y) * .7});
    }
  }
  pad.addEventListener("pointerdown", e => {
    if (mode !== "inspect" || e.button !== 0) return;
    pad.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId, {x:e.clientX, y:e.clientY});
  });
  pad.addEventListener("pointermove", orbit);
  for (const event of ["pointerup","pointercancel","lostpointercapture"]) pad.addEventListener(event, e => contacts.delete(e.pointerId));
  pad.addEventListener("keydown", e => {
    if (mode !== "inspect") return;
    const step = e.shiftKey ? 30 : 10;
    if (e.key === "Home") setPose(inspectPose);
    else if (e.key === "ArrowLeft") setPose({yaw:pose.yaw - step});
    else if (e.key === "ArrowRight") setPose({yaw:pose.yaw + step});
    else if (e.key === "ArrowUp") setPose({pitch:pose.pitch - step});
    else if (e.key === "ArrowDown") setPose({pitch:pose.pitch + step});
    else return;
    e.preventDefault();
  });

  return {render, activateRemote, inputReady, isRear, isHead: () => mode === "head", onHardware,
    stickActive: aimStick.active, beginSwing(event) {
      if (!canSteer()) return;
      alignToCursor();
      return aimStick.beginSwing(event);
    }, stopMotion, syncAim({preserveCursor = false} = {}) {
      if (preserveCursor && canSteer()) {
        alignToCursor(true);
        return false;
      }
      return aimStick.sync();
    }, setupStatus};
};
