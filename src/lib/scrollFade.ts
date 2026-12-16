/**
 * Soft fade at the bottom of long scrolling pages (class `gl-scroll-fade`): the content melts away instead of being cut
 * sharply, and the fade goes away once the very bottom is reached so the last lines stay perfectly clean.
 */
const FADE = "56px";

function update(el: HTMLElement) {
  const scrollable = el.scrollHeight - el.clientHeight > 8;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
  const next = scrollable && !atBottom ? FADE : "0px";
  if (el.style.getPropertyValue("--gl-fade") !== next) el.style.setProperty("--gl-fade", next);
}

export function installScrollFade() {
  let frame = 0;
  const updateAll = () => {
    frame = 0;
    document.querySelectorAll<HTMLElement>(".gl-scroll-fade").forEach(update);
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(updateAll);
  };
  document.addEventListener("scroll", (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.classList.contains("gl-scroll-fade")) update(target);
  }, true);
  window.addEventListener("resize", schedule);
  // Pages change height as their content loads or sections open: re-check on any change of the page.
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  schedule();
}
