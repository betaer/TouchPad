(() => {
  "use strict";

  const find = (id) => document.getElementById(id);
  const mobileKeys = ["phone", "ipad"];
  // Both clients use the same controls. Give each its own DOM IDs, drafts and connection.
  const tablet = find("phone-device").cloneNode(true);
  tablet.classList.add("ipad");
  tablet.hidden = true;
  for (const element of [tablet, ...tablet.querySelectorAll("*")]) {
    for (const name of ["id", "for", "aria-controls", "aria-label", "data-connection", "data-dismiss", "data-request"]) {
      if (element.hasAttribute(name)) element.setAttribute(name, element.getAttribute(name).replace(/^phone/, "ipad").replace(/iPhone/g, "iPad"));
    }
  }
  find("phone-device").after(tablet);
  const tabs = [...document.querySelectorAll(".tab")];
  const targets = [...document.querySelectorAll(".target")];
  const screen = find("screen");
  const pointerSpeed = {touch: 1, aim: 1};
  const sources = {
    phone: {name: "iPhone", device: find("phone-device"), pad: find("phone-pad"), holdMs: 410, mode: "touch"},
    ipad: {name: "iPad", device: tablet, pad: find("ipad-pad"), holdMs: 410, mode: "touch"},
    watch: {name: "Apple Watch", device: find("watch-device"), pad: find("watch-pad"), holdMs: 350, mode: "aim"},
    air: {name: "AirPods Pro 3", device: find("air-device"), pad: find("air-pad")}
  };
  const documentTexts = {
    note: "本周确定发布范围。\n周三确认页面和输入流程，周五复查交付。",
    file: "检查安装与首次连接。\n核对断开、暂停和设备接管。\n完成后将清单移入归档。",
    reference: "确认首版支持触控板和体感输入。\n下次讨论配对提示、异常恢复及无障碍操作。",
    "gestures-file": "iPhone 与 iPad\n单指滑动移动指针，轻点选取。\n在触控板上双指上下滑动，或单指拖动侧边滚动条，即可滚动 Mac 内容。\n原地按住，再移动可拖移文件。松手放下。\n\nApple Watch\n转动数码表冠滚动 Mac 内容，也可以在「滚动页面」里点按上下箭头。\n双指互点触发一次点按。"
  };
  const player = find("remote-audio");
  let playbackError = "";
  const state = {
    source: "phone", owner: "phone", pending: null, listening: true, paused: false,
    paired: new Set(["phone"]), disconnected: null, sheet: null, held: false, dragOrigin: null,
    desktopPoint: {x: 0, y: 0}, selection: null, contextTarget: null, folder: null, archived: new Set()
  };
  let airPanel;
  let gesture = null;
  let railDrag = null;
  let hovered = null;
  let caseTaps = null;
  let lastClick = null;
  let watchClickTimer = null;
  const selectedSource = () => sources[state.source];
  const enabled = () => !state.pending && state.listening && !state.paused && state.owner === state.source &&
    (state.source !== "air" || airPanel.inputReady());
  const point = state.desktopPoint;
  const announce = (message) => { find("announcement").textContent = message; };
  const wrist = {moving: false, yaw: 0, pitch: 0, zeroYaw: 0, zeroPitch: 0};
  const watchCanvas = find("watch-model");
  let watchScene;
  const radians = Math.PI / 180;
  const wristTravel = 50;
  const wristStick = window.createAimStick({
    stick: find("watch-stick"), pad: sources.watch.pad, enabled: canAimWatch,
    onAim: aimWatch, onHome: centerWrist
  });

  function canControlWatch() {
    return state.source === "watch" && !state.sheet && enabled();
  }

  function canAimWatch() {
    return sources.watch.mode === "aim" && canControlWatch();
  }

  function wristDistance() {
    // WatchPointer's default horizontal reach is 25 degrees from centre.
    return screen.clientWidth / (2 * Math.tan(25 * radians / pointerSpeed.aim));
  }

  function drawWrist() {
    const watch = sources.watch;
    if (watch.device.hidden) return;
    watchScene ??= window.createWatchScene(watchCanvas);
    const moving = wrist.moving && watchCanvas.dataset.renderer !== "unavailable";
    const yaw = moving ? Math.max(-58, Math.min(58, 1.5 * wrist.yaw)) : 0;
    const pitch = moving ? 36 * Math.tanh(wrist.pitch / -36) : 0;
    const cosY = Math.cos(yaw * radians), sinY = Math.sin(yaw * radians);
    const cosX = Math.cos(pitch * radians), sinX = Math.sin(pitch * radians);
    const style = watch.device.style;
    style.setProperty("--wrist-yaw", yaw + "deg");
    style.setProperty("--wrist-pitch", pitch + "deg");
    // Orthographic projection of the HTML glass plane, about the same pivot as the mesh.
    // Container units keep this transform in register when the page or the card resizes.
    const glassX = 48 * sinY, glassY = -48 * sinX * cosY;
    style.setProperty("--glass-projection", `translate(${glassX}cqw, ${glassY}cqw) matrix(${cosY}, ${sinX * sinY}, 0, ${cosX}, 0, 0)`);
    // The outer crown face sits behind the glass, so it has its own projected hit target.
    style.setProperty("--crown-x", (49.5 * cosY + 36.4 * sinY) + "cqw");
    style.setProperty("--crown-y", (-14.5 * cosX + sinX * (49.5 * sinY - 36.4 * cosY)) + "cqw");
    style.setProperty("--crown-width", (9 + 10 * Math.abs(sinY)) + "%");
    watchScene.setPose(yaw, pitch);
  }

  function aimWatch(x, y) {
    const yaw = x * wristTravel, pitch = y * wristTravel;
    wrist.yaw = wrist.zeroYaw + yaw;
    wrist.pitch = wrist.zeroPitch + pitch;
    drawWrist();
    const d = wristDistance();
    move(screen.clientWidth / 2 + d * Math.tan(yaw * radians),
      screen.clientHeight / 2 + d * Math.tan(pitch * radians) / Math.cos(yaw * radians));
  }

  // Keep the cursor on its current target when the watch takes over from another input.
  function alignWristToCursor() {
    if (!canAimWatch()) return;
    const d = wristDistance();
    const yaw = Math.atan2(point.x - screen.clientWidth / 2, d);
    const pitch = Math.atan2((point.y - screen.clientHeight / 2) * Math.cos(yaw), d);
    wrist.zeroYaw = wrist.yaw - yaw / radians;
    wrist.zeroPitch = wrist.pitch - pitch / radians;
    wristStick.set(yaw / (radians * wristTravel), pitch / (radians * wristTravel));
  }

  function centerWrist() {
    wrist.zeroYaw = wrist.yaw;
    wrist.zeroPitch = wrist.pitch;
    wristStick.reset();
    recenter();
  }

  function resetWristPose(moving = false) {
    Object.assign(wrist, {moving, yaw: 0, pitch: 0, zeroYaw: 0, zeroPitch: 0});
    wristStick.reset();
  }

  function moveWatchPointer(dx, dy) {
    const watch = sources.watch;
    const scale = 2 * wristTravel / watch.device.clientWidth;
    if (canAimWatch()) {
      wristStick.set((wrist.yaw - wrist.zeroYaw + dx * scale) / wristTravel,
        (wrist.pitch - wrist.zeroPitch + dy * scale) / wristTravel);
      return;
    }
    if (wrist.moving) {
      // Touchpad mode keeps its relative cursor gain, even while the model tilts.
      wrist.yaw = Math.max(-wristTravel, Math.min(wristTravel, wrist.yaw + dx * scale));
      wrist.pitch = Math.max(-wristTravel, Math.min(wristTravel, wrist.pitch + dy * scale));
      drawWrist();
    }
    moveRelative(dx, dy, watch);
  }

  function connectionState(key) {
    if (!state.listening) return {tone: "off", label: "接收已关闭", heading: "连接", action: false};
    if (state.pending === key) return {tone: "wait", label: "等待 Mac 批准", heading: "连接请求", action: false};
    if (state.owner === key) {
      return state.paused
        ? {tone: "wait", label: "控制已暂停", heading: "连接详情", action: false}
        : {tone: "active", label: "已连接", heading: "连接详情", action: false};
    }
    if (state.disconnected === key) return {tone: "off", label: "已断开 · 请求连接", heading: "连接", action: true};
    if (state.paired.has(key)) return {tone: "wait", label: state.owner ? "请求接管" : "请求连接", heading: "连接", action: true};
    return {tone: "", label: "可连接", heading: "附近的 Mac", action: true};
  }

  function render() {
    const ready = enabled();
    tabs.forEach((tab) => {
      const active = tab.dataset.source === state.source;
      tab.setAttribute("aria-selected", active);
      tab.tabIndex = active ? 0 : -1;
      tab.disabled = !!state.pending;
    });
    find("controller").setAttribute("aria-labelledby", "tab-" + state.source);
    Object.entries(sources).forEach(([key, source]) => {
      const active = key === state.source;
      source.device.hidden = !active;
      source.pad.setAttribute("aria-disabled", !active || !ready);
      source.pad.dataset.held = active && state.held;
      if (source.mode) source.pad.dataset.mode = source.mode;
      source.device.querySelectorAll("button[data-mode]").forEach((button) => {
        button.setAttribute("aria-pressed", button.dataset.mode === source.mode);
        button.disabled = !!state.pending;
      });
      source.device.querySelectorAll("[data-action]").forEach((button) => {
        button.disabled = !active || !ready;
      });
      if (key === "air") return;
      const connection = connectionState(key);
      const link = source.device.querySelector("[data-connection]");
      link.querySelector(".indicator").dataset.tone = connection.tone;
      link.setAttribute("aria-label", "连接：" + connection.label);
      link.setAttribute("aria-expanded", state.sheet === key);
      link.title = connection.label;
      const sheet = find(key + "-sheet");
      sheet.hidden = state.sheet !== key;
      sheet.querySelector("[data-sheet-title]").textContent = connection.heading;
      sheet.querySelector("[data-sheet-note]").textContent = connection.label;
      sheet.querySelector("[data-request]").disabled = !connection.action || !!state.pending;
    });
    for (const key of mobileKeys) {
      const mobile = sources[key];
      const notice = !state.listening ? "接收已关闭" : state.pending === key ? "等待批准"
        : state.owner === key && state.paused ? "已暂停"
        : state.disconnected === key && state.owner !== key ? "已断开" : "";
      mobile.pad.setAttribute("aria-label", mobile.name + (mobile.mode === "touch" ? " 触控板" : " 体感"));
      mobile.pad.title = mobile.mode === "touch" ? "单指移动指针，双指上下滑动可滚动 Mac 页面" : "移动指针";
      mobile.device.querySelector('[data-action="center"]').hidden = mobile.mode !== "aim";
      find(key + "-link-notice").textContent = notice;
      find(key + "-link-notice").hidden = !notice;
      renderDrawer(key, state.source === key && ready);
    }
    find("watch-hardware").hidden = state.source !== "watch";
    renderWatchGesture();
    const watch = sources.watch;
    const watchReady = state.source === "watch" && ready;
    if (!watchReady && state.sheet === "watch-scroll") state.sheet = null;
    const scrollToolsOpen = state.sheet === "watch-scroll";
    const steering = wrist.moving && canAimWatch();
    watch.device.dataset.ready = canControlWatch();
    drawWrist();
    const poseToggle = find("watch-pose-toggle");
    poseToggle.hidden = watch.device.hidden || watchCanvas.dataset.renderer === "unavailable";
    poseToggle.disabled = !watchReady && !wrist.moving;
    poseToggle.setAttribute("aria-pressed", wrist.moving);
    poseToggle.querySelector("span").textContent = wrist.moving ? "返回固定姿势" : "开启遥控";
    poseToggle.title = wrist.moving ? "将表盘转回正面，可继续移动指针" : "让手表随指针方向转动";
    find("watch-steering").hidden = !steering;
    find("watch-calibrate").hidden = !steering;
    watch.pad.setAttribute("aria-label", (watch.mode === "aim" ? "腕部瞄准" : "手表触控板") + "，轻点选取，长按拖移");
    const watchNotice = !state.listening ? "接收已关闭" : state.pending === "watch" ? "等待批准" :
      state.owner === "watch" && state.paused ? "已暂停" : state.disconnected === "watch" ? "已断开" : "";
    find("watch-link-label").textContent = watchNotice;
    find("watch-link-label").hidden = !watchNotice;
    find("watch-pad-hint").textContent = watch.pad.dataset.held === "true" ? "松手放下" : "轻点选取 · 长按拖移";
    find("watch-scroll-toggle").disabled = !watchReady;
    find("watch-scroll-toggle").setAttribute("aria-expanded", scrollToolsOpen);
    find("watch-scroll-tools").hidden = !scrollToolsOpen;
    watch.pad.inert = scrollToolsOpen || state.sheet === "watch";
    watch.device.querySelector(".watch-actions").inert = scrollToolsOpen;
    watch.device.querySelector(".watch-modes").inert = scrollToolsOpen;
    find("crown").disabled = !watchReady;

    airPanel.render({active: state.source === "air", ready, owner: state.owner, paused: state.paused,
      listening: state.listening, pending: state.pending, disconnected: state.disconnected,
      held: state.held});

    const owner = state.owner && sources[state.owner].name;
    const casePreparing = state.owner === "air" && airPanel.setupStatus();
    find("receiver-dot").dataset.tone = !state.listening ? "off" : state.paused || state.pending || casePreparing ? "wait" : owner ? "active" : "";
    find("receiver-status").textContent = !state.listening ? "接收已关闭"
      : state.pending ? "等待批准 · " + sources[state.pending].name
      : owner ? owner + (state.paused ? " · 已暂停" : " · 已连接" + (casePreparing ? " · " + casePreparing : "")) : "等待连接";
    find("receiver-air").hidden = state.source !== "air" || state.owner === "air" || state.pending === "air";
    find("receiver-air-state").textContent = !state.listening ? "接收已关闭" : state.disconnected === "air" ? "已断开" : "未连接";
    find("receiver-air-connect").hidden = !state.listening || !!state.pending;
    find("listening").setAttribute("aria-checked", state.listening);
    syncPointerSpeed();
    find("pause").textContent = state.paused ? "恢复控制" : "暂停控制";
    find("pause").disabled = !state.owner;
    find("disconnect").disabled = !state.owner;
    find("cursor").dataset.down = state.held;
  }

  function coordinates(element) {
    const rect = element.getBoundingClientRect();
    const origin = screen.getBoundingClientRect();
    return {x: rect.left - origin.left - screen.clientLeft, y: rect.top - origin.top - screen.clientTop,
      width: rect.width, height: rect.height};
  }

  function containsPoint(element, at) {
    if (!element || element.hidden) return false;
    const rect = coordinates(element);
    return at.x >= rect.x && at.x < rect.x + rect.width && at.y >= rect.y && at.y < rect.y + rect.height;
  }

  const hit = element => containsPoint(element, point);

  function targetAtCursor() {
    const context = find("context");
    if (hit(context)) return [...context.querySelectorAll("button")].find(hit);
    const receiver = find("receiver-menu");
    if (hit(receiver)) return [...receiver.querySelectorAll("button, input")].find(hit);
    if (hit(find("music-window"))) return [...find("music-window").querySelectorAll("button,input")].find(hit);
    const doc = find("document");
    if (hit(doc)) return [...doc.querySelectorAll("button,textarea")].find(hit);
    for (const id of ["receiver-menu-button", "folder-up", "root-path"]) {
      if (hit(find(id))) return find(id);
    }
    return hit(find("scroll-well")) ? targets.find(hit) : null;
  }

  function move(x, y) {
    point.x = Math.max(4, Math.min(screen.clientWidth - 20, x));
    point.y = Math.max(4, Math.min(screen.clientHeight - 23, y));
    for (const [id, offsetX, offsetY] of [["cursor", 0, 0], ["drag-ghost", 17, 13]]) {
      find(id).style.left = Math.min(screen.clientWidth - (offsetX ? 74 : 0), point.x + offsetX) + "px";
      find(id).style.top = Math.min(screen.clientHeight - (offsetY ? 21 : 0), point.y + offsetY) + "px";
    }
    if (hovered) {
      delete hovered.dataset.underCursor;
      delete hovered.dataset.drop;
    }
    hovered = targetAtCursor();
    if (hovered) {
      hovered.dataset.underCursor = "true";
      if (hovered.id === "drop" && state.dragOrigin?.dataset.kind === "document") hovered.dataset.drop = "true";
    }
  }

  function recenter() {
    const center = {x: screen.clientWidth / 2, y: screen.clientHeight / 2};
    if (containsPoint(find("receiver-menu"), center)) receiverMenu(false);
    move(center.x, center.y);
  }

  function speedMode(source) {
    return source.mode === "touch" ? "touch" : "aim";
  }

  function syncPointerSpeed() {
    const mode = speedMode(sources[state.owner] || selectedSource());
    find("pointer-speed-label").textContent = mode === "touch" ? "触控板速度" : "体感速度";
    find("pointer-speed").value = pointerSpeed[mode];
    find("pointer-speed-value").value = pointerSpeed[mode].toFixed(1) + "×";
  }

  function moveRelative(dx, dy, source = selectedSource()) {
    const mode = speedMode(source);
    const gain = (mode === "touch" ? 1.6 : 2) * pointerSpeed[mode];
    move(point.x + dx * gain, point.y + dy * gain);
  }

  function renderDrawer(key, ready) {
    const ui = sources[key].device;
    const drawer = find(key + "-tools");
    const sheetKey = key + "-tools";
    if (!ready && state.sheet === sheetKey) state.sheet = null;
    const open = state.sheet === sheetKey;
    drawer.hidden = !open;
    ui.querySelector(".tools-scrim").hidden = !open;
    const trigger = ui.querySelector("[data-tools-trigger]");
    trigger.disabled = !ready;
    trigger.setAttribute("aria-expanded", open);
    ui.querySelector(".phone-actions").inert = open;
    ui.querySelector(".phone-link").inert = open;
    ui.querySelector(".scroll-rail").inert = !ready || open || state.sheet === key;
    sources[key].pad.inert = open;
  }

  function showToolPage(drawer, name) {
    for (const button of drawer.querySelectorAll("[data-tool-page]")) {
      button.setAttribute("aria-pressed", button.dataset.toolPage === name);
    }
    for (const panel of drawer.querySelectorAll("[data-tool-pane]")) panel.hidden = panel.dataset.toolPane !== name;
  }

  function closeDrawer(key) {
    if (state.sheet !== key + "-tools") return;
    state.sheet = null;
    render();
    sources[key].device.querySelector("[data-tools-trigger]").focus({preventScroll: true});
  }

  function closeRemoteApp() {
    find("music-window").hidden = true;
    find("document").hidden = true;
    find("desktop-app-name").textContent = "访达";
  }

  function openEditor(id, title) {
    closeRemoteApp();
    const editor = find("document-body");
    editor.dataset.documentId = id;
    editor.value = documentTexts[id] ?? "";
    editor.setSelectionRange(editor.value.length, editor.value.length);
    find("document-title").textContent = title;
    find("desktop-app-name").textContent = "文本编辑";
    find("document").hidden = false;
    move(point.x, point.y);
  }

  function editText(action, value) {
    if (find("document").hidden) openEditor("untitled", "未命名文稿");
    const editor = find("document-body");
    if (action === "all") {
      editor.setSelectionRange(0, editor.value.length);
      return;
    }
    let start = editor.selectionStart;
    const end = editor.selectionEnd;
    if (action === "delete" && start === end && start > 0) {
      const prefix = editor.value.slice(0, start);
      if (typeof Intl.Segmenter === "function") {
        start = new Intl.Segmenter().segment(prefix).containing(start - 1).index;
      } else {
        start -= Array.from(prefix).pop().length;
      }
    }
    editor.setRangeText(value, start, end, "end");
    documentTexts[editor.dataset.documentId] = editor.value;
  }

  function openMusic() {
    closeRemoteApp();
    find("music-window").hidden = false;
    find("desktop-app-name").textContent = "音乐";
    move(point.x, point.y);
  }

  function syncMedia() {
    const playing = !player.paused && !player.ended;
    const volume = Math.round(player.volume * 100);
    for (const button of document.querySelectorAll("[data-media-play]")) {
      button.textContent = playing ? "Ⅱ" : "▶";
      button.setAttribute("aria-label", playing ? "暂停" : "播放");
    }
    for (const label of document.querySelectorAll("[data-play-status]")) label.textContent = playbackError || (playing ? "正在播放" : "已暂停");
    for (const slider of document.querySelectorAll("[data-volume]")) slider.value = volume;
    for (const output of document.querySelectorAll("[data-volume-value]")) output.textContent = volume + "%";
  }

  function launchRemoteApp(name) {
    if (name === "music") openMusic();
    else if (name === "editor") openEditor("untitled", "未命名文稿");
    else {
      closeRemoteApp();
      openFolder(null);
    }
  }

  function wireScrollRail(rail) {
    let suppressClick = false;
    rail.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || gesture || railDrag || rail.inert) return;
      suppressClick = false;
      railDrag = {id: event.pointerId, y: event.clientY};
      const target = event.target.closest("button") || rail;
      target.setPointerCapture(event.pointerId);
    };
    rail.onpointermove = event => {
      if (event.pointerId !== railDrag?.id || rail.inert) return;
      const dy = event.clientY - railDrag.y;
      if (!suppressClick && Math.abs(dy) < 4) return;
      suppressClick = true;
      railDrag.y = event.clientY;
      scroll(-dy * 2);
    };
    const endDrag = event => {
      if (event.pointerId === railDrag?.id) railDrag = null;
    };
    rail.onpointerup = rail.onpointercancel = rail.onlostpointercapture = endDrag;
    rail.addEventListener("click", event => {
      if (event.detail && (suppressClick || gesture)) event.stopPropagation();
    }, true);
  }

  function wireMobileTools() {
    for (const key of mobileKeys) {
      const ui = sources[key].device;
      wireScrollRail(ui.querySelector(".scroll-rail"));
      const drawer = find(key + "-tools");
      const draft = find(key + "-text");
      const send = drawer.querySelector('[data-key="send"]');
      const trigger = ui.querySelector("[data-tools-trigger]");
      const open = () => {
        if (!enabled() || state.source !== key) return;
        abortInput();
        closeMenu();
        state.sheet = key + "-tools";
        render();
        drawer.querySelector('[data-tool-page][aria-pressed="true"]').focus({preventScroll: true});
      };
      trigger.onclick = open;
      let startY = null;
      const handle = drawer.querySelector(".drawer-handle");
      handle.onpointerdown = event => { startY = event.clientY; handle.setPointerCapture(event.pointerId); };
      handle.onpointerup = event => {
        if (startY !== null && event.clientY - startY > 20) closeDrawer(key);
        startY = null;
      };
      handle.onpointercancel = () => { startY = null; };
      for (const button of ui.querySelectorAll("[data-tools-dismiss]")) button.onclick = () => closeDrawer(key);
      for (const button of drawer.querySelectorAll("[data-tool-page]")) button.onclick = () => showToolPage(drawer, button.dataset.toolPage);
      for (const button of drawer.querySelectorAll("[data-key]")) button.onclick = () => {
        if (!enabled() || state.source !== key) return;
        const command = button.dataset.key;
        if (command === "send" && !draft.value.length) return;
        editText(command, command === "send" ? draft.value : "");
        if (command === "send") {
          draft.value = "";
          send.disabled = true;
        }
      };
      send.disabled = true;
      draft.oninput = () => { send.disabled = !draft.value.length; };
      draft.onkeydown = event => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          send.click();
        }
      };
      for (const button of drawer.querySelectorAll("[data-app-open]")) button.onclick = () => {
        if (!enabled() || state.source !== key) return;
        closeDrawer(key);
        launchRemoteApp(button.dataset.appOpen);
      };
    }
    find("document-body").oninput = event => {
      documentTexts[event.target.dataset.documentId] = event.target.value;
    };
    find("close-music").onclick = closeRemoteApp;
    for (const button of document.querySelectorAll("[data-media-play]")) button.onclick = async () => {
      const device = button.closest(".phone");
      if (device && (!enabled() || device !== selectedSource().device)) return;
      if (device) openMusic();
      playbackError = "";
      if (player.paused) {
        try { await player.play(); }
        catch { playbackError = "无法播放音频"; }
      } else player.pause();
      syncMedia();
    };
    for (const slider of document.querySelectorAll("[data-volume]")) slider.oninput = () => {
      const device = slider.closest(".phone");
      if (device && (!enabled() || device !== selectedSource().device)) return;
      if (device) openMusic();
      player.volume = Number(slider.value) / 100;
      syncMedia();
    };
    for (const event of ["play", "pause", "volumechange", "ended"]) player.addEventListener(event, syncMedia);
    player.volume = .35;
    syncMedia();
  }

  function syncFiles() {
    for (const item of targets) {
      const archived = state.archived.has(item.id);
      item.hidden = state.folder === "drop" ? !archived : state.folder === "resources" || archived;
      item.dataset.active = state.selection === item && !item.hidden;
    }
    const folderName = state.folder ? find(state.folder).dataset.label : "项目文件";
    find("folder-title").textContent = folderName;
    find("folder-path").textContent = folderName;
    find("folder-up").hidden = !state.folder;
    find("archive-count").textContent = state.archived.size ? state.archived.size + " 个项目" : "空文件夹";
    const count = targets.filter((item) => !item.hidden).length;
    find("selected").textContent = state.selection && !state.selection.hidden ? "已选择「" + state.selection.dataset.label + "」" : count + " 个项目";
  }

  function select(target) {
    state.selection = target;
    syncFiles();
  }

  function openFolder(target) {
    state.folder = target;
    state.selection = null;
    closeRemoteApp();
    find("scroll-well").scrollTop = 0;
    syncFiles();
    move(point.x, point.y);
  }

  function openItem(target) {
    if (!target) return;
    if (target.dataset.kind === "folder") {
      openFolder(target.id);
      return;
    }
    openEditor(target.id, target.dataset.label);
  }

  function archive(target) {
    if (!target || target.dataset.kind !== "document" || state.archived.has(target.id)) return;
    state.archived.add(target.id);
    if (state.selection === target) state.selection = null;
    syncFiles();
    announce("已将「" + target.dataset.label + "」移到归档");
  }

  function closeMenu() {
    find("context").hidden = true;
    state.contextTarget = null;
    move(point.x, point.y);
  }

  function pulseSpotlight() {
    const cursor = find("cursor");
    if (!cursor.classList.contains("spotlit") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    cursor.animate([{boxShadow: "0 0 0 2px #f16a5299"}, {boxShadow: "0 0 0 19px #f16a5200"}],
      {duration: 330, easing: "ease-out"});
  }

  function leftClick() {
    if (!enabled() || state.held) return;
    pulseSpotlight();
    const target = targetAtCursor();
    if (target?.matches('input[type="range"]')) {
      const rect = coordinates(target);
      const fraction = Math.max(0, Math.min(1, (point.x - rect.x) / rect.width));
      const step = Number(target.step) || 1;
      target.value = Number(target.min) + Math.round(fraction * (target.max - target.min) / step) * step;
      target.dispatchEvent(new Event("input"));
      return;
    }
    if (target === find("document-body")) {
      target.focus({preventScroll: true});
      return;
    }
    if (target?.closest(".context") || (target && !target.classList.contains("target"))) {
      target.click();
      return;
    }
    closeMenu();
    if (!target) {
      select(null);
      lastClick = null;
      return;
    }
    const now = performance.now();
    const doubleClick = state.source !== "air" && lastClick?.target === target && now - lastClick.time < 325;
    select(target);
    lastClick = doubleClick ? null : {target, time: now};
    if (doubleClick) openItem(target);
  }

  function openContext(target) {
    closeMenu();
    state.contextTarget = target;
    const menu = find("context");
    menu.hidden = false;
    find("context-open").disabled = !target;
    find("context-archive").disabled = target?.dataset.kind !== "document" || !!state.folder;
    menu.style.left = Math.max(2, Math.min(screen.clientWidth - menu.offsetWidth - 3, point.x + 9)) + "px";
    menu.style.top = Math.max(2, Math.min(screen.clientHeight - menu.offsetHeight - 3, point.y + 7)) + "px";
  }

  function rightClick() {
    if (!enabled() || state.held) return;
    pulseSpotlight();
    closeMenu();
    const target = targetAtCursor();
    openContext(target?.classList.contains("target") ? target : null);
  }

  function beginDrag() {
    if (!enabled() || state.held) return;
    closeMenu();
    const target = targetAtCursor();
    state.held = true;
    state.dragOrigin = target?.classList.contains("target") ? target : null;
    if (state.dragOrigin) select(state.dragOrigin);
    find("drag-ghost").hidden = state.dragOrigin?.dataset.kind !== "document";
    find("drag-ghost").textContent = state.dragOrigin?.dataset.label ?? "";
    move(point.x, point.y);
    render();
  }

  function release(allowDrop = false) {
    if (!state.held) return false;
    const target = state.dragOrigin;
    if (allowDrop && targetAtCursor()?.id === "drop") archive(target);
    state.held = false;
    state.dragOrigin = null;
    find("drag-ghost").hidden = true;
    move(point.x, point.y);
    render();
    return true;
  }

  function resetCaseTaps() {
    clearTimeout(caseTaps?.timer);
    caseTaps = null;
  }

  function abortInput() {
    if (watchClickTimer !== null) {
      clearTimeout(watchClickTimer);
      watchClickTimer = null;
      renderWatchGesture();
    }
    clearTimeout(gesture?.timer);
    gesture = null;
    railDrag = null;
    wristStick.cancel();
    resetWatchHover();
    airPanel?.stopMotion();
    for (const source of Object.values(sources)) source.pad.dataset.touching = "false";
    resetCaseTaps();
    lastClick = null;
    return release();
  }

  function caseTap(back = airPanel.isRear()) {
    if (!enabled()) return;
    if (airPanel.isHead()) { leftClick(); return; }
    if (back) {
      resetCaseTaps();
      rightClick();
      return;
    }
    if (state.held) {
      resetCaseTaps();
      release(true);
      return;
    }
    const now = performance.now();
    const continuing = caseTaps && now - caseTaps.time < 400 && Math.hypot(point.x - caseTaps.x, point.y - caseTaps.y) < 8;
    if (continuing && caseTaps.count === 2) {
      resetCaseTaps();
      beginDrag();
    } else if (continuing) {
      const target = state.selection;
      caseTaps = {time: now, x: point.x, y: point.y, count: 2, timer: setTimeout(() => {
        if (enabled() && target?.classList.contains("target")) openItem(target);
        resetCaseTaps();
      }, 400)};
    } else {
      resetCaseTaps();
      leftClick();
      caseTaps = {time: now, x: point.x, y: point.y, count: 1};
    }
  }

  function receiverMenu(open) {
    find("receiver-menu").hidden = !open;
    find("receiver-menu-button").setAttribute("aria-expanded", open);
  }

  function requestControl(key) {
    if (state.pending || (state.source === key && state.owner === key)) return;
    abortInput();
    state.pending = key;
    const switching = key !== state.source;
    const name = sources[key].name;
    find("prompt-title").textContent = !state.listening ? "Mac 已关闭接收"
      : switching ? "切换到 " + name + "？" : "允许 " + name + " 控制这台 Mac？";
    find("prompt-message").textContent = !state.listening ? "请先在 Mac 的 Touchpad 菜单中打开「接受连接」。"
      : state.owner && state.paused ? sources[state.owner].name + " 的控制已暂停。切换后将恢复控制。"
      : state.owner ? "当前由 " + sources[state.owner].name + " 控制这台 Mac。"
      : name + " 将可以移动这台 Mac 的指针并进行点按。";
    find("allow").textContent = !state.listening ? "查看接收设置" : switching ? "确认切换" : "允许连接";
    find("prompt").showModal();
    find("reject").focus({preventScroll: true});
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      if (tab.dataset.source !== state.source) requestControl(tab.dataset.source);
    });
    tab.addEventListener("keydown", (event) => {
      const count = tabs.length;
      const next = {ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1}[event.key];
      if (next === undefined || state.pending) return;
      event.preventDefault();
      tabs[next].focus();
    });
  });

  function setMode(mode) {
    const source = selectedSource();
    if (state.pending || source.mode === mode) return;
    abortInput();
    closeMenu();
    source.mode = mode;
    render();
    if (source === sources.watch) alignWristToCursor();
  }

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.onclick = () => setMode(button.dataset.mode);
  });
  find("watch-scroll-toggle").onclick = () => {
    if (state.source !== "watch" || !enabled()) return;
    abortInput();
    state.sheet = "watch-scroll";
    render();
    find("watch-close-scroll").focus({preventScroll: true});
  };
  find("watch-close-scroll").onclick = () => {
    state.sheet = null;
    render();
    find("watch-scroll-toggle").focus({preventScroll: true});
  };
  document.querySelectorAll("[data-connection]").forEach((button) => {
    button.onclick = () => {
      const key = button.dataset.connection;
      if (key === "watch") abortInput();
      state.sheet = state.sheet === key ? null : key;
      render();
    };
  });
  document.querySelectorAll("[data-dismiss]").forEach((button) => {
    button.onclick = () => {
      state.sheet = null;
      render();
      sources[button.dataset.dismiss].device.querySelector("[data-connection]").focus({preventScroll: true});
    };
  });
  document.querySelectorAll("[data-request]").forEach((button) => {
    button.onclick = () => requestControl(button.dataset.request);
  });
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.onclick = () => {
      if (!enabled()) return;
      if (button.dataset.action === "left") leftClick();
      else if (button.dataset.action === "right") rightClick();
      else if (button.dataset.action === "scroll-up") scroll(-72);
      else if (button.dataset.action === "scroll-down") scroll(72);
      else {
        closeMenu();
        if (canAimWatch()) centerWrist();
        else recenter();
      }
    };
  });

  find("allow").onclick = () => {
    const key = state.pending;
    if (!key) return;
    find("prompt").close();
    state.pending = null;
    if (!state.listening) {
      receiverMenu(true);
      find("listening").focus();
      return;
    }
    closeMenu();
    state.source = key;
    if (key === "watch") resetWristPose();
    state.owner = key;
    state.paired.add(key);
    state.sheet = null;
    if (state.disconnected === key) state.disconnected = null;
    state.paused = false;
    if (key === "air") airPanel.activateRemote();
    render();
    if (key === "watch") alignWristToCursor();
    if (hit(find("receiver-menu"))) {
      receiverMenu(false);
      move(point.x, point.y);
    }
    find("tab-" + key).focus({preventScroll: true});
    announce(sources[state.owner].name + " 已连接");
  };
  find("reject").onclick = () => {
    const key = state.pending;
    if (!key) return;
    find("prompt").close();
    state.pending = null;
    render();
    if (key !== state.source) find("tab-" + state.source).focus({preventScroll: true});
  };
  find("prompt").addEventListener("cancel", event => {
    event.preventDefault();
    find("reject").click();
  });

  const macGuide = find("mac-guide");
  find("mac-guide-trigger").onclick = () => {
    macGuide.returnValue = "";
    macGuide.showModal();
  };
  macGuide.addEventListener("close", () => {
    if (macGuide.returnValue !== "devices") return;
    const tab = find("tab-" + state.source);
    tab.focus({preventScroll: true});
    tab.scrollIntoView({block: matchMedia("(max-width: 690px)").matches ? "end" : "nearest"});
  });
  find("receiver-menu-button").onclick = () => receiverMenu(find("receiver-menu").hidden);
  find("pointer-speed").oninput = (event) => {
    const mode = speedMode(sources[state.owner] || selectedSource());
    pointerSpeed[mode] = Number(event.target.value);
    syncPointerSpeed();
    airPanel.syncAim();
    wristStick.sync();
  };
  find("spotlight").onclick = () => {
    const active = find("cursor").classList.toggle("spotlit");
    find("spotlight").setAttribute("aria-checked", active);
  };
  find("close-receiver-menu").onclick = () => receiverMenu(false);
  find("pause").onclick = () => {
    if (!state.owner) return;
    abortInput();
    state.paused = !state.paused;
    closeMenu();
    render();
  };
  find("disconnect").onclick = () => {
    if (!state.owner) return;
    abortInput();
    state.disconnected = state.owner;
    state.owner = null;
    state.paused = false;
    closeMenu();
    render();
  };
  find("listening").onclick = () => {
    abortInput();
    state.listening = !state.listening;
    if (!state.listening) {
      state.owner = null;
      state.pending = null;
      state.paused = false;
    }
    closeMenu();
    render();
  };

  function scroll(delta) {
    if (!enabled() || !delta || !find("music-window").hidden) return;
    const content = find("document").hidden ? find("scroll-well") : find("document-body");
    content.scrollTop += delta;
    move(point.x, point.y);
  }

  function renderWatchGesture() {
    const status = find("watch-gesture-status");
    let hint = "";
    if (!state.listening) hint = "在 Mac 上打开「接受连接」";
    else if (state.pending) hint = "请在 Mac 上确认连接请求";
    else if (state.owner !== "watch") hint = state.owner ? "点此请求接管 Mac" : "点此请求连接 Mac";
    else if (state.paused) hint = "在 Mac 上恢复控制";
    else if (state.held) hint = "松手后可点按";
    else if (watchClickTimer !== null) hint = "已点按";
    if (status.textContent !== hint) status.textContent = hint;
    status.hidden = !hint;
  }

  find("watch-double-tap").onclick = () => {
    if (state.source !== "watch") return;
    if (state.pending) {
      find("reject").focus({preventScroll: true});
      return;
    }
    if (!state.listening || (state.owner === "watch" && state.paused)) {
      receiverMenu(true);
      find(state.listening ? "pause" : "listening").focus({preventScroll: true});
      return;
    }
    if (state.owner !== "watch") {
      requestControl("watch");
      return;
    }
    if (state.held) return;
    leftClick();
    clearTimeout(watchClickTimer);
    watchClickTimer = setTimeout(() => {
      watchClickTimer = null;
      renderWatchGesture();
    }, 1000);
    renderWatchGesture();
  };
  find("crown").onclick = (event) => scroll(event.shiftKey ? -57 : 57);
  find("crown").addEventListener("wheel", (event) => {
    if (!enabled() || state.source !== "watch") return;
    event.preventDefault();
    scroll(event.deltaY);
  }, {passive: false});
  find("context-open").onclick = () => {
    const target = state.contextTarget;
    closeMenu();
    openItem(target);
  };
  find("context-archive").onclick = () => {
    const target = state.contextTarget;
    closeMenu();
    archive(target);
  };
  find("context-close").onclick = closeMenu;
  find("root-path").onclick = () => openFolder(null);
  find("folder-up").onclick = () => openFolder(null);
  find("close-document").onclick = () => {
    closeRemoteApp();
    move(point.x, point.y);
  };
  targets.forEach((target) => {
    target.onclick = () => select(target);
    target.ondblclick = () => openItem(target);
    target.oncontextmenu = (event) => {
      event.preventDefault();
      const rect = screen.getBoundingClientRect();
      move(event.clientX - rect.left - screen.clientLeft, event.clientY - rect.top - screen.clientTop);
      openContext(target);
    };
  });
  function updateRipple(pad, event) {
    const rect = pad.getBoundingClientRect();
    pad.style.setProperty("--touch-x", event.clientX - rect.left + "px");
    pad.style.setProperty("--touch-y", event.clientY - rect.top + "px");
  }

  function pointerStart(event, source, aimOnly = false) {
    if (!enabled() || railDrag || selectedSource() !== source || event.button !== 0) return;
    if (source === sources.air && (airPanel.stickActive() || !airPanel.onHardware(event))) return;
    if (source === sources.watch && wristStick.active()) return;
    const {pad} = source;
    if (gesture) {
      if (gesture.source !== source || gesture.contacts.size !== 1 || gesture.multitouch ||
        !mobileKeys.includes(state.source) || source.mode !== "touch" || event.pointerType !== "touch" || state.held) return;
      clearTimeout(gesture.timer);
      gesture.multitouch = true;
      gesture.phase = gesture.phase === "move" ? "scroll" : "still";
      gesture.dx = 0;
      gesture.dy = 0;
      gesture.travel = 0;
      gesture.startedAt = performance.now();
    } else {
      gesture = {source, contacts: new Map(), phase: aimOnly ? "move" : "still", dx: 0, dy: 0, travel: 0, startedAt: performance.now()};
      if (source === sources.air) gesture.swing = airPanel.beginSwing(event);
      if (source === sources.watch) gesture.swing = wristStick.beginSwing(event);
      const started = gesture;
      if (source.holdMs && !aimOnly) {
        gesture.timer = setTimeout(() => {
          if (gesture !== started || gesture.phase !== "still" || gesture.multitouch || !enabled()) return;
          gesture.phase = "drag";
          gesture.dx = 0;
          gesture.dy = 0;
          beginDrag();
        }, source.holdMs);
      }
    }

    pad.setPointerCapture(event.pointerId);
    updateRipple(pad, event);
    pad.dataset.touching = "true";
    gesture.contacts.set(event.pointerId, {x: event.clientX, y: event.clientY});
  }

  function pointerMove(event, source) {
    const previous = gesture?.contacts.get(event.pointerId);
    if (!previous || !enabled() || gesture.source !== source) return;
    updateRipple(source.pad, event);
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    previous.x = event.clientX;
    previous.y = event.clientY;
    if (gesture.multitouch && gesture.contacts.size !== 2) return;
    gesture.travel += Math.hypot(dx, dy);
    gesture.dx += dx;
    gesture.dy += dy;
    if (gesture.phase === "still") {
      if (gesture.travel < 7) return;
      clearTimeout(gesture.timer);
      gesture.phase = gesture.multitouch ? "scroll" : "move";
    }
    if (gesture.phase === "scroll") scroll(-gesture.dy * .7);
    else if (gesture.swing) gesture.swing(event);
    else if (source === sources.watch) moveWatchPointer(gesture.dx, gesture.dy);
    else {
      moveRelative(gesture.dx, gesture.dy, source);
    }
    gesture.dx = 0;
    gesture.dy = 0;
  }

  function pointerEnd(event, source) {
    if (!gesture?.contacts.delete(event.pointerId)) return;
    if (gesture.contacts.size) return;
    source.pad.dataset.touching = "false";
    const {phase, multitouch, timer, startedAt} = gesture;
    clearTimeout(timer);
    gesture = null;
    if (phase === "drag") release(true);
    else if (phase === "still" && enabled()) {
      if (multitouch) {
        if (performance.now() - startedAt < 300) rightClick();
      } else if (source === sources.air) caseTap();
      else leftClick();
    }
  }

  function onWatchSurface(event) {
    if (event.target.closest("button, aside")) return false;
    if (event.target === watchCanvas) return watchScene?.hitTest(event.clientX, event.clientY);
    return !!event.target.closest(".watch-screen, .watch-frame-grip");
  }

  const resetWatchHover = window.trackMouseHover(sources.watch.device,
    event => canControlWatch() && !gesture && !wristStick.active() && onWatchSurface(event),
    moveWatchPointer);

  sources.watch.device.querySelector(".watch-frame-grip").onpointerdown = event => {
    if (canControlWatch()) pointerStart(event, sources.watch, true);
  };
  watchCanvas.onpointerdown = event => {
    if (event.isPrimary && canControlWatch() && onWatchSurface(event)) pointerStart(event, sources.watch, true);
  };

  find("watch-calibrate").onclick = () => {
    if (!canAimWatch()) return;
    abortInput();
    resetWristPose(true);
    centerWrist();
    drawWrist();
  };
  find("watch-pose-toggle").onclick = () => {
    if (state.source !== "watch" || (!enabled() && !wrist.moving)) return;
    abortInput();
    state.sheet = null;
    resetWristPose(!wrist.moving);
    alignWristToCursor();
    render();
  };

  watchCanvas.addEventListener("webglcontextlost", () => {
    if (sources.watch.device.hidden) return;
    abortInput();
    resetWristPose();
    requestAnimationFrame(render);
  });
  watchCanvas.addEventListener("webglcontextrestored", () => requestAnimationFrame(render));

  for (const source of Object.values(sources)) {
    const {pad} = source;
    pad.addEventListener("pointerdown", (event) => pointerStart(event, source));
    pad.addEventListener("pointermove", (event) => pointerMove(event, source));
    pad.addEventListener("pointerup", (event) => pointerEnd(event, source));
    const onCancel = (event) => {
      if (gesture?.contacts.has(event.pointerId)) abortInput();
    };
    pad.addEventListener("pointercancel", onCancel);
    pad.addEventListener("lostpointercapture", onCancel);
    pad.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (event.pointerType !== "touch" && source !== sources.air) rightClick();
    });
    pad.addEventListener("wheel", (event) => {
      if (!enabled()) return;
      event.preventDefault();
      scroll(event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 106 : 1));
    }, {passive: false});
    pad.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || !enabled()) return;
      const step = (event.shiftKey ? 28 : 8) * pointerSpeed[speedMode(source)];
      const delta = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
      if (delta) {
        event.preventDefault();
        move(point.x + delta[0], point.y + delta[1]);
      } else if (["Enter", " ", "PageUp", "PageDown", "ContextMenu"].includes(event.key) ||
        (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        if (event.key === "PageUp" || event.key === "PageDown") scroll(event.key === "PageUp" ? -52 : 52);
        else if (event.key === "ContextMenu" || event.key === "F10") rightClick();
        else if (!event.repeat) {
          if (source === sources.air) caseTap();
          else if (event.key === " ") beginDrag();
          else leftClick();
        }
      }
    });
    pad.addEventListener("keyup", (event) => {
      if (event.key === " " && source !== sources.air && !gesture && state.held) release(true);
    });
    pad.addEventListener("blur", () => {
      if (state.held && source !== sources.air && !gesture) abortInput();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (state.pending || macGuide.open) return; // Native dialogs handle Escape and platform dismissals.
    if (mobileKeys.some(key => state.sheet === key + "-tools")) closeDrawer(state.source);
    else if (state.sheet === "watch-scroll") find("watch-close-scroll").click();
    else if (abortInput()) return;
    else if (!find("context").hidden) closeMenu();
    else if (!find("receiver-menu").hidden) receiverMenu(false);
    else if (!find("document").hidden) find("close-document").click();
    else if (!find("music-window").hidden) closeRemoteApp();
    else if (state.sheet) {
      state.sheet = null;
      render();
    }
  });
  window.addEventListener("blur", abortInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) abortInput();
  });
  new ResizeObserver(() => {
    if (!wristStick.sync() && !airPanel?.syncAim({preserveCursor: true})) move(point.x, point.y);
  }).observe(screen);

  airPanel = window.createAirControls({
    refresh: render, abort: abortInput, request: () => requestControl("air"),
    left: leftClick, right: rightClick, tap: caseTap, scroll,
    readAim: () => {
      const angle = (value, size) => {
        const position = Math.max(-1, Math.min(1, 2 * value / Math.max(1, size) - 1));
        return Math.sign(position) * Math.pow(Math.abs(position), pointerSpeed.aim);
      };
      return {x: angle(point.x, screen.clientWidth), y: angle(point.y, screen.clientHeight)};
    },
    aim: (x, y) => {
      if (state.source !== "air" || !enabled()) return;
      // An absolute angular position spans the desktop at every sensitivity.
      const position = v => .5 + .5 * Math.sign(v) * Math.pow(Math.abs(v), 1 / pointerSpeed.aim);
      move(position(x) * screen.clientWidth, position(y) * screen.clientHeight);
    },
    pause: () => find("pause").click(),
    drag: () => { resetCaseTaps(); if (state.held) release(true); else beginDrag(); }
  });
  wireMobileTools();
  syncFiles();
  render();
  const firstFile = coordinates(targets[0]);
  move(firstFile.x + firstFile.width / 2, firstFile.y + firstFile.height / 2);
})();
