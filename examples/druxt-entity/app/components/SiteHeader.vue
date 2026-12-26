<!-- The site's header, with links written by hand. -->
<template>
  <header class="site__header">
    <NuxtLink to="/" class="site__name">Umami</NuxtLink>

    <!-- @druxt/menu plugs in here: <DruxtMenu name="main" /> renders Drupal's main menu in place of these links. -->
    <nav class="site__nav" aria-label="Main">
      <NuxtLink to="/">Home</NuxtLink>
      <!-- A page with no wrapper of its own, so Druxt renders it from Drupal's display alone. Its path is under the
           English prefix, where Drupal's canonical URL for it is. -->
      <NuxtLink to="/en/about-umami">About</NuxtLink>
    </nav>
  </header>
</template>
