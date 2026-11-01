<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
import { vGridBlock } from "../composables/gridPlacement";
</script>

<template>
  <section class="library">
    <h1 v-grid-block>Library</h1>
    <p v-grid-block class="lede">
      Tags, templates, and other experience presets. App behaviour stays
      in Settings.
    </p>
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
  max-width: 72rem;
  padding: var(--pad) var(--pad) var(--u-3);
}

.library h1 {
  margin: 0 0 var(--gap);
  font-size: var(--size-page);
  font-weight: 700;
  line-height: var(--lh-page);
}

.lede {
  margin: 0 0 var(--gap);
  color: var(--color-text-muted);
  line-height: var(--lh-prose);
}

.subnav {
  margin: 0 0 var(--gap);
}

.subnav a {
  font-size: var(--size-body);
  font-weight: 700;
}
</style>
