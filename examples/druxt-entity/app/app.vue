<!-- The layout around every page. The router module adds the page route, so the site needs no `pages/` directory. -->
<template>
  <div class="site">
    <SiteHeader />

    <!-- @druxt/blocks plugs in here: a <DruxtBlockRegion> before or after the page renders that region's blocks. -->
    <main class="site__main">
      <NuxtPage />
    </main>

    <footer class="site__footer">
      <p>An example site built with Druxt on the Umami demo content.</p>
    </footer>
  </div>
</template>
