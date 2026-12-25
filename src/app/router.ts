import { lastCollection } from "../views/library/collection";
import { createRouter, createWebHistory } from "vue-router";
import HomeView from "../views/HomeView.vue";
import LibraryView from "../views/LibraryView.vue";
import CategoriesLibraryView from "../views/library/CategoriesLibraryView.vue";
import TemplatesLibraryView from "../views/library/TemplatesLibraryView.vue";
import GroupsLibraryView from "../views/library/GroupsLibraryView.vue";
import GroupSandboxView from "../views/GroupSandboxView.vue";
import SettingsView from "../views/SettingsView.vue";
import { endSession } from "../composables/positionSession";

/** Dev only (V3.4 T59 S1.6): new looks on their own page; not in the production build. */
const devRoutes = import.meta.env.DEV
  ? [{ path: "/dev/looks", name: "dev-looks", component: () => import("../views/dev/LooksView.vue") }]
  : [];

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: HomeView },
    {
      path: "/library/groups/:id",
      name: "library-group-sandbox",
      component: GroupSandboxView,
    },
    {
      path: "/library",
      component: LibraryView,
      redirect: () => "/library/" + lastCollection.value.value,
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
    ...devRoutes,
  ],
});

// Leaving a page (Home to Library, out of a sandbox) saves the canvas's held moves (V3.4 T68 rule 6).
router.beforeEach(async () => {
  await endSession();
});
