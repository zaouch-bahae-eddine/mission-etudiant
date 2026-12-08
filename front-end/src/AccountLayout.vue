<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { RouterView, useRoute, useRouter } from "vue-router";
import Button from "primevue/button";
import Drawer from "primevue/drawer";
import AccountSidebar from "./components/AccountSidebar.vue";
import SiteBrand from "./components/SiteBrand.vue";
import { Routes } from "./router";
import { useAccountStore } from "./stores/account";
import { useSessionStore } from "./stores/session";

const account = useAccountStore();
const sessionStore = useSessionStore();
const route = useRoute();
const router = useRouter();
const desktopQuery = window.matchMedia("(min-width: 1024px)");
const desktop = ref(desktopQuery.matches);
const drawerOpen = ref(false);
let signingOut = false;

function resize(event: MediaQueryListEvent) {
  desktop.value = event.matches;
  if (desktop.value) drawerOpen.value = false;
}

onMounted(() => desktopQuery.addEventListener("change", resize));
onUnmounted(() => {
  desktopQuery.removeEventListener("change", resize);
  account.reset();
});

watch(() => sessionStore.session, (session, _, onCleanup) => {
  account.reset();
  if (!session) {
    if (!signingOut) void router.replace({ name: Routes.LOGIN.name, query: { redirect: String(route.name) } });
    return;
  }
  const request = new AbortController();
  onCleanup(() => request.abort());
  void account.load(request.signal);
}, { immediate: true });

watch(() => route.fullPath, () => { drawerOpen.value = false; });

function signOut() {
  signingOut = true;
  drawerOpen.value = false;
  sessionStore.signOut();
  return router.replace({ name: Routes.HOME.name });
}
</script>

<template>
  <div class="min-h-dvh bg-violet-50 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
    <aside v-if="desktop" class="sticky top-0 h-dvh min-w-0 overflow-x-hidden overflow-y-auto border-r border-violet-100">
      <AccountSidebar @sign-out="signOut" />
    </aside>
    <template v-else>
      <header class="sticky top-0 z-30 flex items-center justify-between border-b border-violet-100 bg-white px-4 py-2">
        <SiteBrand class="text-sm font-bold text-violet-900" />
        <Button
          label="Menu"
          outlined
          size="small"
          aria-haspopup="dialog"
          :aria-expanded="drawerOpen"
          @click="drawerOpen = true"
        />
      </header>
      <Drawer
        v-model:visible="drawerOpen"
        header="Menu du compte"
        aria-label="Menu du compte"
        position="left"
        :style="{ width: 'min(20rem, 92vw)' }"
        :pt="{ content: { class: 'min-w-0 flex-1', style: { overflowX: 'hidden', padding: 0 } } }"
      >
        <AccountSidebar @navigate="drawerOpen = false" @sign-out="signOut" />
      </Drawer>
    </template>
    <div class="min-w-0">
      <RouterView />
    </div>
  </div>
</template>
