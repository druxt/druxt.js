<script setup lang="ts">
defineOptions({ name: 'SignedInStatePage' })
// Whether the server render is a signed-in visitor's.
const auth = useDruxtAuth()
</script>

<template>
  <p id="state">{{ auth.loggedIn.value ? 'signed in' : 'signed out' }}</p>
</template>
