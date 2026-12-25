<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
import { vGridBlock } from "../composables/gridPlacement";
</script>

<template>
  <section class="library">
    <h1>Library</h1>
    <nav v-grid-block class="nav subnav" aria-label="Library sections">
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
    <RouterView />
  </section>
</template>

<style scoped src="../styles/shared/nav.css"></style>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  padding: var(--pad);
  height: 100%;
  min-width: 0;
}
.library h1 {
  margin: 0 0 var(--gap);
  font-size: var(--size-page);
  line-height: var(--lh-page);
}
.subnav {
  flex: none;
  margin-bottom: var(--pad);
}

.subnav a {
  font-size: var(--size-body);
  font-weight: 700;
}
</style>
