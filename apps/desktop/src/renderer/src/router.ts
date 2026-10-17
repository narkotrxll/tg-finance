import { createRouter, createWebHashHistory } from "vue-router";
import TodayView from "./views/TodayView.vue";

// Hash history: the app is loaded from a file:// URL in production.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", name: "today", component: TodayView },
    {
      path: "/operations",
      name: "operations",
      component: () => import("./views/ComingSoonView.vue"),
      props: { page: "operations" },
    },
    {
      path: "/analytics",
      name: "analytics",
      component: () => import("./views/ComingSoonView.vue"),
      props: { page: "analytics" },
    },
    {
      path: "/plans",
      name: "plans",
      component: () => import("./views/ComingSoonView.vue"),
      props: { page: "plans" },
    },
    { path: "/settings", name: "settings", component: () => import("./views/SettingsView.vue") },
  ],
});
