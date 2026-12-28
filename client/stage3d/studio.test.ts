import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { disposeObject } from './studio.ts'

test('disposeObject disposes standard map textures and ShaderMaterial uniform textures', () => {
  const scene = new THREE.Scene()
  const uniformTex = new THREE.DataTexture(new Uint8Array(4), 1, 1)
  const stdTex = new THREE.DataTexture(new Uint8Array(4), 1, 1)
  let uniformDisposed = 0
  let stdDisposed = 0
  let matDisposed = 0
  uniformTex.addEventListener('dispose', () => { uniformDisposed++ })
  stdTex.addEventListener('dispose', () => { stdDisposed++ })

  const shaderMat = new THREE.ShaderMaterial({ uniforms: { map: { value: uniformTex }, count: { value: 4 } } })
  shaderMat.addEventListener('dispose', () => { matDisposed++ })
  const stdMat = new THREE.MeshStandardMaterial({ map: stdTex })

  scene.add(
    new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shaderMat),
    new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), stdMat),
  )

  disposeObject(scene)
  assert.equal(uniformDisposed, 1)
  assert.equal(stdDisposed, 1)
  assert.equal(matDisposed, 1)
})
