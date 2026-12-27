<script setup lang="ts">
defineOptions({ name: 'DrupalAccountPage' })
// Drupal answers an anonymous request for /user with a redirect of its own, to its login page.
const druxt = useDruxtClient()
const { data: login } = await useAsyncData('account', async () => String((await druxt.request<string>('/user')).data).includes('user-login-form'))
</script>

<template>
  <p id="login">{{ login }}</p>
</template>
