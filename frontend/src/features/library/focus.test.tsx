import {afterEach,expect,it,vi} from 'vitest'
import {cleanup} from '@testing-library/react'
import {stableFocusFallback} from './actions'
import {focusWithoutScroll} from '../../shared/ui'

afterEach(()=>{cleanup();document.body.innerHTML='';vi.restoreAllMocks()})

it('uses the stable list container as fallback instead of the page heading',()=>{
  document.body.innerHTML='<main id="main"><h1>Top</h1><section><h2>Shelf</h2><div class="media-grid"><article data-media-source=""><button id="trigger">Manage</button></article></div></section></main>'
  const button=document.getElementById('trigger')!
  const fallback=stableFocusFallback(button)
  expect(fallback).toBe(document.querySelector('.media-grid'))
  expect(fallback).not.toBe(document.querySelector('h1'))
  expect(fallback).not.toBe(document.querySelector('h2'))
})

it('falls back to the main region when the card is not inside a list',()=>{
  document.body.innerHTML='<main id="main"><h1>Top</h1><div class="detail-save-actions"><button id="trigger">Save</button></div></main>'
  expect(stableFocusFallback(document.getElementById('trigger')!)).toBe(document.getElementById('main'))
})

it('focuses fallback elements without scrolling and makes them focusable',()=>{
  document.body.innerHTML='<main id="main"></main>'
  const main=document.getElementById('main')!
  const focus=vi.spyOn(main,'focus')
  focusWithoutScroll(main)
  expect(main).toHaveAttribute('tabindex','-1')
  expect(focus).toHaveBeenCalledWith({preventScroll:true})
})
