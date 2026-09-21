import { createRouter, createWebHistory } from "vue-router";
import HomeView from "../views/HomeView.vue";
import LibraryView from "../views/LibraryView.vue";
import CategoriesLibraryView from "../views/library/CategoriesLibraryView.vue";
import TemplatesLibraryView from "../views/library/TemplatesLibraryView.vue";
import GroupsLibraryView from "../views/library/GroupsLibraryView.vue";
import GroupSandboxView from "../views/GroupSandboxView.vue";
import SettingsView from "../views/SettingsView.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: HomeView },
    { path: "/review", redirect: "/" },
    {
      path: "/library/groups/:id",
      name: "library-group-sandbox",
      component: GroupSandboxView,
    },
    {
      path: "/library",
      component: LibraryView,
      redirect: "/library/categories",
      children: [
        {
          path: "categories",
          name: "library-categories",
          component: CategoriesLibraryView,
        },
        {
          path: "templates",
          name: "library-templates",
          component: TemplatesLibraryView,
        },
        {
          path: "groups",
          name: "library-groups",
          component: GroupsLibraryView,
        },
      ],
    },
    { path: "/settings", name: "settings", component: SettingsView },
  ],
});
