import { createRouter, createWebHashHistory } from "vue-router";
import TodayView from "./views/TodayView.vue";

// Hash history: the app is loaded from a file:// URL in production.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", name: "today", component: TodayView },
    { path: "/operations", name: "operations", component: () => import("./views/OperationsView.vue") },
    { path: "/analytics", name: "analytics", component: () => import("./views/AnalyticsView.vue") },
    {
      path: "/analytics/:category",
      name: "category",
      component: () => import("./views/CategoryView.vue"),
    },
    { path: "/plans", name: "plans", component: () => import("./views/PlansView.vue") },
    { path: "/cards", name: "cards", component: () => import("./views/CardsView.vue") },
    { path: "/family", name: "family", component: () => import("./views/FamilyView.vue") },
    { path: "/settings", name: "settings", component: () => import("./views/SettingsView.vue") },
  ],
});
