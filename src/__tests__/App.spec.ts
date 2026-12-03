import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import AssetBadge from '@/components/AssetBadge.vue'

it('mostra a classe do ativo em português', () => {
  expect(mount(AssetBadge, { props: { kind: 'fii' } }).text()).toBe('FII')
})
