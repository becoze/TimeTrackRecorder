<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
</script>

<template>
  <section class="library">
    <h1>Library</h1>
    <p class="lede">
      Tags, templates, and other experience presets. App behaviour stays
      in Settings.
    </p>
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
    <RouterView />
  </section>
</template>

<style scoped src="../styles/shared/nav.css"></style>

<style scoped>
.library {
  max-width: 72rem;
  padding: 0 var(--space-4) var(--space-5);
}

.library h1 {
  margin: 0 0 var(--space-2);
  font-size: 1.25rem;
  font-weight: 600;
}

.lede {
  margin: 0 0 var(--space-4);
  font-size: 13px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.subnav {
  margin: 0 0 var(--space-4);
}

.subnav a {
  font-size: 13px;
  font-weight: 600;
}

.subnav a.active {
  color: var(--color-text);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
}
</style>
