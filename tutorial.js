(() => {
  "use strict";

  const section = document.getElementById("tutorial");
  const list = section.querySelector('[role="tablist"]');
  const choices = Array.from(list.querySelectorAll("[data-tutorial-device]"));
  const panel = document.getElementById("tutorial-player");
  const video = document.getElementById("tutorial-video");
  const description = document.getElementById("lesson-description");
  const error = panel.querySelector(".lesson-error");
  const compact = window.matchMedia("(max-width: 760px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function setOrientation() {
    list.setAttribute("aria-orientation", compact.matches ? "horizontal" : "vertical");
  }

  function select(lesson) {
    if (lesson.getAttribute("aria-selected") !== "true" || video.error) {
      video.pause();
      const path = "assets/" + lesson.dataset.film;
      for (const choice of choices) {
        choice.setAttribute("aria-selected", choice === lesson);
        choice.tabIndex = choice === lesson ? 0 : -1;
      }
      panel.setAttribute("aria-labelledby", lesson.id);
      description.textContent = lesson.dataset.description;
      video.setAttribute("aria-label", lesson.querySelector(".lesson-name").textContent + " · " + lesson.querySelector(".lesson-action").textContent);
      error.hidden = true;
      error.querySelector("a").href = path + ".mp4";
      video.poster = path + ".webp";
      video.src = path + ".mp4";
      video.load();
    }
    if (!reducedMotion.matches) {
      // Rapid tab changes can cancel an earlier play request. Native controls
      // also remain available when the browser requires a separate play gesture.
      video.play().catch(() => { if (video.error) error.hidden = false; });
    }
  }

  choices.forEach((choice, index) => {
    choice.addEventListener("click", () => select(choice));
    choice.addEventListener("keydown", event => {
      const previous = compact.matches ? "ArrowLeft" : "ArrowUp";
      const next = compact.matches ? "ArrowRight" : "ArrowDown";
      const count = choices.length;
      let target;
      switch (event.key) {
        case previous: target = choices[(index + count - 1) % count]; break;
        case next: target = choices[(index + 1) % count]; break;
        case "Home": target = choices[0]; break;
        case "End": target = choices[count - 1]; break;
        default: return;
      }
      event.preventDefault();
      target.focus({preventScroll: true});
      select(target);
    });
  });
  section.addEventListener("keydown", event => { if (event.key === "Escape") event.stopPropagation(); });
  video.addEventListener("error", () => { error.hidden = false; });
  setOrientation();
  compact.addEventListener("change", setOrientation);
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) video.pause(); }).observe(section);
})();
