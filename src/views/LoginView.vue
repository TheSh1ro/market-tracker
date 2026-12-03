<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ChartNoAxesCombined, LockKeyhole } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import UiButton from '@/components/UiButton.vue'
import { useAuth } from '@/stores/auth'
import { safeReturn } from '@/domain'
import { googleEnabled, supabase } from '@/client'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const error = ref('')
const waiting = ref(route.name === 'callback')
const available = ref<boolean | null>(null)
async function checkProvider() {
  try {
    available.value = await googleEnabled()
  } catch {
    error.value = 'Não foi possível verificar o login.'
    available.value = null
  }
}

async function start() {
  waiting.value = true
  error.value = ''
  try {
    await auth.signIn(
      safeReturn(typeof route.query.voltar === 'string' ? route.query.voltar : null),
    )
  } catch {
    error.value = 'Não foi possível iniciar o login com Google. Tente novamente.'
    waiting.value = false
  }
}

onMounted(async () => {
  if (route.name !== 'callback') {
    if (auth.user)
      await router.replace(
        safeReturn(typeof route.query.voltar === 'string' ? route.query.voltar : null),
      )
    else await checkProvider()
    return
  }
  try {
    if (typeof route.query.code !== 'string') throw new Error()
    await router.replace(await auth.exchange(route.query.code))
  } catch {
    error.value = 'O login foi cancelado ou expirou. Tente novamente.'
    await router.replace({
      name: 'login',
      query: { voltar: safeReturn(sessionStorage.getItem('market-oauth-return')) },
    })
  } finally {
    waiting.value = false
    await checkProvider()
  }
})
</script>
<template>
  <div class="login-layout">
    <section class="panel login-card">
      <span class="brand-mark login-mark"><ChartNoAxesCombined :size="27" /></span>
      <h1>Entre no Market Tracker</h1>
      <p class="muted">Salve seus ativos favoritos e acompanhe sua carteira em um só lugar.</p>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <UiButton
        variant="secondary"
        :disabled="waiting || available !== true"
        class="google-button"
        @click="start"
      >
        <span class="google-mark" aria-hidden="true">G</span>
        {{ waiting ? 'Conectando…' : 'Continuar com Google' }}
      </UiButton>
      <small v-if="!supabase" class="muted">Login indisponível no ambiente de demonstração.</small>
      <small v-else-if="available === false" class="muted"
        >O login Google ainda está em configuração.</small
      >
      <UiButton v-else-if="error && available === null" variant="ghost" @click="checkProvider"
        >Verificar novamente</UiButton
      >
      <small v-else class="muted secure"><LockKeyhole :size="14" /> Sua carteira é privada.</small>
      <RouterLink to="/mercado">Voltar ao mercado</RouterLink>
    </section>
  </div>
</template>
