<script setup lang="ts">
import type { IslandsResponse } from '@/auth'

const props = defineProps<{
  side: 'left' | 'right' | 'single'
  directory: IslandsResponse | null
  failed: boolean
  toggling: boolean
}>()
const emit = defineEmits<{ open: [boolean]; visit: [string]; retry: [] }>()
</script>

<template>
  <div class="dw-bookpage dw-island-directory">
    <template v-if="props.side !== 'right'">
      <h2 class="dw-auth__title">Острови гравців</h2>
      <p class="dw-auth__note">Вирушайте в гості до тих, хто відкрив свій острів. Там ви побачите господаря й інших гостей.</p>
      <label class="dw-island-directory__toggle">
        <input
          type="checkbox"
          :checked="directory?.open ?? false"
          :disabled="!directory || toggling"
          @change="emit('open', ($event.target as HTMLInputElement).checked)"
        />
        <span>Відкрити мій острів для всіх</span>
      </label>
      <p class="dw-auth__note dw-island-directory__small">
        Відкритий острів з'явиться в цьому списку в інших гравців, і до вас зможуть прийти без запрошення.
      </p>
    </template>

    <div v-if="props.side !== 'left'" class="dw-island-directory__list-wrap">
      <h3 v-if="props.side === 'right'" class="dw-auth__title dw-island-directory__heading">Куди вирушити</h3>
      <p v-if="failed" class="dw-auth__error" role="alert">
        Не вдалося завантажити острови.
        <button type="button" class="dw-island-directory__retry" @click="emit('retry')">Ще раз</button>
      </p>
      <p v-else-if="!directory" class="dw-auth__note" role="status">Гортаємо список…</p>
      <p v-else-if="!directory.islands.length" class="dw-auth__note">Поки ніхто не відкрив свій острів. Попросіть друга надіслати запрошення.</p>
      <ul v-else class="dw-island-directory__list">
        <li v-for="island in directory.islands" :key="island.id">
          <a class="dw-island-directory__item" :href="island.url" @click.prevent="emit('visit', island.url)">
            <span class="dw-island-directory__name">{{ island.name }}</span>
            <span class="dw-island-directory__go" aria-hidden="true">У гості →</span>
          </a>
        </li>
      </ul>
    </div>
  </div>
</template>
