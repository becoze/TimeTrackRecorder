<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
</script>

<template>
  <section class="library">
    <Teleport to="#toolbar-context">
    <nav class="nav subnav" aria-label="Library sections">
      <RouterLink to="/library/categories" active-class="active">
        Tags
      </RouterLink>
      <RouterLink to="/library/templates" active-class="active">
        Templates
      </RouterLink>
      <RouterLink to="/library/groups" active-class="active">
        Groups
      </RouterLink>
    </nav>
    </Teleport>
    <RouterView />
  </section>
</template>

<style scoped src="../styles/shared/nav.css"></style>

<style scoped>
.library {
  padding: var(--side-gap);
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.subnav a.active { font-weight: 700; }
@media (max-width: 720px) {
  .subnav { gap: 0; }
}
</style>
