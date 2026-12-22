import test from 'node:test'
import assert from 'node:assert/strict'
import { AppError, isPgError } from '../../src/errors.ts'

test('isPgError keeps our own AppError out of the pg mapping', () => {
  assert.equal(isPgError(new AppError('CONFLICT', 'already processed')), false)
})

test('isPgError recognises RPC and SQLSTATE codes', () => {
  assert.equal(isPgError({ code: 'PT409' }), true)
  assert.equal(isPgError({ code: '23505' }), true)
})

test('isPgError rejects non-pg shapes', () => {
  assert.equal(isPgError({ code: 'ENOENT' }), false)
  assert.equal(isPgError(new Error('plain')), false)
  assert.equal(isPgError(null), false)
})

test('a 5-character OS error like EPERM is not a SQLSTATE', () => {
  assert.equal(isPgError({ code: 'EPERM' }), false)
  assert.equal(isPgError({ code: '23505' }), true)
  assert.equal(isPgError({ code: 'PT422' }), true)
})
