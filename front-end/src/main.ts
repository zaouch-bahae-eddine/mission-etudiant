import { createApp } from "vue";
import { createPinia } from "pinia";

import PrimeVue from "primevue/config";
import ToastService from "primevue/toastservice";
import { definePreset } from "@primeuix/themes";
import Aura from "@primeuix/themes/aura";

import App from "./App.vue";
import router from "./router";
import "./index.css";

const app = createApp(App);

app.use(createPinia());
app.use(router);

app.use(PrimeVue, {
  theme: {
    preset: definePreset(Aura, {
      semantic: {
        transitionDuration: "var(--app-hover-duration)",
        primary: {
          ...Aura.primitive?.violet,
          700: "var(--color-violet-700)",
          800: "var(--color-violet-800)",
          900: "var(--color-violet-900)",
          color: "{primary.700}",
          hoverColor: "{primary.800}",
          activeColor: "{primary.900}",
        },
      },
    }),
    options: {
        darkModeSelector: "none"
    }
  },
  license: import.meta.env.VITE_PRIME_LICENSE,
});

app.use(ToastService);
app.mount("#app");
