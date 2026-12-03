<script setup lang="ts">
import { ref, watch } from 'vue'
import { ChartNoAxesCombined, LayoutGrid, LogOut, Moon, Sun, UserRound, Wallet } from '@lucide/vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const pageScroll = ref<HTMLElement | null>(null)
const dark = ref(localStorage.getItem('market-theme') === 'dark')
const error = ref(false)
watch(
  () => route.path,
  () => pageScroll.value?.scrollTo({ top: 0 }),
  { flush: 'post' },
)
watch(
  dark,
  (value) => {
    document.documentElement.dataset.theme = value ? 'dark' : 'light'
    localStorage.setItem('market-theme', value ? 'dark' : 'light')
  },
  { immediate: true },
)
async function signOut() {
  try {
    await auth.signOut()
    await router.push('/mercado')
  } catch {
    error.value = true
  }
}
</script>

<template>
  <a href="#conteudo" class="skip">Ir para o conteúdo</a>
  <header class="header">
    <div class="header-inner">
      <RouterLink to="/mercado" class="brand"
        ><span class="brand-mark"><ChartNoAxesCombined :size="21" /></span> Market<span
          class="brand-accent"
          >Tracker</span
        ></RouterLink
      >
      <nav aria-label="Navegação principal">
        <RouterLink to="/mercado"><LayoutGrid :size="16" /> Mercado</RouterLink>
        <RouterLink to="/carteira"><Wallet :size="17" /> Minha carteira</RouterLink>
      </nav>
      <div class="header-actions">
        <button
          class="icon-button theme-button"
          type="button"
          :aria-label="dark ? 'Ativar tema claro' : 'Ativar tema escuro'"
          @click="dark = !dark"
        >
          <Sun v-if="dark" :size="19" /><Moon v-else :size="19" />
        </button>
        <button
          v-if="auth.user"
          class="button"
          data-variant="secondary"
          type="button"
          @click="signOut"
        >
          <LogOut :size="16" /> Sair
        </button>
        <RouterLink v-else to="/login" class="button" data-variant="secondary"
          ><UserRound :size="16" /> Entrar</RouterLink
        >
      </div>
    </div>
  </header>
  <div ref="pageScroll" class="page-scroll">
    <main id="conteudo" class="container" tabindex="-1">
      <p v-if="error" class="notice error" role="alert">Não foi possível sair. Tente novamente.</p>
      <RouterView />
    </main>
    <footer class="footer container">
      <span>Market Tracker</span><RouterLink to="/privacidade">Privacidade</RouterLink>
    </footer>
  </div>
</template>
