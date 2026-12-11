import { computed, onMounted, onUnmounted, shallowRef, watch, type Ref } from "vue";

const cardGap = 12;
const estimatedCardHeight = 250;
const overscan = 700;

function findCardAt(offsets: number[], position: number) {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2);
    if (offsets[middle]! <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function useVirtualMissionList<T extends { id: number }>(
  missions: Readonly<Ref<T[]>>,
  list: Readonly<Ref<HTMLUListElement | undefined>>,
) {
  const heights = shallowRef(new Map<number, number>());
  const viewport = shallowRef({ top: 0, bottom: 0 });
  let frame = 0;
  const offsets = computed(() => {
    const result = [0];
    for (const mission of missions.value) {
      result.push(result[result.length - 1]! + (heights.value.get(mission.id) ?? estimatedCardHeight) + cardGap);
    }
    return result;
  });
  const range = computed((previous?: { start: number; end: number }) => {
    const start = Math.min(Math.max(0, missions.value.length - 1), findCardAt(offsets.value, viewport.value.top - overscan));
    const end = Math.min(missions.value.length, findCardAt(offsets.value, viewport.value.bottom + overscan) + 1);
    if (previous?.start === start && previous.end === end) return previous;
    return { start, end };
  });
  const visible = computed(() => missions.value.slice(range.value.start, range.value.end));
  const padding = computed(() => ({
    paddingTop: `${offsets.value[range.value.start]}px`,
    paddingBottom: `${range.value.end === missions.value.length ? 0
      : offsets.value.at(-1)! - offsets.value[range.value.end]! - cardGap}px`,
  }));

  function updateViewport() {
    if (!list.value) return;
    const top = -list.value.getBoundingClientRect().top;
    const bottom = top + window.innerHeight;
    if (top !== viewport.value.top || bottom !== viewport.value.bottom) viewport.value = { top, bottom };
  }

  function scheduleViewportUpdate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      updateViewport();
    });
  }

  function scrollToMission(id: number, viewportOffset: number) {
    const index = missions.value.findIndex((mission) => mission.id === id);
    if (index < 0 || !list.value) return false;
    const top = window.scrollY + list.value.getBoundingClientRect().top + offsets.value[index]! - viewportOffset;
    window.scrollTo({ top, behavior: "instant" });
    updateViewport();
    return true;
  }

  watch([list, visible], ([element], _, onCleanup) => {
    if (!element || !missions.value.length) return;
    scheduleViewportUpdate();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const measured = new Map(heights.value);
      let changed = false;
      for (const entry of entries) {
        const id = Number((entry.target as HTMLElement).dataset.missionId);
        const height = entry.borderBoxSize[0]?.blockSize ?? entry.target.getBoundingClientRect().height;
        if (id && height > 0 && measured.get(id) !== height) {
          measured.set(id, height);
          changed = true;
        }
      }
      if (changed) heights.value = measured;
      scheduleViewportUpdate();
    });
    observer.observe(element);
    for (const card of element.children) observer.observe(card);
    onCleanup(() => observer.disconnect());
  }, { flush: "post" });

  onMounted(() => {
    window.addEventListener("scroll", scheduleViewportUpdate, { passive: true });
    window.addEventListener("resize", scheduleViewportUpdate);
    updateViewport();
  });
  onUnmounted(() => {
    window.removeEventListener("scroll", scheduleViewportUpdate);
    window.removeEventListener("resize", scheduleViewportUpdate);
    cancelAnimationFrame(frame);
  });

  return { visible, padding, heights, range, scrollToMission, updateViewport };
}
