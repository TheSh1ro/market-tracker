import { createRouter, createWebHistory } from 'vue-router'
import MarketView from '@/views/MarketView.vue'
import LoginView from '@/views/LoginView.vue'
import { useAuth } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', redirect: '/mercado' },
    { path: '/mercado/:symbol?', name: 'market', component: MarketView },
    { path: '/privacidade', component: () => import('@/views/PrivacyView.vue') },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/auth/callback', name: 'callback', component: LoginView },
    { path: '/carteira', name: 'portfolio', component: () => import('@/views/PortfolioView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/mercado' },
  ],
  scrollBehavior(to, from) {
    return to.path !== from.path ? { top: 0 } : undefined
  },
})

router.beforeEach(async (to) => {
  const auth = useAuth()
  await auth.init()
  if (to.name === 'portfolio' && !auth.user)
    return { name: 'login', query: { voltar: '/carteira' } }
})
export default router
